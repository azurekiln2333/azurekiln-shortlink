<script setup lang="ts">
withDefaults(
  defineProps<{
    tone?: 'primary' | 'success' | 'warning' | 'danger' | 'neutral' | 'violet' | 'sky';
    label: string;
    dot?: boolean;
  }>(),
  { tone: 'neutral', dot: false }
);
</script>

<template>
  <span class="ak-badge" :class="tone && tone !== 'neutral' ? `is-${tone}` : ''">
    <span v-if="dot" class="ak-badge-dot" aria-hidden="true"></span>
    {{ label }}
  </span>
</template>
