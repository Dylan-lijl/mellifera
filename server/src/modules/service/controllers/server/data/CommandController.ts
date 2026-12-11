import {defineController, RpcMethod} from "@/utils/network";
import type {
    ContextAware,
    NetworkServerContext,
} from "@/types/network";
import StateSyncManager from "@/StateSyncManager";
import { runState} from '@mellifera/common/constant'

export const CommandController = defineController("command",
    class CommandController implements ContextAware<NetworkServerContext> {

        context: NetworkServerContext = null as unknown as NetworkServerContext;

        setContext(context: NetworkServerContext) {
            this.context = context;
        }

        /**
         * 这里不应该限制成只有认证过
         */
        @RpcMethod({ack: false})
        async pong() {
            //根据mappingId获取运行时数据
            if(!this.context.variable?.id){
                return
            }
            const connectionRunData = StateSyncManager.getState().server.authorized.get(this.context.variable.id);
            if(!connectionRunData||connectionRunData.state !== runState.running.value){
                return;
            }
            const channelData = connectionRunData.channels?.get(this.context.variable?.channelId!)
            if(!channelData) {
                return
            }
            channelData.lastRequestTime = new Date().getTime();
        }
    });