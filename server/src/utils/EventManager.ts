import type {packageProtocol, PackageProtocolType, RunStateType} from "@mellifera/common/constant";
import dgram from "node:dgram";
import net from "node:net";

function defineEvent<T>() {
    return Symbol() as symbol & { readonly __payload?: T };
}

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
        lifecycle: {
            //有新的连接进来
            connection: defineEvent<{
                    type: typeof packageProtocol.stream.value;
                    socket: net.Socket;
                }
                | {
                type: typeof packageProtocol.datagram.value;
                socket: dgram.Socket;
                host: string;
                port: number;
            }
            >(),
            //连接断开
            disconnect: defineEvent<PackageProtocolType>(),
            close: defineEvent<void>(),
            error: defineEvent<{ info: any }>(),
        }
    },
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