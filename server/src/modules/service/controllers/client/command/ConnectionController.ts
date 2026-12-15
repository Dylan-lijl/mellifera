import type {ContextAware, NetworkClientContext} from "@/types/network";
import {defineController, RpcMethod} from "@/utils/network";
import other from "@/network/Other";
import StateSyncManager from "@/StateSyncManager";
import {ConnectionMappingEntity} from "@/db/ConnectionMappingEntity";
import type {ClientMappingRunData} from "@mellifera/common/stateSync";
import {
    connectionType,
    type PackageProtocolType, runState,
    type RunStateType,
} from "@mellifera/common/constant";
import {getTargetConnection, removeTargetConnection} from "@/network/MapConnectionManager";
import {ByIdDefinition, type ByIdRequest} from "@mellifera/common/entity";
import {controller} from "@/modules/service/controllers";
import eventManager, {NetworkEvent} from "@/utils/EventManager";
import {checkEmptyById, checkException} from "@mellifera/common";
import {SYSTEM_ERROR} from "@mellifera/common/ResultCode";

export const ConnectionController = defineController("connection",
    class ConnectionController implements ContextAware<NetworkClientContext> {
        context: NetworkClientContext = null as unknown as NetworkClientContext;

        setContext(context: NetworkClientContext) {
            this.context = context;
        }

        @RpcMethod()
        async createData(request: {
            items: [{ type: PackageProtocolType, channelId: number }],
            random: number
        }) {
            const result = {
                error: [] as number[],
                success: [] as number[],
            }
            const tasks: Promise<void>[] = []
            for (const {type, channelId} of request.items) {
                await eventManager.emit(NetworkEvent.client.channel.creating, {
                    channelId,
                    connectionId: this.context.variable?.id!,
                    type
                });
                const channel = await this.context.bootstrap.connectData(channelId, type);
                if (!channel) {
                    result.error.push(channelId)
                    continue
                }
                //认证是异步的 这里还需要解决数据报丢包重发
                tasks.push(controller.server.data(channel.context).user.auth({
                        token: this.context.variable!.token,
                        type: connectionType.data.value,
                        channelId
                    })
                )
            }
            await Promise.all(tasks);
            return result;
        }

        @RpcMethod({ack: false})
        async disconnect() {
            if (this.context.variable?.id) {
                await other.disconnectConnection(this.context.variable.id);
            }
        }

        @RpcMethod({ack: false})
        async disconnectData(request: ByIdRequest) {
            const {id: channelId} = ByIdDefinition.parse(request);
            if (!this.context.variable?.id) {
                return;
            }
            await other.disconnectData(this.context.variable.id, channelId, false)
        }

        @RpcMethod()
        async updateMappingRuntimeData(request: {
            id: number;
            runningPort: number,
            state: RunStateType,
            createTime: number,
            refreshTime: number | null
        }[]) {
            const clientId = this.context.variable?.id;

            if (clientId === undefined) {
                return;
            }

            const item = StateSyncManager.getState().connection.details.get(clientId);

            if (!item) {
                return;
            }

            if (request.length === 0) {
                item.connected = new Map();
                return;
            }

            // 以远端映射 ID 为索引，避免双重循环
            const portMap = new Map(request.map(line => [line.id, line]));
            const found = await ConnectionMappingEntity.findAll({
                attributes: ['id', 'remoteId'],
                where: {
                    remoteId: [...portMap.keys()],
                    connectionId: item.id,
                },
                raw: true,
            });
            const result = new Map<number, ClientMappingRunData>();
            for (const mapping of found) {
                const line = portMap.get(mapping.remoteId);
                if (line === undefined) {
                    continue;
                }
                result.set(mapping.id, {
                    id: mapping.id,
                    remoteId: mapping.remoteId,
                    state: line.state,
                    runningPort: line.runningPort,
                    connectionId: item.id,
                    createTime: line.createTime,
                    refreshTime: line.refreshTime,
                    contextId: -1
                });
            }
            item.connected = result;
        }

        @RpcMethod()
        async passData(request: { channelId: number[] }) {
            if (!request.channelId) {
                return
            }
            const variable = this.context.variable!;
            for (const channelId of request.channelId) {
                let socketItem = this.context.bootstrap.dataSockets.get(channelId);
                if (!socketItem) {
                    continue;
                }
                socketItem.context.available = true;
                socketItem.context.variable = {
                    id: variable.id,
                    token: variable.token,
                    channelId,
                    lastRequestTime: new Date().getTime(),
                    role: connectionType.data.value,
                };
                await eventManager.emit(NetworkEvent.client.channel.passed, {
                    channelId,
                    connectionId: variable.id, ...socketItem.context.getLocalAddress()
                });
            }
        }

        @RpcMethod({ack: false})
        async closeSession(request: {
            mappingId: number
            sessionId: number
        }) {
            await removeTargetConnection(request.mappingId, request.sessionId);
        }

        @RpcMethod()
        async preConnect(request: { channelId: number, mappingId: number, sessionId: number }) {
            //根据channelId找到对应管道
            const dataContext = this.context.bootstrap.dataSockets.get(request.channelId)?.context;
            if (!dataContext) {
                return;
            }
            checkEmptyById(dataContext.variable?.id);
            const connectionRunData = StateSyncManager.getState().connection.details.get(dataContext.variable.id);
            checkEmptyById(connectionRunData)
            checkException(connectionRunData.state !== runState.running.value, SYSTEM_ERROR)
            const mappingItem = [...connectionRunData.connected.values()]
                .find(item => item.remoteId === request.mappingId && item.state === runState.running.value);
            checkEmptyById(mappingItem)
            //建立连接存入缓存
            try {
                await getTargetConnection(mappingItem.id, request.sessionId, dataContext);
            } catch (error) {
                await controller.server.command(this.context)
                    .mapping.closeSession({id: request.sessionId});
            }
        }
    });