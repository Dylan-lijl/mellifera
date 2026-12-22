import {
    type EnabledRequest,
    type InfoConnectionResponse,
    type ListConnectionResponse,
    type CreateConnectionRequest,
    CreateConnectionDefinition,
    type UpdateConnectionRequest, UpdateConnectionDefinition, EnabledDefinition,
    SearchAndPageDefinition, type SearchAndPageRequest, type DeleteByIdRequest, ByIdDefinition,
    type CreateConnectionMappingRequest,
    type UpdateConnectionMappingRequest, DeleteByIdDefinition, type ConnectionMappingModel,
    CreateConnectionMappingDefinition,
    UpdateConnectionMappingDefinition, type ListConnectionMappingResponse, type ListConnectionMappingRequest,
    ListConnectionMappingRequestDefinition, type ByIdRequest, type ChannelCreateRequest, ChannelCreateDefinition,
    type ChannelCloseRequest,
    ChannelCloseDefinition
} from "@mellifera/common/entity"
import {ConnectionEntity, type ConnectionField} from '@/db/ConnectionEntity'
import {ResultApiException} from "@mellifera/common/CustomException";
import {
    ADD_DATA_EXCEPTION,
    ID_NOT_EXIST_EXCEPTION,
    SYSTEM_ERROR,
    UPDATE_DATA_EXCEPTION
} from "@mellifera/common/ResultCode";
import {Op, type WhereOptions,} from "sequelize";
import type {PageData} from "@mellifera/common/Result";
import StateSyncManager from "@/StateSyncManager";
import {connectionType, runState} from "@mellifera/common/constant";
import {mapGetOrCreate} from "@mellifera/common/util";
import {SELECTION_DISABELD} from "@mellifera/common/ResultCode";
import {NOT_CONNECTED} from "@mellifera/common/ResultCode";
import type {MappingEntity} from "@/db/MappingEntity";
import {ConnectionMappingEntity} from "@/db/ConnectionMappingEntity";
import {TcpAndUdpBootstrap} from "@/network/client/TcpAndUdpBootstrap";
import other from "@/network/Other";
import {checkEmptyById, checkException} from "@mellifera/common";
import {controller} from "@/modules/service/controllers";
import eventManager, {NetworkEvent} from "@/utils/EventManager";
import {logger} from "@/utils";

export class ConnectionService {

    /**
     * 查询全部连接配置。
     */
    searchAndPage = async (
        request: SearchAndPageRequest,
    ) => {
        const {keyword, pageSize, pageNum, id} =
            SearchAndPageDefinition.parse(request)
        const where: WhereOptions<ConnectionEntity> = {
            ...(id != null ? {id} : {}),
            ...(keyword
                ? {
                    [Op.or]: [
                        {name: {[Op.like]: `%${keyword}%`}},
                        {host: {[Op.like]: `%${keyword}%`}},
                        {description: {[Op.like]: `%${keyword}%`}},
                    ],
                }
                : {}),
        }
        const order: [[ConnectionField, 'ASC' | 'DESC']] = [
            ['updatedAt', 'DESC'],
        ]

        const {rows, count} = await ConnectionEntity.findAndCountAll({
            where,
            order,
            limit: pageSize,
            offset: (pageNum - 1) * pageSize,
        })

        return {
            list: rows.map(
                row => row.get({plain: true}) as ListConnectionResponse,
            ),
            total: count,
            pageSize,
            pageNum,
            totalPage: Math.ceil(count / pageSize),
        } as PageData<ListConnectionResponse>
    }

    /**
     * 查询单个连接配置。
     */
    getById = async (request: ByIdRequest) => {
        const entity = await ConnectionEntity.findByPk(request.id)
        if (!entity) {
            throw new ResultApiException(ID_NOT_EXIST_EXCEPTION)
        }
        return entity as InfoConnectionResponse;
    }

    /**
     * 新建连接配置。
     *
     * 新建配置不会自动连接服务端。
     */
    create = async (input: CreateConnectionRequest) => {
        const data = CreateConnectionDefinition.parse(input)
        const entity = await ConnectionEntity.create({
            ...data,
        })
        return entity.id as number;
    }

    /**
     * 更新连接配置。
     *
     * 修改配置不会自动重连。
     * 如果连接当前正在运行，要求先断开再修改。
     */
    update = async (input: UpdateConnectionRequest) => {
        const data = UpdateConnectionDefinition.parse(input);
        const {id, ...values} = data;
        const [affectedCount] = await ConnectionEntity.update(values, {
            where: {id},
        });
        if (affectedCount === 0) {
            throw new ResultApiException(UPDATE_DATA_EXCEPTION)
        }
    }

