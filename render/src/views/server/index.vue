<script setup lang="ts">
import {ref} from 'vue'
import {
  NButton,
  NCard,
  NForm,
  NFormItem,
  NGrid,
  NGridItem,
  NInputNumber,
  NIcon,
  NSpace,
  NStatistic,
  NTag,
  useMessage,
  type FormRules,
} from 'naive-ui'
import {PlayOutline, StopOutline} from '@vicons/ionicons5'
import {
  channelCloseLoading,
  type ChannelCloseRequest,
  type ListClientResponse,
  type ListMappingResponse,
  type ServerConfig
} from "@mellifera/common/entity";
import {
  contentContainer,
  networkType,
  networkTypeOptions, packageProtocolOptions,
  runState,
  runStateOptions,
  type RunStateType, transportProtocolOptions, unauthorizedOptions, type PackageProtocolType
} from "@mellifera/common/constant";
import {useStore} from "@/store";
import type {NetworkIpInfo} from "@mellifera/common/types";
import {Eye24Regular as Eye} from "@vicons/fluent"
import Detail from "./detail.vue";
import {createPagination} from "@mellifera/common/util";
import {formatDateTime, extractErrorMessage} from "@/util";
import type {SuperTableColumn} from "@/types";
import MappingDetail from "@/views/server/mappingDetail.vue";

const message = useMessage()
const store = useStore();
const config = ref<ServerConfig>({
  mode: networkType.all.value,
  host: undefined,
  port: 5175
})
const hostOptions = ref<NetworkIpInfo[]>([]);
const showChannel = ref(false)
const showConfig = ref(true)
watch(() => config.value.mode, () => {
  if (config.value.mode === networkType.selected.value) {
    updateHosts();
  }
})
const rules: FormRules = {
  name: [
    {required: true, message: '请输入服务名称', trigger: 'blur'},
    {max: 100, message: '服务名称不能超过 100 个字符', trigger: 'blur'},
  ],
  host: [
    {required: true, message: '请输入监听地址', trigger: 'blur'},
  ],
  port: [
    {
      required: true,
      type: 'number',
      min: 1,
      max: 65535,
      message: '端口范围为 1～65535',
      trigger: ['blur', 'change'],
    },
  ],
}

async function updateHosts() {
  if (store.apiState.service.server.getNetworkIpInfos.requesting.size) {
    return
  }
  hostOptions.value = await store.service.server.getNetworkIpInfos().errorMessage(r => extractErrorMessage(r)).get();

}

async function loadConfig() {
  if (!store.apiState.service.server.getConfig.requesting.size) {
    try {
      const r = await store.service.server.getConfig().errorMessage(r => extractErrorMessage(r)).get();
      if (r) {
        config.value = r;
      }
    } catch {

    }
  }
}

async function handleSave() {
  if (store.apiState.service.server.saveConfig.requesting.size) {
    return
  }
  await store.service.server.saveConfig(config.value).errorMessage(r => extractErrorMessage(r)).get();
}

async function handleStart() {
  if (store.apiState.service.server.start.requesting.size
      || ([runState.starting.value, runState.running.value] as RunStateType[]).includes(store.syncData.server.state)) {
    return
  }
  await store.service.server.start().errorMessage(r => extractErrorMessage(r)).get();
}

async function handleStop() {
  if (store.apiState.service.server.stop.requesting.size
      || ([runState.stopping.value, runState.idle.value] as RunStateType[]).includes(store.syncData.server.state)) {
    return
  }
  await store.service.server.stop().errorMessage(r => extractErrorMessage(r)).get();
}

//=================== client ===========================
const clientInfoDesc = ref({
  title: "",
  show: false,
  data: null as ListClientResponse | null,
});
const client = reactive<{
  data: ListClientResponse[];
  page: ReturnType<typeof createPagination>;
  param: any;
  columns: SuperTableColumn<ListClientResponse>,
  checkedRowId: number | null,
}>({
  data: [],
  page: createPagination(loadClientData),
  param: {
    keyword: null,
    enabled: null,
  },
  checkedRowId: null,
  columns: [
    {
      title: '',
      key: 'selection',
      width: 'auto',
    },
    {
      title: '启用',
      key: 'enabled',
      minWidth: 70,
      resizable: true,
    },
    {
      title: 'ID',
      key: 'id',
      minWidth: 80,
      resizable: true,
      hidden: true,
    },
    {
      title: '名称',
      key: 'name',
      minWidth: 150,
      resizable: true,
    },
    {
      title: '认证令牌',
      key: 'token',
      minWidth: 180,
      resizable: true,
    },
    {
      title: '描述',
      key: 'description',
      width: 150,
      resizable: true,
    }, {
      title: '创建时间',
      key: 'createdAt',
      width: 180,
      resizable: true,
    }, {
      title: '修改时间',
      key: 'updatedAt',
      width: 180,
      resizable: true,
    },
    {
      title: '操作',
      key: 'actions',
      width: 140,
      fixed: 'right',
      align: 'right',
      resizable: true,
    },
  ]
});
watch(() => client.checkedRowId, () => {
  loadMappingData();
})

