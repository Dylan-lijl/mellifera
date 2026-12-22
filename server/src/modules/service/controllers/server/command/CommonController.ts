import {defineController, RpcMethod} from "@/utils/network";
import type {ContextAware, NetworkServerContext} from "@/types/network";
import manager from "@/network/GlobalNetworkManager";
import {checkException} from "@mellifera/common";
import mapPortServiceManager from "@/network/MapPortServiceManager";
import {SYSTEM_ERROR} from "@mellifera/common/ResultCode";
import {type PackageProtocolType, runState} from "@mellifera/common/constant";
import other from "@/network/Other";

export const CommonController = defineController("common",
    class CommonController implements ContextAware<NetworkServerContext> {
        context = null as unknown as NetworkServerContext;

        setContext(context: NetworkServerContext) {
            this.context = context;
        }

        @RpcMethod({ack:false})
        async disconnect(_request: {}) {
            for (const command of manager.commandMap.values()) {
                if (command.variable?.token !== this.context.variable?.token) {
                    continue;
                }
                await manager.disconnectCommand(command);
            }
        }

        @RpcMethod({ack:false})
        async disconnectionData(request: { channelId: number }) {
            if (!request.channelId) {
                return
            }
            await manager.disconnectData(this.context, request.channelId, false);
        }

        @RpcMethod()
        async notifyCreateData(request: { type: PackageProtocolType }) {
            checkException(!this.context, SYSTEM_ERROR);
            await mapPortServiceManager.createDataConnectInternal(this.context, request.type, true);
        }

        @RpcMethod()
        async notifyUpdateRuntimeMetadata() {
            checkException(!this.context, SYSTEM_ERROR);
            const id = this.context.variable?.id!;
            await other.updateMappingRuntimeData(id, mapPortServiceManager.findByClientId(id)
                    .map(({id, port}) => ({id, port, state: runState.running.value}))
                , this.context)
        }
    });