import {PackageProtocolType, RunStateType, UnauthorizedType} from "./constant";

export interface StateData {
    system: {
        canGoBack: boolean,
        canGoForward: boolean,
        alwaysOnTop: boolean,
        closing: boolean,
        maximize: boolean
    },
    server: {
        state: RunStateType;
        addresses: (AddressInfo & {
            type: PackageProtocolType;
        })[];
        error: string | null;
        //contextId:连接
        unauthorized: Map<number, ServerUnauthorizedConnectionRunData>;
        //clientId:信息
        authorized: Map<number, ServerConnectionRunData>;
    };
    connection: {
        //connectionId:信息
        details: Map<number, ClientConnectionRunData>;
    };
}

/**
 * 地址信息
 */
export interface AddressInfo {
    host: string;
    port: number;
}

/**
 * mapping运行数据
 */
export interface MappingRunData {
    id: number,
    contextId: number,
    state: RunStateType,
    runningPort: number,
    refreshTime: number | null,
    createTime: number,
}

/**
 * 未认证连接信息
 */
export interface UnauthorizedConnectionRunData {
    contextId: number,
    state: UnauthorizedType,
    createTime: number,
}

/**
 * 数据连接信息
 */
export interface ChannelRunData {
    channelId: number,
    id: number
    type: PackageProtocolType
    state: RunStateType
    //最后请求时间
    lastRequestTime: number | null
    //创建连接时间
    createTime: number
}

export interface ServerMappingRunData extends MappingRunData {
    clientId: number,
}

export interface ServerChannelRunData extends ChannelRunData {
    //socket远程地址
    remoteAddress: AddressInfo
    contextId: number
}

export interface ServerConnectionRunData extends ConnectionRunData {
    channels: Map<number, ServerChannelRunData>
    connected: Map<number, ServerMappingRunData>,
}

export interface ServerUnauthorizedConnectionRunData extends UnauthorizedConnectionRunData {
    //socket远程地址
    remoteAddress: AddressInfo,
}

export interface ClientUnauthorizedConnectionRunData extends UnauthorizedConnectionRunData {
    //socket本地地址
    localAddress: AddressInfo,
}

export interface ClientMappingRunData extends MappingRunData {
    connectionId: number,
    remoteId: number,
}

export interface ClientChannelRunData extends ChannelRunData {
    //socket本地地址
    localAddress: AddressInfo
}

export interface ClientConnectionRunData extends ConnectionRunData {
    channels: Map<number, ClientChannelRunData>
    connected: Map<number, ClientMappingRunData>,
    localAddress: AddressInfo,
}

/**
 * 连接信息
 */
export interface ConnectionRunData {
    contextId: number,
    state: RunStateType,
    id: number,
    error: {
        message: string | null | undefined
    },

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