<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';

export interface LinePointInput {
  label: string;
  value: number;
}

const props = defineProps<{
  title: string;
  points: LinePointInput[];
  unit?: string;
  emptyText?: string;
}>();

const CHART_HEIGHT = 170;
const PAD = { top: 14, right: 12, bottom: 22, left: 38 };

const wrapRef = ref<HTMLElement | null>(null);
const width = ref(640);
const activeIndex = ref<number | null>(null);
let observer: ResizeObserver | null = null;

function syncWidth(): void {
  const el = wrapRef.value;
  const measured = el ? el.clientWidth : 0;
  if (measured > 0) {
    width.value = measured;
  }
}

onMounted(() => {
  syncWidth();
  if (typeof ResizeObserver !== 'undefined' && wrapRef.value) {
    observer = new ResizeObserver(() => syncWidth());
    observer.observe(wrapRef.value);
  }
});

onBeforeUnmount(() => {
  observer?.disconnect();
  observer = null;
});

const innerWidth = computed(() => Math.max(width.value - PAD.left - PAD.right, 40));
const innerHeight = CHART_HEIGHT - PAD.top - PAD.bottom;

const hasData = computed(() => props.points.length > 0);

const maxValue = computed(() => {
  const peak = props.points.reduce((max, point) => (Number.isFinite(point.value) ? Math.max(max, point.value) : max), 0);
  return peak > 0 ? peak : 1;
});

function xAt(index: number): number {
  const count = props.points.length;
  if (count <= 1) return PAD.left + innerWidth.value / 2;
  return PAD.left + (index / (count - 1)) * innerWidth.value;
}

function yAt(value: number): number {
  const ratio = Math.min(Math.max(value / maxValue.value, 0), 1);
  return PAD.top + (1 - ratio) * innerHeight;
}

const polyline = computed(() =>
  props.points
    .map((point, index) => `${xAt(index).toFixed(2)},${yAt(Number.isFinite(point.value) ? point.value : 0).toFixed(2)}`)
    .join(' ')
);

const gridLines = computed(() => {
  const levels = 4;
  return Array.from({ length: levels }, (_, i) => {
    const ratio = i / (levels - 1);
    return {
      y: PAD.top + ratio * innerHeight,
      value: Math.round(maxValue.value * (1 - ratio)),
    };
  });
});

const axisLabels = computed(() => {
  const count = props.points.length;
  if (!count) return [];
  const maxLabels = Math.max(2, Math.floor(innerWidth.value / 64));
  const step = Math.max(1, Math.ceil(count / maxLabels));
  const labels: Array<{ x: number; text: string; anchor: 'start' | 'middle' | 'end' }> = [];
  for (let i = 0; i < count; i += step) {
    labels.push({ x: xAt(i), text: props.points[i].label, anchor: 'middle' });
  }
  const last = count - 1;
  if (last >= 0 && labels[labels.length - 1]?.x !== xAt(last)) {
    labels.push({ x: xAt(last), text: props.points[last].label, anchor: 'end' });
  }
  if (labels.length) {
    labels[0] = { ...labels[0], anchor: 'start' };
  }
  return labels;
});

const bandWidth = computed(() => (props.points.length > 1 ? innerWidth.value / (props.points.length - 1) : innerWidth.value));

const activePoint = computed(() => {
  if (activeIndex.value === null) return null;
  const point = props.points[activeIndex.value];
  if (!point) return null;
  return {
    label: point.label,
    value: point.value,
    x: xAt(activeIndex.value),
    y: yAt(Number.isFinite(point.value) ? point.value : 0),
  };
});

const tooltipStyle = computed(() => {
  if (!activePoint.value) return {};
  const x = activePoint.value.x;
  const align = x < 90 ? 'start' : x > width.value - 90 ? 'end' : 'center';
  return {
    left: `${x}px`,
    top: `${PAD.top}px`,
    transform: align === 'start' ? 'translateX(0)' : align === 'end' ? 'translateX(-100%)' : 'translateX(-50%)',
  };
});

function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return '0';
  return new Intl.NumberFormat('zh-CN').format(value);
}

function formatCompact(value: number): string {
  if (!Number.isFinite(value)) return '0';
  if (Math.abs(value) >= 10000) {
    return `${Math.round(value / 1000) / 10}k`;
  }
  return String(value);
}

function onEnter(index: number): void {
  activeIndex.value = index;
}

function onLeave(): void {
  activeIndex.value = null;
}

const hasPeak = computed(() => props.points.some((point) => Number.isFinite(point.value) && point.value > 0));
</script>

<style scoped>
.ak-line-hit {
  cursor: crosshair;
  outline: none;
}
</style>

<template>
  <section class="ak-chart-card">
    <div class="ak-chart-head">
      <h3 class="ak-chart-title">{{ title }}</h3>
      <span v-if="hasData && unit" class="ak-chart-unit">单位：{{ unit }}</span>
    </div>

    <div v-if="!hasData" class="ak-chart-empty">{{ emptyText || '暂无数据' }}</div>

    <div v-else ref="wrapRef" class="ak-line-chart">
      <div class="ak-line-svg-wrap" :style="{ height: `${CHART_HEIGHT}px` }">
        <svg :viewBox="`0 0 ${width} ${CHART_HEIGHT}`" :width="width" :height="CHART_HEIGHT" role="img" :aria-label="title">
          <g>
            <line
              v-for="(line, index) in gridLines"
              :key="`grid-${index}`"
              class="ak-line-grid"
              :x1="PAD.left"
              :y1="line.y"
              :x2="width - PAD.right"
              :y2="line.y"
            />
            <text
              v-for="(line, index) in gridLines"
              :key="`grid-label-${index}`"
              class="ak-line-axis-label"
              :x="PAD.left - 8"
              :y="line.y + 3.5"
              text-anchor="end"
            >
              {{ formatCompact(line.value) }}
            </text>
          </g>

          <polyline v-if="hasPeak" class="ak-line-path" stroke="var(--ak-chart-primary)" :points="polyline" />

          <text
            v-for="(label, index) in axisLabels"
            :key="`axis-${index}-${label.text}`"
            class="ak-line-axis-label"
            :x="label.x"
            :y="CHART_HEIGHT - 6"
            :text-anchor="label.anchor"
          >
            {{ label.text }}
          </text>

          <template v-if="activePoint">
            <line
              class="ak-line-crosshair"
              :x1="activePoint.x"
              :y1="PAD.top"
              :x2="activePoint.x"
              :y2="PAD.top + innerHeight"
            />
            <circle class="ak-line-dot" :cx="activePoint.x" :cy="activePoint.y" r="4" fill="var(--ak-chart-primary)" />
          </template>

          <g>
            <rect
              v-for="(_, index) in points"
              :key="`hit-${index}`"
              class="ak-line-hit"
              fill="transparent"
              :x="Math.max(xAt(index) - bandWidth / 2, 0)"
              :y="0"
              :width="bandWidth"
              :height="CHART_HEIGHT"
              @mouseenter="onEnter(index)"
              @mouseleave="onLeave"
              @focus="onEnter(index)"
              @blur="onLeave"
              @click="onEnter(index)"
            />
          </g>
        </svg>

        <div v-if="activePoint" class="ak-line-tooltip" :style="tooltipStyle" role="status">
          <div class="ak-line-tooltip-time">{{ activePoint.label }}</div>
          <div class="ak-line-tooltip-row">
            <span class="ak-swatch" aria-hidden="true"></span>
            <span>{{ formatNumber(activePoint.value) }}{{ unit ? ` ${unit}` : '' }}</span>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>
