import {defineController, RpcMethod} from "@/utils/network";
import type {
    ContextAware,
    NetworkClientContext,
} from "@/types/network";
import StateSyncManager from "@/StateSyncManager";
import {runState} from '@mellifera/common/constant'
import {controller} from "@/modules/service/controllers";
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
            if (!this.context.variable?.id) {
                return
            }
            const connectionRunData = StateSyncManager.getState().connection.details.get(this.context.variable.id);
            if (!connectionRunData || connectionRunData.state !== runState.running.value) {
                return
            }
            //更新最后请求时间
            const item = connectionRunData.channels?.get(this.context.variable?.channelId!);
            if (item) {
                item.lastRequestTime = Date.now()
            }
            //马上回应
            controller.server.data(this.context).command.pong();
        }
    });