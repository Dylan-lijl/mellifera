<script setup lang="ts">
import {computed, ref} from 'vue';

const props = defineProps<{
  modelValue: number;
  disabled?: boolean;
}>();

const emit = defineEmits<{
  'update:modelValue': [value: number];
}>();

const mode = ref<'parts' | 'milliseconds'>('parts');

const units = [
  {key: 'hour', label: '时', factor: 3600000},
  {key: 'minute', label: '分', factor: 60000},
  {key: 'second', label: '秒', factor: 1000},
  {key: 'millisecond', label: '毫秒', factor: 1}
] as const;

type UnitKey = typeof units[number]['key'];

const values = computed(() => {
  let remaining = Math.max(0, Math.floor(props.modelValue || 0));

  return Object.fromEntries(
      units.map(unit => {
        const value = Math.floor(remaining / unit.factor);
        remaining %= unit.factor;
        return [unit.key, value];
      })
  ) as Record<UnitKey, number>;
});

function update(key: UnitKey, value: number | null) {
  const next = Math.max(0, Math.floor(value ?? 0));

  const total = units.reduce((sum, unit) => {
    return sum + (
        unit.key === key ? next : values.value[unit.key]
    ) * unit.factor;
  }, 0);

  emit('update:modelValue', total);
}

const milliseconds = computed({
  get: () => props.modelValue,
  set: value => {
    emit('update:modelValue', Math.max(0, Math.floor(value ?? 0)));
  }
});
</script>

<template>
  <div class="timeout-input">
    <slot name="prefix" />
    <template v-if="mode === 'parts'">
      <div v-for="unit in units" :key="unit.key" class="timeout-item">
        <n-input-number
            :value="values[unit.key]"
            :style="{ width: `${Math.max(String(values[unit.key]).length, 2)}ch`, flex: '0 0 auto',margin:'0px 4px',textAlign:'center' }"
            :min="0"
            :show-button="false"
            :bordered="false"
            @update:value="value => update(unit.key, value)"
        />
        <span>{{ unit.label }}</span>
      </div>
    </template>

    <n-input-number
        v-else
        v-model:value="milliseconds"
        :min="0"
        :precision="0"
        :disabled="disabled"
        :show-button="false"
        placeholder="请输入毫秒数"
    />

    <n-button
        quaternary
        type="info"
        size="small"
        :disabled="disabled"
        @click="mode = mode === 'parts' ? 'milliseconds' : 'parts'"
    >
      {{ mode === 'parts' ? '毫秒输入' : '分段输入' }}
    </n-button>
    <slot name="suffix" />
  </div>
</template>

<style scoped lang="less">
.timeout-input {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;

  .timeout-item {
    display: inline-flex;
    align-items: center;
    gap: 4px;

    :deep(.n-input-number) {
      min-width: 2ch;
      border-bottom: 2px solid #999;
      box-sizing: border-box;
      transition: border-bottom-width 0.15s ease;

      &:focus-within {
        border-bottom: 2px solid #18a058;
      }
    }

    :deep(.n-input .n-input-wrapper) {
      padding: 0;
      --n-height: auto;
    }

    :deep(.n-input__input-el) {
      min-width: 0;
      padding: 0;
      text-align: center;
    }
  }
}
</style>
