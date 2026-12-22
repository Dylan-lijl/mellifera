import {PageData} from "./Result";
import {SYSTEM_ERROR} from "./ResultCode";
import {IdGenerator} from "./types";

export function createPagination(changeListener: () => void) {
    // 💡 关键：先声明一个确定引用的实体对象
    const state = {
        pageSizes: [5, 10, 30, 50, 100, 500],
        pageSize: 10,
        layout: "total, sizes, prev, pager, next, jumper",
        total: 0,
        current: 1,
        changed: () => changeListener(),
        update(data: PageData<any>) {
            if (!data) return;
            state.current = data.pageNum;
            state.total = data.total;
            state.pageSize = data.pageSize;
        },
        reset() {
            state.current = 1;
            state.pageSize = 10;
            state.total = 0;
        },
        get(object: any) {
            return {
                pageNum: state.current,
                pageSize: state.pageSize,
                ...object
            }
        }
    };
    return state;
}

export function escapeLike(value: string): string {
    return value.replace(/[\\%_]/g, '\\$&')
}

export function mapGetOrCreate<K, V>(
    map: Map<K, V>,
    key: K,
    factory: (key: K) => V,
): V {
    //这里不能使用变量来存储创建的对象并返回,那样会使代理失效
    if (map.get(key) === undefined) {
        map.set(key, factory(key))
    }
    return map.get(key) as V;
}

export function assertNever(value: never): never {
    throw new Error(`未处理的类型: ${String(value)}`);
}

export function getErrorMessage(error: any) {
    if (typeof error === "string") {
        return error;
    }
    if (error instanceof Error) {
        return error.message;
    }
    if (error.code) {
        return [error.message ? error.code + ':' + error.message : error.code, error.other ?? ""].join(",")
    }
    if (error) {
        return error + "";
    }
    return SYSTEM_ERROR.code + ":" + SYSTEM_ERROR.message;
}

export class CryptoRandomIdGenerator implements IdGenerator {
    private readonly min: number
    private readonly max: number

    constructor(
        min = 0,
        max = 0xFFFFFFFF
    ) {
        this.min = min;
        this.max = max;
    }

    next(): number {
        const range = this.max - this.min + 1
        const limit = Math.floor(0x100000000 / range) * range

        const buffer = new Uint32Array(1)
        let value: number

        do {
            globalThis.crypto.getRandomValues(buffer)
            value = buffer[0]
        } while (value >= limit)

        return this.min + (value % range)
    }
}

export function formatAddress(host: string, port: number): string {
    if (!host) {
        return `:${port}`;
    }

    // 已经包含 IPv6 方括号
    if (host.startsWith("[") && host.endsWith("]")) {
        return `${host}:${port}`;
    }

    // IPv6 地址
    if (host.includes(":")) {
        return `[${host}]:${port}`;
    }

    // IPv4 或域名
    return `${host}:${port}`;
}