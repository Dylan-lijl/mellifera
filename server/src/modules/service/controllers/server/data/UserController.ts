import manager from "@/network/GlobalNetworkManager";
import type {ContextAware, NetworkServerContext} from "@/types/network";
import {defineController, RpcMethod} from "@/utils/network";
import mapPortServiceManager from "@/network/MapPortServiceManager";
import {getOrCreateRpcProxy} from "@/network/RpcDispatcher";
import clientCommandControllers from '../../client/command'
import {checkEmptyById, checkException} from "@mellifera/common";
import {SYSTEM_ERROR} from '@mellifera/common/ResultCode'
import {ClientEntity} from "@/db/ClientEntity";

export const UserController = defineController("user",
    class UserController implements ContextAware<NetworkServerContext> {
        context: NetworkServerContext = null as unknown as NetworkServerContext;

        @RpcMethod({ack: false})
        async auth(request: { token: string, type: 1 | 2, channelId: number }) {
            const client = await ClientEntity.findOne({
                where: {
                    token: request.token
                }
            })
            checkEmptyById(client);
            checkException(!client.enabled,SYSTEM_ERROR);
            if (request.type !== 2) {
                throw new Error("命令连接请求错误");
            }
            console.log('数据认证 Context', {
                dispatcher: this.context.dispatcher,
                methods: [...this.context.dispatcher.methods.keys()]
            });
            let command = manager.commandMap.get(client.id);
            if (!command) {
                //说明命令连接不存在
                let count = 1;
                while (count <= 3) {
                    await new Promise<void>((resolve) => {
                        setTimeout(() => {
                            command = manager.commandMap.get(client.id);
                            resolve();
                        }, 10 * count)
                    })
                    count++;
                }
            }
            checkException(!command, SYSTEM_ERROR)
            if (!manager.dataMap.get(client.id)) {
                manager.dataMap.set(client.id, []);
            }
            const item = manager.dataMap.get(client.id);
            checkException(!item, SYSTEM_ERROR)
            item!.push(this.context);
            //更新上下文信息
            this.context.variable = {token: client.token, id: client.id, channelId: request.channelId};
            this.context.available = true;
            await getOrCreateRpcProxy(clientCommandControllers, command!).connection.passData({channelId: [request.channelId]});
            mapPortServiceManager.resolveDataConnect(
                client.id,
                this.context.getEndpoint().type, // 根据实际数据连接类型传入
                this.context
            );
        }

        setContext(context: NetworkServerContext): void {
            this.context = context;
        }
    })