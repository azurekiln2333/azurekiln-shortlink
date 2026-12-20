<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api } from '@/api/client';
import { loadBootstrap, useToast } from '@/composables/useAppState';
import type { AdminSettingsResponse } from '@/types/api';

type TabKey = 'general' | 'ads' | 'css' | 'admin';

const TABS: Array<{ key: TabKey; label: string; icon: string; hash: string }> = [
  { key: 'general', label: '常规', icon: 'settings', hash: '#general' },
  { key: 'ads', label: '广告', icon: 'image', hash: '#ads' },
  { key: 'css', label: '自定义 CSS', icon: 'code', hash: '#css' },
  { key: 'admin', label: '管理员', icon: 'key', hash: '#admin' },
];

const { success, error: toastError } = useToast();
const route = useRoute();
const router = useRouter();

const loading = ref(true);
const loadError = ref('');
const activeTab = ref<TabKey>('general');

const general = reactive({
  name: '',
  email: '',
  url: '',
  logoLight: '',
  logoDark: '',
  logoType: false,
  redirect: false,
  wait: 3,
});
const ads = reactive({ ad1: '', ad2: '', ad3: '', ad4: '' });
const css = ref('');
const admin = reactive({ username: '', password: '', passwordConfirmation: '' });

const savingGeneral = ref(false);
const savingAds = ref(false);
const savingCss = ref(false);
const savingAdmin = ref(false);
const adminFormError = ref('');

