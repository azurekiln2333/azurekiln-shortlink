<script setup lang="ts">
import { useToast } from '@/composables/useAppState';

const { toasts, dismiss } = useToast();

const toneIcons: Record<string, string> = {
  info: 'info',
  success: 'check-circle',
  warning: 'alert',
  danger: 'x-circle',
};
</script>

<template>
  <TransitionGroup tag="div" name="ak-toast-slide" class="ak-toasts" aria-live="polite">
    <div
      v-for="t in toasts"
      :key="t.id"
      class="ak-toast"
      :class="`is-${t.tone}`"
      role="status"
    >
      <i
        class="ak-ico is-lg ak-toast-icon"
        :class="`ak-ico-${toneIcons[t.tone] || 'info'}`"
        aria-hidden="true"
      ></i>
      <span class="ak-grow">{{ t.message }}</span>
      <button
        type="button"
        class="ak-icon-btn is-sm"
        aria-label="关闭通知"
        @click="dismiss(t.id)"
      >
        <i class="ak-ico is-sm ak-ico-x" aria-hidden="true"></i>
      </button>
    </div>
  </TransitionGroup>
</template>
