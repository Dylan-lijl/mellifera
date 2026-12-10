import StateSyncManager from "@/StateSyncManager";
import eventManager, {NetworkEvent} from "@/utils/EventManager";
import {connectionType, packageProtocol, runState, unauthorized} from "@mellifera/common/constant";
import {logger} from "@/utils";
import type {ClientConnectionRunData} from "@mellifera/common/stateSync";

function getMessage(error: any) {
    return typeof error === "string" ? error : error ?? '未知错误';
}

/**
 * 启动成功更新对应数据
 * @param data
 */
function serverStartSuccess(data: typeof NetworkEvent.server.start.success.__payload) {
    if (!data) {
        return;
    }
    const server = StateSyncManager.getState().server;
    server.state = runState.running.value;
    server.addresses = [{
        ...data.stream,
        type: packageProtocol.stream.value
    }, {...data.datagram, type: packageProtocol.datagram.value}];
    server.authorized.clear();
    server.unauthorized.clear();
    server.error = null;
}

/**
 * 启动错误
 * @param data
 */
function serverStartError(data: typeof NetworkEvent.server.start.error.__payload) {
    if (!data) {
        return;
    }
    const server = StateSyncManager.getState().server;
    server.state = runState.idle.value;
    server.error = getMessage(data.info);
    server.authorized.clear();
    server.unauthorized.clear();
    server.addresses.length = 0;
}

/**
 * 停止成功
 */
function serverStopSuccess() {
    const server = StateSyncManager.getState().server;
    server.state = runState.idle.value;
    server.error = null;
    server.authorized.clear();
    server.unauthorized.clear();
    server.addresses.length = 0;
}

/**
 * 停止错误
 * @param data
 */
function serverStopError(data: typeof NetworkEvent.server.stop.error.__payload) {
    if (!data) {
        return;
    }
    const server = StateSyncManager.getState().server;
    server.state = data.oldState;
    server.error = getMessage(data.info);
}

/**
 * 新的连接
 * @param data
 */
function serverLifecycleConnection(data: typeof NetworkEvent.server.lifecycle.connection.__payload) {
    if (!data) {
        return;
    }
    const server = StateSyncManager.getState().server;
    server.unauthorized.set(data.contextId, {
        contextId: data.contextId,
        remoteAddress: data.getRemoteAddress(),
        createTime: Date.now(),
        state: unauthorized.new.value,
    });
}

/**
 * 断开连接
 * @param data
 */
function serverLifecycleDisconnection(data: typeof NetworkEvent.server.lifecycle.disconnect.__payload) {
    if (!data) {
        return;
    }
    const server = StateSyncManager.getState().server;
    server.unauthorized.delete(data.contextId);
    if (data.variable?.id) {
        server.authorized.delete(data.variable.id);
    }
}

function serverLifecycleResolve(
    data: typeof NetworkEvent.server.lifecycle.resolve.__payload
) {
    if (!data) {
        return;
    }
    const { context, type } = data;
    const id = context.variable?.id;
    if (!id) {
        logger.warn("通过认证但是未找到id");
        return;
    }
    const server = StateSyncManager.getState().server;
    let connectionRunData = server.authorized.get(id);
    // 命令连接认证成功
    if (type === connectionType.controller.value) {
        server.unauthorized.delete(context.contextId);
        if (!connectionRunData) {
            connectionRunData = {
                id,
                contextId: context.contextId,
                channels: new Map(),
                connected: new Map(),
                state: runState.running.value,
                error: { message: null }
            };
            server.authorized.set(id, connectionRunData);
        } else {
            connectionRunData.contextId = context.contextId;
            connectionRunData.state = runState.running.value;
            connectionRunData.error.message = null;
        }

        return;
    }
    // 数据连接认证成功
    if (type === connectionType.data.value) {
        if (!connectionRunData) {
            logger.warn("数据连接通过了,但是未找到命令连接" + id);
            return;
        }

        const item = server.unauthorized.get(context.contextId);
        let channelData = connectionRunData.channels.get(context.contextId);

        if (!channelData) {
            channelData = {
                contextId: context.contextId,
                id,
                type: context.type,
                state: runState.running.value,
                lastRequestTime: Date.now(),
                createTime: item?.createTime ?? Date.now(),
                remoteAddress: context.getRemoteAddress()
            };

            connectionRunData.channels.set(context.contextId, channelData);
        } else {
            channelData.lastRequestTime = Date.now();
            channelData.remoteAddress = context.getRemoteAddress();
            channelData.state = runState.running.value;
        }
        server.unauthorized.delete(context.contextId);
    }
}

/**
 * 客户端连接进行中
 * @param data
 */
