import {defineController, RpcMethod} from "@/utils/network";
import {checkEmptyById,} from "@mellifera/common";
import type {ContextAware, NetworkServerContext} from "@/types/network";
import mapPortServiceManager from "@/network/MapPortServiceManager";

export const DataController = defineController("data",
    class DataController implements ContextAware<NetworkServerContext> {
        context = null as unknown as NetworkServerContext;

        setContext(context: NetworkServerContext) {
            this.context = context;
        }

        @RpcMethod()
        async relay(request: {
            mappingId: number
            sessionId: number
            data: Buffer
        }) {
            // 获取客户端 ID
            checkEmptyById(this.context.variable?.id)
            // 根据 Session 找到原始 TCP / UDP 连接并写入数据
            await mapPortServiceManager.writeSession(
                request.sessionId,
                Buffer.isBuffer(request.data)
                    ? request.data
                    : Buffer.from(request.data)
            )
        }
    });