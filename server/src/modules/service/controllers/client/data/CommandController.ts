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
import dataControllers from '../../server/data'
//

export const CommandController = defineController("command",
    class CommandController implements ContextAware<NetworkClientContext> {

        context: NetworkClientContext = null as unknown as NetworkClientContext;

        setContext(context: NetworkClientContext) {
            this.context = context;
        }

        @RpcMethod({ack: false})
        async ping() {
            //根据mappingId获取运行时数据
            checkEmptyById(this.context.variable?.id);
            const connectionRunData = StateSyncManager.getState().connection.details.get(this.context.variable.id);
            checkEmptyById(connectionRunData)
            checkException(connectionRunData.state !== runState.running.value, SYSTEM_ERROR)
            //更新最后请求时间
            const item = connectionRunData.channels?.get(this.context.variable?.channelId!);
            if(item){
                item.lastRequestTime = Date.now()
            }
            //马上回应
            getOrCreateRpcProxy(dataControllers, this.context).command.pong();
        }
    });