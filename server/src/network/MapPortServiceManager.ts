import {
    transportProtocol,
    type PackageProtocolType,
    type TransportProtocolType,
    packageProtocol
} from '@mellifera/common/constant';

import net, {
    type Server,
    type Socket,
} from 'node:net';

import dgram, {
    type Socket as DatagramSocket,
    type RemoteInfo,
} from 'node:dgram';

import globalNetworkManager from '@/network/GlobalNetworkManager';
import {checkEmptyById, checkException} from '@mellifera/common';
import {SYSTEM_ERROR} from '@mellifera/common/ResultCode';
import {getOrCreateRpcProxy} from '@/network/RpcDispatcher';
import type {NetworkServerContext} from '@/types/network';
import clientCommandControllers from '@/modules/service/controllers/client/command';
import clientDataControllers from '@/modules/service/controllers/client/data';
import {logger} from "@/utils";


export interface PendingDataConnect {
    promise: Promise<NetworkServerContext>;
    resolve: (context: NetworkServerContext) => void;
    reject: (error: Error) => void;
    timer: ReturnType<typeof setTimeout>;
}

type RuntimeData = {
    id: number;
    clientId: number;
    server: Server | DatagramSocket;
};

type RuntimeLine = {
    tcp?: RuntimeData;
    udp?: RuntimeData;
};

type ListenerConfig = {
    port: number;
    type: TransportProtocolType;
    id: number;
    clientId: number;
    skipPorts?: string | null;
};

type PortRange = number | {
    min: number;
    max: number;
};

const MAX_RANDOM_RETRIES = 32;
//todo 时间
const DATA_CONNECT_TIMEOUT = 15000000;

const sessionIdGenerator = {
    id: 1,
    next() {
        return this.id++;
    }
}
const channelIdGenerator = {
    id: 1,
    next() {
        return this.id++;
    }
}
type RuntimeSession = {
    clientId: number
    mappingId: number
    close: () => void
    write: (data: Buffer) => Promise<void>
}

class MapPortServiceManager {

    /**
     * key 为实际监听端口。
     *
     * TCP 和 UDP 可以同时监听相同端口。
     */
    readonly map = new Map<number, RuntimeLine>();

    /**
     * 等待数据连接建立的任务。
     *
     * key: clientId:packageType
     */
    private readonly pendingDataConnectMap = new Map<string, PendingDataConnect>();
    sessionMap = new Map<number, RuntimeSession>
    udpAddressMap = new Map<string, number>();

    // ----------------------------------------------------------------
    // 数据连接管理
    // ----------------------------------------------------------------

    private getPendingKey(
        clientId: number,
        type: PackageProtocolType
    ): string {
        return `${clientId}:${type}`;
    }

    /**
     * 选择数据连接。
     *
     * 当前采用一对一模式：
     * 每个客户端的每种 PackageProtocol 只建立一个数据连接。
     */
    private async selectDataConnect(
        context: NetworkServerContext,
        packageType: PackageProtocolType,
        transportType: TransportProtocolType
    ): Promise<NetworkServerContext> {

        const clientId = context.variable?.id;

        if (clientId == null) {
            throw new Error('客户端 ID 不存在');
        }

        let dataArr = globalNetworkManager.dataMap.get(clientId);

        if (!dataArr) {
            dataArr = [];
            globalNetworkManager.dataMap.set(clientId, dataArr);
        }

        // 查找已经建立的对应类型数据连接
        const existing = dataArr.find(item =>
            item.available &&
            item.getEndpoint().type === packageType
        );

        if (existing) {
            return existing;
        }

        const key = this.getPendingKey(clientId, packageType);

        // 是否已经有其他请求在创建相同类型的数据连接
        let pending = this.pendingDataConnectMap.get(key);

        if (!pending) {
            let resolve!: (context: NetworkServerContext) => void;
            let reject!: (error: Error) => void;

            const promise = new Promise<NetworkServerContext>((res, rej) => {
                resolve = res;
                reject = rej;
            });

            const timer = setTimeout(() => {
                this.rejectDataConnect(
                    clientId,
                    packageType,
                    new Error('等待数据连接超时')
                );
            }, DATA_CONNECT_TIMEOUT);

            pending = {
                promise,
                resolve,
                reject,
                timer
            };

            // 必须先注册等待任务，再发送 RPC
            this.pendingDataConnectMap.set(key, pending);

            // 通知客户端建立数据连接
            void (async () => {
                try {
                    await getOrCreateRpcProxy(clientCommandControllers, context)
                        .connection.createData({
                            items: [{
                                type: transportType,
                                channelId: channelIdGenerator.next()
                            }],
                            random: 1
                        });
                } catch (error) {
                    this.rejectDataConnect(
                        clientId,
                        packageType,
                        error instanceof Error
                            ? error
                            : new Error(String(error))
                    );
                }
            })();
        }

        return pending.promise;
    }

