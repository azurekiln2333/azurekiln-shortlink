<script setup lang="ts">
export interface LinePointInput {
  label: string;
  value: number;
}

defineProps<{
  title: string;
  points: LinePointInput[];
  unit?: string;
  emptyText?: string;
}>();
</script>

<template>
  <section class="ak-chart-card">
    <div class="ak-chart-head"><h3 class="ak-chart-title">{{ title }}</h3></div>
    <div v-if="!points.length" class="ak-chart-empty">{{ emptyText || '暂无数据' }}</div>
    <div v-else>{{ points.length }} points</div>
  </section>
</template>
