<script setup lang="ts">
defineProps<{
  open: boolean;
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  danger?: boolean;
  loading?: boolean;
}>();

defineEmits<{
  confirm: [];
  cancel: [];
}>();
</script>

<template>
  <div v-if="open" class="ak-modal-backdrop" role="dialog" aria-modal="true">
    <div class="ak-modal is-sm">
      <div class="ak-modal-head">
        <div class="ak-modal-titles"><h2 class="ak-modal-title">{{ title }}</h2></div>
      </div>
      <div class="ak-modal-body"><p>{{ message }}</p></div>
      <div class="ak-modal-foot">
        <button type="button" class="ak-btn" @click="$emit('cancel')">{{ cancelText || '取消' }}</button>
        <button type="button" class="ak-btn" :class="danger ? 'is-danger-solid' : 'is-primary'" :disabled="loading" @click="$emit('confirm')">
          {{ confirmText || '确认' }}
        </button>
      </div>
    </div>
  </div>
</template>