    /**
     * 数据连接认证成功后调用。
     *
     * 调用前应先将 context 添加到 globalNetworkManager.dataMap，
     * 并设置 available = true。
     */
    resolveDataConnect(
        clientId: number,
        type: PackageProtocolType,
        context: NetworkServerContext
    ): void {

        const key = this.getPendingKey(clientId, type);
        const pending = this.pendingDataConnectMap.get(key);

        if (!pending) {
            return;
        }

        this.pendingDataConnectMap.delete(key);
        clearTimeout(pending.timer);

        pending.resolve(context);
    }

    /**
     * 数据连接建立失败时调用。
     */
    rejectDataConnect(
        clientId: number,
        type: PackageProtocolType,
        error: Error
    ): void {

        const key = this.getPendingKey(clientId, type);
        const pending = this.pendingDataConnectMap.get(key);

        if (!pending) {
            return;
        }

        this.pendingDataConnectMap.delete(key);
        clearTimeout(pending.timer);

        pending.reject(error);
    }

    /**
     * 清理指定客户端的待连接任务。
     */
    rejectPendingByClientId(
        clientId: number,
        error: Error = new Error('客户端已断开')
    ): void {

        for (const [key, pending] of this.pendingDataConnectMap) {
            if (!key.startsWith(`${clientId}:`)) {
                continue;
            }

            this.pendingDataConnectMap.delete(key);
            clearTimeout(pending.timer);
            pending.reject(error);
        }
    }

    /**
     * 关闭指定映射的所有 Session
     */
    private async closeSessionsByMappingId(mappingId: number): Promise<void> {
        const sessionIds: number[] = [];

        for (const [sessionId, session] of this.sessionMap) {
            if (session.mappingId === mappingId) {
                sessionIds.push(sessionId);
            }
        }

        await Promise.allSettled(
            sessionIds.map(sessionId => this.closeSession(sessionId))
        );
    }

    // ----------------------------------------------------------------
    // TCP / UDP 数据处理
    // ----------------------------------------------------------------
    /**
     * TCP 新连接处理。
     */
    private async handleConnection(
        clientId: number,
        mappingId: number,
        socket: Socket
    ): Promise<void> {
        try {
            const client = globalNetworkManager.commandMap.get(clientId);
            checkEmptyById(client);
            checkException(!client.available, SYSTEM_ERROR);
            // 获取 TCP 数据连接
            const checked = await this.selectDataConnect(
                client,
                packageProtocol.stream.value,
                transportProtocol.tcp.value
            );
            checkException(!checked, SYSTEM_ERROR);
            const sessionId = sessionIdGenerator.next();
            this.sessionMap.set(sessionId, {
                close: () => {
                    if (!socket.closed) {
                        socket.destroy();
                    }
                },
                mappingId,
                clientId,
                write: data => new Promise<void>((resolve, reject) => {
                    if (socket.destroyed || !socket.writable) {
                        reject(new Error('TCP socket is not writable'))
                        return
                    }

                    socket.write(data, error => {
                        if (error) {
                            reject(error)
                            return
                        }

                        resolve()
                    })
                })
            });
            socket.on('data', chunk => {
                getOrCreateRpcProxy(clientDataControllers, checked).data.relay({
                    mappingId,
                    sessionId,
                    data: Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
                })
            })
        } catch (error) {
            socket.destroy(
                error instanceof Error
                    ? error
                    : new Error(String(error))
            );
        }
    }

