import type {ContextAware, NetworkClientContext} from "@/types/network";
import controllers from '../data'
import serverControllers from '../../server/data'
import {defineController, RpcMethod} from "@/utils/network";
import {createRpcProxy} from "@/network/RpcDispatcher";
import other from "@/network/Other";
import StateSyncManager from "@/StateSyncManager";
import {ConnectionMappingEntity} from "@/db/ConnectionMappingEntity";
import type {ClientMappingRunData} from "@mellifera/common/stateSync";
import type {RunStateType} from "@mellifera/common/constant";

export const ConnectionController = defineController("connection",
    class ConnectionController implements ContextAware<NetworkClientContext> {
        context: NetworkClientContext = null as unknown as NetworkClientContext;

        setContext(context: NetworkClientContext) {
            this.context = context;
        }

        /*async createCommand(request: { id: number }) {
            if (!request.id) {
                return;
            }
            const connection = await ConnectionEntity.findOne({
                where: {
                    id: request.id,
                }
            })
            if (!connection) {
                throw new Error("No connection found.");
            }
            const success = this.context.connect({host: connection.host, port: connection.port})
            if (!success) {
                throw new Error("No connect error.");
            }
            try {
                this.context.rpc.user.auth({token: connection.token})
                this.context.authed = true;
                this.context.payload.token = connection.token;
                this.context.payload.host = connection.host;
                this.context.payload.port = connection.port;
            } catch (err) {
                this.context.clearCommand();
                throw new Error("认证失败!")
            }
        }*/
        @RpcMethod()
        async createData(request: {
            items: [{ type: 1 | 2, channelId: number, host: string, port: number }],
            random: number
        }) {
            const result = {
                error: [] as number[],
                success: [] as number[],
            }
            for (const {host, type, port, channelId} of request.items) {
                if (type === 1) {
                    //stream
                    const channel = await this.context.bootstrap.connectData(controllers, channelId, "stream", host, port);
                    if (!channel) {
                        result.error.push(channelId)
                        continue
                    }
                    const rpc = createRpcProxy(serverControllers, this.context);
                    rpc.user.auth({token: 'x', type: 2})
                } else if (type === 2) {
                    //datagram
                    const channel = this.context.bootstrap.connectData(controllers, channelId, "datagram", host, port);
                    if (!channel) {
                        result.error.push(channelId)
                        continue
                    }
                    const rpc = createRpcProxy(serverControllers, this.context);
                    rpc.user.auth({token: 'x', type: 2})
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
                });
            }
            item.connected = result;
        }

        @RpcMethod()
        async passData(request: { channelId: number[] }) {
            if (!request.channelId) {
                return
            }
            request.channelId.forEach((channelId) => {
                let socketItem = this.context.bootstrap.dataSockets.get(channelId);
                if (socketItem) {
                    socketItem.context.available = true;
                    return
                }
            })
        }
    });