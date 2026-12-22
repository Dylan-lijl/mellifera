import StateSyncManager from "@/StateSyncManager";
import eventManager, {NetworkEvent} from "@/utils/EventManager";
import {connectionType, packageProtocol, runState, unauthorized} from "@mellifera/common/constant";
import {logger} from "@/utils";
import type {ClientConnectionRunData, ServerMappingRunData} from "@mellifera/common/stateSync";
import {assertNever, getErrorMessage} from "@mellifera/common/util";
import GlobalNetworkManager from "@/network/GlobalNetworkManager";
import {controller} from "@/modules/service/controllers";
import type {NetworkServerContext} from "@/types/network";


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
    server.error = getErrorMessage(data.info);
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
    server.state = runState.idle.value;
    server.error = getErrorMessage(data.info);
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
        if (data.variable.role === connectionType.controller.value) {
            server.authorized.delete(data.variable.id);
        } else if (data.variable.role === connectionType.data.value && data.variable.channelId!) {
            server.authorized.get(data.variable.id)?.channels.delete(data.variable.channelId);
        }
    }
}

function serverLifecycleResolve(
    data: typeof NetworkEvent.server.lifecycle.resolve.__payload
) {
    if (!data) {
        return;
    }
    const {context, type} = data;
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
                error: {message: null}
            };
            server.authorized.set(id, connectionRunData);
        } else {
            connectionRunData.contextId = context.contextId;
            connectionRunData.state = runState.running.value;
            connectionRunData.error.message = null;
        }
    } else if (type === connectionType.data.value) {
        if (!connectionRunData) {
            logger.warn("数据连接通过了,但是未找到命令连接" + id);
            return;
        }

        const item = server.unauthorized.get(context.contextId);
        const key = context.variable!.channelId!;
        let channelData = connectionRunData.channels.get(key);
        if (channelData) {
            channelData.lastRequestTime = Date.now();
            channelData.remoteAddress = context.getRemoteAddress();
            channelData.state = runState.running.value;
        } else {
            channelData = {
                channelId: key,
                contextId: context.contextId,
                id,
                type: context.type,
                state: runState.running.value,
                lastRequestTime: Date.now(),
                createTime: item?.createTime ?? Date.now(),
                remoteAddress: context.getRemoteAddress()
            };
            connectionRunData.channels.set(key, channelData);
        }
        server.unauthorized.delete(context.contextId);
    } else {
        assertNever(type);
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
        connected: new Map(),
        localAddress: {
            host: '',
            port: -1
        }
    })
}

function clientConnectRetry(data: typeof NetworkEvent.client.connect.retry.__payload) {
    if (!data) {
        return;
    }
    const item = StateSyncManager.getState().connection.details.get(data.id);
    if (!item) {
        return;
    }
    item.localAddress.host = '';
    item.localAddress.port = -1;
    item.state = runState.retrying.value;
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
    resetDetail(item);
    item.state = runState.running.value;
    item.contextId = data.contextId;
    item.localAddress.host = data.getLocalAddress().host;
    item.localAddress.port = data.getLocalAddress().port;
    controller.server.command(data).common.notifyUpdateRuntimeMetadata();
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
    item.error.message = getErrorMessage(data.info);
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
    resetDetail(item).error.message = getErrorMessage(data.info);
}

function clientChannelCreating(data: typeof NetworkEvent.client.channel.creating.__payload) {
    if (!data) {
        return;
    }
    const connection = StateSyncManager.getState().connection.details.get(data.connectionId);
    if (!connection) {
        return;
    }

    connection.channels.delete(data.channelId);
    connection.channels.set(data.channelId, {
        id: data.connectionId,
        channelId: data.channelId,
        localAddress: {
            host: '',
            port: -1
        },
        type: data.type,
        state: runState.starting.value,
        createTime: Date.now(),
        lastRequestTime: null,
    });
}

function clientChannelPassed(data: typeof NetworkEvent.client.channel.passed.__payload) {
    if (!data) {
        return;
    }
    const connection = StateSyncManager.getState().connection.details.get(data.connectionId);
    if (!connection) {
        return;
    }
    const channel = connection.channels.get(data.channelId);
    if (!channel) {
        return;
    }
    channel.state = runState.running.value;
    channel.lastRequestTime = Date.now();
    channel.localAddress = {host: data.host, port: data.port}
}

function clientChannelDisconnecting(data: typeof NetworkEvent.client.channel.disconnecting.__payload) {
    if (!data) {
        return;
    }
    const channel = StateSyncManager.getState().connection.details.get(data.connectionId)?.channels?.get(data.channelId);
    if (channel) {
        channel.state = runState.stopping.value;
    }
}

function clientChannelDisconnected(data: typeof NetworkEvent.client.channel.disconnecting.__payload) {
    if (!data) {
        return;
    }
    StateSyncManager.getState().connection.details.get(data.connectionId)?.channels?.delete(data.channelId);
}

