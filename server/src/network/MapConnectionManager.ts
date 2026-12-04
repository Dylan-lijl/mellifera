import type {DatagramEndpoint, NetEndpoint, NetworkClientContext} from "@/types/network";
import {transportProtocol} from "@mellifera/common/constant";
import {getOrCreateRpcProxy} from "@/network/RpcDispatcher";
import serverDataControllers from '@/modules/service/controllers/server/data'
import {MappingEntity} from "@/db/MappingEntity";
import net from 'node:net'
import dgram from 'node:dgram'
import {logger} from "@/utils";
import {ConnectionMappingEntity} from "@/db/ConnectionMappingEntity";
import {checkEmptyById, checkException} from "@mellifera/common";
import {SYSTEM_ERROR} from "@mellifera/common/ResultCode";

export const cache = new Map<string, Promise<Service>>()

export async function connectTcp(
    mapping: MappingEntity,
    _sessionId: number
): Promise<NetEndpoint> {
    const socket = net.createConnection({
        host: mapping.targetHost,
        port: mapping.targetPort
    })

    await new Promise<void>((resolve, reject) => {
        const onError = (error: Error) => {
            socket.off('connect', onConnect)
            reject(error)
        }

        const onConnect = () => {
            socket.off('error', onError)
            resolve()
        }

        socket.once('error', onError)
        socket.once('connect', onConnect)
    })

    socket.on('error', error => {
        logger.error(`TCP mapping ${mapping.id} error:`, error)
    })

    return {
        type: transportProtocol.tcp.value,
        endpoint: socket
    } as NetEndpoint
}

export async function connectUdp(
    mapping: MappingEntity,
    _sessionId: number
): Promise<DatagramEndpoint> {
    const socket = dgram.createSocket(
        mapping.targetHost.includes(':') ? 'udp6' : 'udp4'
    )

    await new Promise<void>((resolve, reject) => {
        const onError = (error: Error) => {
            socket.off('connect', onConnect)
            reject(error)
        }

        const onConnect = () => {
            socket.off('error', onError)
            resolve()
        }

        socket.once('error', onError)
        socket.once('connect', onConnect)

        socket.connect(mapping.targetPort, mapping.targetHost)
    })

    socket.on('error', error => {
        logger.error(`UDP mapping ${mapping.id} error:`, error)
    })

    return {
        type: transportProtocol.udp.value,
        endpoint: socket
    } as DatagramEndpoint
}

type Service = {
    socket: DatagramEndpoint | NetEndpoint
}

export async function getTargetConnection(
    id: number,
    sessionId: number,
    context: NetworkClientContext,
): Promise<Service> {
    const key = `${id}:${sessionId}`;
    // 已存在缓存，直接等待初始化结果
    const cached = cache.get(key)
    if (cached) {
        return cached
    }

    // 创建初始化任务
    const task = (async (): Promise<Service> => {
        const entity = await ConnectionMappingEntity.findByPk(id)
        checkEmptyById(entity);
        let socket: DatagramEndpoint | NetEndpoint;
        checkException(!entity.remoteConfig&&!entity.appliedConfig,SYSTEM_ERROR);
        const mapping =(entity.remoteConfig ?? entity.appliedConfig)! as MappingEntity;
        switch (mapping.protocol) {
            case transportProtocol.tcp.value:
                socket = await connectTcp(mapping, sessionId)
                socket.endpoint.on("data", chunk => {
                    getOrCreateRpcProxy(serverDataControllers, context).data.relay({
                        mappingId: id,
                        sessionId,
                        data: Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
                    })
                })
                break

            case transportProtocol.udp.value:
                socket = await connectUdp(mapping, sessionId);
                socket.endpoint.on("message", chunk => {
                    getOrCreateRpcProxy(serverDataControllers, context).data.relay({
                        mappingId: id,
                        sessionId,
                        data: chunk
                    })
                })
                break

            default:
                throw new Error(`Unsupported protocol: ${mapping.protocol}`)
        }

        return {socket}
    })()
    // 先放入缓存，后续并发请求共享这个初始化任务
    cache.set(key, task)

    try {
        return await task
    } catch (error) {
        // 初始化失败时清理缓存，允许后续重试
        if (cache.get(key) === task) {
            cache.delete(key)
        }
        throw error
    }
}

export async function sendToTarget(
    service: Service,
    data: Buffer
): Promise<void> {
    switch (service.socket.type) {
        case transportProtocol.tcp.value: {
            const socket = service.socket.endpoint

            if (socket.destroyed || !socket.writable) {
                throw new Error('TCP socket is not writable')
            }

            await new Promise<void>((resolve, reject) => {
                socket.write(data, error => {
                    if (error) {
                        reject(error)
                        return
                    }

                    resolve()
                })
            })
            break
        }

        case transportProtocol.udp.value: {
            const socket = service.socket.endpoint

            await new Promise<void>((resolve, reject) => {
                socket.send(data, error => {
                    if (error) {
                        reject(error)
                        return
                    }

                    resolve()
                })
            })
            break
        }

        default:
            throw new Error('Unsupported transport protocol')
    }
}

export async function removeTargetConnection(mappingId: number, sessionId: number) {
    const key = `${mappingId}:${sessionId}`
    const task = cache.get(key)
    if (!task) {
        return
    }
    // 先删除缓存，避免后续请求继续使用
    cache.delete(key)
    try {
        const service = await task
        switch (service.socket.type) {
            case transportProtocol.tcp.value:
                service.socket.endpoint.destroy()
                break

            case transportProtocol.udp.value:
                service.socket.endpoint.close()
                break
        }
    } catch (error) {
        logger.error(
            `Close mapping ${mappingId} session ${sessionId} failed:`,
            error
        )
    }
}