import manager from "@/network/GlobalNetworkManager";
import type {ContextAware, NetworkServerContext} from "@/types/network";
import {MappingEntity} from "@/db/MappingEntity";
import {ClientEntity} from "@/db/ClientEntity";
import mapPortServiceManager from "@/network/MapPortServiceManager";
import {logger} from "@/utils";
import {connectionType, type ConnectionTypeType, runState, transportProtocolOptions} from "@mellifera/common/constant";
import {defineController, RpcMethod} from "@/utils/network";
import {registerControllers} from "@/network/RpcDispatcher";
import controllers, {UserController as DataUserController} from '../data'
import other from "@/network/Other";
import {checkEmptyById, checkException} from "@mellifera/common";
import {SYSTEM_ERROR} from "@mellifera/common/ResultCode";
import eventManager, {NetworkEvent} from "@/utils/EventManager";

export const UserController = defineController("user",
    class UserController implements ContextAware<NetworkServerContext> {
        context: NetworkServerContext = null as unknown as NetworkServerContext;

        @RpcMethod()
        async auth(request: { token: string, type: ConnectionTypeType, channelId: number }) {
            try {
                const client = await ClientEntity.findOne({
                    where: {
                        token: request.token
                    }
                })
                checkEmptyById(client);
                checkException(!client.enabled, SYSTEM_ERROR);
                //重构成数据连接
                if (request.type === connectionType.data.value) {
                    try {
                        registerControllers(controllers, this.context, true);
                        //临时处理掉
                        const u = new DataUserController();
                        u.setContext(this.context);
                        await u.auth(request)
                    }catch (e){
                        //noting to do
                    }
                    return
                }
                const old = manager.commandMap.get(client.id);
                if (old != null && old !== this.context) {
                    await manager.disconnectCommand(old)
                }
                manager.commandMap.set(client.id, this.context);
                // 异步开启监听（不阻塞当前主流程，但完整捕获异常）
                void (async () => {
                    const findTransportLabel = (value?: number) =>
                        transportProtocolOptions.find((i) => i.value === value)?.label ?? "未知";
                    try {
                        const items = await MappingEntity.findAll({
                            where: {
                                clientId: client.id,
                                enabled: true,
                            },
                        });

                        if (items.length === 0) {
                            logger.info(`客户端 ${client.id} 无启用的端口映射，跳过监听`);
                            return;
                        }
                        //先同步状态
                        await other.updateMappingRuntimeData(client.id, items.map(item => ({
                            id: item.id,
                            port: -1,
                            state: runState.starting.value
                        })), this.context)
                        await mapPortServiceManager.addListeners(
                            items.map((o) => ({
                                clientId: client.id,
                                id: o.id,
                                port: o.listenPort,
                                skipPorts: o.disabledPorts,
                                type: o.protocol,
                            }))
                        );
                        let result = mapPortServiceManager.findByClientId(client.id);
                        logger.info(`监听映射端口服务完成:${JSON.stringify(result?.map(item => ({
                            id: item.id,
                            clientId: client.id,
                            port: item.port,
                            protocol: findTransportLabel(items.find(o => o.id === item.id)?.protocol)
                        })))}`);
                        //todo open事件
                        await other.updateMappingRuntimeData(client.id, result.map(item => ({
                            id: item.id,
                            port: item.port,
                            state: runState.running.value
                        })), this.context)
                    } catch (err) {
                        logger.error(`开启监听映射端口服务失败 (${client.id}):`, err);
                    }
                })();
                const now = Date.now();
                //更新上下文信息
                this.context.variable = {token: client.token, id: client.id, lastRequestTime: now};
                this.context.available = true;
                //添加状态
                await eventManager.emit(NetworkEvent.server.lifecycle.resolve, {
                    context: this.context,
                    type: request.type
                })
            } catch (error) {
                await eventManager.emit(NetworkEvent.server.lifecycle.reject, {
                    context: this.context,
                    type: request.type,
                    info: error
                })
            }

        }

        setContext(context: NetworkServerContext): void {
            this.context = context;
        }
    });