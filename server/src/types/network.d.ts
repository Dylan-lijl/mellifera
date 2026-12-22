import type {Socket} from "node:net";
import dgram from "node:dgram";
import type {Result} from "@mellifera/common/Result";
import {type ConnectionTypeType, packageProtocol, type PackageProtocolType} from "@mellifera/common/constant";
import type {TcpAndUdpBootstrap} from "@/network/client/TcpAndUdpBootstrap";
import type {RpcDispatcher, RpcProxy} from "@/network/RpcDispatcher";

export interface Endpoint {
    scheduledId?: NodeJS.Timeout;
    lastRefreshTime?: number;
}

export interface NetEndpoint extends Endpoint {
    type: typeof packageProtocol.stream.value,
    endpoint: Socket
}

export interface DatagramEndpoint extends Endpoint {
    type: typeof packageProtocol.datagram.value,
    endpoint: dgram.Socket
}

export type RpcHandler = (
    params?: unknown
) => Promise<Result<any> | void>

export interface ContextVariable {
    token: string
    id: number
    channelId?: number,
    lastRequestTime: number,
    scheduledTaskId?: NodeJS.Timeout,
    role: ConnectionTypeType
}

export interface NetworkContext {
    contextId: number,
    getRemoteAddress: () => ({ host: string, port: number }),
    getLocalAddress: () => ({ host: string, port: number }),
    available: boolean,
    dispatcher: RpcDispatcher,
    rpcMap: Map<string, RpcProxy<unknown>>,
    variable?: ContextVariable,
    type: PackageProtocolType,
    intentionalClose: boolean
}

export interface NetworkServerContext extends NetworkContext {
    getEndpoint: () => NetEndpoint | DatagramEndpoint,
}

export interface NetworkClientContext extends NetworkServerContext {
    bootstrap: TcpAndUdpBootstrap,
}

export interface ContextAware<T extends NetworkContext> {
    setContext: (context: T) => void
}

export interface AddressInfo {
    host: string,
    port: number
}

export interface RemoteAddressInfoAware {
    setAddress: (info: AddressInfo) => void
}