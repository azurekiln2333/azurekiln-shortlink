<script setup lang="ts">
import { useToast } from '@/composables/useAppState';

const { toasts, dismiss } = useToast();
</script>

<template>
  <div class="ak-toasts" aria-live="polite">
    <div v-for="t in toasts" :key="t.id" class="ak-toast" :class="`is-${t.tone}`">
      <span>{{ t.message }}</span>
      <button type="button" class="ak-status-close" aria-label="关闭" @click="dismiss(t.id)">×</button>
    </div>
  </div>
</template>
