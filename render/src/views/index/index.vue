<script setup lang="ts">
import {computed} from "vue";
import {NCard, NTag, NEmpty, NStatistic, NGrid, NGridItem} from "naive-ui";
import {useStore} from "@/store";
import {formatAddress} from "@mellifera/common/util";
import {runState, runStateOptions} from "@mellifera/common/constant";

const store = useStore();

const connections = computed(() =>
    [...store.syncData.connection.details.entries()].map(([id, value]) => ({
      id,
      address: formatAddress(
          value.localAddress.host,
          value.localAddress.port
      ),
      state: value.state,
      channels: value.channels.size,
      connected: value.connected.size
    }))
);

const serviceState = computed(() =>
    runStateOptions.find(
        item => item.value === store.syncData.server.state
    ) ?? runState.idle
);

const serviceStateType = computed(() => {
  switch (serviceState.value.value) {
    case runState.running.value:
      return "success";
    case runState.starting.value:
    case runState.stopping.value:
      return "warning";
    default:
      return "default";
  }
});

const authorizedCount = computed(() =>
    store.syncData.server.authorized.size
);

const unauthorizedCount = computed(() =>
    store.syncData.server.unauthorized.size
);

</script>

<template>
  <div class="overview">
    <!-- 连接 -->
    <n-card title="连接" size="small">
      <template #header-extra>
        <n-tag size="small" round>
          {{ connections.length }} 个
        </n-tag>
      </template>

      <n-empty
          v-if="connections.length === 0"
          description="暂无连接"
          size="small"
      />

      <div v-else class="connection-list">
        <div
            v-for="item in connections"
            :key="item.id"
            class="connection-item"
        >
          <div class="address">
            {{ item.address }}
          </div>

          <div class="connection-stats">
            <span>状态 <b>{{ (runStateOptions.find(obj => obj.value === item.state)?.label) ?? runState.idle.label}}</b></span>
            <span>通道 <b>{{ item.channels }}</b></span>
            <span>已连接 <b>{{ item.connected }}</b></span>
          </div>
        </div>
      </div>
    </n-card>

    <!-- 服务 -->
    <n-card title="服务" size="small">
      <template #header-extra>
        <n-tag :type="serviceStateType" size="small" round>
          {{ serviceState.label }}
        </n-tag>
      </template>

      <n-grid :cols="2" :x-gap="16">
        <n-grid-item>
          <n-statistic
              label="已认证连接"
              :value="authorizedCount"
          />
        </n-grid-item>

        <n-grid-item>
          <n-statistic
              label="未认证连接"
              :value="unauthorizedCount"
          />
        </n-grid-item>
      </n-grid>
    </n-card>
  </div>
</template>

<style scoped lang="less">
.overview {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  align-items: start;
  gap: 16px;
  padding: 16px;
}

.connection-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.connection-item {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px;
  border: 1px solid rgba(128, 128, 128, 0.2);
  border-radius: 6px;
  transition: background-color 0.2s;

  &:hover {
    background-color: rgba(128, 128, 128, 0.06);
  }
}

.address {
  display: flex;
  align-items: center;
  gap: 8px;
  font-weight: 600;
  overflow-wrap: anywhere;
}

.status-dot {
  width: 8px;
  height: 8px;
  flex-shrink: 0;
  border-radius: 50%;

  &.active {
    background-color: #18a058;
  }
}

.connection-stats {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
  font-size: 13px;
  color: #888;

  b {
    margin-left: 4px;
    color: inherit;
  }
}

@media (max-width: 800px) {
  .overview {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>