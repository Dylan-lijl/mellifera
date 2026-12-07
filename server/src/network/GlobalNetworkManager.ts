import type {DatagramEndpoint, NetEndpoint, NetworkServerContext} from "@/types/network";
import StateSyncManager from "@/StateSyncManager";
import {logger} from "@/utils";
import MapPortServiceManager from "@/network/MapPortServiceManager";
import {getOrCreateRpcProxy} from "@/network/RpcDispatcher";
import type {Constructor} from "@/network/client/TcpAndUdpBootstrap";
import {packageProtocol} from "@mellifera/common/constant";

export class GlobalNetworkManager {
    commandMap = new Map<number, NetworkServerContext>()
    dataMap = new Map<number, NetworkServerContext[]>()

    async disconnectCommand(clientCommandControllers: Constructor[], command: NetworkServerContext) {
        const connected = StateSyncManager.getState().server.connected;
        const clientId = command.variable?.id;
        if (clientId === undefined) {
            command.available = false;
            this.shutdown(command.getEndpoint());
            return;
        }
        // 1. 清理客户端在线状态
        connected.delete(clientId);
        // 2. 删除数据连接映射
        const dataList = this.dataMap.get(clientId);
        this.dataMap.delete(clientId);

        // 3. 关闭关联的数据连接
        if (dataList) {
            for (const data of dataList) {
                data.available = false;
                this.shutdown(data.getEndpoint());
                //关闭定时任务
                if (data.variable?.scheduledTaskId) {
                    clearInterval(data.variable.scheduledTaskId);
                }
            }
        }
        // 4. 关闭命令连接
        command.available = false;
        //发送断开连接事件
        (getOrCreateRpcProxy(clientCommandControllers, command) as any).connection.disconnect();
        this.shutdown(command.getEndpoint());
        // 5. 查找需要关闭的端口映射
        const mappingIds = new Set<number>();
        for (const mapping of MapPortServiceManager.map.values()) {
            if (
                mapping.tcp?.clientId === clientId &&
                mapping.tcp.id !== undefined
            ) {
                mappingIds.add(mapping.tcp.id);
            }

            if (
                mapping.udp?.clientId === clientId &&
                mapping.udp.id !== undefined
            ) {
                mappingIds.add(mapping.udp.id);
            }
        }
        // 6. 关闭对外端口监听
        for (const id of mappingIds) {
            try {
                await MapPortServiceManager.removeById(id);
            } catch (error) {
                logger.error(`关闭端口映射失败，ID: ${id}`, error);
            }
        }
    }

    async disconnectData(clientCommandControllers: Constructor[], command: NetworkServerContext, data: NetworkServerContext) {
        const clientId = command.variable?.id;
        if (clientId === undefined) {
            await this.disconnectCommand(clientCommandControllers, command);
            return;
        }
        const dataList = this.dataMap.get(clientId);
        // 3. 关闭关联的数据连接
        if (!dataList || dataList.length === 0) {
            return;
        }
        //找到对应索引数据项删除
        const index = dataList.findIndex(item => item.variable?.channelId === data.variable?.channelId);
        if (index !== -1) {
            //删除
            dataList.splice(index, 1);
            return;
        }
        data.available = false;
        //通知客户端关闭
        (getOrCreateRpcProxy(clientCommandControllers,command) as any).connection
        this.shutdown(data.getEndpoint());
        //关闭定时任务
        if (data.variable?.scheduledTaskId) {
            clearInterval(data.variable?.scheduledTaskId);
        }
        //移除
        StateSyncManager.getState().server.connected.get(clientId);
    }

    // 统一关闭网络 Endpoint
    private shutdown(endpoint: NetEndpoint | DatagramEndpoint | undefined) {
        if (!endpoint) {
            return;
        }

        try {
            if (endpoint.type === packageProtocol.stream.value) {
                if (!endpoint.endpoint.destroyed) {
                    endpoint.endpoint.destroy();
                }
            } else if (endpoint.type === packageProtocol.datagram.value) {
                endpoint.endpoint.close();
            }
        } catch (error) {
            logger.warn('关闭网络连接失败:', error);
        }
    }
}

export default new GlobalNetworkManager();