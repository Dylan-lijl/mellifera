import MappingService from "@/modules/service/MappingService";
import {
    ByIdDefinition,
    type ByIdRequest,
    type CreateMappingRequest,
    type UpdateMappingRequest
} from "@mellifera/common/entity";
import {MappingEntity} from "@/db/MappingEntity";
import {ILLEGAL_ACCESS} from "@mellifera/common/ResultCode";
import {checkContextAvailable, defineController, RpcMethod} from "@/utils/network";
import type {ContextAware, NetworkServerContext} from "@/types/network";
import {checkEmptyById, checkException} from "@mellifera/common";
import other from "@/network/Other";
import clientCommandControllers from "@/modules/service/controllers/client/command";
import mapPortServiceManager from "@/network/MapPortServiceManager";

export const MappingController = defineController("mapping", class MappingController implements ContextAware<NetworkServerContext> {
    context = null as unknown as NetworkServerContext;

    setContext(context: NetworkServerContext) {
        this.context = context;
    }

    @RpcMethod()
    async add(request: Omit<CreateMappingRequest, "enabled" | "clientId">) {
        checkContextAvailable(this.context);
        return await MappingService.create({...request, enabled: true, clientId: this.context.variable!.id});
    }

    @RpcMethod()
    async list(request: { id?: number | null | undefined }) {
        checkContextAvailable(this.context);
        return await MappingService.list({clientId: this.context.variable!.id, id: request.id});
    }

    @RpcMethod()
    async remove(request: { id: number }) {
        checkContextAvailable(this.context);
        const item = await MappingEntity.findByPk(request.id);
        checkEmptyById(item);
        checkException(item.clientId !== this.context.variable!.id,ILLEGAL_ACCESS)
        return await MappingService.delete({id: request.id})
    }

    @RpcMethod()
    async update(request: { id: number } & UpdateMappingRequest) {
        checkContextAvailable(this.context);
        const item = await MappingEntity.findByPk(request.id);
        checkEmptyById(item);
        checkException(item.clientId !== this.context.variable!.id,ILLEGAL_ACCESS)
        return await MappingService.update(request);
    }
    @RpcMethod()
    async start(request:ByIdRequest){
        const {id} = ByIdDefinition.parse(request);
        checkContextAvailable(this.context);
        const item = await MappingEntity.findByPk(id);
        checkEmptyById(item);
        checkException(item.clientId !== this.context.variable!.id,ILLEGAL_ACCESS)
        await other.startMappingServer(item, clientCommandControllers);
    }
    @RpcMethod()
    async stop(request:ByIdRequest){
        const {id} = ByIdDefinition.parse(request);
        checkContextAvailable(this.context);
        const item = await MappingEntity.findByPk(id);
        checkEmptyById(item);
        checkException(item.clientId !== this.context.variable!.id,ILLEGAL_ACCESS)
        await other.stopMappingServer(item, clientCommandControllers);
        return true;
    }
    @RpcMethod()
    async closeSession(request:ByIdRequest){
        const {id} = ByIdDefinition.parse(request);
        await mapPortServiceManager.closeSession(id);
    }
});
