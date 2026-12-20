<script setup lang="ts">
import { computed } from 'vue';
import { RouterLink } from 'vue-router';
import { useAppState } from '@/composables/useAppState';

const { state } = useAppState();
const adminEntry = computed(() =>
  state.data.auth.admin ? { name: 'admin-overview' } : { name: 'admin-login' }
);
</script>

<template>
  <div class="ak-shell-narrow ak-stack" style="gap: 16px">
    <header class="ak-page-head">
      <div class="ak-page-head-main">
        <div>
          <p class="ak-eyebrow">About AzureKiln Link</p>
          <h1 class="ak-page-title">关于我们</h1>
        </div>
      </div>
    </header>

    <section class="ak-card">
      <div class="ak-card-body ak-prose">
        <h2>短链与网址转发服务</h2>
        <p>
          本站提供网址缩短、可选密码保护和访问统计服务。短链只负责转发，不代表本站认可目标网址的内容。
        </p>
        <h2>使用提醒</h2>
        <p>
          请勿生成违法、恶意、钓鱼或垃圾链接。发现违规内容后，本站会删除相关短链并保留必要的处理权利。
        </p>
      </div>
      <div class="ak-card-foot">
        <div class="ak-form-actions">
          <RouterLink class="ak-btn is-primary" :to="{ name: 'home' }">
            <i class="ak-ico is-sm ak-ico-link" aria-hidden="true"></i>
            返回首页
          </RouterLink>
          <RouterLink class="ak-btn is-secondary" :to="adminEntry">
            <i class="ak-ico is-sm ak-ico-dashboard" aria-hidden="true"></i>
            进入管理后台
          </RouterLink>
        </div>
        <span class="ak-hint">按照《使用许可》约束短链内容</span>
      </div>
    </section>

    <section class="ak-card is-subtle">
      <div class="ak-card-body ak-prose">
        <h2>相关文档</h2>
        <p>
          需要自动化创建短链时，请查看
          <RouterLink class="ak-link" :to="{ name: 'api-docs' }">API 接口</RouterLink>
          ；如有问题可以通过
          <RouterLink class="ak-link" :to="{ name: 'contact' }">联系我们</RouterLink>
          反馈。
        </p>
      </div>
    </section>
  </div>
</template>
