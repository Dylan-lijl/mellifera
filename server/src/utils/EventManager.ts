import type {ConnectionTypeType, packageProtocol, PackageProtocolType, RunStateType} from "@mellifera/common/constant";
import dgram from "node:dgram";
import net from "node:net";
import type {ProtocolFrame} from "@/utils/network";
import type {NetworkClientContext, NetworkServerContext} from "@/types/network";
import type {ByIdRequest} from "@mellifera/common/entity";

function defineEvent<T>() {
    return Symbol() as symbol & { readonly __payload?: T };
}

export type SocketInfo = {
        type: typeof packageProtocol.stream.value;
        socket: net.Socket;
    }
    | {
    type: typeof packageProtocol.datagram.value;
    socket: dgram.Socket;
    host: string;
    port: number;
};
export const NetworkEvent = {
    server: {
        //启动服务
        start: {
            running: defineEvent<void>(),
            success: defineEvent<{
                datagram: { host: string, port: number },
                stream: { host: string, port: number }
            }>(),
            error: defineEvent<{ info: any }>(),
        }, stop: {
            running: defineEvent<void>(),
            success: defineEvent<void>(),
            error: defineEvent<{ info: any, oldState: RunStateType }>(),
        },
        //关闭
        close: defineEvent<void>(),
        lifecycle: {
            //有新的连接进来
            connection: defineEvent<NetworkServerContext>(),
            //连接断开
            disconnect: defineEvent<NetworkServerContext>(),
            success: {
                //解码成功
                decode: defineEvent<{ frame: ProtocolFrame | ProtocolFrame[] | null, context: NetworkServerContext }>(),
            },
            error: {
                //解码失败
                decode: defineEvent<{ info: any, payload: Buffer, context: NetworkServerContext }>(),
                //分发失败
                dispatch: defineEvent<{ info: any, context: NetworkServerContext, frame: ProtocolFrame }>(),
                //socket的错误
                socketError: defineEvent<{ info: any, context: NetworkServerContext }>(),
            },
            //认证成功
            resolve: defineEvent<{ context: NetworkServerContext, type: ConnectionTypeType }>(),
            //认证失败
            reject: defineEvent<{ context: NetworkServerContext, info: any, type: ConnectionTypeType }>(),
        },
        //映射服务
        mapping: {
            listen: {
                running: defineEvent<{ clientId: number, mappingIds: number[] }>(),
                over: defineEvent<{
                    clientId: number,
                    result: ({ id: number, port: number } | { id: number, error: any })[]
                }>(),
            },
            close: defineEvent<{ mappingId: number, error?: any }>(),
            session: {
                open: defineEvent<{ sessionId: number, error?: any, mappingId: number, channelId: number }>(),
                close: defineEvent<{ sessionId: number, error?: any, mappingId: number, channelId: number }>(),
            },
            replyError: defineEvent<{
                info: any,
                mappingId: number,
                endpoint: {
                    type: typeof packageProtocol.stream.value;
                    socket: net.Socket
                } | {
                    type: typeof packageProtocol.datagram.value;
                    socket: dgram.Socket
                },
                payload: Buffer
            }>(),
        }
    },
    client: {
        connect: {
            running: defineEvent<ByIdRequest>(),
            retry: defineEvent<ByIdRequest>(),
            success: defineEvent<NetworkClientContext>(),
            error: defineEvent<{ info: any } & ByIdRequest>(),
        },
        disconnect: {
            running: defineEvent<ByIdRequest>(),
            success: defineEvent<ByIdRequest>(),
            error: defineEvent<{ info: any } & ByIdRequest>(),
        },
        channel: {
            creating: defineEvent<{ channelId: number, connectionId: number, type: PackageProtocolType }>(),
            passed: defineEvent<{ channelId: number, connectionId: number, host: string, port: number }>(),
            disconnecting: defineEvent<{ channelId: number, connectionId: number }>(),
            disconnected: defineEvent<{ channelId: number, connectionId: number }>(),
        }
    }
} as const;
type EventPayload<T> =
    T extends symbol & { readonly __payload?: infer P }
        ? P
        : never;

type EventHandler<T> = (data: T) => void | Promise<void>;

export class EventManager {
    private listeners = new Map<symbol, Set<EventHandler<any>>>();

    on<E extends symbol>(
        event: E,
        handler: EventHandler<EventPayload<E>>
    ): () => void {
        let handlers = this.listeners.get(event);

        if (!handlers) {
            handlers = new Set();
            this.listeners.set(event, handlers);
        }

        handlers.add(handler);

        return () => this.off(event, handler);
    }

    off<E extends symbol>(
        event: E,
        handler: EventHandler<EventPayload<E>>
    ): void {
        const handlers = this.listeners.get(event);
        if (!handlers) return;

        handlers.delete(handler);

        if (!handlers.size) {
            this.listeners.delete(event);
        }
    }

    async emit<E extends symbol>(
        event: E,
        ...args: EventPayload<E> extends void
            ? [data?: void]
            : [data: EventPayload<E>]
    ): Promise<void> {
        const handlers = this.listeners.get(event);
        if (!handlers) return;

        await Promise.allSettled(
            [...handlers].map(handler => handler(args[0]))
        );
    }

    clear(event?: symbol): void {
        if (event !== undefined) {
            this.listeners.delete(event);
        } else {
            this.listeners.clear();
        }
    }
}

const eventManager = new EventManager();

export default eventManager;