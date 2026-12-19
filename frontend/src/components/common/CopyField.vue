<script setup lang="ts">
import { ref } from 'vue';

const props = defineProps<{
  value: string;
  label?: string;
  monospace?: boolean;
}>();

const copied = ref(false);
async function copy(): Promise<void> {
  await navigator.clipboard.writeText(props.value);
  copied.value = true;
  setTimeout(() => { copied.value = false; }, 1600);
}
</script>

<template>
  <div class="ak-input-affix">
    <input class="ak-input" :class="{ 'is-mono': monospace }" readonly :value="value" :aria-label="label || '可复制内容'" />
    <button type="button" class="ak-btn is-primary" @click="copy">{{ copied ? '已复制' : '复制' }}</button>
  </div>
</template>
