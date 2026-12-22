import type {DatagramEndpoint, NetEndpoint, NetworkServerContext} from "@/types/network";
import {logger} from "@/utils";
import MapPortServiceManager from "@/network/MapPortServiceManager";
import {packageProtocol} from "@mellifera/common/constant";
import {controller} from "@/modules/service/controllers";
import eventManager, {NetworkEvent} from "@/utils/EventManager";

export class GlobalNetworkManager {
    commandMap = new Map<number, NetworkServerContext>()
    dataMap = new Map<number, NetworkServerContext[]>()
    addressMap = new Map<string, NetworkServerContext>();
    unauthenticatedMap = new Map<number, NetworkServerContext>();

    addToCommand(key: number, context: NetworkServerContext) {
        this.unauthenticatedMap.delete(key);
        this.commandMap.set(key, context);
    }

    addToData(key: number, context: NetworkServerContext) {
        this.unauthenticatedMap.delete(key);
        const items = this.dataMap.get(key)
        if (items) {
            items.push(context)
        } else {
            this.dataMap.set(key, [context]);
        }
    }

    addToUnauthenticated(context: NetworkServerContext) {
        this.unauthenticatedMap.set(context.contextId, context);
    }

    async disconnectCommand(command: NetworkServerContext | number | undefined) {
        const context = typeof command === 'number' ? this.commandMap.get(command) : command;
        if (!context) {
            return;
        }
        context.intentionalClose = true;
        const clientId = context.variable?.id;
        if (clientId === undefined) {
            context.intentionalClose = true;
            context.available = false;
            this.shutdown(context.getEndpoint());
            return;
        }
        // 2. 删除数据连接映射
        const dataList = this.dataMap.get(clientId);
        this.dataMap.delete(clientId);
        // 3. 关闭关联的数据连接
        if (dataList) {
            for (const data of dataList) {
                data.available = false;
                data.intentionalClose = true;
                this.shutdown(data.getEndpoint());
                //关闭定时任务
                if (data.variable?.scheduledTaskId) {
                    clearInterval(data.variable.scheduledTaskId);
                }
            }
        }
        // 4. 关闭命令连接
        context.available = false;
        context.intentionalClose = true;
        //发送断开连接事件
        await controller.client.command(context).connection.disconnect();
        this.shutdown(context.getEndpoint());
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

    async disconnectData(command: NetworkServerContext | number | undefined, data: NetworkServerContext | number | undefined, push = true) {
        const commandContext = typeof command === 'number' ? this.commandMap.get(command) : command;
        if (!commandContext) {
            return;
        }
        const clientId = commandContext.variable?.id;
        if (clientId === undefined) {
            commandContext.intentionalClose = true;
            commandContext.available = false;
            this.shutdown(commandContext.getEndpoint());
            return;
        }
        let dataInfo = null as unknown as { index: number, context: NetworkServerContext };
        const isNumber = typeof data === 'number';
        this.dataMap.get(clientId)?.forEach((line, index) => {
            if ((isNumber && line.variable?.channelId === data) || (!isNumber && line.variable?.channelId === data?.variable?.channelId)) {
                dataInfo = {index, context: line};
            }
        })
        if (!dataInfo) {
            return;
        }
        if (dataInfo.index < 0) {
            //删除
            this.dataMap.get(clientId)?.splice(dataInfo.index, 1);
            return;
        }
        dataInfo.context.available = false;
        dataInfo.context.intentionalClose = true;
        //通知客户端关闭
        if (push) {
            try {
                await controller.client.command(commandContext).connection.disconnectData({id: dataInfo.context.variable?.channelId!})
            } catch (e) {
                logger.warn(e);
            }
        }
        if (dataInfo.context.type === packageProtocol.datagram.value) {
            //移除映射信息
            const {host, port} = dataInfo.context.getRemoteAddress();
            this.addressMap.delete(host + ":" + port);
            await eventManager.emit(NetworkEvent.server.lifecycle.disconnect, dataInfo.context);
        } else {
            this.shutdown(dataInfo.context.getEndpoint());
        }
        //关闭定时任务
        if (dataInfo.context.variable?.scheduledTaskId) {
            clearInterval(dataInfo.context.variable?.scheduledTaskId);
        }
    }

    async disconnectByContext(param: number|NetworkServerContext) {
        const context = typeof param === 'number' ? this.unauthenticatedMap.get(param) : param;
        if (!context) {
            return;
        }
        if(context.available) {
            return
        }
        context.intentionalClose = true;
        if(context.type===packageProtocol.datagram.value) {
            //移除映射信息
            const {host, port} = context.getRemoteAddress();
            this.addressMap.delete(host + ":" + port);
            await eventManager.emit(NetworkEvent.server.lifecycle.disconnect, context);
        }else if (context.type===packageProtocol.stream.value) {
            this.shutdown(context.getEndpoint());
        }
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