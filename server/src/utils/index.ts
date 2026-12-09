import {app} from "electron";
import log from 'electron-log';
import {isReactive, isReadonly, toRaw} from "@vue/reactivity";
import dgram from "node:dgram";
import net from "node:net";

export const logger = app.isPackaged ? log : console;
export function getLocalAddress(server: net.Server | dgram.Socket) {
    const address = server.address();

    if (!address || typeof address === 'string') {
        throw new Error('无法获取本地绑定地址');
    }

    return {
        host: address.address,
        port: address.port
    };
}
export function deepToRaw<T>(value: T): T {
    if (isReactive(value) || isReadonly(value)) {
        value = toRaw(value);
    }

    if (Array.isArray(value)) {
        return value.map(item => deepToRaw(item)) as T;
    }

    if (value instanceof Map) {
        const result = new Map();

        for (const [key, item] of value) {
            result.set(
                deepToRaw(key),
                deepToRaw(item)
            );
        }

        return result as T;
    }

    if (value instanceof Set) {
        const result = new Set();

        for (const item of value) {
            result.add(deepToRaw(item));
        }

        return result as T;
    }

    if (value !== null && typeof value === "object") {
        const result: Record<PropertyKey, unknown> = {};

        for (const key of Reflect.ownKeys(value)) {
            result[key] = deepToRaw(
                (value as Record<PropertyKey, unknown>)[key]
            );
        }

        return result as T;
    }

    return value;
}