function clientConnectRunning(data: typeof NetworkEvent.client.connect.running.__payload) {
    if (!data) {
        return;
    }
    StateSyncManager.getState().connection.details.set(data.id, {
        id: data.id,
        contextId: -1,
        state: runState.starting.value,
        error: {message: null},
        channels: new Map(),
        connected: new Map()
    })
}

/**
 * 连接并认证成功
 * @param data
 */
function clientConnectSuccess(data: typeof NetworkEvent.client.connect.success.__payload) {
    if (!data) {
        return;
    }
    const item = StateSyncManager.getState().connection.details.get(data.variable?.id!);
    if (!item) {
        return;
    }
    item.state = runState.running.value;
    item.contextId = data.contextId;
}

/**
 * 连接或者认证失败
 * @param data
 */
function clientConnectError(data: typeof NetworkEvent.client.connect.error.__payload) {
    if (!data) {
        return;
    }
    const item = StateSyncManager.getState().connection.details.get(data.id);
    if (!item) {
        return;
    }
    item.state = runState.idle.value;
    item.error.message = getMessage(data.info);
}

/**
 * 断开连接中
 * @param data
 */
function clientDisconnectRunning(data: typeof NetworkEvent.client.disconnect.running.__payload) {
    if (!data) {
        return;
    }
    const item = StateSyncManager.getState().connection.details.get(data.id);
    if (!item) {
        return;
    }
    item.state = runState.stopping.value;
}

function resetDetail(item: ClientConnectionRunData) {
    item.state = runState.idle.value;
    item.channels.clear();
    item.connected.clear();
    return item;
}

/**
 * 断开连接成功
 * @param data
 */
function clientDisconnectSuccess(data: typeof NetworkEvent.client.disconnect.success.__payload) {
    if (!data) {
        return;
    }
    const item = StateSyncManager.getState().connection.details.get(data.id);
    if (!item) {
        return;
    }
    resetDetail(item)
}

/**
 * 断开连接失败
 * @param data
 */
function clientDisconnectError(data: typeof NetworkEvent.client.disconnect.error.__payload) {
    if (!data) {
        return;
    }
    const item = StateSyncManager.getState().connection.details.get(data.id);
    if (!item) {
        return;
    }
    resetDetail(item).error.message = getMessage(data.info);
}

function registerListener() {
    eventManager.on(NetworkEvent.server.start.running, () => void (StateSyncManager.getState().server.state = runState.starting.value))
    eventManager.on(NetworkEvent.server.start.success, serverStartSuccess)
    eventManager.on(NetworkEvent.server.start.error, serverStartError)
    eventManager.on(NetworkEvent.server.stop.running, () => void (StateSyncManager.getState().server.state = runState.stopping.value))
    eventManager.on(NetworkEvent.server.stop.success, serverStopSuccess)
    eventManager.on(NetworkEvent.server.stop.error, serverStopError)
    eventManager.on(NetworkEvent.server.lifecycle.connection, serverLifecycleConnection)
    eventManager.on(NetworkEvent.server.lifecycle.disconnect, serverLifecycleDisconnection)
    //以下可以作为日志,但是这里先不做
    eventManager.on(NetworkEvent.server.lifecycle.error.decode, (data) => {
        data && logger.error(`[server.lifecycle.error.decode] ${getMessage(data.info)}-->contextId:${data.context.contextId};payloadLength:${data.payload.length}`);
    })
    eventManager.on(NetworkEvent.server.lifecycle.error.socketError, (data) => {
        data && logger.error(`[server.lifecycle.error.socketError] ${getMessage(data.info)}-->contextId:${data.context.contextId}`);
    })
    eventManager.on(NetworkEvent.server.lifecycle.error.dispatch, (data) => {
        const {payload, ...other} = data.frame;
        data && logger.error(`[server.lifecycle.error.dispatch] ${getMessage(data.info)}-->contextId:${data.context.contextId};${JSON.stringify(other)};payloadLength:${payload.length}`);
    })
    eventManager.on(NetworkEvent.server.lifecycle.resolve, serverLifecycleResolve)
    //===========================================================================================
    eventManager.on(NetworkEvent.client.connect.running, clientConnectRunning)
    eventManager.on(NetworkEvent.client.connect.success, clientConnectSuccess)
    eventManager.on(NetworkEvent.client.connect.error, clientConnectError)
    eventManager.on(NetworkEvent.client.disconnect.running, clientDisconnectRunning)
    eventManager.on(NetworkEvent.client.disconnect.success, clientDisconnectSuccess)
    eventManager.on(NetworkEvent.client.disconnect.error, clientDisconnectError)
}

export async function exit() {
    StateSyncManager.getState().system.closing = true;
    eventManager.clear();
}

export async function init() {
    //注册监听
    registerListener()
}

export default {
    init,
    exit,
}