const tabFromRoute = computed<TabKey>(() => {
  const hash = (route.hash || '').replace(/^#/, '').toLowerCase();
  const queryTab = typeof route.query.tab === 'string' ? route.query.tab.toLowerCase() : '';
  for (const candidate of [hash, queryTab]) {
    if (candidate === 'general' || candidate === 'ads' || candidate === 'css' || candidate === 'admin') {
      return candidate;
    }
    if (candidate === 'custom-css' || candidate === 'customcss') return 'css';
  }
  return 'general';
});

function syncTabFromRoute(): void {
  activeTab.value = tabFromRoute.value;
}

watch(
  () => [route.hash, route.query.tab],
  () => syncTabFromRoute()
);

function selectTab(key: TabKey): void {
  activeTab.value = key;
  const hash = key === 'css' ? '#css' : `#${key}`;
  void router.replace({ hash, query: { ...route.query, tab: key } }).catch(() => undefined);
}

function applySettings(data: AdminSettingsResponse): void {
  general.name = data.general.name;
  general.email = data.general.email;
  general.url = data.general.url;
  general.logoLight = data.general.logoLight;
  general.logoDark = data.general.logoDark;
  general.logoType = data.general.logoType;
  general.redirect = data.general.redirect;
  general.wait = data.general.wait;
  ads.ad1 = data.ads.ad1;
  ads.ad2 = data.ads.ad2;
  ads.ad3 = data.ads.ad3;
  ads.ad4 = data.ads.ad4;
  css.value = data.css;
  admin.username = data.adminUser;
  admin.password = '';
  admin.passwordConfirmation = '';
}

async function loadSettings(): Promise<void> {
  loading.value = true;
  loadError.value = '';
  try {
    const data = await api.getAdminSettings();
    applySettings(data);
  } catch (err) {
    loadError.value = err instanceof Error ? err.message : '加载站点设置失败';
  } finally {
    loading.value = false;
  }
}

async function saveGeneral(): Promise<void> {
  if (savingGeneral.value) return;
  if (!general.name.trim()) {
    toastError('请填写网站名称');
    return;
  }
  savingGeneral.value = true;
  try {
    await api.updateAdminGeneralSettings({
      name: general.name.trim(),
      url: general.url.trim(),
      logoLight: general.logoLight.trim(),
      logoDark: general.logoDark.trim(),
      logoType: general.logoType,
      redirect: general.redirect,
      wait: Math.max(0, Number(general.wait) || 0),
      email: general.email.trim(),
    });
    success('常规设置已保存');
    await Promise.all([loadBootstrap(true), loadSettings()]);
  } catch (err) {
    toastError(err instanceof Error ? err.message : '保存设置失败');
  } finally {
    savingGeneral.value = false;
  }
}

async function saveAds(): Promise<void> {
  if (savingAds.value) return;
  savingAds.value = true;
  try {
    await api.updateAdminAdsSettings({
      ad1: ads.ad1,
      ad2: ads.ad2,
      ad3: ads.ad3,
      ad4: ads.ad4,
    });
    success('广告内容已保存');
    await Promise.all([loadBootstrap(true), loadSettings()]);
  } catch (err) {
    toastError(err instanceof Error ? err.message : '保存广告失败');
  } finally {
    savingAds.value = false;
  }
}

async function saveCss(): Promise<void> {
  if (savingCss.value) return;
  savingCss.value = true;
  try {
    await api.updateAdminCssSettings(css.value);
    success('自定义 CSS 已保存');
    await Promise.all([loadBootstrap(true), loadSettings()]);
  } catch (err) {
    toastError(err instanceof Error ? err.message : '保存 CSS 失败');
  } finally {
    savingCss.value = false;
  }
}

async function saveAdmin(): Promise<void> {
  if (savingAdmin.value) return;
  adminFormError.value = '';
  const username = admin.username.trim();
  if (!username) {
    adminFormError.value = '请填写管理员用户名';
    return;
  }
  if (!admin.password) {
    adminFormError.value = '请填写新的管理员密码';
    return;
  }
  if (admin.password !== admin.passwordConfirmation) {
    adminFormError.value = '两次输入的密码不一致';
    return;
  }
  savingAdmin.value = true;
  try {
    await api.updateAdminCredentials({
      username,
      password: admin.password,
      passwordConfirmation: admin.passwordConfirmation,
    });
    success('管理员账号已更新');
    admin.password = '';
    admin.passwordConfirmation = '';
    await Promise.all([loadBootstrap(true), loadSettings()]);
  } catch (err) {
    const message = err instanceof Error ? err.message : '更新管理员账号失败';
    adminFormError.value = message;
    toastError(message);
  } finally {
    savingAdmin.value = false;
  }
}

onMounted(() => {
  syncTabFromRoute();
  void loadSettings();
});
</script>

<template>
  <div class="ak-stack">
    <header class="ak-page-head">
      <div class="ak-page-head-main">
        <div>
          <h1 class="ak-page-title">网站设置</h1>
          <p class="ak-hint">站点常规信息、跳转广告、自定义 CSS 与管理员账号</p>
        </div>
      </div>
    </header>

    <div v-if="loadError" class="ak-alert is-danger" role="alert">
      <i class="ak-ico ak-ico-alert" aria-hidden="true"></i>
      <span class="ak-grow">{{ loadError }}</span>
      <button type="button" class="ak-link" @click="loadSettings">重试</button>
    </div>

    <nav class="ak-tabs" role="tablist" aria-label="设置分类">
      <button
        v-for="tab in TABS"
        :key="tab.key"
        type="button"
        class="ak-tab"
        role="tab"
        :aria-selected="activeTab === tab.key"
        :class="{ 'is-active': activeTab === tab.key }"
        @click="selectTab(tab.key)"
      >
        <i class="ak-ico is-sm" :class="`ak-ico-${tab.icon}`" aria-hidden="true"></i>
        {{ tab.label }}
      </button>
    </nav>

    <!-- 常规 -->
    <section v-if="activeTab === 'general'" class="ak-card" role="tabpanel" aria-label="常规设置">
      <div class="ak-card-head">
        <h2 class="ak-card-title">常规设置</h2>
        <span v-if="loading" class="ak-hint">加载中…</span>
      </div>
      <div class="ak-card-body">
        <form class="ak-stack" @submit.prevent="saveGeneral">
          <div class="ak-grid-2">
            <div class="ak-field">
              <label class="ak-label" for="setting-name">网站名称</label>
              <input id="setting-name" v-model="general.name" class="ak-input" type="text" required />
            </div>
            <div class="ak-field">
              <label class="ak-label" for="setting-email">联系 Email</label>
              <input id="setting-email" v-model="general.email" class="ak-input" type="email" required />
            </div>
          </div>

          <div class="ak-field">
            <label class="ak-label" for="setting-url">
              URL <span class="ak-label-note">（历史配置字段，结尾不要带 /）</span>
            </label>
            <input id="setting-url" v-model="general.url" class="ak-input" type="url" placeholder="https://example.com" />
          </div>

          <div class="ak-grid-2">
            <div class="ak-field">
              <label class="ak-label" for="setting-logo-light">Logo URL</label>
              <input id="setting-logo-light" v-model="general.logoLight" class="ak-input" type="text" placeholder="img/logo-light.png" />
            </div>
            <div class="ak-field">
              <label class="ak-label" for="setting-logo-dark">
                夜间模式 Logo URL <span class="ak-label-note">（相同则留空）</span>
              </label>
              <input id="setting-logo-dark" v-model="general.logoDark" class="ak-input" type="text" placeholder="img/logo-dark.png" />
            </div>
          </div>

          <div class="ak-switch-list">
            <label class="ak-switch-row">
              <span class="ak-switch-text">
                <span class="ak-switch-title">启用图片 Logo</span>
                <span class="ak-hint">开启后使用上方 Logo URL 替换文字标识</span>
              </span>
              <input v-model="general.logoType" class="ak-switch" type="checkbox" role="switch" />
            </label>
            <label class="ak-switch-row">
              <span class="ak-switch-text">
                <span class="ak-switch-title">启用跳转广告页</span>
                <span class="ak-hint">开启后短链跳转会先经过广告倒计时页面</span>
              </span>
              <input v-model="general.redirect" class="ak-switch" type="checkbox" role="switch" />
            </label>
          </div>

          <div class="ak-field" style="max-width: 220px">
            <label class="ak-label" for="setting-wait">跳转延时（秒）</label>
            <input id="setting-wait" v-model.number="general.wait" class="ak-input" type="number" min="0" />
          </div>

          <div class="ak-row">
            <button type="submit" class="ak-btn is-primary" :disabled="savingGeneral || loading">
              <i class="ak-ico ak-ico-save" aria-hidden="true"></i>
              {{ savingGeneral ? '保存中…' : '保存设置' }}
            </button>
          </div>
        </form>
      </div>
    </section>

    <!-- 广告 -->
    <section v-if="activeTab === 'ads'" class="ak-card" role="tabpanel" aria-label="广告内容">
      <div class="ak-card-head">
        <h2 class="ak-card-title">广告内容</h2>
        <span class="ak-hint">可填写 HTML 片段，分别对应首页、错误页和跳转页</span>
      </div>
      <div class="ak-card-body">
        <form class="ak-stack" @submit.prevent="saveAds">
          <div class="ak-grid-2">
            <div class="ak-field">
              <label class="ak-label" for="ad1">Ad 1 <span class="ak-label-note">首页</span></label>
              <textarea id="ad1" v-model="ads.ad1" class="ak-textarea" rows="7"></textarea>
            </div>
            <div class="ak-field">
              <label class="ak-label" for="ad2">Ad 2 <span class="ak-label-note">错误页面</span></label>
              <textarea id="ad2" v-model="ads.ad2" class="ak-textarea" rows="7"></textarea>
            </div>
            <div class="ak-field">
              <label class="ak-label" for="ad3">Ad 3 <span class="ak-label-note">跳转页左侧</span></label>
              <textarea id="ad3" v-model="ads.ad3" class="ak-textarea" rows="7"></textarea>
            </div>
            <div class="ak-field">
              <label class="ak-label" for="ad4">Ad 4 <span class="ak-label-note">跳转页右侧</span></label>
              <textarea id="ad4" v-model="ads.ad4" class="ak-textarea" rows="7"></textarea>
            </div>
          </div>
          <div class="ak-row">
            <button type="submit" class="ak-btn is-primary" :disabled="savingAds || loading">
              <i class="ak-ico ak-ico-save" aria-hidden="true"></i>
              {{ savingAds ? '保存中…' : '保存广告' }}
            </button>
          </div>
        </form>
      </div>
    </section>

    <!-- 自定义 CSS -->
    <section v-if="activeTab === 'css'" class="ak-card" role="tabpanel" aria-label="自定义 CSS">
      <div class="ak-card-head">
        <h2 class="ak-card-title">自定义 CSS</h2>
        <span class="ak-hint">保存后会应用到公开页面，请确认样式不会遮挡主要内容</span>
      </div>
      <div class="ak-card-body">
        <form class="ak-stack" @submit.prevent="saveCss">
          <div class="ak-field">
            <label class="ak-label" for="setting-css">自定义样式表</label>
            <textarea
              id="setting-css"
              v-model="css"
              class="ak-textarea is-mono"
              rows="20"
              spellcheck="false"
              placeholder="/* 例如：.ak-hero { padding: 24px; } */"
            ></textarea>
          </div>
          <div class="ak-row">
            <button type="submit" class="ak-btn is-primary" :disabled="savingCss || loading">
              <i class="ak-ico ak-ico-save" aria-hidden="true"></i>
              {{ savingCss ? '保存中…' : '保存 CSS' }}
            </button>
          </div>
        </form>
      </div>
    </section>

    <!-- 管理员 -->
    <section v-if="activeTab === 'admin'" class="ak-card" role="tabpanel" aria-label="管理员账号">
      <div class="ak-card-head">
        <h2 class="ak-card-title">管理员账号</h2>
        <span class="ak-hint">修改密码后旧密码立即失效；OAuth2 登录仍按管理员白名单配置工作</span>
      </div>
      <div class="ak-card-body">
        <form class="ak-stack" @submit.prevent="saveAdmin">
          <div v-if="adminFormError" class="ak-alert is-danger" role="alert">
            <i class="ak-ico ak-ico-alert" aria-hidden="true"></i>
            <span>{{ adminFormError }}</span>
          </div>
          <div class="ak-field">
            <label class="ak-label" for="setting-admin-user">管理员用户名</label>
            <input
              id="setting-admin-user"
              v-model="admin.username"
              class="ak-input"
              type="text"
              autocomplete="username"
              required
            />
          </div>
          <div class="ak-grid-2">
            <div class="ak-field">
              <label class="ak-label" for="setting-admin-pass">新密码</label>
              <input
                id="setting-admin-pass"
                v-model="admin.password"
                class="ak-input"
                type="password"
                autocomplete="new-password"
                required
              />
            </div>
            <div class="ak-field">
              <label class="ak-label" for="setting-admin-confirm">确认密码</label>
              <input
                id="setting-admin-confirm"
                v-model="admin.passwordConfirmation"
                class="ak-input"
                type="password"
                autocomplete="new-password"
                required
              />
              <span v-if="admin.passwordConfirmation && admin.password !== admin.passwordConfirmation" class="ak-field-error">
                两次输入的密码不一致
              </span>
            </div>
          </div>
          <div class="ak-row">
            <button type="submit" class="ak-btn is-primary" :disabled="savingAdmin || loading">
              <i class="ak-ico ak-ico-key" aria-hidden="true"></i>
              {{ savingAdmin ? '更新中…' : '更新账号' }}
            </button>
          </div>
        </form>
      </div>
    </section>
  </div>
</template>
