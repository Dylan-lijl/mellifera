import StateSyncManager from "@/StateSyncManager";
import {runState, type RunStateType} from "@mellifera/common/constant";
import {ResultApiException} from "@mellifera/common/CustomException";
import {type Constructor, TcpAndUdpBootstrap} from "@/network/client/TcpAndUdpBootstrap";
import type {NetworkServerContext} from "@/types/network";
import type {ServerMappingRunData} from "@mellifera/common/stateSync";
import {getOrCreateRpcProxy} from "@/network/RpcDispatcher";

export class Other {
    connected = new Map<number, { bootstrap: TcpAndUdpBootstrap, token: string, id: number }>()

    async disconnectConnection(id: number): Promise<void> {
        const runData = StateSyncManager.getState().connection.details.get(id);
        if (!runData) {
            return;
        }
        runData.state = runState.stopping.value;
        runData.error.message = null;
        const context = this.connected.get(id);
        this.connected.delete(id);

        try {
            await context?.bootstrap.close()
        } catch (e: any) {
            runData.error.message =
                e instanceof ResultApiException
                    ? e.code.message
                    : e.message ?? String(e);
        } finally {
            runData.state = runState.idle.value;
        }
    }

    async updateMappingRuntimeData(
        clientId: number,
        items: { id: number; port?: number, state: RunStateType }[],
        clientCommandControllers: Constructor[],
        context?: NetworkServerContext,
    ) {
        const runtimeData = StateSyncManager.getState()
            .server.connected
            .get(clientId);
        if (!runtimeData) {
            return;
        }
        const map = new Map<number, ServerMappingRunData>();
        const mappingRuntimeData: {
            id: number;
            runningPort: number;
            state: RunStateType;
        }[] = [];
        for (const item of items) {
            const runningPort = item.port ?? -1;

            map.set(item.id, {
                id: item.id,
                clientId,
                runningPort,
                state: item.state,
            });

            mappingRuntimeData.push({
                id: item.id,
                runningPort,
                state: item.state,
            });
        }
        runtimeData.connected = map;
        if (context) {
            await (getOrCreateRpcProxy(clientCommandControllers, context) as any)
                .connection
                .updateMappingRuntimeData(mappingRuntimeData);
        }
    }
}

export const other = new Other();
export default other;