    /**
     * UDP 消息处理。
     */
    private async handleMessage(
        clientId: number,
        mappingId: number,
        message: Buffer,
        rinfo: RemoteInfo,
        socket: DatagramSocket
    ): Promise<void> {

        try {
            const client = globalNetworkManager.commandMap.get(clientId);

            if (!client) {
                throw new Error('客户端命令连接不存在');
            }

            checkException(!client.available, SYSTEM_ERROR);

            // 获取 UDP 数据连接
            const checked = await this.selectDataConnect(
                client,
                packageProtocol.datagram.value,
                transportProtocol.udp.value
            );
            checkException(!checked, SYSTEM_ERROR);
            const key = rinfo.address + ":" + rinfo.port;
            let sessionId = this.udpAddressMap.get(key);
            if (!sessionId) {
                sessionId = sessionIdGenerator.next();
            }
            this.udpAddressMap.set(key, sessionId);
            this.sessionMap.set(sessionId, {
                close: () => {
                },
                mappingId,
                clientId,
                write: data => new Promise<void>((resolve, reject) => {
                    socket.send(
                        data,
                        rinfo.port,
                        rinfo.address,
                        error => {
                            if (error) {
                                reject(error)
                                return
                            }

                            resolve()
                        }
                    )
                })
            })
            getOrCreateRpcProxy(clientDataControllers, checked).data.relay({mappingId, sessionId, data: message});
        } catch (error) {
            this.onError(
                mappingId,
                error instanceof Error
                    ? error
                    : new Error(String(error))
            );
        }
    }

    /**
     * 监听错误处理。
     */
    private onError(id: number, error: Error): void {
        console.error(`[MapPortServiceManager] Listener ${id}:`, error);
    }

    // ----------------------------------------------------------------
    // 端口配置处理
    // ----------------------------------------------------------------

    private parseSkipPorts(value?: string | null): PortRange[] {

        if (!value) {
            return [];
        }

        const result: PortRange[] = [];

        for (const item of value.split(',')) {
            const part = item.trim();

            if (!part) {
                continue;
            }

            if (!part.includes('-')) {
                const port = Number(part);

                if (Number.isInteger(port) && port >= 1 && port <= 65535) {
                    result.push(port);
                }

                continue;
            }

            const split = part.split('-');

            if (split.length !== 2) {
                continue;
            }

            const min = Number(split[0].trim());
            const max = Number(split[1].trim());

            if (
                Number.isInteger(min) &&
                Number.isInteger(max) &&
                min >= 1 &&
                max <= 65535 &&
                min <= max
            ) {
                result.push({min, max});
            }
        }

        return result;
    }

    private rangePorts(
        port: number,
        skipPorts: PortRange[]
    ): boolean {

        return skipPorts.some(line => {
            if (typeof line === 'number') {
                return line === port;
            }

            return port >= line.min && port <= line.max;
        });
    }

    // ----------------------------------------------------------------
    // 监听创建
    // ----------------------------------------------------------------

    /**
     * 批量创建监听。
     */
    async addListeners(ports: ListenerConfig[]): Promise<void> {
        await Promise.all(ports.map(item => this.addListener(item)));
    }

    /**
     * 创建单个监听。
     */
    async addListener(item: ListenerConfig): Promise<void> {

        try {
            if (
                !Number.isInteger(item.port) ||
                item.port > 65535
            ) {
                throw new Error(`Invalid port: ${item.port}`);
            }

            if (!Number.isInteger(item.id)) {
                throw new Error(`Invalid listener id: ${item.id}`);
            }

            const isTcp = item.type === transportProtocol.tcp.value;
            const isUdp = item.type === transportProtocol.udp.value;

            if (!isTcp && !isUdp) {
                throw new Error(`Unsupported protocol: ${item.type}`);
            }

            const slot = isTcp ? 'tcp' : 'udp';

            // 检查指定端口是否已经存在相同协议的监听
            if (item.port >= 0) {
                const line = this.map.get(item.port);

                if (line?.[slot]) {
                    throw new Error(
                        `${slot.toUpperCase()} port already occupied: ${item.port}`
                    );
                }
            }

            const runtime = isTcp
                ? await this.createTcp(item)
                : await this.createUdp(item);

            const address = runtime.server.address();

            if (!address || typeof address === 'string') {
                await this.closeRuntime(runtime.server);
                throw new Error('Unable to get listener address');
            }

            const actualPort = address.port;

            // 二次检查，防止并发注册时发生管理层冲突
            let line = this.map.get(actualPort);

            if (line?.[slot]) {
                await this.closeRuntime(runtime.server);

                throw new Error(
                    `${slot.toUpperCase()} port already registered: ${actualPort}`
                );
            }

            if (!line) {
                line = {};
                this.map.set(actualPort, line);
            }

            line[slot] = runtime;

        } catch (error) {
            const err = error instanceof Error
                ? error
                : new Error(String(error));

            this.onError(item.id, err);

            // 不能吞掉异常，否则 Promise.all 无法知道监听失败
            throw err;
        }
    }

