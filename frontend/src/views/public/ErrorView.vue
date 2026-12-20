<script setup lang="ts">
import { computed } from 'vue';
import { RouterLink, useRoute } from 'vue-router';
import { useAppState } from '@/composables/useAppState';

const props = withDefaults(
  defineProps<{
    status?: number;
    message?: string;
    ad?: string;
  }>(),
  { status: 0, message: '', ad: '' }
);

const route = useRoute();
const { state } = useAppState();

const errorMessage = computed(() => {
  if (props.message) return props.message;
  const queryMessage = typeof route.query.msg === 'string' ? route.query.msg : '';
  return queryMessage || '访问该链接时发生错误，请稍后重试。';
});

const adSlot = computed(() => props.ad || state.data.ads.ad2 || '');
const statusLabel = computed(() => (props.status > 0 ? `HTTP ${props.status}` : ''));
</script>

<template>
  <div class="ak-shell-narrow ak-stack" style="gap: 16px">
    <section class="ak-card">
      <div class="ak-card-body ak-stack ak-center-text">
        <div class="ak-empty-icon ak-mx-auto" style="background: var(--ak-danger-soft); color: var(--ak-danger)">
          <i class="ak-ico is-xl ak-ico-alert" aria-hidden="true"></i>
        </div>
        <h1 class="ak-page-title" style="font-size: 24px">无法完成访问</h1>
        <p class="ak-muted" role="alert">{{ errorMessage }}</p>
        <p v-if="statusLabel" class="ak-hint ak-mono">{{ statusLabel }}</p>

        <div v-if="adSlot" class="ak-ad-slot" style="width: 100%" v-html="adSlot"></div>

        <div class="ak-form-actions" style="justify-content: center">
          <RouterLink class="ak-btn is-primary" :to="{ name: 'home' }">
            <i class="ak-ico is-sm ak-ico-arrow-left" aria-hidden="true"></i>
            返回首页
          </RouterLink>
          <RouterLink class="ak-btn is-secondary" :to="{ name: 'contact' }">
            <i class="ak-ico is-sm ak-ico-mail" aria-hidden="true"></i>
            联系我们
          </RouterLink>
        </div>
      </div>
    </section>
  </div>
</template>