async function loadClientData() {
  if (store.apiState.service.client.searchAndPage.requesting.size) {
    return;
  }
  const data = await store.service.client.searchAndPage(client.page.get(client.param))
      .errorMessage((r) => extractErrorMessage(r))
      .get();
  client.data = data.list;
}

async function handleClientChangeEnable(row: ListClientResponse, value: boolean) {
  if (store.apiState.service.client.enable.requesting.has(row.id)) {
    return
  }
  const v = await store.service.client.enable({
    id: row.id,
    enabled: value
  }).errorMessage(r => extractErrorMessage(r)).get();
  if (v === undefined) {
    row.enabled = value;
  }
}

function reloadClientData() {
  if (store.apiState.service.client.searchAndPage.requesting.size) {
    return;
  }
  client.page.current = 1;
  loadClientData();
}

function handleClientAdd() {
  clientInfoDesc.value.show = true;
  clientInfoDesc.value.title = "添加连接";
}

async function handleClientDelete(row: ListClientResponse) {
  if (store.apiState.service.client.delete.requesting.has(row.id)) {
    return
  }
  try {
    await store.service.client.delete({id: row.id}).errorMessage((r) => extractErrorMessage(r))
        .get();
    client.data = client.data.filter(item => item.id !== row.id);
  } catch (error) {
    message.error('删除失败')
  }
}

function handleClientPageSizeChange(pageSize: number) {
  client.page.pageSize = pageSize;
  loadClientData()
}

function handleClientEdit(row: ListClientResponse) {
  clientInfoDesc.value.show = true;
  clientInfoDesc.value.title = "修改连接";
  clientInfoDesc.value.data = row;
}

function infoClientSuccess(item: ListClientResponse | null) {
  if (!item) {
    return;
  }
  if (clientInfoDesc.value.data) {
    //替换
    let index = client.data.findIndex((o) => o.id === item.id);
    if (index > -1) {
      client.data[index] = item;
    }
  } else {
    client.page.total += 1;
    const maxPage = Math.ceil(client.page.total / client.page.pageSize) || 1;
    const isLastPage = client.page.current === maxPage;
    const isPageNotFull = client.data.length < client.page.pageSize;
    if (isLastPage && isPageNotFull) {
      client.data.push(item);
    }
  }
  clientInfoDesc.value.show = false;
}

//=================== mapping ===========================
const mappingInfoDesc = ref({
  title: "",
  show: false,
  data: null as ListMappingResponse | null,
});
const mapping = reactive<{
  data: ListMappingResponse[];
  page: ReturnType<typeof createPagination>;
  param: any;
  columns: SuperTableColumn<ListMappingResponse>,
  checkedRowId: number | null,
}>({
  data: [],
  page: createPagination(loadMappingData),
  param: {
    keyword: null,
    enabled: null,
  },
  checkedRowId: null,
  columns: [
    {
      title: '启用',
      key: 'enabled',
      minWidth: 70,
      resizable: true,
    },
    {
      title: 'ID',
      key: 'id',
      minWidth: 80,
      resizable: true,
      hidden: true,
    }, {
      title: '客户id',
      key: 'clientId',
      minWidth: 80,
      resizable: true,
      hidden: true,
    }, {
      title: '客户名称',
      key: 'clientName',
      minWidth: 150,
      resizable: true,
    },
    {
      title: '名称',
      key: 'name',
      minWidth: 150,
      resizable: true,
    }, {
      title: '传输协议',
      key: 'protocol',
      minWidth: 90,
      resizable: true,
    },
    {
      title: '映射端口',
      key: 'listenPort',
      minWidth: 90,
      resizable: true,
    }, {
      title: '目标主机',
      key: 'targetHost',
      minWidth: 170,
      resizable: true,
    }, {
      title: '目标端口',
      key: 'targetPort',
      minWidth: 90,
      resizable: true,
    },
    {
      title: '禁用端口',
      key: 'disabledPorts',
      minWidth: 110,
      resizable: true,
    },
    {
      title: '描述',
      key: 'description',
      width: 150,
      resizable: true,
    }, {
      title: '创建时间',
      key: 'createdAt',
      width: 180,
      resizable: true,
    }, {
      title: '修改时间',
      key: 'updatedAt',
      width: 180,
      resizable: true,
    },
    {
      title: '操作',
      key: 'actions',
      width: 140,
      fixed: 'right',
      align: 'right',
      resizable: true,
    },
  ]
});