    /**
     * 删除连接配置。
     *
     * 如果连接仍处于活动状态，先尝试断开。
     * 断开失败时不删除配置，避免留下难以管理的活动连接。
     */
    delete = async (request: DeleteByIdRequest) => {
        const entity = await ConnectionEntity.findByPk(request.id)
        if (!entity) {
            throw new ResultApiException(ID_NOT_EXIST_EXCEPTION)
        }
        await entity.destroy()
    }

    /**
     * 启用或禁用连接配置。
     *
     * 禁用时，如果连接正在运行，则先断开。
     */
    enable = async (request: EnabledRequest) => {
        const {id, enabled} = EnabledDefinition.parse(request);
        const entity = await ConnectionEntity.findByPk(id);

        if (!entity) {
            throw new Error(`连接配置不存在，id=${id}`);
        }

        if (entity.enabled === enabled) {
            return;
        }

        await entity.update({enabled});

        if (enabled) {
            // 这里只启用配置，不自动连接
            // 如果需要自动连接，可在这里调用 this.connect(id)
        }
    }
    connect = async (request: ByIdRequest) => {
        const {id} = ByIdDefinition.parse(request)
        const connection = await ConnectionEntity.findByPk(id)
        if (!connection) {
            throw new ResultApiException(ID_NOT_EXIST_EXCEPTION)
        }
        if (!connection.enabled) {
            throw new ResultApiException(SELECTION_DISABELD)
        }
        const context = other.connected.get(id);
        // 已经建立 RPC 客户端，直接复用
        if (context?.bootstrap?.state?.cmdState) {
            return
        }
        // 正在创建 RPC 客户端，等待同一个任务
        if (context?.bootstrap?.cmdStream?.socket?.connecting) {
            const task = new Promise<void>(resolve => {
                resolve()
            });
            context.bootstrap.cmdStream.waitQueue.push(task);
            await task;
            return
        }
        let bootstrap = new TcpAndUdpBootstrap({
            host: connection.host,
            port: connection.port,
            retry: connection.retry,
            retryInterval: connection.retryInterval,
        });
        const c = async (retry = true) => {
            await eventManager.emit(retry ? NetworkEvent.client.connect.retry : NetworkEvent.client.connect.running, {id});
            try {
                mapGetOrCreate(other.connected, id, () => ({bootstrap: bootstrap, token: connection.token, id}))
                await bootstrap.connectCmd()
                if (!bootstrap?.cmdStream?.context) {
                    throw new ResultApiException(SYSTEM_ERROR)
                }
                if (!bootstrap?.cmdStream?.context) {
                    throw new ResultApiException(SYSTEM_ERROR)
                }
                bootstrap.retryCallback = c;
                const serverRpc = controller.server.command(bootstrap.cmdStream.context);
                //发送验证信息
                try {
                    await serverRpc?.user?.auth({token: connection.token, type: 1, channelId: -1});
                    bootstrap.retryCallback = c;
                } catch (e) {
                    bootstrap.retryCallback = undefined;
                    throw e;
                }
                //绑定
                bootstrap.cmdStream.context.variable = {
                    token: connection.token,
                    id,
                    lastRequestTime: Date.now(),
                    role: connectionType.data.value
                }
                bootstrap.cmdStream.context.available = true;
                await eventManager.emit(NetworkEvent.client.connect.success, bootstrap.cmdStream.context);
            } catch (error: any) {
                await bootstrap?.close()
                await eventManager.emit(NetworkEvent.client.connect.error, error);
                throw error
            }
        }
        await c(false);
    }

    disconnect = async (request: ByIdRequest) => {
        const {id} = ByIdDefinition.parse(request);
        const context = other.connected.get(id);
        try {
            // 先通知服务器
            if (context?.bootstrap?.cmdStream?.context) {
                await controller.server.command(
                    context.bootstrap.cmdStream.context
                )?.common?.disconnect({});
            }
        } catch (e) {
            logger.warn(e);
        } finally {
            // 本地统一清理
            await other.disconnectConnection(id);
        }
    }

