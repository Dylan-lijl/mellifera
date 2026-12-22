export const storeKeys = {
    inited: "inited",
    windowBounds: "windowBounds",
    position: "position",
    hideTray: "hideTray",
    switchValue: `switch`,
} as const;
export type StoreKey = keyof typeof storeKeys;
export const listenKeys = {
    alwaysOnTop: "alwaysOnTop",
}
export const contentContainer = "content-container";
export const syncSnapshot = "syncSnapshot";
export const syncChange = "syncChange";
export type ListenKeyType = keyof typeof listenKeys;
export type ListenValueType = typeof listenKeys[ListenKeyType];
export const normalReload = {label: '正常重新加载', value: 1, enabled: true}
export const hardReload = {label: '硬性重新加载', value: 2, enabled: true}
export const clearCacheAndForcefullyReload = {label: '清空缓存并硬性重新加载', value: 3, enabled: true}
export const reloadOptions = [normalReload, hardReload, clearCacheAndForcefullyReload] as const;
export type ReloadType = typeof reloadOptions[number]["value"];
export const networkType = {
    all: {label: "所有网卡", value: 1, enabled: true},
    selected: {label: "指定网卡", value: 2, enabled: true},
    loopback: {label: "仅本机", value: 3, enabled: true}
} as const;
export const networkTypeOptions = Object.values(networkType);
export type NetworkType = typeof networkTypeOptions[number]["value"];
export const runState = {
    idle: {
        label: '空闲',
        label2: '未连接',
        value: 1,
        enabled: true,
        color: {color: '#fff', textColor: "#333639", borderColor: '#e0e0e6'}
    },
    starting: {
        label: '启动中',
        label2: '连接中',
        value: 2,
        enabled: true,
        color: {color: '#f0a0201f', textColor: "#f0a020", borderColor: '#f9d69f'}
    },
    running: {
        label: '已运行',
        label2: '已连接',
        value: 3,
        enabled: true,
        color: {color: '#18a0581a', textColor: "#18a058", borderColor: '#a8dbc1'}
    },
    stopping: {
        label: '停止中',
        label2: '断开中',
        value: 4,
        enabled: true,
        color: {color: '#d0305014', textColor: "#d03050", borderColor: '#f1c3cc'}
    },
    retrying: {
        label: '重试中',
        label2: '重连中',
        value: 5,
        enabled: true,
        color: {color: '#f0a0201f', textColor: "#f0a020", borderColor: 'rgb(240 160 32 / 35%)'}
    },
} as const
export const runStateOptions = Object.values(runState);
export type RunStateType = typeof runStateOptions[number]["value"];
export const transportProtocol = {
    tcp: {label: 'TCP', value: 1, enabled: true, description: "传输控制协议(Transfer Control Protocol)"},
    udp: {label: 'UDP', value: 2, enabled: true, description: "用户数据协议(User Data Protocol)"},
} as const
export const transportProtocolOptions = Object.values(transportProtocol);
export type TransportProtocolType = typeof transportProtocolOptions[number]["value"];
export const connectionType = {
    controller: {label: '控制连接', value: 1, enabled: true},
    data: {label: '数据连接', value: 2, enabled: true},
} as const
export const connectionTypeOptions = Object.values(connectionType);
export type ConnectionTypeType = typeof connectionTypeOptions[number]["value"];
export const packageProtocol = {
    stream: {
        label: '字节流',
        value: 1,
        enabled: true,
        description: "字节流传输",
        color: {color: '#18a0581a', textColor: "#18a058", borderColor: '#a8dbc1'}
    },
    datagram: {
        label: '数据报',
        value: 2,
        enabled: true,
        description: "数据报传输",
        color: {color: '#2080f01a', textColor: "#2080f0", borderColor: '#acd0f9'}
    },
} as const
export const packageProtocolOptions = Object.values(packageProtocol);
export type PackageProtocolType = typeof packageProtocolOptions[number]["value"];
export const unauthorized = {
    new: {
        label: '新连接',
        value: 1,
        enabled: true,
        description: '接收到的新连接,未认证',
        color: {color: '#18a0581a', textColor: "#18a058", borderColor: '#a8dbc1'}
    },
    expire: {
        label: '失效',
        value: 2,
        enabled: true,
        description: "认证信息已过期或更改",
        color: {color: '#2080f01a', textColor: "#2080f0", borderColor: '#acd0f9'}
    },
} as const
export const unauthorizedOptions = Object.values(unauthorized);
export type UnauthorizedType = typeof unauthorizedOptions[number]["value"];
export const dnsResolution = {
    system: {label: '系统', value: 1, enabled: true, description: "向系统查询dns记录"},
    custom: {label: '自定义', value: 2, enabled: true, description: "向指定服务器查询dns记录"},
} as const
export const dnsResolutionOptions = Object.values(dnsResolution);
export type DnsResolutionType = typeof dnsResolutionOptions[number]["value"];
export const ALL_CHANNEL = 1;
export const ALL_CLIENT_CHANNEL = 2;
export const CHECKED_CHANNEL = 3;
//==================================================================
export const updateLogs = [{
    createTime: new Date(1791710263046),
    title: '初始化',
    version: '1.0.0-alpha.1',
    content: '搭建架构和页面',
}];