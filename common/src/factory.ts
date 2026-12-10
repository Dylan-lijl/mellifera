import {CreateClientRequest, CreateConnectionRequest, CreateMappingRequest} from "./entity";
import {ConnectionRunData, StateData} from "./stateSync";
import {runState, transportProtocol} from "./constant";

export function createConnection(): CreateConnectionRequest {
    return {
        name: '未命名',
        host: '',
        port: 9913,
        token: '',
        enabled: true,
        autoUpdate: true,
        description: '',
    }
}

export function createClient(): CreateClientRequest {
    return {
        name: "未命名",
        token: '',
        enabled: true,
        description: '',
    }
}

export function createSyncState(): StateData {
    return {
        system: {
            alwaysOnTop: false,
            closing: false,
            canGoBack: false,
            canGoForward: false,
            maximize: false,
        },
        server: {
            state: runState.idle.value,
            addresses: [],
            error: null,
            unauthorized:new Map(),
            authorized: new Map(),
        },
        connection: {
            authorized: new Map(),
            unauthorized: new Map(),
        }
    }
}

export function createMapping(): CreateMappingRequest {
    return {
        clientId: 0,
        listenPort: 0,
        name: "未命名",
        enabled: true,
        protocol: transportProtocol.tcp.value,
        reliable: false,
        targetHost: "127.0.0.1",
        targetPort: 80,
        disabledPorts: '',
        description: '',
        other: '',
    }
}