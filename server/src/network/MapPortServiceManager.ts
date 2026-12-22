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
import type {NetworkServerContext} from '@/types/network';
import {logger} from "@/utils";
import {controller} from "@/modules/service/controllers";
import eventManager, {NetworkEvent} from "@/utils/EventManager";
import {CryptoRandomIdGenerator} from "@mellifera/common/util";


export interface PendingDataConnect {
    clientId: number;
    packageType: PackageProtocolType;
    channelId: number;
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

//定义协议配置
type CommonListenerConfig = {
    port: number;
    type: TransportProtocolType;
    id: number;
    clientId: number;
    skipPorts?: string | null;
    idleTimeout: number;
}
type TcpListenerConfig = {
    type: typeof transportProtocol.tcp.value,
    connectOnAccept: boolean
} & CommonListenerConfig
type UdpListenerConfig = {
    type: typeof transportProtocol.udp.value,
    reliable: boolean,
} & CommonListenerConfig
export type ListenerConfig = TcpListenerConfig | UdpListenerConfig

type PortRange = number | {
    min: number;
    max: number;
};

const MAX_RANDOM_RETRIES = 32;
//todo 时间
const DATA_CONNECT_TIMEOUT = 150_000;

// 每个客户端、每种数据类型最多创建的连接数。
const MAX_CHANNELS_PER_CLIENT = 4;

// 单条数据连接达到该 Session 数量后，优先创建新连接。
const MAX_SESSIONS_PER_CHANNEL = 100;

const sessionIdGenerator = new CryptoRandomIdGenerator();
const channelIdGenerator =  new CryptoRandomIdGenerator();
type RuntimeSession = {
    clientId: number;
    mappingId: number;
    channelId: number;
    close: () => void;
    write: (data: Buffer) => Promise<void>;
    scheduledId?: NodeJS.Timeout;
    lastRefreshTime?: number;
}

class MapPortServiceManager {

    /**
     * key 为实际监听端口。
     *
     * TCP 和 UDP 可以同时监听相同端口。
     */
    readonly map = new Map<number, RuntimeLine>();

    // ----------------------------------------------------------------
    // 数据连接池管理
    // ----------------------------------------------------------------

    /**
     * pending 按 channelId 管理。
     * 同一个客户端、同一种数据类型的并发创建请求，通过 pendingPoolMap 合并。
     */
    private readonly pendingDataConnectMap = new Map<number, PendingDataConnect>();

    /**
     * clientId -> channelId -> 当前活跃 Session 数量
     *
     * dataMap 仍然由 GlobalNetworkManager 管理，保持原有结构：
     * Map<number, NetworkServerContext[]>
     */
    private readonly channelLoadMap = new Map<number, number>();

    private readonly pendingPoolMap = new Map<string, number>();

    sessionMap = new Map<number, RuntimeSession>();
    udpAddressMap = new Map<string, number>();

    private getPendingKey(
        clientId: number,
        packageType: PackageProtocolType,
    ): string {
        return `${clientId}:${packageType}`;
    }

    private getContextChannelId(context: NetworkServerContext): number {
        const channelId = context.variable?.channelId;
        checkEmptyById(channelId);
        return channelId;
    }

    private getClientChannels(
        clientId: number,
        packageType: PackageProtocolType
    ): NetworkServerContext[] {
        return (globalNetworkManager.dataMap.get(clientId) ?? []).filter(item =>
            item.available &&
            item.getEndpoint().type === packageType &&
            Number.isInteger(item.variable?.channelId)
        );
    }

    private getChannelLoad(context: NetworkServerContext): number {
        return this.channelLoadMap.get(this.getContextChannelId(context)) ?? 0;
    }

    private reserveChannel(context: NetworkServerContext): void {
        const channelId = this.getContextChannelId(context);
        this.channelLoadMap.set(
            channelId,
            (this.channelLoadMap.get(channelId) ?? 0) + 1
        );
    }

    private releaseChannel(channelId: number): void {
        const current = this.channelLoadMap.get(channelId);

        if (current == null) {
            return;
        }

        if (current <= 1) {
            this.channelLoadMap.delete(channelId);
        } else {
            this.channelLoadMap.set(channelId, current - 1);
        }
    }

