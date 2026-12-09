import type {NetworkContext} from "@/types/network";
import {getOrCreateRpcProxy} from "@/network/RpcDispatcher";
import serverCommandControllers from './server/command'
import serverDataControllers from './server/data'
import clientCommandControllers from './client/command'
import clientDataControllers from './client/data'

export const controller = {
    server: {
        command(context: NetworkContext) {
            return getOrCreateRpcProxy(serverCommandControllers, context);
        },
        data(context: NetworkContext) {
            return getOrCreateRpcProxy(serverDataControllers, context);
        },
        commandControllers() {
            return serverCommandControllers;
        },
        dataControllers() {
            return serverCommandControllers;
        },
    },
    client: {
        command(context: NetworkContext) {
            return getOrCreateRpcProxy(clientCommandControllers, context);
        },
        data(context: NetworkContext) {
            return getOrCreateRpcProxy(clientDataControllers, context);
        },
        commandControllers() {
            return clientCommandControllers;
        },
        dataControllers() {
            return clientDataControllers;
        },
    }
}