async function loadMappingData() {
  if (store.apiState.service.mapping.searchAndPage.requesting.size) {
    return;
  }
  const data = await store.service.mapping.searchAndPage(mapping.page.get({
    ...mapping.param,
    clientId: client.checkedRowId
  }))
      .errorMessage((r) => extractErrorMessage(r))
      .get();
  mapping.data = data.list;
}

async function handleMappingChangeEnable(row: ListMappingResponse, value: boolean) {
  if (store.apiState.service.mapping.enable.requesting.has(row.id)) {
    return
  }
  const v = await store.service.mapping.enable({
    id: row.id,
    enabled: value
  }).errorMessage(r => extractErrorMessage(r)).get();
  if (v === undefined) {
    row.enabled = value;
  }
}

function reloadMappingData() {
  if (store.apiState.service.mapping.searchAndPage.requesting.size) {
    return;
  }
  mapping.page.current = 1;
  loadMappingData();
}

function handleMappingAdd() {
  mappingInfoDesc.value.show = true;
  mappingInfoDesc.value.title = "添加映射";
}

async function handleMappingDelete(row: ListMappingResponse) {
  if (store.apiState.service.mapping.delete.requesting.has(row.id)) {
    return
  }
  try {
    await store.service.mapping.delete({id: row.id}).errorMessage((r) => extractErrorMessage(r))
        .get();
  } catch (error) {
    message.error('删除失败')
  }
}

async function handleMappingStop(row: ListMappingResponse) {
  if (store.apiState.service.mapping.stop.requesting.has(row.id)) {
    return
  }
  try {
    await store.service.mapping.stop({id: row.id}).errorMessage((r) => extractErrorMessage(r))
        .get();
  } catch {
  }
}

async function handleMappingStart(row: ListMappingResponse) {
  if (store.apiState.service.mapping.start.requesting.has(row.id)) {
    return
  }
  try {
    await store.service.mapping.start({id: row.id}).errorMessage((r) => extractErrorMessage(r))
        .get();
  } catch {
  }
}

function handleMappingPageSizeChange(pageSize: number) {
  mapping.page.pageSize = pageSize;
  loadMappingData()
}

function handleMappingEdit(row: ListMappingResponse) {
  mappingInfoDesc.value.show = true;
  mappingInfoDesc.value.title = "修改映射";
  mappingInfoDesc.value.data = row;
}

async function disconnectClient(line: ListClientResponse) {
  if (store.apiState.service.server.disconnect.requesting.has(line.id)) {
    return;
  }
  await store.service.server.disconnect({id: line.id}).errorMessage((r) => extractErrorMessage(r)).get();
}

function infoMappingSuccess(item: ListMappingResponse | null) {
  if (!item) {
    return;
  }
  if (mappingInfoDesc.value.data) {
    //替换
    let index = mapping.data.findIndex((o) => o.id === item.id);
    if (index > -1) {
      mapping.data[index] = item;
    }
  } else {
    mapping.page.total += 1;
    const maxPage = Math.ceil(mapping.page.total / mapping.page.pageSize) || 1;
    const isLastPage = mapping.page.current === maxPage;
    const isPageNotFull = mapping.data.length < mapping.page.pageSize;
    if (isLastPage && isPageNotFull) {
      mapping.data.push(item);
    }
  }
  mappingInfoDesc.value.show = false;
}

function clientRowClassName(row: ListClientResponse) {
  return store.syncData.server.authorized.get(row.id)?.state === runState.running.value
      ? 'running-row'
      : ''
}

function mappingRowClassName(row: ListMappingResponse) {
  return store.syncData.server.authorized.get(row.clientId)?.connected?.get(row.id)?.state === runState.running.value
      ? 'running-row'
      : ''
}

function closeChannel(request: ChannelCloseRequest) {
  store.service.server.closeChannel(request).errorMessage((r) => extractErrorMessage(r)).get();
}

function openChannel(id: number, type: PackageProtocolType) {
  store.service.server.openChannel({id, type}).errorMessage((r) => extractErrorMessage(r)).get();
}