    /**
     * 选择数据连接。
     *
     * 优先复用负载最低的可用连接；没有容量时才创建新连接。
     * 达到连接池上限后，继续复用负载最低的连接。
     * 返回时会预占一个 Session 负载，调用方必须最终通过 closeSession 释放。
     */
    private async selectDataConnect(
        context: NetworkServerContext,
        packageType: PackageProtocolType,
    ): Promise<NetworkServerContext> {
        const clientId = context.variable?.id;

        if (clientId == null) {
            throw new Error('客户端 ID 不存在');
        }

        const channels = this.getClientChannels(clientId, packageType);
        const existing = channels
            .slice()
            .sort((a, b) => this.getChannelLoad(a) - this.getChannelLoad(b))[0];

        if (existing && this.getChannelLoad(existing) < MAX_SESSIONS_PER_CHANNEL) {
            this.reserveChannel(existing);
            return existing;
        }

        const key = this.getPendingKey(clientId, packageType);
        const pendingChannelId = this.pendingPoolMap.get(key);
        const pending = pendingChannelId == null
            ? undefined
            : this.pendingDataConnectMap.get(pendingChannelId);

        // 已有相同类型的连接正在创建，等待它完成。
        if (pending) {
            const result = await pending.promise;
            this.reserveChannel(result);
            return result;
        }

        // 达到连接池上限时复用负载最低的连接。
        if (channels.length >= MAX_CHANNELS_PER_CLIENT) {
            if (!existing) {
                throw new Error('数据连接池已满，但没有可用的数据连接');
            }

            this.reserveChannel(existing);
            return existing;
        }

        // 连接池需要扩容：创建逻辑统一由 createDataConnect 负责。
        return this.createDataConnectInternal(context, packageType, true);
    }

    /** 连接池内部创建入口，允许登记 pool pending。 */
    async createDataConnectInternal(
        context: NetworkServerContext,
        packageType: PackageProtocolType,
        poolManaged: boolean
    ): Promise<NetworkServerContext> {
        const clientId = context.variable?.id;

        if (clientId == null) {
            throw new Error('客户端 ID 不存在');
        }

        const channelId = channelIdGenerator.next();
        const key = this.getPendingKey(clientId, packageType);

        let resolve!: (context: NetworkServerContext) => void;
        let reject!: (error: Error) => void;

        const promise = new Promise<NetworkServerContext>((res, rej) => {
            resolve = res;
            reject = rej;
        });

        const timer = setTimeout(() => {
            this.rejectDataConnect(
                channelId,
                new Error(`等待数据连接 ${channelId} 认证超时`)
            );
        }, DATA_CONNECT_TIMEOUT);

        const pendingItem: PendingDataConnect = {
            clientId,
            packageType,
            channelId,
            promise,
            resolve,
            reject,
            timer
        };

        // 先注册 pending，避免客户端认证响应先于 pending 注册到达。
        this.pendingDataConnectMap.set(channelId, pendingItem);
        if (poolManaged) {
            this.pendingPoolMap.set(key, channelId);
        }

        try {
            await controller.client.command(context)
                .connection.createData({
                    items: [{
                        type: packageType,
                        channelId
                    }],
                    random: 1
                });
        } catch (error) {
            this.rejectDataConnect(
                channelId,
                error instanceof Error ? error : new Error(String(error))
            );
        }

        const result = await promise;
        if (poolManaged) {
            this.reserveChannel(result);
        }
        return result;
    }

    /**
     * 数据连接认证成功后调用。
     *
     * 要求 DataController.auth 已经将 channelId 写入 context.variable。
     * 本方法负责注册 dataMap 并完成对应的 pending。
     */
    resolveDataConnect(
        clientId: number,
        packageType: PackageProtocolType,
        context: NetworkServerContext
    ): void;
    resolveDataConnect(
        clientId: number,
        packageType: PackageProtocolType,
        channelId: number,
        context: NetworkServerContext
    ): void;
    resolveDataConnect(
        clientId: number,
        packageType: PackageProtocolType,
        channelOrContext: number | NetworkServerContext,
        maybeContext?: NetworkServerContext
    ): void {
        const context = typeof channelOrContext === 'number'
            ? maybeContext
            : channelOrContext;

        if (!context) {
            throw new Error('数据连接 Context 不存在');
        }

        const channelId = typeof channelOrContext === 'number'
            ? channelOrContext
            : this.getContextChannelId(context);

        const pending = this.pendingDataConnectMap.get(channelId);

        if (!pending) {
            throw new Error(`找不到待认证的数据连接: ${channelId}`);
        }

        if (
            pending.clientId !== clientId ||
            pending.packageType !== packageType ||
            context.variable?.id !== clientId ||
            context.variable?.channelId !== channelId
        ) {
            throw new Error(`数据连接身份不匹配: channelId=${channelId}`);
        }
        const checked = globalNetworkManager.dataMap.get(clientId)?.find(item => item.variable?.channelId === channelId);
        checkEmptyById(checked);
        this.pendingDataConnectMap.delete(channelId);
        clearTimeout(pending.timer);
        const poolKey = this.getPendingKey(
            clientId,
            pending.packageType,
        );
        if (this.pendingPoolMap.get(poolKey) === channelId) {
            this.pendingPoolMap.delete(poolKey);
        }

        this.channelLoadMap.set(channelId, 0);
        pending.resolve(context);
    }

