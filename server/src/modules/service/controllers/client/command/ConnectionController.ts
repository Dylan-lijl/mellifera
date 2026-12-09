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
import {removeTargetConnection} from "@/network/MapConnectionManager";
import {ByIdDefinition, type ByIdRequest} from "@mellifera/common/entity";
import {controller} from "@/modules/service/controllers";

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
            const tasks:Promise<void>[] = []
            for (const {type, channelId} of request.items) {
                const channel = await this.context.bootstrap.connectData(channelId, type);
                if (!channel) {
                    result.error.push(channelId)
                    continue
                }
                tasks.push(controller.server.data(channel.context).user.auth({
                    token: this.context.variable!.token,
                    type: connectionType.data.value,
                    channelId
                }))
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
            await other.disconnectData(this.context.variable.id, channelId)
        }

        @RpcMethod()
        async updateMappingRuntimeData(request: { id: number; runningPort: number, state: RunStateType }[]) {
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
                    startTime: new Date().getTime(),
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
            request.channelId.forEach((channelId) => {
                let socketItem = this.context.bootstrap.dataSockets.get(channelId);
                if (!socketItem) {
                    return;
                }
                socketItem.context.available = true;
                socketItem.context.variable = {
                    id: variable.id,
                    token: variable.token,
                    channelId,
                    lastRequestTime: new Date().getTime(),
                };

                const channels = StateSyncManager.getState().connection.details.get(variable.id)?.channels;
                if (channels) {
                    channels.set(channelId, {
                        id: channelId,
                        runningPort: socketItem.context.getLocalAddress().port,
                        type: socketItem.context.type,
                        state: runState.running.value,
                        lastRequestTime: Date.now(),
                    });
                }
            })
        }

        @RpcMethod({ack: false})
        async closeSession(request: {
            mappingId: number
            sessionId: number
        }) {
            await removeTargetConnection(request.mappingId, request.sessionId);
        }
    });