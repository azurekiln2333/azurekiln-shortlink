<script setup lang="ts">
import { useTheme } from '@/composables/useAppState';

const { themeMode, setTheme } = useTheme();
</script>

<template>
  <div class="ak-segmented is-sm" role="group" aria-label="主题模式">
    <button type="button" :class="{ 'is-active': themeMode === 'system' }" @click="setTheme('system')">系统</button>
    <button type="button" :class="{ 'is-active': themeMode === 'light' }" @click="setTheme('light')">浅色</button>
    <button type="button" :class="{ 'is-active': themeMode === 'dark' }" @click="setTheme('dark')">深色</button>
  </div>
</template>
