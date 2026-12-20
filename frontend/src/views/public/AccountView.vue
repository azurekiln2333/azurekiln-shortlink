<script setup lang="ts">
import { computed, ref } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { api } from '@/api/client';
import StatusBadge from '@/components/common/StatusBadge.vue';
import { useAppState, useToast } from '@/composables/useAppState';
import type { UserStatus } from '@/types/api';

const route = useRoute();
const router = useRouter();
const toast = useToast();
const { state, loadBootstrap } = useAppState();

const auth = computed(() => state.data.auth);
const user = computed(() => auth.value.user);
const loggingOut = ref(false);

const errorFromQuery = computed(() => {
  const raw = route.query.error;
  if (typeof raw !== 'string' || !raw.trim()) return '';
  return raw.trim();
});

const statusLabels: Record<UserStatus, string> = {
  pending: '等待管理员审核',
  approved: '已审核，可以生成短链',
  suspended: '账号已被暂停',
  rejected: '账号审核未通过',
};

const statusTone: Record<UserStatus, 'primary' | 'success' | 'warning' | 'danger'> = {
  pending: 'warning',
  approved: 'success',
  suspended: 'danger',
  rejected: 'danger',
};

const loginUrl = '/api/auth/user/oauth2';

async function logout(): Promise<void> {
  loggingOut.value = true;
  try {
    await api.logoutUser();
    await loadBootstrap(true);
    toast.success('已退出登录');
    await router.push({ name: 'home' });
  } catch (err) {
    toast.error(err instanceof Error ? err.message : '退出登录失败');
  } finally {
    loggingOut.value = false;
  }
}
</script>

<template>
  <div class="ak-shell-narrow ak-stack" style="gap: 16px">
    <header class="ak-page-head">
      <div class="ak-page-head-main">
        <div>
          <p class="ak-eyebrow">OAuth2 Account</p>
          <h1 class="ak-page-title">用户账户</h1>
        </div>
      </div>
    </header>

    <div v-if="errorFromQuery" class="ak-alert is-danger" role="alert">
      <i class="ak-ico is-sm ak-ico-alert" aria-hidden="true"></i>
      <span>登录失败：{{ errorFromQuery }}</span>
    </div>

    <section v-if="user" class="ak-card">
      <div class="ak-card-head">
        <h2 class="ak-card-title">当前身份</h2>
        <StatusBadge :tone="statusTone[user.status]" :label="statusLabels[user.status]" dot />
      </div>
      <div class="ak-card-body ak-stack">
        <div class="ak-row" style="gap: 12px">
          <span class="ak-avatar is-lg" aria-hidden="true">
            {{ (user.displayName || user.email || 'U').slice(0, 1).toUpperCase() }}
          </span>
          <div class="ak-stack-sm" style="gap: 2px">
            <span class="ak-cell-strong" style="font-size: 15px">{{ user.displayName || '未命名用户' }}</span>
            <span class="ak-muted">{{ user.email || '未提供邮箱' }}</span>
          </div>
        </div>
        <dl class="ak-detail-list">
          <div>
            <dt>账号状态</dt>
            <dd>{{ statusLabels[user.status] }}</dd>
          </div>
          <div>
            <dt>认证方式</dt>
            <dd>{{ user.provider || 'oauth2' }}</dd>
          </div>
          <div>
            <dt>注册时间</dt>
            <dd>{{ user.createdAt || '—' }}</dd>
          </div>
          <div>
            <dt>最后登录</dt>
            <dd>{{ user.lastLoginAt || '—' }}</dd>
          </div>
        </dl>
        <div v-if="user.status === 'approved'" class="ak-form-actions">
          <RouterLink class="ak-btn is-primary" :to="{ name: 'home' }">
            <i class="ak-ico is-sm ak-ico-link" aria-hidden="true"></i>
            去生成短链
          </RouterLink>
          <RouterLink class="ak-btn is-secondary" :to="{ name: 'my-links' }">
            <i class="ak-ico is-sm ak-ico-list" aria-hidden="true"></i>
            管理我的短链
          </RouterLink>
        </div>
        <div v-else class="ak-alert is-warning" role="status">
          <i class="ak-ico is-sm ak-ico-info" aria-hidden="true"></i>
          <span>账号通过管理员审核后才能生成与管理短链。</span>
        </div>
      </div>
      <div class="ak-card-foot is-end">
        <button type="button" class="ak-btn is-secondary" :disabled="loggingOut" @click="logout">
          <i class="ak-ico is-sm ak-ico-logout" aria-hidden="true"></i>
          {{ loggingOut ? '正在退出…' : '退出登录' }}
        </button>
      </div>
    </section>

    <section v-else class="ak-card">
      <div class="ak-card-body ak-stack ak-center-text">
        <div class="ak-empty-icon ak-mx-auto">
          <i class="ak-ico is-xl ak-ico-user" aria-hidden="true"></i>
        </div>
        <h2 class="ak-card-title">尚未登录</h2>
        <template v-if="auth.oauth2UserEnabled">
          <p class="ak-muted">使用 OAuth2 登录后，管理员审核通过即可生成短链。</p>
          <div class="ak-form-actions" style="justify-content: center">
            <a class="ak-btn is-primary" :href="loginUrl">
              <i class="ak-ico is-sm ak-ico-login" aria-hidden="true"></i>
              使用 OAuth2 登录
            </a>
          </div>
        </template>
        <div v-else class="ak-alert is-warning" role="alert" style="text-align: left">
          <i class="ak-ico is-sm ak-ico-alert" aria-hidden="true"></i>
          <span>OAuth2 尚未配置，暂时无法注册或登录。</span>
        </div>
      </div>
    </section>

    <p class="ak-hint ak-center-text">
      登录遇到问题？请前往
      <RouterLink class="ak-link" :to="{ name: 'contact' }">联系我们</RouterLink>
      反馈。
    </p>
  </div>
</template>