function isChannelClosePending(request: ChannelCloseRequest): boolean {
  const requesting = store.apiState.service.server.closeChannel.requesting
  const {id, detailId} = request

  // 关闭所有已认证连接
  if (requesting.has('0/0') && id >= 0) {
    return true
  }

  // 关闭所有未认证连接
  if (requesting.has('-1/0') && id < 0) {
    return true
  }

  // 当前请求正在执行
  if (requesting.has(channelCloseLoading(request))) {
    return true
  }

  // 关闭指定客户端全部，锁定其单个 Channel
  if (id > 0 && detailId > 0 && requesting.has(`${id}-0`)) {
    return true
  }

  return false
}

onMounted(async () => {
  await loadConfig()
  await loadClientData()
  await loadMappingData()
})
</script>
<template>
  <div class="server-page">
    <!-- 页面标题 -->
    <div class="page-header">
      <div>
        <h2>服务管理</h2>
        <p>管理本机服务端，查看客户端连接与端口映射状态</p>
        <p v-if="store.syncData.server.error" style="font-size: 14px;color:red">{{ store.syncData.server.error }}</p>
      </div>

      <n-space>
        <n-button
            v-if="([runState.idle.value,runState.starting.value] as RunStateType[]).includes(store.syncData.server.state)"
            type="primary"
            :loading="runState.starting.value===store.syncData.server.state||!!store.apiState.service.server.start.requesting.size"
            @click="handleStart"
        >
          <template #icon>
            <n-icon>
              <PlayOutline/>
            </n-icon>
          </template>
          启动服务
        </n-button>
        <n-button
            v-if="([runState.running.value,runState.stopping.value] as RunStateType[]).includes(store.syncData.server.state)"
            type="error"
            :loading="runState.stopping.value===store.syncData.server.state||!!store.apiState.service.server.stop.requesting.size"
            @click="handleStop"
        >
          <template #icon>
            <n-icon>
              <StopOutline/>
            </n-icon>
          </template>
          停止服务
        </n-button>
      </n-space>
    </div>

    <!-- 状态概览 -->
    <n-grid :cols="2" :x-gap="12" :y-gap="12" responsive="screen">
      <n-grid-item>
        <n-card size="small" :content-style="{background:showConfig?'#03a9f426':'#fff',cursor:'pointer'}"
                @click="showConfig = !showConfig">
          <n-statistic label="服务状态">
            <template #default>
              <template v-if="store.syncData.server.state===runState.running.value">
                <div
                    v-for="line in store.syncData.server.addresses.reduce((groups, item) => {
                      const key = `${item.host}:${item.port}`;
                      (groups[key] ??= []).push(item);
                      return groups;
                    }, {} as Record<string, typeof store.syncData.server.addresses>)"
                    :key="`${line[0].host}:${line[0].port}`"
                    style="display: flex; align-items: center; flex-wrap: wrap; gap: 6px; margin-bottom: 6px"
                >
                    <span style="font-size: 20px;">
                      {{
                        line[0].host.includes(':')
                            ? `[${line[0].host}]:${line[0].port}`
                            : `${line[0].host}:${line[0].port}`
                      }}
                    </span>
                  <n-tag
                      v-for="(detail, index) in line"
                      :key="index"
                      size="small"
                      :type="(['warning', 'success', 'primary', 'info'] as const)[index % 4]"
                  >
                    {{ packageProtocolOptions.find(item => item.value === detail.type)?.label ?? '未知' }}
                  </n-tag>
                </div>
              </template>
              <template v-else>
                <n-tag v-for="item in runStateOptions.filter(o=>o.value===store.syncData.server.state)"
                       :color="item.color">
                  {{ item.label }}
                </n-tag>
              </template>
            </template>
          </n-statistic>
        </n-card>
      </n-grid-item>
      <n-grid-item v-if="store.syncData.server.state===runState.running.value">
        <n-card size="small" :content-style="{background:showChannel?'#03a9f426':'#fff',cursor:'pointer'}"
                @click="showChannel = !showChannel">
          <n-statistic label="数据连接(认证/未认证)"
                       :value="[...store.syncData.server.authorized.values()]
  .reduce((total, item) => total + item.channels.size, 0)+'/'+store.syncData.server.unauthorized.size"/>
        </n-card>
      </n-grid-item>

      <!--      <n-grid-item>
              <n-card size="small">
                <n-statistic label="活动映射" :value="mappingCount"/>
              </n-card>
            </n-grid-item>-->
    </n-grid>

    <!-- 服务端配置 -->
    <n-card class="section-card" v-show="showConfig">
      <template #header>
        <div style="display: flex; align-items: center; justify-content: space-between">
          <span style="font-size: 16px;font-weight: bolder">服务端配置</span>
          <n-button @click="loadConfig" :loading="!!store.apiState.service.server.getConfig.requesting.size" type="info">
            刷新
          </n-button>
        </div>
      </template>
      <n-form
          :model="config"
          :rules="rules"
          label-placement="left"
          label-width="110"
          :disabled="store.syncData.server.state!==runState.idle.value"
      >
        <n-form-item label="监听模式" path="mode">
          <n-radio-group v-model:value="config.mode">
            <n-radio
                v-for="item in networkTypeOptions"
                :key="item.value"
                :value="item.value"
                :disabled="!item.enabled"
            >
              {{ item.label }}
            </n-radio>
          </n-radio-group>
        </n-form-item>

        <n-form-item
            v-if="config.mode === networkType.selected.value"
            label="监听地址"
            path="host"
        >
          <n-radio-group v-model:value="config.host">
            <n-radio v-for="item in hostOptions" :value="item.address">
                <span style="display: flex">
                  <span>{{ item.address }}</span>
                  <n-popover trigger="hover">
                    <template #trigger>
                      <n-button type="primary" style="height: unset" :bordered="false" ghost><template #icon><Eye/></template></n-button>
                    </template>
                    <div>
                      <n-descriptions label-placement="left" title="网卡信息" :column="1" size="small">
                          <n-descriptions-item label="网卡名称">{{ item.name }}</n-descriptions-item>
                          <n-descriptions-item label="IP 地址">{{ item.address }}</n-descriptions-item>
                          <n-descriptions-item label="协议版本">IPV{{ item.family }}</n-descriptions-item>
                          <n-descriptions-item label="MAC 地址">{{ item.mac }}</n-descriptions-item>
                          <n-descriptions-item
                              label="是否内部地址">{{ item.internal ? '是' : '否' }}</n-descriptions-item>
                          <n-descriptions-item label="子网掩码">IPV{{ item.netmask }}</n-descriptions-item>
                          <n-descriptions-item label="CIDR 前缀长度">IPV{{ item.cidr }}</n-descriptions-item>
                      </n-descriptions>
                    </div>
                  </n-popover>
                </span>
            </n-radio>
          </n-radio-group>
        </n-form-item>

        <n-form-item label="监听端口" path="port">
          <n-input-number
              v-model:value="config.port"
              :min="1"
              :max="65535"
              :precision="0"
              class="full-width"
              placeholder="请输入监听端口"
          />
        </n-form-item>
        <div class="form-footer">
          <div style="text-align: right;width: 100%">
            <div v-if="store.syncData.server.state!==runState.idle.value"
                 style="font-size: 14px;color: #a4a4a4;text-align: left">
              服务运行期间不能修改监听配置，请先停止服务。
            </div>
            <n-button
                type="primary"
                :disabled="store.syncData.server.state!==runState.idle.value"
                :loading="!!store.apiState.service.server.saveConfig.requesting.size"
                @click="handleSave"
            >
              保存
            </n-button>
          </div>
        </div>
      </n-form>
    </n-card>
    <n-card class="section-card" v-show="showChannel">
      <template #header>
        <span>数据连接信息</span>
      </template>
      <div style="font-weight: bolder;font-size: 16px">未认证连接
        <n-button size="small" type="error" quaternary
                  :disabled="isChannelClosePending({ id: -1, detailId: 0 })||!store.syncData.server.unauthorized.size"
                  :loading="store.apiState.service.server.closeChannel.requesting.has(channelCloseLoading({ id: -1, detailId: 0 }))"
                  @click="closeChannel({ id: -1, detailId: 0 })">关闭全部
        </n-button>
      </div>
      <n-list v-if="store.syncData.server.unauthorized.size">
        <n-list-item
            v-for="[key, line] in store.syncData.server.unauthorized"
            :key="key"
        >
          <n-flex align="center">
            <n-text depth="3">#{{ key }}</n-text>
            <n-text>
              {{
                line.remoteAddress.host.includes(':')
                    ? `[${line.remoteAddress.host}]:${line.remoteAddress.port}`
                    : `${line.remoteAddress.host}:${line.remoteAddress.port}`
              }}
            </n-text>
            <n-tag size="small" type="warning">
              {{ unauthorizedOptions.find(item => item.value === line.state)?.label ?? '未知' }}
            </n-tag>
            <n-text depth="3" style="font-size: 12px">
              {{ formatDateTime(line.createTime) }}
            </n-text>
          </n-flex>
          <template #suffix>
            <n-button type="error" quaternary :disabled="isChannelClosePending({ id: -1, detailId: line.contextId })"
                      :loading="store.apiState.service.server.closeChannel.requesting.has(channelCloseLoading({ id: -1, detailId:  line.contextId  }))"
                      @click="closeChannel({ id: -1, detailId: line.contextId })">关闭</n-button>
          </template>
        </n-list-item>
      </n-list>
      <div style="font-weight: bolder;font-size: 16px">已认证连接
        <n-button size="small" type="error" quaternary :disabled="[...store.syncData.server.authorized.values()]
  .reduce((total, item) => total + item.channels.size, 0)<=0||isChannelClosePending({ id: 0, detailId: 0 })"
                  @click="()=>closeChannel({id:0,detailId:0})"
                  :loading="store.apiState.service.server.closeChannel.requesting.has(channelCloseLoading({ id: 0, detailId: 0 }))">
          关闭全部
        </n-button>
      </div>
      <n-list v-if="store.syncData.server.authorized.size>0">
        <n-list-item v-for="line in [...store.syncData.server.authorized.values()]"
                     :key="line.id">
          <n-flex vertical :size="8">
            <!-- 数据连接 -->
            <n-list hoverable>
              <template #header>
                <n-flex align="center">
                  <n-text strong>客户端 #{{ line.id }}</n-text>
                  <n-tag size="small" type="success">
                    {{ runStateOptions.find(item => item.value === line.state)?.label ?? '未知' }}
                  </n-tag>
                  <n-text depth="3">
                    {{ line.channels.size }} 个数据连接
                  </n-text>
                  <n-button size="small" type="error" quaternary
                            @click="()=>closeChannel({id:line.id,detailId:0})"
                            :disabled="isChannelClosePending({id:line.id,detailId:0})"
                            :loading="store.apiState.service.server.closeChannel.requesting.has( channelCloseLoading({id:line.id,detailId:0}) )"
                  >
                    关闭全部
                  </n-button>
                  <n-dropdown :options="packageProtocolOptions"
                              @select="(_,option)=>openChannel(line.id,option.value as PackageProtocolType)">
                    <n-button size="small" type="info" quaternary>新建</n-button>
                  </n-dropdown>
                </n-flex>
              </template>
              <n-list-item
                  v-for="[id, channel] in line.channels"
                  :key="id"
              >
                <n-flex align="center" :wrap="true">
                  <n-text depth="3">#{{ id }}</n-text>

                  <n-text>
                    {{
                      channel.remoteAddress.host.includes(':')
                          ? `[${channel.remoteAddress.host}]:${channel.remoteAddress.port}`
                          : `${channel.remoteAddress.host}:${channel.remoteAddress.port}`
                    }}
                  </n-text>

                  <n-tag size="small" type="info">
                    {{ packageProtocolOptions.find(item => item.value === channel.type)?.label ?? '未知' }}
                  </n-tag>

                  <n-tag size="small" type="success">
                    {{ runStateOptions.find(item => item.value === channel.state)?.label ?? '未知' }}
                  </n-tag>

                  <n-text depth="3" style="font-size: 12px">
                    创建：{{ formatDateTime(channel.createTime) }}
                  </n-text>

                  <n-text depth="3" style="font-size: 12px">
                    最近活动：{{ formatDateTime(channel.lastRequestTime) }}
                  </n-text>
                </n-flex>
                <template #suffix>
                  <n-button quaternary type="error" @click="()=>closeChannel({id:line.id,detailId:id})"
                            :disabled="isChannelClosePending({id:line.id,detailId:id})"
                            :loading="store.apiState.service.server.closeChannel.requesting.has( channelCloseLoading({id:line.id,detailId:id}) )">
                    关闭
                  </n-button>
                </template>
              </n-list-item>
            </n-list>
          </n-flex>
        </n-list-item>
      </n-list>
    </n-card>
    <!-- 在线连接 -->
    <n-card class="section-card">
      <template #header>
        <div style=" display: flex; align-items: center; flex-wrap: wrap; gap: 8px;">
          <span>客户端</span>
          <n-input style="max-width: 250px" placeholder="关键字"
                   v-model:value="client.param.keyword"></n-input>
          <n-select v-model="client.param.enabled" :clearable="true" style="width: 70px;display: inline-block"
                    :options="[ { label: '开', value: 'true' }, { label: '关', value: 'false' }, ]"
                    placeholder="启用"
                    @update:value="value => client.param.enabled = value === null||value===undefined ? value : value === 'true'">
          </n-select>
          <n-button type="info" quaternary @click="reloadClientData">查询</n-button>
        </div>
      </template>
      <template #header-extra>
        <ColumnVisibility :columns="client.columns"/>
        <n-button type="primary" quaternary @click="handleClientAdd">新增</n-button>
      </template>

      <SupperTable
          :columns="client.columns.filter((item:SuperTableColumn<ListClientResponse>)=>!item.hidden)"
          :data="client.data"
          :bordered="false"
          :single-line="false"
          :row-class-name="clientRowClassName"
      >
        <template #render="{row,column}">
          <template v-if="column.key==='selection'">
            <n-radio
                :value="row.id"
                :checked="client.checkedRowId === row.id"
                @click.prevent=" client.checkedRowId = client.checkedRowId === row.id ? null : row.id"
            />
          </template>
          <template v-if="column.key==='enabled'">
            <n-switch :value="row.enabled" @update:value="(value)=>handleClientChangeEnable(row,value)"
                      :loading="store.apiState.service.client.enable.requesting.has(row.id)"
                      :disabled="store.syncData.server.authorized.get(row.id)?.state===runState.running.value">
              <template #checked>
                开
              </template>
              <template #unchecked>
                关
              </template>
            </n-switch>
          </template>
          <template v-else-if="column.key==='token'">
            <SensitiveText :value="row.token" :max="8" />
          </template>
          <template v-else-if="column.key==='createdAt'||column.key==='updatedAt'">
            {{ formatDateTime(row.createdAt) }}
          </template>
          <template v-else-if="column.key==='updatedAt'">
            {{ formatDateTime(row.updatedAt) }}
          </template>
          <template v-else-if="column.key==='actions'">
            <template
                v-if="(store.syncData.server.authorized.get(row.id)?.state??runState.idle.value)===runState.idle.value">
              <n-button type="info" quaternary @click="()=>handleClientEdit(row)">编辑</n-button>
              <n-popconfirm
                  @positive-click="()=>handleClientDelete(row)"
              >
                <template #trigger>
                  <n-button type="error" quaternary>删除</n-button>
                </template>
                删除后对应用户将无法连接,确定要删除吗?
              </n-popconfirm>
            </template>
            <template
                v-else-if="(store.syncData.server.authorized.get(row.id)?.state??runState.running.value)===runState.running.value">
              <n-popconfirm @positive-click="()=>disconnectClient(row)">
                <template #trigger>
                  <n-button type="error" quaternary
                            :loading="store.apiState.service.server.disconnect.requesting.has(row.id)">断开
                  </n-button>
                </template>
                断开用户连接同时会停止对应用户的映射服务,确定断开吗?
              </n-popconfirm>
            </template>
          </template>
          <template v-else>
            {{ row[column.key as keyof ListClientResponse] }}
          </template>
        </template>
      </SupperTable>
      <div style="margin-block-start: 4px">
        <n-pagination
            v-model:page="client.page.current"
            v-model:page-size="client.page.pageSize"
            :item-count="client.page.total"
            show-size-picker
            :page-sizes="client.page.pageSizes"
            @update:page="loadConfig"
            @update:page-size="handleClientPageSizeChange"
        />
      </div>
    </n-card>
    <n-card class="section-card">
      <template #header>
        <div style=" display: flex; align-items: center; flex-wrap: wrap; gap: 8px;">
          <span>端口映射</span>
          <n-input style="max-width: 250px" placeholder="关键字"
                   v-model:value="mapping.param.keyword"></n-input>
          <n-select v-model="mapping.param.enabled" :clearable="true" style="width: 70px;display: inline-block"
                    placeholder="启用"
                    :options="[ { label: '开', value: 'true' }, { label: '关', value: 'false' }, ]"
                    @update:value="value => mapping.param.enabled = value === null||value===undefined ? value : value === 'true'">
          </n-select>
          <n-button type="info" quaternary @click="reloadMappingData">查询</n-button>
        </div>
      </template>
      <template #header-extra>
        <ColumnVisibility :columns="mapping.columns"/>
        <n-tooltip :disabled="!!client.checkedRowId">
          <template #trigger>
            <n-button type="primary" quaternary @click="handleMappingAdd" :disabled="!client.checkedRowId">新增
            </n-button>
          </template>
          请先选中客户端数据行
        </n-tooltip>
      </template>

      <SupperTable
          :columns="mapping.columns.filter((item:SuperTableColumn<ListMappingResponse>)=>!item.hidden)"
          :data="mapping.data"
          :bordered="false"
          :single-line="false"
          :row-class-name="mappingRowClassName"
      >
        <template #render="{row,column}">
          <template v-if="column.key==='enabled'">
            <n-switch :value="row.enabled" @update:value="(value)=>handleMappingChangeEnable(row,value)"
                      :loading="store.apiState.service.mapping.enable.requesting.has(row.id)"
                      :disabled="store.syncData.server.authorized.get(row.clientId)?.connected?.get(row.id)?.state===runState.running.value">
              <template #checked>
                开
              </template>
              <template #unchecked>
                关
              </template>
            </n-switch>
          </template>
          <template v-else-if="column.key==='createdAt'">
            {{ formatDateTime(row.createdAt) }}
          </template>
          <template v-else-if="column.key==='listenPort'">
            <span
                style="color: green;font-weight: bolder"
                v-if="row.listenPort===0&&store.syncData.server.authorized.get(row.clientId)?.connected?.get(row.id)?.state=== runState.running.value">
              {{ store.syncData.server.authorized.get(row.clientId)?.connected?.get(row.id)?.runningPort }}
            </span>
            <span v-else>{{ row.listenPort }}</span>
          </template>
          <template v-else-if="column.key==='protocol'">
            {{ transportProtocolOptions.find(item => item.value === row.protocol)?.label ?? '未知' }}
          </template>
          <template v-else-if="column.key==='updatedAt'">
            {{ formatDateTime(row.updatedAt) }}
          </template>
          <template v-else-if="column.key==='actions'">
            <template
                v-if="(store.syncData.server.authorized.get(row.clientId)?.connected?.get(row.id)?.state??runState.idle.value)===runState.idle.value">
              <n-button type="info" quaternary @click="()=>handleMappingEdit(row)">编辑</n-button>
              <n-button type="warning" quaternary @click="()=>handleMappingStart(row)"
                        v-if="(store.syncData.server.authorized.get(row.clientId)?.state??runState.idle.value)===runState.running.value">
                启动
              </n-button>
              <n-popconfirm
                  @positive-click="()=>handleMappingDelete(row)"
              >
                <template #trigger>
                  <n-button type="error" quaternary>删除</n-button>
                </template>
                删除后对应用户将无法连接,确定要删除吗?
              </n-popconfirm>
            </template>
            <template
                v-else-if="(store.syncData.server.authorized.get(row.clientId)?.connected?.get(row.id)?.state??runState.running.value)===runState.running.value">
              <n-popconfirm
                  @positive-click="()=>handleMappingStop(row)"
              >
                <template #trigger>
                  <n-button type="error" quaternary>停止</n-button>
                </template>
                暴露服务和映射服务将会中断,确认停止吗
              </n-popconfirm>
            </template>
          </template>
          <template v-else>
            {{ row[column.key as keyof ListMappingResponse] }}
          </template>
        </template>
      </SupperTable>
      <div style="margin-block-start: 4px">
        <n-pagination
            v-model:page="mapping.page.current"
            v-model:page-size="mapping.page.pageSize"
            :item-count="mapping.page.total"
            show-size-picker
            :page-sizes="mapping.page.pageSizes"
            @update:page="loadConfig"
            @update:page-size="handleMappingPageSizeChange"
        />
      </div>
    </n-card>
    <NDrawer
        v-model:show="clientInfoDesc.show"
        placement="right"
        :width="'50%'"
        :to="'.'+contentContainer"
        :auto-focus="false"
    >
      <NDrawerContent :title="clientInfoDesc.title" closable>
        <Detail
            :data="clientInfoDesc.data"
            @success="infoClientSuccess"
            @close="()=>clientInfoDesc.show = false"
        />
      </NDrawerContent>
    </NDrawer>
    <NDrawer
        v-model:show="mappingInfoDesc.show"
        placement="right"
        :width="'50%'"
        :to="'.'+contentContainer"
        :auto-focus="false"
    >
      <NDrawerContent :title="mappingInfoDesc.title" closable>
        <MappingDetail
            :from-client="false"
            :data="mappingInfoDesc.data"
            :clientId="client.checkedRowId"
            @success="infoMappingSuccess"
            @close="()=>mappingInfoDesc.show = false"
        />
      </NDrawerContent>
    </NDrawer>
  </div>
</template>
<style scoped>
.server-page {
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-width: 0;
  padding: 20px;
}

.page-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

.page-header h2 {
  margin: 0;
  font-size: 22px;
  font-weight: 600;
}

.page-header p {
  margin: 8px 0 0;
  font-size: 13px;
}

.section-card {
  min-width: 0;
}

.full-width {
  width: 100%;
}

.form-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding-top: 8px;
}

</style>
