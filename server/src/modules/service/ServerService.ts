import {getData, saveData} from "@/utils/Store";
import StateSyncManager from "@/StateSyncManager";
import {
    type ByIdRequest, type ChannelCloseByPageRequest,
    ChannelCloseByPageDefinition,
    type ServerConfig, OpenChannelDefinition, type OpenChannelRequest
} from "@mellifera/common/entity";
import {networkType, runState, ALL_CLIENT_CHANNEL, ALL_CHANNEL, CHECKED_CHANNEL} from "@mellifera/common/constant";
import {ResultApiException} from "@mellifera/common/CustomException";
import manager from "@/network/GlobalNetworkManager";
import {
    DATA_NOT_FOUND_EXCEPTION,
    INVALID_PORT,
} from "@mellifera/common/ResultCode";
import type {NetworkIpInfo} from "@mellifera/common/types";
import * as os from "node:os";
import {isIP} from "node:net";
import {TcpAndUdpServerBootstrap} from "@/network/server/TcpAndUdpServerBootstrap";
import mapPortServiceManager from "@/network/MapPortServiceManager";
import {logger} from "@/utils";
import {controller} from "@/modules/service/controllers";
import eventManager, {NetworkEvent} from "@/utils/EventManager";

export class ServerService {
    private server: TcpAndUdpServerBootstrap = null as unknown as TcpAndUdpServerBootstrap;

    constructor() {
    }

    getConfig = async () => {
        return getData("server") as ServerConfig
    }

    saveConfig = async (config: ServerConfig) => {
        saveData("server", config);
    }

    getNetworkIpInfos = async () => {
        const interfaces = os.networkInterfaces()
        const result: NetworkIpInfo[] = []

        for (const [name, addresses] of Object.entries(interfaces)) {
            for (const info of addresses ?? []) {
                const family = isIP(info.address)
                if (family !== 4 && family !== 6) {
                    continue
                }
                // 这类地址通常还需要网卡作用域 ID 才能用于连接。
                if (family === 6 && info.address.startsWith('fe80:')) {
                    continue
                }
                result.push({
                    name,
                    address: info.address,
                    family,
                    internal: info.internal,
                    netmask: info.netmask,
                    cidr: info.cidr
                        ? Number(info.cidr.split('/').at(-1))
                        : null,
                    mac: info.mac,
                })
            }
        }
        return result
    }

    start = async () => {
        if (StateSyncManager.getState().server.state !== runState.idle.value) {
            return;
        }
        const config = await this.getConfig();
        if (!config) {
            throw new ResultApiException({...DATA_NOT_FOUND_EXCEPTION, other: '服务配置不存在'})
        }
        const host = this.getListenHosts(config);
        if (!Number.isInteger(config.port) || config.port < 1 || config.port > 65535) {
            throw new ResultApiException({...INVALID_PORT})
        }
        this.server = new TcpAndUdpServerBootstrap();
        await eventManager.emit(NetworkEvent.server.start.running);
        try {
            await eventManager.emit(NetworkEvent.server.start.success, await this.server.listen(host, config.port))
        } catch (error) {
            await eventManager.emit(NetworkEvent.server.start.error, {info: error})
        }
    }
    private stopPromise?: Promise<void>;

    stop = async (): Promise<void> => {
        // 防止并发停止
        if (this.stopPromise) {
            return this.stopPromise;
        }
        const state = StateSyncManager.getState().server;
        // 只有 running 状态允许停止
        if (state.state !== runState.running.value) {
            return;
        }
        this.stopPromise = this.doStop();
        try {
            await this.stopPromise;
        } finally {
            this.stopPromise = undefined;
        }
    };

    private async doStop(): Promise<void> {
        const oldState = StateSyncManager.getState().server.state;
        await eventManager.emit(NetworkEvent.server.stop.running);
        const errors: string[] = [];
        // 统一捕获单项清理异常
        const execute = async (
            name: string,
            action: () => Promise<unknown> | unknown,
        ) => {
            try {
                await action();
            } catch (error) {
                const message = error instanceof Error
                    ? error.message
                    : String(error);

                errors.push(`${name}: ${message}`);
                logger.error(`[Server Stop] ${name}失败:`, error);
            }
        };

        try {
            // 1. 获取连接快照，避免遍历期间 Map 被修改
            const commands = [...manager.commandMap.values()];
            // 2. 通知所有客户端
            await Promise.all(
                commands.map(command =>
                    execute(
                        `通知客户端 ${command.variable?.id}`,
                        async () => {
                            controller.client.command(
                                command,
                            )?.connection?.disconnect();
                        },
                    ),
                ),
            );

            // 3. 清理所有客户端连接
            await Promise.all(
                commands.map(command =>
                    execute(
                        `断开客户端 ${command.variable?.id}`,
                        () => manager.disconnectCommand(command),
                    ),
                ),
            );

            // 4. 关闭网络服务
            await execute(
                '关闭网络服务',
                async () => {
                    await this.server?.close();
                },
            );

            // 5. 关闭所有端口映射
            await execute(
                '关闭端口映射',
                async () => {
                    await mapPortServiceManager.closeAll();
                },
            );

            // 6. 判断是否全部成功
            if (errors.length > 0) {
                await eventManager.emit(NetworkEvent.server.stop.error, {info: errors.join('\n'), oldState});
                return
            }
            await eventManager.emit(NetworkEvent.server.stop.success);
        } catch (error) {
            await eventManager.emit(NetworkEvent.server.stop.error, {
                info: error,
                oldState
            });
        }
    };

    private getListenHosts = (config: ServerConfig) => {
        switch (config.mode) {
            case networkType.all.value:
                return '::';

            case networkType.loopback.value:
                return '::1';

            case networkType.selected.value: {
                return config.host!;
            }
            default:
                throw new Error(`不支持的监听模式：${config.mode}`);
        }
    }

    disconnect = async (request: ByIdRequest) => {
        const item = manager.commandMap.get(request.id);
        if (!item) {
            return
        }
        try {
            await controller.client.command(item).connection.disconnect()
        } finally {
            await manager.disconnectCommand(item);
        }
    }
    closeChannel = async (request: ChannelCloseByPageRequest) => {
        const d = ChannelCloseByPageDefinition.parse(request);
        const tasks: Promise<void>[] = [];
        switch (d.type) {
            case ALL_CHANNEL:
                for (const [key, line] of manager.dataMap) {
                    for (const item of line) {
                        tasks.push(manager.disconnectData(key, item.variable?.channelId));
                    }
                }
                break;
            case ALL_CLIENT_CHANNEL:
                for (const item of manager.dataMap.get(d.clientId) ?? []) {
                    tasks.push(manager.disconnectData(d.clientId, item.variable?.channelId));
                }
                break;
            case CHECKED_CHANNEL:
                tasks.push(manager.disconnectData(d.clientId, d.channelId));
                break;
        }
        await Promise.all(tasks);
    }
    openChannel = async (request: OpenChannelRequest) => {
        const {id,type} = OpenChannelDefinition.parse(request);
        if (!manager.commandMap.get(id)){
            return;
        }
        await mapPortServiceManager.createDataConnectInternal(manager.commandMap.get(id)!, type, true);
    }
}

export default new ServerService();