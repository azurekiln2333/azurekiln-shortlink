<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import ThemeSwitcher from '@/components/common/ThemeSwitcher.vue';
import { api } from '@/api/client';
import { loadBootstrap, useAppState, useToast } from '@/composables/useAppState';

const { state } = useAppState();
const { success, error: toastError } = useToast();
const route = useRoute();
const router = useRouter();

const form = reactive({ username: '', password: '' });
const submitting = ref(false);
const formError = ref('');

const oauth2Enabled = computed(() => state.data.auth.oauth2AdminEnabled);
const allowLegacy = computed(() => state.data.auth.allowLegacyAdminLogin);
const siteName = computed(() => state.data.site.name || 'AzureKiln Link');

const queryError = computed(() => {
  const raw = route.query.error;
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (!value) return '';
  return typeof value === 'string' ? decodeURIComponent(value) : '登录失败，请重试。';
});

const displayedError = computed(() => formError.value || queryError.value);

function oauth2Href(): string {
  return '/api/auth/admin/oauth2';
}

async function submitLegacy(): Promise<void> {
  if (submitting.value) return;
  formError.value = '';
  const username = form.username.trim();
  const password = form.password;
  if (!username || !password) {
    formError.value = '请输入用户名和密码。';
    return;
  }
  submitting.value = true;
  try {
    const result = await api.loginAdminLegacy({ username, password });
    await loadBootstrap(true);
    success(`欢迎回来，${result.username}`);
    await router.push('/admin');
  } catch (err) {
    const message = err instanceof Error ? err.message : '用户名或密码错误。';
    formError.value = message;
    toastError(message);
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <div class="ak-gate">
    <section class="ak-gate-card" aria-labelledby="admin-login-title">
      <div class="ak-row-between">
        <span class="ak-row">
          <span class="ak-brand-mark" aria-hidden="true">AK</span>
          <span class="ak-ink" style="font-weight: 700">管理面板</span>
        </span>
        <ThemeSwitcher />
      </div>

      <div class="ak-stack-sm">
        <h1 id="admin-login-title" class="ak-page-title">登录管理面板</h1>
        <p class="ak-hint">{{ siteName }} · 使用管理员账号管理短链接、统计与站点设置。</p>
      </div>

      <div v-if="displayedError" class="ak-alert is-danger" role="alert">
        <i class="ak-ico ak-ico-alert" aria-hidden="true"></i>
        <span>{{ displayedError }}</span>
      </div>

      <template v-if="oauth2Enabled">
        <div class="ak-divider">或使用统一身份认证</div>
        <a class="ak-btn is-primary is-block" :href="oauth2Href()">
          <i class="ak-ico ak-ico-user" aria-hidden="true"></i>
          使用 OAuth2 登录
        </a>
      </template>

      <template v-if="allowLegacy">
        <div class="ak-divider">管理员密码回退</div>
        <form class="ak-stack" @submit.prevent="submitLegacy">
          <div class="ak-field">
            <label class="ak-label" for="admin-username">用户名</label>
            <input
              id="admin-username"
              v-model="form.username"
              class="ak-input"
              type="text"
              name="username"
              autocomplete="username"
              placeholder="请输入用户名"
              required
            />
          </div>
          <div class="ak-field">
            <label class="ak-label" for="admin-password">密码</label>
            <input
              id="admin-password"
              v-model="form.password"
              class="ak-input"
              type="password"
              name="password"
              autocomplete="current-password"
              placeholder="请输入密码"
              required
            />
          </div>
          <button type="submit" class="ak-btn is-primary is-block" :disabled="submitting">
            <i class="ak-ico ak-ico-login" aria-hidden="true"></i>
            {{ submitting ? '登录中…' : '使用密码登录' }}
          </button>
        </form>
      </template>

      <div v-if="!oauth2Enabled && !allowLegacy" class="ak-note is-warning">
        <div class="ak-note-title">尚未配置管理员登录方式</div>
        <div class="ak-note-sub">请在服务端配置 OAuth2 管理员白名单，或启用 ALLOW_LEGACY_ADMIN_LOGIN。</div>
      </div>

      <div class="ak-row-between">
        <RouterLink class="ak-link" to="/">
          <i class="ak-ico ak-ico-arrow-left is-sm" aria-hidden="true"></i>
          返回首页
        </RouterLink>
        <span class="ak-hint">需要帮助请联系站点管理员</span>
      </div>
    </section>
  </div>
</template>
