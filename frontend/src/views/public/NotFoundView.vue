<script setup lang="ts">
import { computed } from 'vue';
import { RouterLink, useRoute } from 'vue-router';

const route = useRoute();

const message = computed(() => {
  const raw = route.query.msg;
  if (typeof raw === 'string' && raw.trim()) return raw.trim();
  return '您访问的目录或文件可能已被删除';
});

const host = computed(() =>
  typeof window !== 'undefined' && window.location.host ? window.location.host : '当前站点'
);
</script>

<template>
  <div class="ak-shell-narrow ak-stack" style="gap: 16px">
    <section class="ak-card">
      <div class="ak-card-body ak-stack ak-center-text">
        <div class="ak-empty-icon ak-mx-auto">
          <i class="ak-ico is-xl ak-ico-search" aria-hidden="true"></i>
        </div>
        <p class="ak-eyebrow">Page not found</p>
        <h1 class="ak-page-title" style="font-size: 42px; line-height: 1.1">404</h1>
        <p class="ak-muted">{{ message }}</p>
        <p class="ak-hint">
          如果你认为这是一个错误，请联系管理员。当前站点：<strong>{{ host }}</strong>
        </p>
        <div class="ak-form-actions" style="justify-content: center">
          <RouterLink class="ak-btn is-primary" :to="{ name: 'home' }">
            <i class="ak-ico is-sm ak-ico-arrow-left" aria-hidden="true"></i>
            返回首页
          </RouterLink>
          <RouterLink class="ak-btn is-secondary" :to="{ name: 'statics' }">
            <i class="ak-ico is-sm ak-ico-bar-chart" aria-hidden="true"></i>
            查看公开统计
          </RouterLink>
        </div>
      </div>
    </section>
  </div>
</template>
