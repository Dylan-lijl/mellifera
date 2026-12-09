import StateSyncManager from "@/StateSyncManager";
import eventManager, {NetworkEvent} from "@/utils/EventManager";
import {packageProtocol, runState} from "@mellifera/common/constant";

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
    server.connected.clear();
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
    server.connected.clear();
    server.addresses.length = 0;
}

/**
 * 停止成功
 */
function serverStopSuccess() {
    const server = StateSyncManager.getState().server;
    server.state = runState.idle.value;
    server.error = null;
    server.connected.clear();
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
    server.error =  getMessage(data.info);
}
function registerListener() {
    eventManager.on(NetworkEvent.server.start.running, () => void (StateSyncManager.getState().server.state = runState.starting.value))
    eventManager.on(NetworkEvent.server.start.success, serverStartSuccess)
    eventManager.on(NetworkEvent.server.start.error, serverStartError)
    eventManager.on(NetworkEvent.server.stop.running, () => void (StateSyncManager.getState().server.state = runState.stopping.value))
    eventManager.on(NetworkEvent.server.stop.success, serverStopSuccess)
    eventManager.on(NetworkEvent.server.stop.error, serverStopError)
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