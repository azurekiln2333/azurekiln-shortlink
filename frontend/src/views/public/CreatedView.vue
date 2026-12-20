<script setup lang="ts">
import { computed, ref } from 'vue';
import { RouterLink, useRoute } from 'vue-router';
import CopyField from '@/components/common/CopyField.vue';
import { useToast } from '@/composables/useAppState';

const route = useRoute();
const toast = useToast();

const alias = computed(() => String(route.params.alias || ''));
const baseUrl = computed(() => window.location.origin);
const shortUrl = computed(() => `${baseUrl.value}/${encodeURIComponent(alias.value)}`);
const statsUrl = computed(() => `${baseUrl.value}/stats/${encodeURIComponent(alias.value)}`);
const qrUrl = computed(
  () => `/api/qr?text=${encodeURIComponent(shortUrl.value)}&size=220`
);

const downloading = ref(false);

async function downloadQr(): Promise<void> {
  downloading.value = true;
  try {
    const res = await fetch(qrUrl.value, { credentials: 'same-origin' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = `${alias.value || 'shortlink'}-qr.png`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(objectUrl);
    toast.success('二维码已开始下载');
  } catch {
    toast.error('二维码下载失败，请重试');
  } finally {
    downloading.value = false;
  }
}
</script>

<template>
  <div class="ak-shell-mid ak-stack" style="gap: 18px">
    <section class="ak-hero">
      <p class="ak-eyebrow">Link created</p>
      <h1 class="ak-page-title" style="font-size: 24px">短链接已生成</h1>
      <p class="ak-hero-sub">保存下面的短链，之后可以通过任意绑定到本站的域名访问。</p>
    </section>

    <section class="ak-card">
      <div class="ak-card-head">
        <h2 class="ak-card-title">短链地址</h2>
        <RouterLink class="ak-link" :to="{ name: 'stats', params: { alias } }">查看统计</RouterLink>
      </div>
      <div class="ak-card-body ak-stack">
        <CopyField :value="shortUrl" label="短链地址" monospace />
        <p class="ak-hint">
          别名：<code>{{ alias }}</code>
        </p>
      </div>
    </section>

    <div class="ak-grid-2">
      <section class="ak-card">
        <div class="ak-card-head"><h2 class="ak-card-title">二维码</h2></div>
        <div class="ak-card-body">
          <div class="ak-qr-card">
            <img :src="qrUrl" alt="短链接二维码" width="220" height="220" />
            <button type="button" class="ak-btn is-secondary is-sm" :disabled="downloading" @click="downloadQr">
              <i class="ak-ico is-sm ak-ico-download" aria-hidden="true"></i>
              {{ downloading ? '正在下载…' : '下载二维码' }}
            </button>
          </div>
        </div>
      </section>

      <section class="ak-card">
        <div class="ak-card-head"><h2 class="ak-card-title">专属统计链接</h2></div>
        <div class="ak-card-body ak-stack">
          <p class="ak-muted">访问统计页可以查看点击次数和最后访问时间。</p>
          <CopyField :value="statsUrl" label="统计链接" monospace />
          <div class="ak-form-actions">
            <RouterLink class="ak-btn is-secondary" :to="{ name: 'stats', params: { alias } }">
              <i class="ak-ico is-sm ak-ico-bar-chart" aria-hidden="true"></i>
              打开统计
            </RouterLink>
            <a class="ak-btn is-ghost" :href="shortUrl" target="_blank" rel="noopener noreferrer">
              <i class="ak-ico is-sm ak-ico-external" aria-hidden="true"></i>
              打开短链
            </a>
          </div>
        </div>
      </section>
    </div>

    <div class="ak-alert is-warning" role="alert">
      <i class="ak-ico is-sm ak-ico-shield-alert" aria-hidden="true"></i>
      <span>请勿使用本站生成违法、恶意或垃圾链接。发现违规链接将被删除。</span>
    </div>

    <div class="ak-form-actions">
      <RouterLink class="ak-btn is-primary" :to="{ name: 'home' }">
        <i class="ak-ico is-sm ak-ico-plus" aria-hidden="true"></i>
        继续创建
      </RouterLink>
      <RouterLink class="ak-btn is-secondary" :to="{ name: 'my-links' }">
        <i class="ak-ico is-sm ak-ico-list" aria-hidden="true"></i>
        查看我的短链
      </RouterLink>
    </div>
  </div>
</template>