async function refreshRuntime(connected: Map<number, ServerMappingRunData>, context?: NetworkServerContext) {
    if (context) {
        await controller.client.command(context).connection
            .updateMappingRuntimeData([...connected.values()]
                .map(({id, runningPort, state, createTime, refreshTime}) => ({
                    id,
                    runningPort,
                    state,
                    createTime,
                    refreshTime
                })));
    }
}

async function serverMappingListenRunning(data: typeof NetworkEvent.server.mapping.listen.running.__payload) {
    if (!data) {
        return
    }
    const item = StateSyncManager.getState().server.authorized.get(data.clientId)
    if (!item) {
        return;
    }
    data.mappingIds.forEach((id: number) => {
        const connect = item.connected.get(id);
        if (connect) {
            connect.runningPort = -1;
            connect.state = runState.running.value;
        } else {
            item.connected.set(id, {
                id,
                clientId: data.clientId,
                contextId: item.contextId,
                state: runState.running.value,
                refreshTime: null,
                createTime: Date.now(),
                runningPort: -1
            });
        }
    })
    //通知客户端
    await refreshRuntime(item.connected, GlobalNetworkManager.commandMap.get(data.clientId))
}

async function serverMappingListenOver(data: typeof NetworkEvent.server.mapping.listen.over.__payload) {
    if (!data) {
        return
    }
    const item = StateSyncManager.getState().server.authorized.get(data.clientId)
    const context = GlobalNetworkManager.commandMap.get(data.clientId);
    if (!item || !context) {
        return;
    }
    for (const line of data.result) {
        const mapping = item.connected.get(line.id);
        if (mapping) {
            if ('port' in line) {
                mapping.runningPort = line.port;
                mapping.state = runState.running.value;
            } else if ('error' in line) {
                mapping.runningPort = -1;
                mapping.state = runState.idle.value;
            } else {
                assertNever(line)
            }
        } else {
            if ('port' in line) {
                item.connected.set(line.id, {
                    id: line.id,
                    clientId: data.clientId,
                    contextId: context.contextId,
                    state: runState.running.value,
                    refreshTime: null,
                    createTime: Date.now(),
                    runningPort: line.port
                });
            } else if ('error' in line) {
                item.connected.set(line.id, {
                    id: line.id,
                    clientId: data.clientId,
                    contextId: context.contextId,
                    state: runState.idle.value,
                    refreshTime: null,
                    createTime: Date.now(),
                    runningPort: -1
                });
            } else {
                assertNever(line)
            }
        }
    }
    //通知客户端
    await refreshRuntime(item.connected, GlobalNetworkManager.commandMap.get(data.clientId))
}

async function serverMappingSessionOpen(data: typeof NetworkEvent.server.mapping.session.open.__payload) {
    logger.info(data)
}

async function serverMappingSessionClose(data: typeof NetworkEvent.server.mapping.session.close.__payload) {
    logger.info(data)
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
        data && logger.error(`[server.lifecycle.error.decode] ${getErrorMessage(data.info)}-->contextId:${data.context.contextId};payloadLength:${data.payload.length}`);
    })
    eventManager.on(NetworkEvent.server.lifecycle.error.socketError, (data) => {
        data && logger.error(`[server.lifecycle.error.socketError] ${getErrorMessage(data.info)}-->contextId:${data.context.contextId}`);
    })
    eventManager.on(NetworkEvent.server.lifecycle.error.dispatch, (data) => {
        const {payload, ...other} = data.frame;
        data && logger.error(`[server.lifecycle.error.dispatch] ${getErrorMessage(data.info)}-->contextId:${data.context.contextId};${JSON.stringify(other)};payloadLength:${payload.length}`);
    })
    eventManager.on(NetworkEvent.server.lifecycle.resolve, serverLifecycleResolve)
    // eventManager.on(NetworkEvent.server.lifecycle.reject, serverLifecycleResolve)
    //===========================================================================================
    eventManager.on(NetworkEvent.server.mapping.listen.running, serverMappingListenRunning)
    eventManager.on(NetworkEvent.server.mapping.listen.over, serverMappingListenOver)
    eventManager.on(NetworkEvent.server.mapping.session.open, serverMappingSessionOpen)
    eventManager.on(NetworkEvent.server.mapping.session.close, serverMappingSessionClose)
    //===========================================================================================
    eventManager.on(NetworkEvent.client.connect.running, clientConnectRunning)
    eventManager.on(NetworkEvent.client.connect.retry, clientConnectRetry)
    eventManager.on(NetworkEvent.client.connect.success, clientConnectSuccess)
    eventManager.on(NetworkEvent.client.connect.error, clientConnectError)
    eventManager.on(NetworkEvent.client.disconnect.running, clientDisconnectRunning)
    eventManager.on(NetworkEvent.client.disconnect.success, clientDisconnectSuccess)
    eventManager.on(NetworkEvent.client.disconnect.error, clientDisconnectError)
    eventManager.on(NetworkEvent.client.channel.creating, clientChannelCreating)
    eventManager.on(NetworkEvent.client.channel.passed, clientChannelPassed)
    eventManager.on(NetworkEvent.client.channel.disconnecting, clientChannelDisconnecting)
    eventManager.on(NetworkEvent.client.channel.disconnected, clientChannelDisconnected)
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