<script setup lang="ts">
import { watch } from 'vue';
import { lockModalScroll, useEscapeKey } from '@/composables/useModal';

const props = defineProps<{
  open: boolean;
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  danger?: boolean;
  loading?: boolean;
}>();

const emit = defineEmits<{
  confirm: [];
  cancel: [];
}>();

let releaseLock: (() => void) | null = null;

function syncLock(open: boolean): void {
  if (open && !releaseLock) {
    releaseLock = lockModalScroll();
  } else if (!open && releaseLock) {
    releaseLock();
    releaseLock = null;
  }
}

watch(
  () => props.open,
  (open) => syncLock(open),
  { immediate: true }
);

useEscapeKey(
  () => emit('cancel'),
  () => props.open
);

function onBackdropClick(event: MouseEvent): void {
  if (event.target === event.currentTarget && !props.loading) {
    emit('cancel');
  }
}
</script>

<template>
  <Teleport to="body">
    <Transition name="ak-modal-pop">
      <div
        v-if="open"
        class="ak-modal-backdrop"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ak-confirm-modal-title"
        @click="onBackdropClick"
      >
        <div class="ak-modal is-sm" @click.stop>
          <div class="ak-modal-head">
            <div class="ak-modal-titles">
              <h2 id="ak-confirm-modal-title" class="ak-modal-title">{{ title }}</h2>
            </div>
            <button
              type="button"
              class="ak-icon-btn is-sm"
              aria-label="关闭"
              :disabled="loading"
              @click="emit('cancel')"
            >
              <i class="ak-ico is-sm ak-ico-x" aria-hidden="true"></i>
            </button>
          </div>
          <div class="ak-modal-body">
            <p>{{ message }}</p>
          </div>
          <div class="ak-modal-foot">
            <button type="button" class="ak-btn" :disabled="loading" @click="emit('cancel')">
              {{ cancelText || '取消' }}
            </button>
            <button
              type="button"
              class="ak-btn"
              :class="danger ? 'is-danger-solid' : 'is-primary'"
              :disabled="loading"
              @click="emit('confirm')"
            >
              <i v-if="loading" class="ak-ico is-sm ak-spin ak-ico-loader" aria-hidden="true"></i>
              {{ confirmText || '确认' }}
            </button>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>
