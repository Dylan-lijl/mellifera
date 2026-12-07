import type {ContextAware, NetworkClientContext} from "@/types/network";
import controllers from '../data'
import serverControllers from '../../server/data'
import {defineController, RpcMethod} from "@/utils/network";
import {createRpcProxy} from "@/network/RpcDispatcher";
import other from "@/network/Other";
import StateSyncManager from "@/StateSyncManager";
import {ConnectionMappingEntity} from "@/db/ConnectionMappingEntity";
import type {ClientMappingRunData} from "@mellifera/common/stateSync";
import {
    packageProtocol,
    type RunStateType,
    transportProtocol,
    type TransportProtocolType
} from "@mellifera/common/constant";
import {removeTargetConnection} from "@/network/MapConnectionManager";
import {ByIdDefinition, type ByIdRequest} from "@mellifera/common/entity";

export const ConnectionController = defineController("connection",
    class ConnectionController implements ContextAware<NetworkClientContext> {
        context: NetworkClientContext = null as unknown as NetworkClientContext;

        setContext(context: NetworkClientContext) {
            this.context = context;
        }

        @RpcMethod()
        async createData(request: {
            items: [{ type: TransportProtocolType, channelId: number }],
            random: number
        }) {
            const result = {
                error: [] as number[],
                success: [] as number[],
            }
            for (const {type, channelId} of request.items) {
                if (type === transportProtocol.tcp.value) {
                    //stream
                    const channel = await this.context.bootstrap.connectData(controllers, channelId, packageProtocol.stream.value);
                    if (!channel) {
                        result.error.push(channelId)
                        continue
                    }
                    const rpc = createRpcProxy(serverControllers, channel.context);
                    rpc.user.auth({token: this.context.variable!.token, type: 2, channelId})
                } else if (type === transportProtocol.udp.value) {
                    //datagram
                    const channel = await this.context.bootstrap.connectData(controllers, channelId, packageProtocol.datagram.value);
                    if (!channel) {
                        result.error.push(channelId)
                        continue
                    }
                    const rpc = createRpcProxy(serverControllers, channel.context);
                    rpc.user.auth({token: this.context.variable!.token, type: 2, channelId})
                } else {
                }
            }
            return result;
        }

        @RpcMethod({ack: false})
        async disconnect() {
            if (this.context.variable?.id) {
                await other.disconnectConnection(this.context.variable.id);
            }
        }
        @RpcMethod({ack: false})
        async disconnectData(request:ByIdRequest){
            const {id:channelId} = ByIdDefinition.parse(request);
            if (!this.context.variable?.id) {
                return;
            }
            await other.disconnectData(this.context.variable.id,channelId)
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
                if (socketItem) {
                    socketItem.context.available = true;
                    socketItem.context.variable = {
                        id: variable.id,
                        token: variable.token,
                        channelId,
                        lastRequestTime: new Date().getTime(),
                    };
                    return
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