    /**
     * 创建 TCP Server。
     */
    async createTcp(item: ListenerConfig): Promise<RuntimeData> {

        const dynamic = item.port < 0;
        const skipPorts = this.parseSkipPorts(item.skipPorts);

        for (
            let attempt = 0;
            attempt < (dynamic ? MAX_RANDOM_RETRIES : 1);
            attempt++
        ) {

            const server = net.createServer();

            server.on('connection', socket => {
                void this.handleConnection(
                    item.clientId,
                    item.id,
                    socket
                );
            });

            const port = dynamic ? 0 : item.port;

            try {
                await new Promise<void>((resolve, reject) => {

                    const onListening = () => {
                        server.off('error', onStartError);
                        resolve();
                    };

                    const onStartError = (error: Error) => {
                        server.off('listening', onListening);
                        reject(error);
                    };

                    server.once('listening', onListening);
                    server.once('error', onStartError);

                    server.listen({
                        port,
                        host: '0.0.0.0'
                    });
                });

                server.on('error', error => {
                    this.onError(item.id, error);
                });

                const address = server.address();

                if (!address || typeof address === 'string') {
                    throw new Error('Unable to get TCP listener address');
                }

                if (dynamic && this.rangePorts(address.port, skipPorts)) {
                    await this.closeTcp(server);
                    continue;
                }

                return {
                    id: item.id,
                    clientId: item.clientId,
                    server
                };

            } catch (error) {
                await this.closeTcp(server);
                throw error;
            }
        }

        throw new Error('Unable to allocate an available TCP port');
    }

    /**
     * 创建 UDP Socket。
     */
    async createUdp(item: ListenerConfig): Promise<RuntimeData> {

        const dynamic = item.port < 0;
        const skipPorts = this.parseSkipPorts(item.skipPorts);

        for (
            let attempt = 0;
            attempt < (dynamic ? MAX_RANDOM_RETRIES : 1);
            attempt++
        ) {

            const socket = dgram.createSocket('udp4');

            socket.on('message', (message, rinfo) => {
                void this.handleMessage(
                    item.clientId,
                    item.id,
                    message,
                    rinfo,
                    socket
                );
            });

            const port = dynamic ? 0 : item.port;

            try {
                await new Promise<void>((resolve, reject) => {

                    const onListening = () => {
                        socket.off('error', onStartError);
                        resolve();
                    };

                    const onStartError = (error: Error) => {
                        socket.off('listening', onListening);
                        reject(error);
                    };

                    socket.once('listening', onListening);
                    socket.once('error', onStartError);

                    socket.bind({
                        port,
                        address: '0.0.0.0'
                    });
                });

                socket.on('error', error => {
                    this.onError(item.id, error);
                });

                const address = socket.address();

                if (dynamic && this.rangePorts(address.port, skipPorts)) {
                    this.closeUdp(socket);
                    continue;
                }

                return {
                    id: item.id,
                    clientId: item.clientId,
                    server: socket
                };

            } catch (error) {
                this.closeUdp(socket);
                throw error;
            }
        }

        throw new Error('Unable to allocate an available UDP port');
    }

    // ----------------------------------------------------------------
    // 监听关闭
    // ----------------------------------------------------------------

    /**
     * 关闭 TCP Server，并等待关闭完成。
     */
    async closeTcp(server: Server): Promise<void> {

        if (!server.listening) {
            return;
        }

        await new Promise<void>(resolve => {
            server.close(() => resolve());
        });
    }

    /**
     * 关闭 UDP Socket。
     */
    closeUdp(socket: DatagramSocket): void {
        try {
            socket.close();
        } catch {
            // 已经关闭
        }
    }

    async writeSession(
        sessionId: number,
        data: Buffer
    ): Promise<void> {
        const session = this.sessionMap.get(sessionId)
        if (!session) {
            throw new Error(`Session ${sessionId} does not exist`)
        }
        await session.write(data)
    }

    /**
     * 统一关闭监听服务。
     */
    private async closeRuntime(
        server: Server | DatagramSocket
    ): Promise<void> {

        if (server instanceof net.Server) {
            await this.closeTcp(server);
            return;
        }

        await new Promise<void>(resolve => {
            try {
                server.close(() => resolve());
            } catch {
                resolve();
            }
        });
    }

