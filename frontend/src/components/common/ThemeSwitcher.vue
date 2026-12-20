<script setup lang="ts">
import { useTheme } from '@/composables/useAppState';
import type { ThemeMode } from '@/types/api';

const { themeMode, setTheme } = useTheme();

const options: Array<{ value: ThemeMode; label: string; icon: string; title: string }> = [
  { value: 'system', label: '系统', icon: 'monitor', title: '跟随系统主题' },
  { value: 'light', label: '浅色', icon: 'sun', title: '浅色主题' },
  { value: 'dark', label: '深色', icon: 'moon', title: '深色主题' },
];
</script>

<template>
  <div class="ak-segmented is-sm" role="group" aria-label="主题模式">
    <button
      v-for="option in options"
      :key="option.value"
      type="button"
      :class="{ 'is-active': themeMode === option.value }"
      :aria-pressed="themeMode === option.value"
      :title="option.title"
      @click="setTheme(option.value)"
    >
      <i class="ak-ico is-sm" :class="`ak-ico-${option.icon}`" aria-hidden="true"></i>
      <span>{{ option.label }}</span>
    </button>
  </div>
</template>
