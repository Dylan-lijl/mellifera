<script setup lang="ts">
import {computed, ref} from 'vue'

const props = withDefaults(defineProps<{
  value: string | number
  start?: number
  end?: number
  placeholder?: string
  max?: number
}>(), {
  start: 2,
  end: 2,
  placeholder: '*',
})

const visible = ref(false)

const displayValue = computed(() => {
  const value = String(props.value)

  if (visible.value || value.length <= props.start + props.end) {
    return value
  }

  const prefix = value.slice(0, props.start)
  const suffix = props.end > 0 ? value.slice(-props.end) : ''
  const maskLength = value.length - props.start - props.end
  return prefix + '*'.repeat(props.max ?? maskLength) + suffix
})
</script>

<template>
  <span
      class="sensitive-text"
      @click="visible = !visible"
  >
    {{ displayValue }}
  </span>
</template>

<style scoped>
.sensitive-text {
  cursor: pointer;
}
</style>