    async closeSession(sessionId: number): Promise<void> {
        const item = this.sessionMap.get(sessionId)
        if (!item) {
            return
        }

        // 先删除，避免重复关闭
        this.sessionMap.delete(sessionId)

        // 清理 UDP 地址映射
        for (const [key, value] of this.udpAddressMap) {
            if (value === sessionId) {
                this.udpAddressMap.delete(key)
            }
        }

        // 关闭本地 Session
        try {
            item.close()
        } catch (error) {
            logger.error(error);
            return
        }

        // 通知客户端关闭对应的目标连接
        const client = globalNetworkManager.commandMap.get(item.clientId)

        if (!client?.available) {
            return
        }

        try {
            await getOrCreateRpcProxy(clientCommandControllers, client)
                .connection.closeSession({
                    mappingId: item.mappingId,
                    sessionId
                })
        } catch (error) {
            this.onError(
                item.mappingId,
                error instanceof Error ? error : new Error(String(error))
            )
        }
    }

    /**
     * 根据端口和协议关闭监听。
     */
    async removeListener(
        port: number,
        type: TransportProtocolType
    ): Promise<boolean> {
        const line = this.map.get(port);

        if (!line) {
            return false;
        }

        const isTcp = type === transportProtocol.tcp.value;
        const isUdp = type === transportProtocol.udp.value;

        if (!isTcp && !isUdp) {
            return false;
        }
        const slot = isTcp ? 'tcp' : 'udp';
        const runtime = line[slot];
        if (!runtime) {
            return false;
        }
        // 先从管理结构中移除，避免新请求继续使用
        delete line[slot];
        if (!line.tcp && !line.udp) {
            this.map.delete(port);
        }
        // 先关闭这个映射的所有活动 Session
        await this.closeSessionsByMappingId(runtime.id);
        // 再关闭监听服务
        await this.closeRuntime(runtime.server);

        return true;
    }

    /**
     * 根据映射 ID 关闭监听。
     */
    async removeById(id: number): Promise<number[]> {

        const tasks: Promise<void>[] = [];
        const removed: number[] = [];

        for (const [port, line] of this.map) {

            if (line.tcp?.id === id) {
                tasks.push(
                    this.removeListener(
                        port,
                        transportProtocol.tcp.value
                    ).then(() => {
                        removed.push(port);
                    })
                );
            }

            if (line.udp?.id === id) {
                tasks.push(
                    this.removeListener(
                        port,
                        transportProtocol.udp.value
                    ).then(() => {
                        removed.push(port);
                    })
                );
            }
        }

        await Promise.all(tasks);

        return removed;
    }

    /**
     * 根据客户端 ID 关闭全部监听。
     */
    async removeByClientId(clientId: number): Promise<number[]> {

        const tasks: Promise<void>[] = [];
        const removed: number[] = [];

        for (const [port, line] of this.map) {

            if (line.tcp?.clientId === clientId) {
                tasks.push(
                    this.removeListener(
                        port,
                        transportProtocol.tcp.value
                    ).then(() => {
                        removed.push(port);
                    })
                );
            }

            if (line.udp?.clientId === clientId) {
                tasks.push(
                    this.removeListener(
                        port,
                        transportProtocol.udp.value
                    ).then(() => {
                        removed.push(port);
                    })
                );
            }
        }

        await Promise.all(tasks);

        return removed;
    }

    /**
     * 关闭全部监听。
     */
    async closeAll(): Promise<void> {

        const tasks: Promise<boolean>[] = [];

        for (const [port, line] of this.map) {

            if (line.tcp) {
                tasks.push(
                    this.removeListener(
                        port,
                        transportProtocol.tcp.value
                    )
                );
            }

            if (line.udp) {
                tasks.push(
                    this.removeListener(
                        port,
                        transportProtocol.udp.value
                    )
                );
            }
        }

        await Promise.all(tasks);
    }

    // ----------------------------------------------------------------
    // 监听查询
    // ----------------------------------------------------------------

    /**
     * 根据客户端 ID 查询监听。
     */
    findByClientId(
        clientId: number
    ): ({ port: number } & RuntimeData)[] {

        const result: ({ port: number } & RuntimeData)[] = [];

        this.map.forEach((line, port) => {

            if (line.udp?.clientId === clientId) {
                result.push({
                    port,
                    ...line.udp
                });
            }

            if (line.tcp?.clientId === clientId) {
                result.push({
                    port,
                    ...line.tcp
                });
            }
        });

        return result;
    }

    /**
     * 根据映射 ID 查询监听。
     */
    findById(
        id: number
    ): ({ port: number } & RuntimeData) | undefined {

        for (const [port, line] of this.map) {

            if (line.tcp?.id === id) {
                return {
                    ...line.tcp,
                    port
                };
            }

            if (line.udp?.id === id) {
                return {
                    ...line.udp,
                    port
                };
            }
        }

        return undefined;
    }
}

const mapPortServiceManager = new MapPortServiceManager();

export default mapPortServiceManager;