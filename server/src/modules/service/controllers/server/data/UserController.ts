import manager from "@/network/GlobalNetworkManager";
import type {ContextAware, NetworkServerContext} from "@/types/network";
import {defineController, RpcMethod} from "@/utils/network";
import mapPortServiceManager from "@/network/MapPortServiceManager";
import {getOrCreateRpcProxy} from "@/network/RpcDispatcher";
import clientCommandControllers from '../../client/command'
import clientDataControllers from '../../client/data'
import {checkEmptyById, checkException} from "@mellifera/common";
import {SYSTEM_ERROR} from '@mellifera/common/ResultCode'
import {ClientEntity} from "@/db/ClientEntity";
import StateSyncManager from "@/StateSyncManager";
import {runState} from "@mellifera/common/constant";
//15秒
const delay = 15_000;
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
            checkException(!client.enabled, SYSTEM_ERROR);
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
            this.context.variable = {
                token: client.token,
                id: client.id,
                channelId: request.channelId,
                lastRequestTime: new Date().getTime()
            };
            this.context.available = true;
            await getOrCreateRpcProxy(clientCommandControllers, command!).connection.passData({channelId: [request.channelId]});
            mapPortServiceManager.resolveDataConnect(
                client.id,
                this.context.getEndpoint().type, // 根据实际数据连接类型传入
                this.context
            );
            //开启定时任务ping
            this.context.variable.scheduledTaskId = setInterval(async () => {
                const now = new Date().getTime();
                //检测时间
                const lastRequestTime = this.context.variable!.lastRequestTime;
                if (lastRequestTime + delay * 2 <= Date.now()) {
                    await getOrCreateRpcProxy(clientDataControllers, this.context).command.ping();
                    //同步页面信息
                    const channelData = StateSyncManager.getState().server.connected.get(client.id)?.channels?.get(request.channelId);
                    if (channelData) {
                        channelData.lastRequestTime = now;
                    }
                    this.context.variable!.lastRequestTime = now;
                    return;
                }
                await manager.disconnectData(clientCommandControllers, command!, this.context)
            }, delay);
            //更新信息
            const connectData = StateSyncManager.getState().server.connected.get(client.id);
            if (connectData) {
                connectData.channels.set(request.channelId, {
                    id: request.channelId,
                    runningPort: this.context.getAddress().port,
                    state: runState.running.value,
                    lastRequestTime: Date.now(),
                })
            }
        }

        setContext(context: NetworkServerContext): void {
            this.context = context;
        }
    })