<script setup lang="ts">
import { computed, ref } from 'vue';

export interface DonutSegmentInput {
  label: string;
  value: number;
  color?: string;
}

const props = defineProps<{
  title: string;
  items: DonutSegmentInput[];
  totalLabel?: string;
  emptyText?: string;
}>();

const PALETTE = [
  'var(--ak-chart-primary)',
  'var(--ak-chart-success)',
  'var(--ak-chart-warning)',
  'var(--ak-chart-danger)',
  'var(--ak-chart-violet)',
  'var(--ak-chart-sky)',
  'var(--ak-chart-idle)',
];

const RADIUS = 46;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

const activeIndex = ref<number | null>(null);

interface Segment {
  label: string;
  value: number;
  color: string;
  percent: number;
  dash: string;
  offset: number;
}

const segments = computed<Segment[]>(() => {
  const usable = props.items.filter((item) => Number.isFinite(item.value) && item.value > 0);
  const total = usable.reduce((sum, item) => sum + item.value, 0);
  let consumed = 0;
  return usable.map((item, index) => {
    const percent = total > 0 ? (item.value / total) * 100 : 0;
    const length = (percent / 100) * CIRCUMFERENCE;
    const offset = -((consumed / 100) * CIRCUMFERENCE);
    consumed += percent;
    return {
      label: item.label,
      value: item.value,
      color: item.color || PALETTE[index % PALETTE.length],
      percent,
      dash: `${length} ${CIRCUMFERENCE}`,
      offset,
    };
  });
});

const total = computed(() => segments.value.reduce((sum, item) => sum + item.value, 0));

const centerValue = computed(() => (activeIndex.value === null ? total.value : segments.value[activeIndex.value]?.value ?? 0));

const centerLabel = computed(() =>
  activeIndex.value === null
    ? props.totalLabel || '总计'
    : `${segments.value[activeIndex.value]?.label ?? ''} · ${formatPercent(segments.value[activeIndex.value]?.percent ?? 0)}`
);

function formatPercent(percent: number): string {
  if (!Number.isFinite(percent)) return '0%';
  const rounded = percent >= 10 ? Math.round(percent) : Math.round(percent * 10) / 10;
  return `${rounded}%`;
}

function formatValue(value: number): string {
  return new Intl.NumberFormat('zh-CN').format(value);
}

function highlight(index: number | null): void {
  activeIndex.value = index;
}

function toggle(index: number): void {
  activeIndex.value = activeIndex.value === index ? null : index;
}
</script>

<template>
  <section class="ak-chart-card">
    <div class="ak-chart-head">
      <h3 class="ak-chart-title">{{ title }}</h3>
      <span v-if="total > 0" class="ak-chart-unit">共 {{ formatValue(total) }} 项</span>
    </div>

    <div v-if="!segments.length" class="ak-chart-empty">{{ emptyText || '暂无数据' }}</div>

    <div v-else class="ak-donut">
      <div class="ak-donut-svg-wrap">
        <svg viewBox="0 0 120 120" role="img" :aria-label="title">
          <circle class="ak-donut-track" cx="60" cy="60" :r="RADIUS" />
          <circle
            v-for="(segment, index) in segments"
            :key="segment.label"
            class="ak-donut-seg"
            :class="{
              'is-active': activeIndex === index,
              'is-dimmed': activeIndex !== null && activeIndex !== index,
            }"
            cx="60"
            cy="60"
            :r="RADIUS"
            :stroke="segment.color"
            :stroke-dasharray="segment.dash"
            :stroke-dashoffset="segment.offset"
            transform="rotate(-90 60 60)"
            @mouseenter="highlight(index)"
            @mouseleave="highlight(null)"
            @focus="highlight(index)"
            @blur="highlight(null)"
          >
            <title>{{ segment.label }}：{{ formatValue(segment.value) }}（{{ formatPercent(segment.percent) }}）</title>
          </circle>
        </svg>
        <div class="ak-donut-center">
          <span class="ak-donut-total">{{ formatValue(centerValue) }}</span>
          <span class="ak-donut-label">{{ centerLabel }}</span>
        </div>
      </div>

      <ul class="ak-donut-legend">
        <li v-for="(segment, index) in segments" :key="`legend-${segment.label}`">
          <button
            type="button"
            :class="{ 'is-active': activeIndex === index }"
            :aria-pressed="activeIndex === index"
            @mouseenter="highlight(index)"
            @mouseleave="highlight(null)"
            @focus="highlight(index)"
            @blur="highlight(null)"
            @click="toggle(index)"
          >
            <span class="ak-swatch" :style="{ '--ak-seg-color': segment.color }" aria-hidden="true"></span>
            <span class="ak-donut-legend-label">{{ segment.label }}</span>
            <span class="ak-donut-legend-val">{{ formatValue(segment.value) }}</span>
            <span class="ak-donut-legend-pct">{{ formatPercent(segment.percent) }}</span>
          </button>
        </li>
      </ul>
    </div>
  </section>
</template>