    channel = {
        /**
         * 创建连接
         * @param request 连接id
         */
        async create(request: ChannelCreateRequest) {
            const {id, type} = ChannelCreateDefinition.parse(request)
            const connectionData = StateSyncManager.getState().connection.details.get(id);
            const context = other.connected.get(id);
            //未连接 todo
            checkException(!connectionData || connectionData?.state !== runState.running.value || !context?.bootstrap.cmdStream?.context, SYSTEM_ERROR)
            await controller.server.command(context?.bootstrap.cmdStream?.context!).common.notifyCreateData({type})
        },
        /**
         * 关闭连接
         * @param request channelId
         */
        async close(request: ChannelCloseRequest) {
            const {id, detailId} = ChannelCloseDefinition.parse(request)
            const context = other.connected.get(id);
            if (!context?.bootstrap?.cmdStream?.context) {
                return
            }
            //发送断联
            await other.disconnectData(id, detailId);
        }
    }

    /**
     * 操作映射
     */
    mapping = {
        load: async (request: ListConnectionMappingRequest) => {
            const {id, connectionId, noUpdate} = ListConnectionMappingRequestDefinition.parse(request);
            // 1. 先查询本地数据
            const where: Partial<ConnectionMappingEntity> = {connectionId};
            if (id) {
                where.id = id;
            }
            const loadLocal = async () => (await ConnectionMappingEntity.findAll({
                where,
                order: [['updatedAt', 'DESC']],
            })).map(item => item.toJSON<ConnectionMappingEntity>());
            if (!noUpdate) {
                const localEntities = await loadLocal();
                // 2. 检查连接状态
                const context = other.connected.get(connectionId);
                if (!context || !context.bootstrap.state.cmdState || !context.bootstrap.cmdStream) {
                    // 未连接时，直接返回本地数据
                    return localEntities as ListConnectionMappingResponse[];
                }
                const connectionEntity = await ConnectionEntity.findByPk(connectionId);
                if (!connectionEntity) {
                    throw new ResultApiException(NOT_CONNECTED);
                }
                // 3. 获取服务端最新映射
                const remoteEntities = await controller.server.command(context.bootstrap.cmdStream.context).mapping.list({});
                // 4. 建立索引，方便比较
                const localMap = new Map(
                    localEntities.map(entity => [entity.remoteId, entity]),
                );
                const remoteMap = new Map(
                    remoteEntities.map(entity => [entity.id, entity]),
                );
                // 5. 对比增删改
                // 5.1 服务端有、本地没有：新增本地关联
                for (const remote of remoteEntities) {
                    if (localMap.has(remote.id)) {
                        continue;
                    }
                    await this.mapping.doAdd({
                        connectionId,
                        remoteId: remote.id,
                        config: remote,
                        enabled: !!connectionEntity.autoUpdate,
                        autoUpdate: !!connectionEntity.autoUpdate,
                    });
                }
                // 5.2 本地有、服务端没有：断开连接并删除本地关联
                for (const local of localEntities) {
                    if (remoteMap.has(local.remoteId)) {
                        continue;
                    }
                    await this.mapping.stop({id: local.id});
                    //将字段更新成已删除状态
                    await ConnectionMappingEntity.update(
                        {remoteRemove: true},
                        {
                            where: {id: local.id},
                        },
                    );
                }
                // 5.3 两端都有、配置不同：根据 autoUpdate 决定是否应用
                for (const remote of remoteEntities) {
                    const local = localMap.get(remote.id);
                    if (!local) {
                        continue;
                    }
                    const applied = local.appliedConfig!;
                    // 判断是否影响实际映射连接
                    const configChanged =
                        applied.protocol !== remote.protocol ||
                        applied.targetHost !== remote.targetHost ||
                        applied.targetPort !== remote.targetPort ||
                        applied.other !== remote.other;
                    // 无论是否影响连接，都需要同步远程配置快照
                    const values: Partial<ConnectionMappingModel> = {
                        remoteConfig: remote,
                    };
                    if (local.autoUpdate) {
                        // 自动更新：接受服务端最新配置
                        values.appliedConfig = remote;
                    } else if (configChanged) {
                        // 手动更新：配置发生变化时禁用映射，等待用户确认
                        values.enabled = false;
                    }
                    if (configChanged) {
                        // 配置影响实际连接，先断开旧连接
                        await this.mapping.stop({id: local.id});
                    }
                    await ConnectionMappingEntity.update(values, {
                        where: {id: local.id},
                    });
                }
            }
            // 6. 返回同步后的本地数据
            const r = await loadLocal();
            return r as ListConnectionMappingResponse[];
        },
        add: async (request: CreateConnectionMappingRequest) => {
            const {config, connectionId, enabled, autoUpdate} = CreateConnectionMappingDefinition.parse(request);
            const context = other.connected.get(connectionId);
            if (!context || !context.bootstrap?.state.cmdState || !context.bootstrap.cmdStream?.context) {
                throw new ResultApiException(ADD_DATA_EXCEPTION)
            }
            const rpc = controller.server.command(context.bootstrap.cmdStream.context);
            const id = await rpc.mapping.add({...config});
            if (!id) {
                throw new ResultApiException(ADD_DATA_EXCEPTION)
            }
            const info = await rpc.mapping.list({id});
            if (!info || !info.length) {
                throw new ResultApiException(ADD_DATA_EXCEPTION);
            }
            return await this.mapping.doAdd({config: info[0], connectionId, enabled, autoUpdate, remoteId: id});
        },
        doAdd: async (data: {
            config: MappingEntity,
            connectionId: number,
            enabled: boolean,
            autoUpdate: boolean,
            remoteId: number
        }) => {
            const {config, ...otherData} = data;
            const item = await ConnectionMappingEntity.create({
                ...otherData,
                appliedConfig: config,
                remoteConfig: config
            });
            return item.id as number;
        },
        update: async (request: UpdateConnectionMappingRequest) => {
            const {id, config, enabled, autoUpdate} =
                UpdateConnectionMappingDefinition.parse(request);
            const entity = await ConnectionMappingEntity.findByPk(id);
            if (!entity) {
                throw new ResultApiException(ID_NOT_EXIST_EXCEPTION);
            }
            // 服务端操作成功后，再修改本地数据
            const values: Partial<ConnectionMappingModel> = {};
            // 先修改服务端映射
            if (config) {
                const context = other.connected.get(entity.connectionId);
                if (!context || !context.bootstrap?.state.cmdState || !context.bootstrap.cmdStream?.context) {
                    throw new ResultApiException(UPDATE_DATA_EXCEPTION)
                }
                const rpc = controller.server.command(context.bootstrap.cmdStream.context);
                await rpc.mapping.update({
                    ...config,
                });
                const info = await rpc.mapping.list({
                    id: entity.remoteId,
                });
                if (!info?.length) {
                    throw new ResultApiException(UPDATE_DATA_EXCEPTION);
                }
                values.appliedConfig = info[0];
                values.remoteConfig = info[0];
            }
            if (enabled !== undefined) {
                values.enabled = enabled;
            }

            if (autoUpdate !== undefined) {
                values.autoUpdate = autoUpdate;
            }

            await entity.update(values);
            if (enabled === false || config) {
                await this.mapping.stop({id: entity.id});
            }
            return entity.id as number;
        },
        stop: async (request: ByIdRequest) => {
            const {id} = ByIdDefinition.parse(request);
            const entity = await ConnectionMappingEntity.findByPk(id);
            checkEmptyById(entity);
            const item = StateSyncManager.getState().connection.details.get(entity.connectionId);
            //已经停止了
            if ((item?.connected?.get(id)?.state ?? runState.idle.value) === runState.idle.value) {
                return
            }
            const c = other.connected.get(entity.connectionId);
            checkEmptyById(!c?.bootstrap.cmdStream?.context?.available, SYSTEM_ERROR)
            await controller.server.command(c!.bootstrap!.cmdStream!.context).mapping.stop({id: entity.remoteId});
        },
        start: async (request: ByIdRequest) => {
            const {id} = ByIdDefinition.parse(request);
            const entity = await ConnectionMappingEntity.findByPk(id);
            checkEmptyById(entity);
            const item = StateSyncManager.getState().connection.details.get(entity.connectionId);
            if ((item?.connected?.get(id)?.state ?? runState.idle.value) === runState.running.value) {
                return
            }
            const c = other.connected.get(entity.connectionId);
            checkEmptyById(!c?.bootstrap.cmdStream?.context?.available, SYSTEM_ERROR)
            await controller.server.command(c!.bootstrap!.cmdStream!.context).mapping.start({id: entity.remoteId});
        },
        remove: async (request: DeleteByIdRequest) => {
            const {id} = DeleteByIdDefinition.parse(request);
            const entity = await ConnectionMappingEntity.findByPk(id);
            if (!entity) {
                throw new ResultApiException(ID_NOT_EXIST_EXCEPTION);
            }
            const context = other.connected.get(entity.connectionId);
            if (!context || !context.bootstrap?.state.cmdState || !context.bootstrap.cmdStream?.context) {
                throw new ResultApiException(UPDATE_DATA_EXCEPTION)
            }
            const rpc = controller.server.command(context.bootstrap.cmdStream.context);
            // 先删除服务端映射
            await rpc.mapping.remove({
                id: entity.remoteId,
            });
            await entity.destroy();
            // 服务端删除成功后，再删除本地关联记录
            await this.mapping.stop({id: entity.id});
            return true;
        },
    }
}

export default new ConnectionService();