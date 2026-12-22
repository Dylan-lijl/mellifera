<script setup lang="ts" generic="T extends { id: string | number }">
import { computed, useAttrs, useSlots, renderSlot } from 'vue'
import { NDataTable } from 'naive-ui'
import type { SuperTableColumn } from '@/types'

defineOptions({
  inheritAttrs: false,
})

const props = defineProps<{
  columns: SuperTableColumn<T>
  data: T[]
  rowKey?: (row: T) => string | number
}>()

defineSlots<{
  render?: (props: {
    row: T
    index: number
    column: SuperTableColumn<T>
  }) => any
}>()

const attrs = useAttrs()
const slots = useSlots()

const columns = computed<SuperTableColumn<T>>(() =>
    props.columns.map((column: SuperTableColumn<T>) => ({
      ...column,
      render: (row: T, index: number) => {
        if (typeof column.render === 'function') {
          return column.render(row, index)
        }

        if (slots.render) {
          const result = slots.render({ row, index, column })

          if (result != null) return result
        }

        return column.key != null ? (row as any)[column.key] : null
      },
    })),
)

const forwardedSlots = computed(() =>
    Object.keys(slots).filter(name => name !== 'render'),
)
</script>

<template>
  <n-data-table
      v-bind="attrs"
      :columns="columns"
      :data="data"
      :row-key="rowKey ?? ((row: T) => row.id)"
  >
    <template
        v-for="name in forwardedSlots"
        #[name]="slotProps"
    >
      <component
          :is="() => renderSlot(slots, name, slotProps ?? {})"
      />
    </template>
  </n-data-table>
</template>