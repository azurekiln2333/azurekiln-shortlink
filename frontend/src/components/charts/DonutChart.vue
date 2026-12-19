<script setup lang="ts">
export interface DonutSegmentInput {
  label: string;
  value: number;
  color?: string;
}

defineProps<{
  title: string;
  items: DonutSegmentInput[];
  totalLabel?: string;
  emptyText?: string;
}>();
</script>

<template>
  <section class="ak-chart-card">
    <div class="ak-chart-head"><h3 class="ak-chart-title">{{ title }}</h3></div>
    <div v-if="!items.length" class="ak-chart-empty">{{ emptyText || '暂无数据' }}</div>
    <div v-else>{{ items.length }} items</div>
  </section>
</template>
