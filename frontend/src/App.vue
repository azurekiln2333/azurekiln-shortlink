<script setup lang="ts">
import { RouterView } from 'vue-router';
import ToastStack from '@/components/common/ToastStack.vue';
</script>

<template>
  <RouterView />
  <ToastStack />
</template>
