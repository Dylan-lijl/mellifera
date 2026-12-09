import StateSyncManager from "@/StateSyncManager";
import {runState, type RunStateType} from "@mellifera/common/constant";
import {ResultApiException} from "@mellifera/common/CustomException";
import {TcpAndUdpBootstrap} from "@/network/client/TcpAndUdpBootstrap";
import type {NetworkServerContext} from "@/types/network";
import type {ServerMappingRunData} from "@mellifera/common/stateSync";
import mapPortServiceManager from "@/network/MapPortServiceManager";
import type {MappingEntity} from "@/db/MappingEntity";
import GlobalNetworkManager from "@/network/GlobalNetworkManager";
import {checkEmptyById, checkException} from "@mellifera/common";
import {IS_DISABLED} from "@mellifera/common/ResultCode";
import {controller} from "@/modules/service/controllers";

export class Other {
    connected = new Map<number, { bootstrap: TcpAndUdpBootstrap, token: string, id: number }>()

    async disconnectConnection(id: number): Promise<void> {
        const runData = StateSyncManager.getState().connection.details.get(id);
        if (!runData) {
            return;
        }
        runData.state = runState.stopping.value;
        runData.error.message = null;
        runData.channels.clear();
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
            runData.connected.clear();
            runData.state = runState.idle.value;
        }
    }

    async disconnectData(connectId: number, channelId: number): Promise<void> {
        const runData = StateSyncManager.getState().connection.details.get(connectId);
        if (runData) {
            runData.channels.delete(channelId);
        }
        const context = this.connected.get(connectId);
        if (context) {
            await context.bootstrap.closeData(channelId);
        }
    }

    async disconnectDataFromSelf(connectId: number, channelId: number): Promise<void> {
        const context = this.connected.get(connectId);
        if (!context?.bootstrap?.cmdStream?.context) {
            return
        }
        //发送断联
        await this.disconnectData(connectId, channelId);
    }

    async updateMappingRuntimeData(
        clientId: number,
        items: { id: number; port?: number, state: RunStateType }[],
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
                startTime: Date.now(),
            });

            mappingRuntimeData.push({
                id: item.id,
                runningPort,
                state: item.state,
            });
        }
        runtimeData.connected = map;
        if (context) {
            await controller.client.command(context).connection
                .updateMappingRuntimeData(mappingRuntimeData);
        }
    }

    async startMappingServer(entity: MappingEntity | null) {
        checkEmptyById(entity);
        checkException(!entity.enabled, IS_DISABLED)
        const connected = StateSyncManager.getState().server.connected.get(entity.clientId)?.connected;
        //如果不是空闲状态,说明已经被其他线程处理完或正在处理
        if (connected?.get(entity.id)?.state ?? runState.idle.value !== runState.idle.value) {
            return
        }
        //暂时不维护其他状态
        await mapPortServiceManager.addListener({
            type: entity.protocol,
            id: entity.id,
            clientId: entity.clientId,
            skipPorts: entity.disabledPorts,
            port: entity.listenPort
        })
        await other.updateMappingRuntimeData(entity.clientId, mapPortServiceManager.findByClientId(entity.clientId)
                .map(({id, port}) => ({id, port, state: runState.running.value}))
            , GlobalNetworkManager.commandMap.get(entity.clientId))
    }

    async stopMappingServer(entity: MappingEntity | null) {
        checkEmptyById(entity);
        const connected = StateSyncManager.getState().server.connected.get(entity.clientId)?.connected;
        //如果不是运行状态,说明已经被其他线程处理完或正在处理
        if ((connected?.get(entity.id)?.state ?? runState.idle.value) !== runState.running.value) {
            return
        }
        //暂时不维护其他状态
        await mapPortServiceManager.removeById(entity.id)
        await other.updateMappingRuntimeData(entity.clientId, mapPortServiceManager.findByClientId(entity.clientId)
                .map(({id, port}) => ({id, port, state: runState.running.value}))
            , GlobalNetworkManager.commandMap.get(entity.clientId))
    }
}

export const other = new Other();
export default other;