import StateSyncManager from "@/StateSyncManager";
import {runState, type RunStateType, transportProtocol} from "@mellifera/common/constant";
import {TcpAndUdpBootstrap} from "@/network/client/TcpAndUdpBootstrap";
import type {NetworkServerContext} from "@/types/network";
import type {ServerMappingRunData} from "@mellifera/common/stateSync";
import mapPortServiceManager, {type ListenerConfig} from "@/network/MapPortServiceManager";
import {MappingEntity} from "@/db/MappingEntity";
import GlobalNetworkManager from "@/network/GlobalNetworkManager";
import {checkEmptyById} from "@mellifera/common";
import {IS_DISABLED} from "@mellifera/common/ResultCode";
import {controller} from "@/modules/service/controllers";
import eventManager, {NetworkEvent} from "@/utils/EventManager";
import {ResultApiException} from "@mellifera/common/CustomException";
import {logger} from "@/utils";

export class Other {
    connected = new Map<number, { bootstrap: TcpAndUdpBootstrap, token: string, id: number }>()

    async disconnectConnection(id: number): Promise<void> {
        const runData = StateSyncManager.getState().connection.details.get(id);
        if (!runData) {
            return;
        }
        await eventManager.emit(NetworkEvent.client.disconnect.running, {id})
        const context = this.connected.get(id);
        this.connected.delete(id);
        try {
            await context?.bootstrap.close()
            await eventManager.emit(NetworkEvent.client.disconnect.success, {id})
        } catch (e: any) {
            await eventManager.emit(NetworkEvent.client.disconnect.error, {info: e, id})
        }
    }

    async disconnectData(connectionId: number, channelId: number, push = true): Promise<void> {
        const runData = StateSyncManager.getState().connection.details.get(connectionId);
        const channelIds = channelId === 0 ? [...runData?.channels?.keys() ?? []] : [channelId];
        if (runData) {
            channelIds.forEach((c) => {
                runData.channels.delete(c);
            })
        }
        const context = this.connected.get(connectionId);
        if (context) {
            const tasks: Promise<void>[] = [];
            for (const c of channelIds) {
                tasks.push((async () => {
                    await eventManager.emit(NetworkEvent.client.channel.disconnecting, {connectionId, channelId: c})
                    try {
                        if (push) {
                            try {
                                await controller.server.command(context.bootstrap.cmdStream?.context!).common.disconnectionData({channelId: c});
                            } catch (e) {
                                logger.warn(e);
                            }
                        }
                        await context.bootstrap.closeData(c);
                    } finally {
                        await eventManager.emit(NetworkEvent.client.channel.disconnected, {channelId: c, connectionId})
                    }
                })())
            }
            await Promise.all(tasks)
        }
    }

    async updateMappingRuntimeData(
        clientId: number,
        items: { id: number; port?: number, state: RunStateType }[],
        context?: NetworkServerContext,
    ) {
        const runtimeData = StateSyncManager.getState()
            .server.authorized
            .get(clientId);
        if (!runtimeData) {
            return;
        }
        const map = new Map<number, ServerMappingRunData>();
        const mappingRuntimeData: {
            id: number;
            runningPort: number;
            state: RunStateType;
            createTime: number;
            refreshTime: number | null;
        }[] = [];
        for (const item of items) {
            const runningPort = item.port ?? -1;
            const r = {
                contextId: context?.contextId ?? -1,
                id: item.id,
                clientId,
                runningPort,
                state: item.state,
                createTime: Date.now(),
                refreshTime: null
            }
            map.set(item.id, r);
            mappingRuntimeData.push({
                id: item.id,
                runningPort,
                state: item.state,
                createTime: r.createTime,
                refreshTime: r.refreshTime
            });
        }
        runtimeData.connected = map;
        if (context) {
            await controller.client.command(context).connection
                .updateMappingRuntimeData(mappingRuntimeData);
        }
    }

    async startMappingServer(entity: MappingEntity | MappingEntity[] | null, throwExce = false) {
        checkEmptyById(entity);
        const entities = Array.isArray(entity) ? entity : [entity];
        const error = new Map<number, any>();
        //根据clientId进行分组
        const mappingMap = entities.reduce((map, item) => {
            const list = map.get(item.clientId) ?? [];
            list.push(item);
            map.set(item.clientId, list);
            return map;
        }, new Map<number, MappingEntity[]>());
        for (const [key, value] of mappingMap) {
            //先获取状态
            const connected = StateSyncManager.getState().server.authorized.get(key)?.connected;
            //保存旧状态
            const oldState = new Map<number, RunStateType>();
            if (connected) {
                for (const [cK, cV] of connected) {
                    oldState.set(cK, cV.state);
                }
            }
            //发布事件
            await eventManager.emit(NetworkEvent.server.mapping.listen.running, {
                clientId: key,
                mappingIds: value.map(({id}) => id)
            })
            const result = []
            for (const line of value) {
                if (!line.enabled) {
                    error.set(line.id, new ResultApiException(IS_DISABLED))
                    continue;
                }
                //如果不是空闲状态,说明已经被其他线程处理完或正在处理
                if (oldState?.get(line.id) ?? runState.idle.value !== runState.idle.value) {
                    return
                }
                try {
                    let param: ListenerConfig;
                    if (line.protocol === transportProtocol.tcp.value) {
                        param = {
                            type: transportProtocol.tcp.value,
                            id: line.id,
                            clientId: line.clientId,
                            skipPorts: line.disabledPorts,
                            port: line.listenPort,
                            idleTimeout: line.idleTimeout,
                            connectOnAccept: line.connectOnAccept
                        };
                    } else if (line.protocol === transportProtocol.udp.value) {
                        param = {
                            type: transportProtocol.udp.value,
                            id: line.id,
                            clientId: line.clientId,
                            skipPorts: line.disabledPorts,
                            port: line.listenPort,
                            idleTimeout: line.idleTimeout,
                            reliable: line.reliable
                        };
                    } else {
                        continue;
                    }
                    result.push(await mapPortServiceManager.addListener(param));
                } catch (e: any) {
                    error.set(line.id, e);
                }
            }
            await eventManager.emit(NetworkEvent.server.mapping.listen.over, {clientId: key as number, result})
        }
        if (throwExce) {
            throw new Error([...error.values()].map(item => (item)).join("\r\n"))
        }
    }

    async stopMappingServer(entity: MappingEntity | null) {
        checkEmptyById(entity);
        const connected = StateSyncManager.getState().server.authorized.get(entity.clientId)?.connected;
        //如果不是运行状态,说明已经被其他线程处理完或正在处理
        if ((connected?.get(entity.id)?.state ?? runState.idle.value) !== runState.running.value) {
            return
        }
        //暂时不维护其他状态
        await mapPortServiceManager.removeById(entity.id)
        await other.updateMappingRuntimeData(entity.clientId, mapPortServiceManager.findByClientId(entity.clientId)
                .map(({id, port}) => ({id, port, state: runState.running.value}))
            , GlobalNetworkManager.commandMap.get(entity.clientId))
    }
}

export const other = new Other();
export default other;