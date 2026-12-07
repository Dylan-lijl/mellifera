import {defineController, RpcMethod} from "@/utils/network";
import type {
    ContextAware,
    NetworkServerContext,
} from "@/types/network";
import StateSyncManager from "@/StateSyncManager";
import {checkEmptyById, checkException} from "@mellifera/common";
import {runState} from '@mellifera/common/constant'
import {SYSTEM_ERROR} from '@mellifera/common/ResultCode'

export const CommandController = defineController("command",
    class CommandController implements ContextAware<NetworkServerContext> {

        context: NetworkServerContext = null as unknown as NetworkServerContext;

        setContext(context: NetworkServerContext) {
            this.context = context;
        }

        @RpcMethod({ack: false})
        async pong() {
            //根据mappingId获取运行时数据
            checkEmptyById(this.context.variable?.id);
            const connectionRunData = StateSyncManager.getState().server.connected.get(this.context.variable.id);
            checkEmptyById(connectionRunData)
            checkException(connectionRunData.state !== runState.running.value, SYSTEM_ERROR)
            const channelData = connectionRunData.channels?.get(this.context.variable?.channelId!)
            if(!channelData) {
                return
            }
            channelData.lastRequestTime = new Date().getTime();
        }
    });