    /**
     * 数据连接建立失败。
     */
    rejectDataConnect(channelId: number, error: Error): void {
        const pending = this.pendingDataConnectMap.get(channelId);

        if (!pending) {
            return;
        }

        this.pendingDataConnectMap.delete(channelId);
        clearTimeout(pending.timer);
        const poolKey = this.getPendingKey(
            pending.clientId,
            pending.packageType,
        );
        if (this.pendingPoolMap.get(poolKey) === channelId) {
            this.pendingPoolMap.delete(poolKey);
        }

        pending.reject(error);
    }

    /**
     * 数据连接关闭时调用，移除指定 Channel。
     */
    async removeDataConnect(clientId: number, channelId: number): Promise<void> {
        const sessionIds = [...this.sessionMap.entries()]
            .filter(([, session]) =>
                session.clientId === clientId &&
                session.channelId === channelId
            )
            .map(([sessionId]) => sessionId);

        await Promise.allSettled(
            sessionIds.map(sessionId => this.closeSession(sessionId))
        );

        const dataArr = globalNetworkManager.dataMap.get(clientId);

        if (dataArr) {
            const index = dataArr.findIndex(
                item => item.variable?.channelId === channelId
            );

            if (index >= 0) {
                dataArr[index].available = false;
                dataArr.splice(index, 1);
            }

            if (dataArr.length === 0) {
                globalNetworkManager.dataMap.delete(clientId);
            }
        }

        this.channelLoadMap.delete(channelId);
    }

    /**
     * 清理指定客户端的待连接任务。
     */
    rejectPendingByClientId(
        clientId: number,
        error: Error = new Error('客户端已断开')
    ): void {
        for (const [channelId, pending] of this.pendingDataConnectMap) {
            if (pending.clientId === clientId) {
                this.rejectDataConnect(channelId, error);
            }
        }
    }

