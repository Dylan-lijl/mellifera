import {PackageProtocolType, RunStateType} from "./constant";

export interface StateData {
    system: {
        canGoBack: boolean,
        canGoForward: boolean,
        alwaysOnTop: boolean,
        closing: boolean,
        maximize: boolean
    },
    server: {
        state: RunStateType,
        addresses: { host: string, port: number ,type:PackageProtocolType}[],
        error: string | null,
        connected: Map<number, ConnectionRunData<ServerMappingRunData>>,
    },
    connection: {
        details: Map<number, ConnectionRunData<ClientMappingRunData>>
    }
}

export interface MappingRunData {
    id: number,
    runningPort: number,
    state: RunStateType,
    startTime: number | null,
}

export interface ServerMappingRunData extends MappingRunData {
    clientId: number,
}

export interface ClientMappingRunData extends MappingRunData {
    connectionId: number,
    remoteId: number,
}

export interface ChannelRunData {
    id: number
    runningPort: number,
    type: PackageProtocolType
    state: RunStateType
    lastRequestTime: number | null
}

/**
 * 连接信息
 */
export interface ConnectionRunData<T extends MappingRunData> {
    state: RunStateType,
    id: number,
    error: {
        message: string | null | undefined
    },
    channels: Map<number, ChannelRunData>
    connected: Map<number, T>,
}

export interface StateSnapshot<T> {
    revision: number;
    data: T;
}

export type StatePatch =
    | {
    op: 'set';
    path: Array<string | number>;
    value: unknown;
}
    | {
    op: 'delete';
    path: Array<string | number>;
};

export interface StateChangeMessage {
    revision: number;
    patches: StatePatch[];
}

export interface StateSyncApi {
    getSnapshot(): Promise<StateSnapshot<StateData>>;

    subscribe(
        callback: (message: StateChangeMessage) => void
    ): () => void;
}