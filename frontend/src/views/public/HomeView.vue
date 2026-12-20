<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import { RouterLink, useRouter } from 'vue-router';
import { api } from '@/api/client';
import StatusBadge from '@/components/common/StatusBadge.vue';
import { useAppState } from '@/composables/useAppState';
import type { UserStatus } from '@/types/api';

const router = useRouter();
const { state } = useAppState();

const site = computed(() => state.data.site);
const ads = computed(() => state.data.ads);
const stats = computed(() => state.data.stats);
const auth = computed(() => state.data.auth);
const baseUrl = computed(() => (state.data.baseUrl || site.value.url || '').replace(/\/+$/, ''));
const canCreate = computed(() => auth.value.canCreate);
const currentUser = computed(() => auth.value.user);

function assetUrl(value: string): string {
  if (!value) return '';
  if (/^(?:https?:)?\/\//i.test(value) || value.startsWith('/')) return value;
  return `/${value.replace(/^\.?\//, '')}`;
}

const form = reactive({
  longurl: '',
  cust: '',
  pass: '',
  expires_at: '',
  max_hits: '' as string,
});

const submitting = ref(false);
const errorMessage = ref('');

const userStatusLabel: Record<UserStatus, string> = {
  pending: '等待管理员审核',
  approved: '已审核，可以生成短链',
  suspended: '账号已被暂停',
  rejected: '账号审核未通过',
};

const userStatusTone: Record<UserStatus, 'success' | 'warning' | 'danger' | 'neutral'> = {
  pending: 'warning',
  approved: 'success',
  suspended: 'danger',
  rejected: 'danger',
};

const reviewStatus = computed<UserStatus>(() => currentUser.value?.status || 'pending');

async function submit(): Promise<void> {
  errorMessage.value = '';
  const url = form.longurl.trim();
  if (!url) {
    errorMessage.value = '请填写目标网址。';
    return;
  }
  if (!/^https?:\/\//i.test(url)) {
    errorMessage.value = '目标网址必须包含 http:// 或 https://';
    return;
  }
  let maxHits: number | null = null;
  if (form.max_hits.trim() !== '') {
    maxHits = Number(form.max_hits);
    if (!Number.isFinite(maxHits) || maxHits < 1) {
      errorMessage.value = '最大点击数必须为大于 0 的整数。';
      return;
    }
  }
  submitting.value = true;
  try {
    const payload: Parameters<typeof api.createLink>[0] = { longurl: url };
    const cust = form.cust.trim();
    if (cust) payload.cust = cust;
    if (form.pass.trim()) payload.pass = form.pass.trim();
    if (form.expires_at) payload.expires_at = form.expires_at;
    if (maxHits !== null) payload.max_hits = maxHits;
    const created = await api.createLink(payload);
    await router.push({ name: 'created', params: { alias: created.alias } });
  } catch (err) {
    errorMessage.value = err instanceof Error ? err.message : '生成短链失败，请稍后重试。';
  } finally {
    submitting.value = false;
  }
}

const logoLightSrc = computed(() => assetUrl(site.value.logoLight) || '/img/logo-light.png');
const logoDarkSrc = computed(() => assetUrl(site.value.logoDark) || logoLightSrc.value);

function resetForm(): void {
  form.longurl = '';
  form.cust = '';
  form.pass = '';
  form.expires_at = '';
  form.max_hits = '';
  errorMessage.value = '';
}
</script>

<template>
  <div class="ak-shell-mid ak-stack" style="gap: 18px">
    <section class="ak-hero" aria-labelledby="home-title">
      <p class="ak-eyebrow">AzureKiln Link</p>
      <h1 id="home-title" class="ak-hero-title">让每个链接更短、更清晰</h1>
      <p class="ak-hero-sub">生成轻量短网址，支持自定义后缀、密码保护和访问统计。</p>
    </section>

    <section class="ak-card" aria-label="创建短链接">
      <div class="ak-card-head">
        <h2 class="ak-card-title">创建短链接</h2>
        <StatusBadge v-if="canCreate" tone="success" label="已认证" dot />
      </div>

      <div v-if="canCreate" class="ak-card-body">
        <form class="ak-stack" @submit.prevent="submit">
          <div class="ak-inline-grid">
            <div class="ak-field is-full-row">
              <label class="ak-label" for="urlbox">目标网址</label>
              <input
                id="urlbox"
                v-model="form.longurl"
                class="ak-input"
                type="url"
                required
                placeholder="https://example.com/your-long-url"
                autocomplete="url"
              />
            </div>
            <div class="ak-field">
              <label class="ak-label" for="cust">
                自定义后缀（可选） <span class="ak-label-note">字母、数字、下划线或短横线</span>
              </label>
              <div class="ak-prefix-field">
                <span class="ak-prefix" :title="`${baseUrl}/`">{{ baseUrl }}/</span>
                <input
                  id="cust"
                  v-model="form.cust"
                  class="ak-input is-mono"
                  type="text"
                  placeholder="例如：docs"
                  autocomplete="off"
                  maxlength="16"
                  pattern="[A-Za-z0-9_-]*"
                />
              </div>
            </div>
            <div class="ak-field">
              <label class="ak-label" for="pass">链接密码（可选）</label>
              <input
                id="pass"
                v-model="form.pass"
                class="ak-input"
                type="password"
                placeholder="留空表示无需密码"
                autocomplete="new-password"
              />
            </div>
            <div class="ak-form-actions is-full-row">
              <button class="ak-btn is-primary" type="submit" :disabled="submitting">
                <i
                  class="ak-ico is-sm"
                  :class="submitting ? 'ak-ico-loader ak-spin' : 'ak-ico-link'"
                  aria-hidden="true"
                ></i>
                {{ submitting ? '正在生成…' : '立即生成' }}
              </button>
              <button type="button" class="ak-btn is-ghost" :disabled="submitting" @click="resetForm">
                重置
              </button>
            </div>
          </div>

          <div class="ak-grid-2">
            <div class="ak-field">
              <label class="ak-label" for="expires-at">过期时间（可选）</label>
              <input id="expires-at" v-model="form.expires_at" class="ak-input" type="datetime-local" />
            </div>
            <div class="ak-field">
              <label class="ak-label" for="max-hits">最大点击数（可选）</label>
              <input
                id="max-hits"
                v-model="form.max_hits"
                class="ak-input"
                type="number"
                min="1"
                max="2147483647"
                placeholder="不限次数"
              />
            </div>
          </div>

          <div v-if="errorMessage" class="ak-alert is-danger" role="alert">
            <i class="ak-ico is-sm ak-ico-alert" aria-hidden="true"></i>
            <span>{{ errorMessage }}</span>
          </div>

          <div class="ak-form-actions">
            <RouterLink class="ak-btn is-secondary" :to="{ name: 'my-links' }">
              <i class="ak-ico is-sm ak-ico-list" aria-hidden="true"></i>
              管理我的短链
            </RouterLink>
          </div>
        </form>
      </div>

      <div v-else-if="currentUser" class="ak-card-body ak-stack ak-center-text">
        <p class="ak-eyebrow">Account review</p>
        <h2 class="ak-card-title">账号正在审核</h2>
        <p class="ak-muted">
          当前账号状态为
          <StatusBadge :tone="userStatusTone[reviewStatus]" :label="userStatusLabel[reviewStatus]" dot />
          ，管理员审核通过后才能生成短链。
        </p>
        <div class="ak-form-actions" style="justify-content: center">
          <RouterLink class="ak-btn is-secondary" :to="{ name: 'account' }">
            <i class="ak-ico is-sm ak-ico-user" aria-hidden="true"></i>
            查看账户状态
          </RouterLink>
        </div>
      </div>

      <div v-else class="ak-card-body ak-stack ak-center-text">
        <p class="ak-eyebrow">Sign in required</p>
        <h2 class="ak-card-title">登录后生成短链</h2>
        <p class="ak-muted">请先使用 OAuth2 登录并等待管理员审核。</p>
        <div class="ak-form-actions" style="justify-content: center">
          <RouterLink class="ak-btn is-primary" :to="{ name: 'account' }">
            <i class="ak-ico is-sm ak-ico-user" aria-hidden="true"></i>
            登录或注册
          </RouterLink>
        </div>
      </div>

      <div class="ak-card-foot">
        <div class="ak-stack-sm">
          <p class="ak-hint">目标网址必须包含 http:// 或 https://</p>
          <p class="ak-hint">本站永久免费。短网址由用户生成，所跳转网站内容与本站无关。</p>
        </div>
      </div>
    </section>

    <div v-if="ads.ad1" class="ak-ad-slot" aria-label="广告位"><div v-html="ads.ad1"></div></div>

    <section class="ak-metrics" aria-label="服务统计">
      <article class="ak-metric">
        <p class="ak-metric-label">总点击量</p>
        <p class="ak-metric-value">{{ stats.totalClicks }}</p>
      </article>
      <article class="ak-metric">
        <p class="ak-metric-label">总计转址</p>
        <p class="ak-metric-value">{{ stats.totalLinks }}</p>
      </article>
      <article class="ak-metric">
        <p class="ak-metric-label">今日转址</p>
        <p class="ak-metric-value">{{ stats.todayLinks }}</p>
      </article>
    </section>

    <div v-if="site.logoType === 1 && (site.logoLight || site.logoDark)" class="ak-site-logo">
      <img class="ak-logo-light ak-brand-logo" :src="logoLightSrc" :alt="`${site.name || 'AzureKiln Link'} Logo`" />
      <img class="ak-logo-dark ak-brand-logo" :src="logoDarkSrc" :alt="`${site.name || 'AzureKiln Link'} Logo`" />
    </div>
  </div>
</template>