    /**
     * 关闭指定映射的所有 Session。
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
        item: TcpListenerConfig,
        socket: Socket
    ): Promise<void> {
        const {id: mappingId, clientId, idleTimeout} = item;
        let sessionId: number | undefined;
        try {
            const client = globalNetworkManager.commandMap.get(clientId);
            checkEmptyById(client);
            checkException(!client.available, SYSTEM_ERROR);

            const checked = await this.selectDataConnect(
                client,
                packageProtocol.stream.value
            );
            const channelId = this.getContextChannelId(checked);
            if (socket.destroyed) {
                this.releaseChannel(this.getContextChannelId(checked));
                return;
            }
            sessionId = sessionIdGenerator.next();
            const session = this.sessionMap.set(sessionId, {
                mappingId,
                clientId,
                channelId,
                close: () => {
                    if (!socket.destroyed) {
                        socket.destroy();
                    }
                },
                write: data => new Promise<void>((resolve, reject) => {
                    if (socket.destroyed || !socket.writable) {
                        reject(new Error('TCP socket is not writable'));
                        return;
                    }
                    socket.write(data, error => {
                        if (error) {
                            reject(error);
                            return;
                        }
                        resolve();
                    });
                })
            }).get(sessionId)!;
            await eventManager.emit(NetworkEvent.server.mapping.session.open, {
                mappingId, channelId, sessionId
            })
            //这里需要预连接
            if (item.connectOnAccept) {
                await controller.client.command(client).connection.preConnect({channelId, mappingId, sessionId})
            }
            if (idleTimeout > 0) {
                session.lastRefreshTime = Date.now();
                //开启定时检测任务
                session.scheduledId = setInterval(() => {
                    if (session.lastRefreshTime && Date.now() - session.lastRefreshTime >= idleTimeout) {
                        this.closeSession(sessionId!)
                    }
                }, idleTimeout / 2)
            }
            socket.on('data', chunk => {
                session.lastRefreshTime = Date.now();
                chunk = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
                void controller.client.data(checked).data.relay({
                    mappingId,
                    sessionId: sessionId!,
                    data: chunk
                }).catch(error => {
                    eventManager.emit(NetworkEvent.server.mapping.replyError, {
                        mappingId,
                        info: error,
                        payload: chunk,
                        endpoint: {
                            type: packageProtocol.stream.value,
                            socket,
                        }
                    })
                    if (sessionId != null) {
                        void this.closeSession(sessionId);
                    }
                });
            });

            // 浏览器主动断开时，同步清理服务端 Session 和客户端目标连接。
            socket.once('close', () => {
                if (sessionId != null) {
                    void this.closeSession(sessionId);
                }
            });
        } catch (error) {
            socket.destroy(
                error instanceof Error ? error : new Error(String(error))
            );
        }
    }

    /**
     * UDP 消息处理。
     *
     * 同一个 mappingId + 远端地址只创建一个逻辑 Session。
     * 后续数据报复用这个 Session 固定绑定的 channelId。
     */
    private async handleMessage(item: UdpListenerConfig, message: Buffer, rinfo: RemoteInfo, socket: DatagramSocket): Promise<void> {
        const {id: mappingId, clientId, idleTimeout} = item;
        const key = `${mappingId}:${rinfo.family}:${rinfo.address}:${rinfo.port}`;

        try {
            const client = globalNetworkManager.commandMap.get(clientId);

            if (!client) {
                throw new Error('客户端命令连接不存在');
            }

            checkException(!client.available, SYSTEM_ERROR);

            let sessionId = this.udpAddressMap.get(key);
            let session = sessionId == null
                ? undefined
                : this.sessionMap.get(sessionId);
            const dataType = item.reliable ? packageProtocol.stream.value : packageProtocol.datagram.value;
            // 地址映射已经失效时，按新 Session 处理。
            if (!session) {
                if (sessionId != null) {
                    this.udpAddressMap.delete(key);
                    this.sessionMap.delete(sessionId);
                }
                const checked = await this.selectDataConnect(
                    client,dataType
                );
                const channelId = this.getContextChannelId(checked);
                sessionId = sessionIdGenerator.next();
                session = {
                    mappingId,
                    clientId,
                    channelId,
                    close: () => {
                        // UDP 服务端监听 Socket 由 RuntimeData 管理，
                        // 单个 UDP Session 不应关闭共享 Socket。
                    },
                    write: data => new Promise<void>((resolve, reject) => {
                        socket.send(
                            data,
                            rinfo.port,
                            rinfo.address,
                            error => {
                                if (error) {
                                    reject(error);
                                    return;
                                }

                                resolve();
                            }
                        );
                    })
                };
                this.sessionMap.set(sessionId, session);
                this.udpAddressMap.set(key, sessionId);
                //udp不需要预连接
                if (idleTimeout > 0) {
                    session.lastRefreshTime = Date.now();
                    //开启定时检测任务
                    session.scheduledId = setInterval(() => {
                        if (session!.lastRefreshTime && Date.now() - session!.lastRefreshTime >= idleTimeout) {
                            this.closeSession(sessionId!)
                        }
                    }, idleTimeout / 2)
                }
                await eventManager.emit(NetworkEvent.server.mapping.session.open, {
                    mappingId, channelId, sessionId
                })
            } else {
                // 旧 Session 的 Channel 如果已经断开，清理后重新创建。
                const channel = this.findDataChannel(clientId, session.channelId);
                if (!channel) {
                    await this.closeSession(sessionId!);
                    const checked = await this.selectDataConnect(
                        client,dataType
                    );
                    const channelId = this.getContextChannelId(checked);
                    sessionId = sessionIdGenerator.next();
                    session = {
                        mappingId,
                        clientId,
                        channelId,
                        close: () => {
                        },
                        write: data => new Promise<void>((resolve, reject) => {
                            socket.send(data, rinfo.port, rinfo.address, error => {
                                if (error) {
                                    reject(error);
                                    return;
                                }
                                resolve();
                            });
                        })
                    };
                    this.sessionMap.set(sessionId, session);
                    this.udpAddressMap.set(key, sessionId);
                    await eventManager.emit(NetworkEvent.server.mapping.session.open, {
                        mappingId, channelId, sessionId
                    })
                }
            }

            const channel = this.findDataChannel(clientId, session.channelId);

            if (!channel) {
                throw new Error(`UDP Channel ${session.channelId} 不存在`);
            }

            void controller.client.data(channel).data.relay({
                mappingId,
                sessionId: sessionId!,
                data: message
            }).catch(error => {
                logger.warn(error)
                if (sessionId != null) {
                    void this.closeSession(sessionId);
                }
            });
        } catch (error) {
            logger.warn(error)
        }
    }

