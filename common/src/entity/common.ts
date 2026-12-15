import z from "zod";
import {
    ALL_CHANNEL,
    ALL_CLIENT_CHANNEL,
    CHECKED_CHANNEL,
    networkType,
    NetworkType,
    networkTypeOptions,
    packageProtocolOptions,
    PackageProtocolType
} from "../constant";

export const DeleteByIdDefinition = z.object({
    id: z.int().min(1),
}).describe("根据id删除");

export interface DeleteByIdRequest extends z.infer<typeof DeleteByIdDefinition> {
}

export const ByIdDefinition = z.object({
    id: z.int().min(1),
}).describe("根据id查询");

export interface ByIdRequest extends z.infer<typeof ByIdDefinition> {
}

export const TokenDefinition = z.object({
    token: z.string().min(1),
}).describe("token");

export interface TokenRequest extends z.infer<typeof TokenDefinition> {
}

export const EnabledDefinition = z.object({
    id: z.int().min(1),
    enabled: z.boolean(),
}).describe("启用");

export interface EnabledRequest extends z.infer<typeof EnabledDefinition> {
}

export const SearchDefinition = z.object({
    keyword: z.string().nullish().describe("关键词"),
    id: z.int().nullish().describe("主键")
}).describe("搜索");

export interface SearchRequest extends z.infer<typeof SearchDefinition> {
}

export const PageDefinition = z.object({
    pageSize: z.int().min(1).describe("分页条数"),
    pageNum: z.int().min(1).describe("分页页数"),
}).describe("分页");

export interface PageRequest extends z.infer<typeof PageDefinition> {
}

export const SearchAndPageDefinition = SearchDefinition
    .extend(PageDefinition.shape)
    .describe("搜索并分页");

export interface SearchAndPageRequest extends z.infer<typeof SearchAndPageDefinition> {
}

export const ServerConfig = z.object({
    mode: z.union(
        networkTypeOptions.map(item => z.literal(item.value)) as [
            z.ZodLiteral<NetworkType>,
            z.ZodLiteral<NetworkType>,
            ...z.ZodLiteral<NetworkType>[]
        ]
    ),
    host: z.string().trim().optional().nullable(),
    port: z.number().int().min(1).max(65535),
}).superRefine((data, ctx) => {
    if (data.mode === networkType.selected.value && !data.host?.length) {
        ctx.addIssue({
            code: 'custom',
            path: ['host'],
            message: '指定网卡模式下至少需要选择一个监听地址',
        });
    }
});
export const ChannelCreateDefinition = ByIdDefinition.extend({
    type: z.union(
        packageProtocolOptions.map(item => z.literal(item.value)) as [
            z.ZodLiteral<PackageProtocolType>,
            z.ZodLiteral<PackageProtocolType>,
            ...z.ZodLiteral<PackageProtocolType>[]
        ]
    ).describe("连接类型"),
})

export interface ChannelCreateRequest extends z.infer<typeof ChannelCreateDefinition> {
}

export const ChannelCloseDefinition = z.object({
    connectionId: z.number().int(),
    channelId: z.number().int()
})

export interface ChannelCloseRequest extends z.infer<typeof ChannelCloseDefinition> {
}

export type ServerConfig = z.infer<typeof ServerConfig>;

export const ChannelCloseByPageDefinition = z.discriminatedUnion('type', [
    z.object({
        type: z.literal(ALL_CHANNEL),
    }),
    z.object({
        type: z.literal(ALL_CLIENT_CHANNEL),
        clientId: z.number(),
    }),
    z.object({
        type: z.literal(CHECKED_CHANNEL),
        clientId: z.number(),
        channelId: z.number(),
    }),
]);
export type ChannelCloseByPageRequest = z.infer<typeof ChannelCloseByPageDefinition>;
export const OpenChannelDefinition = ByIdDefinition.extend({
    type: z.union(
        packageProtocolOptions.map(item => z.literal(item.value)) as [
            z.ZodLiteral<PackageProtocolType>,
            z.ZodLiteral<PackageProtocolType>,
            ...z.ZodLiteral<PackageProtocolType>[]
        ]
    ),
})

export interface OpenChannelRequest extends z.infer<typeof OpenChannelDefinition> {
}

export function channelCloseLoading(request: ChannelCloseByPageRequest): string {
    return `${request.type}-${request.type === ALL_CHANNEL ? 0 : request.clientId}-${request.type === CHECKED_CHANNEL ? request.channelId : 0}`
}

export function clientChannelCloseLoading(request: { connectionId: number, channelId: number }) {
    return `${request.connectionId}-${request.channelId}`;
}