import {defineController, RpcMethod} from "@/utils/network";
import type {
    ContextAware,
    NetworkClientContext,
} from "@/types/network";
import StateSyncManager from "@/StateSyncManager";
import {checkEmptyById, checkException} from "@mellifera/common";
import {runState} from '@mellifera/common/constant'
import {SYSTEM_ERROR} from '@mellifera/common/ResultCode'
import {getOrCreateRpcProxy} from "@/network/RpcDispatcher";
import serverCommandControllers from '../../server/command'
import {getTargetConnection, sendToTarget} from '@/network/MapConnectionManager'
//

export const DataController = defineController("data",
    class DataController implements ContextAware<NetworkClientContext> {

        context: NetworkClientContext = null as unknown as NetworkClientContext;

        setContext(context: NetworkClientContext) {
            this.context = context;
        }

        @RpcMethod({ack: true})
        async relay(request: { mappingId: number, sessionId: number, data: Buffer }) {
            //根据mappingId获取运行时数据
            checkEmptyById(this.context.variable?.id);
            const connectionRunData = StateSyncManager.getState().connection.details.get(this.context.variable.id);
            checkEmptyById(connectionRunData)
            checkException(connectionRunData.state !== runState.running.value, SYSTEM_ERROR)
            const mappingItem = [...connectionRunData.connected.values()]
                .find(item => item.remoteId === request.mappingId && item.state === runState.running.value);
            checkEmptyById(mappingItem)
            //查找对应配置 先不解决异常等等问题
            try {
                const item = await getTargetConnection(mappingItem.id, request.sessionId, this.context);
                //写数据
                await sendToTarget(item, request.data);
            } catch (error) {
                //获取对应的命令连接,断开session
                if (this.context.bootstrap.cmdStream?.context) {
                    await getOrCreateRpcProxy(serverCommandControllers, this.context.bootstrap.cmdStream.context)
                        .mapping.closeSession({id: request.sessionId});
                }
            }
        }
    });