    private findDataChannel(
        clientId: number,
        channelId: number
    ): NetworkServerContext | undefined {
        return globalNetworkManager.dataMap
            .get(clientId)
            ?.find(item =>
                item.available &&
                item.variable?.channelId === channelId
            );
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
    async addListeners(ports: ListenerConfig[]) {
        return await Promise.all(ports.map(item => this.addListener(item)));
    }

    /**
     * 创建单个监听。
     */
    async addListener(item: ListenerConfig): Promise<{ id: number, port: number } | { id: number, error: any }> {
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
            const slot = item.type === transportProtocol.tcp.value ? 'tcp' : 'udp';
            // 检查指定端口是否已经存在相同协议的监听
            if (item.port >= 0) {
                const line = this.map.get(item.port);
                if (line?.[slot]) {
                    throw new Error(`${slot.toUpperCase()} port already occupied: ${item.port}`);
                }
            }
            const runtime = item.type === transportProtocol.tcp.value ? await this.createTcp(item) : await this.createUdp(item);
            const address = runtime.server.address();
            if (!address || typeof address === 'string') {
                await this.closeRuntime(runtime.server, item.id);
                throw new Error('Unable to get listener address');
            }
            const actualPort = address.port;
            // 二次检查，防止并发注册时发生管理层冲突
            let line = this.map.get(actualPort);
            if (line?.[slot]) {
                await this.closeRuntime(runtime.server, item.id);
                throw new Error(
                    `${slot.toUpperCase()} port already registered: ${actualPort}`
                );
            }
            if (!line) {
                line = {};
                this.map.set(actualPort, line);
            }
            line[slot] = runtime;
            return {id: item.id, port: actualPort};
        } catch (error) {
            return {id: item.id, error};
        }
    }

    /**
     * 创建 TCP Server。
     */
    async createTcp(item: TcpListenerConfig): Promise<RuntimeData> {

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
                    item,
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
                    logger.warn(error);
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
    async createUdp(item: UdpListenerConfig): Promise<RuntimeData> {
        const dynamic = item.port < 0;
        const skipPorts = this.parseSkipPorts(item.skipPorts);
        for (let attempt = 0; attempt < (dynamic ? MAX_RANDOM_RETRIES : 1); attempt++) {
            const socket = dgram.createSocket('udp4');
            socket.on('message', (message, rinfo) => {
                void this.handleMessage(item, message, rinfo, socket);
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
                    logger.warn(error)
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
        session.lastRefreshTime = Date.now();
        await session.write(data)
    }

    /**
     * 统一关闭监听服务。
     */
    private async closeRuntime(
        server: Server | DatagramSocket,
        mappingId: number,
        error?: any
    ): Promise<void> {
        try {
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
        } finally {
            await eventManager.emit(NetworkEvent.server.mapping.close, {mappingId, error})
        }
    }

    async closeSession(sessionId: number, error?: any): Promise<void> {
        const item = this.sessionMap.get(sessionId)
        if (!item) {
            return
        }

        // 先删除，避免重复关闭
        this.sessionMap.delete(sessionId)
        if (item.scheduledId) {
            clearInterval(item.scheduledId);
            item.scheduledId = undefined;
        }
        // 清理 UDP 地址映射
        for (const [key, value] of this.udpAddressMap) {
            if (value === sessionId) {
                this.udpAddressMap.delete(key)
            }
        }

        // 释放该 Session 占用的数据 Channel 负载
        this.releaseChannel(item.channelId);

        // 关闭本地 Session
        try {
            item.close()
        } catch (error) {
            logger.error(error);
        }
        await eventManager.emit(NetworkEvent.server.mapping.session.close, {
            sessionId,
            error,
            mappingId: item.mappingId,
            channelId: item.channelId
        })
        // 通知客户端关闭对应的目标连接
        const client = globalNetworkManager.commandMap.get(item.clientId)
        if (!client?.available) {
            return
        }
        try {
            await controller.client.command(client)
                .connection.closeSession({
                    mappingId: item.mappingId,
                    sessionId
                })
        } catch (error) {
            logger.warn(error);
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
        try {
            // 先关闭这个映射的所有活动 Session
            await this.closeSessionsByMappingId(runtime.id);
            // 再关闭监听服务
            await this.closeRuntime(runtime.server, runtime.id);
        } catch (e) {
            logger.warn(e);
        }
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
