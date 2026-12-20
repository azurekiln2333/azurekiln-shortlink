<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { RouterLink, RouterView, useRoute, useRouter } from 'vue-router';
import ThemeSwitcher from '@/components/common/ThemeSwitcher.vue';
import { api } from '@/api/client';
import { loadBootstrap, setPendingUsersCount, useAppState, useToast } from '@/composables/useAppState';

interface NavItem {
  label: string;
  to: string;
  icon: string;
  name?: string;
  exact?: boolean;
  badgeKey?: 'pendingUsers';
}

interface NavGroup {
  caption: string;
  items: NavItem[];
}

const COLLAPSE_KEY = 'ak-admin-sidebar-collapsed';

const { state } = useAppState();
const { success, error } = useToast();
const route = useRoute();
const router = useRouter();

const collapsed = ref(false);
const drawerOpen = ref(false);
const loggingOut = ref(false);

function readCollapsed(): boolean {
  try {
    return window.localStorage.getItem(COLLAPSE_KEY) === '1';
  } catch {
    return false;
  }
}

function persistCollapsed(value: boolean): void {
  try {
    window.localStorage.setItem(COLLAPSE_KEY, value ? '1' : '0');
  } catch {
    // ignore storage errors
  }
}

onMounted(() => {
  collapsed.value = readCollapsed();
  void refreshPendingUsers();
});

async function refreshPendingUsers(): Promise<void> {
  try {
    const result = await api.getAdminUsers('pending');
    setPendingUsersCount(result.items.length);
  } catch {
    // sidebar badge is best-effort; views surface their own errors
  }
}

function toggleSidebar(): void {
  if (isNarrow()) {
    drawerOpen.value = !drawerOpen.value;
    return;
  }
  collapsed.value = !collapsed.value;
  persistCollapsed(collapsed.value);
}

function closeDrawer(): void {
  drawerOpen.value = false;
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && drawerOpen.value) {
    drawerOpen.value = false;
  }
}

function isNarrow(): boolean {
  return typeof window !== 'undefined' && window.innerWidth < 1024;
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown);
});

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown);
});

watch(
  () => route.fullPath,
  () => {
    drawerOpen.value = false;
  }
);

const navGroups: NavGroup[] = [
  {
    caption: '概览与内容',
    items: [
      { label: '运营概览', to: '/admin', icon: 'dashboard', exact: true },
      { label: '链接管理', to: '/admin/links', icon: 'link' },
    ],
  },
  {
    caption: '安全与治理',
    items: [
      {
        label: '用户审核',
        to: '/admin/users',
        icon: 'users',
        badgeKey: 'pendingUsers',
      },
      { label: '域名黑名单', to: '/admin/blocked-domains', icon: 'ban' },
      { label: '审计日志', to: '/admin/audit', icon: 'history' },
    ],
  },
  {
    caption: '系统配置',
    items: [{ label: '网站设置', to: '/admin/settings', icon: 'settings' }],
  },
];

const adminName = computed(() => state.data.auth.admin?.username || '管理员');
const siteName = computed(() => state.data.site.name || 'AzureKiln Link');
const pendingUsers = computed(() => state.pendingUsersCount);

function isActive(item: NavItem): boolean {
  const target = item.to.replace(/\/$/, '') || '/admin';
  const current = route.path.replace(/\/$/, '') || '/';
  if (item.exact) return current === target || current === '/';
  return current === target || current.startsWith(`${target}/`);
}

async function logout(): Promise<void> {
  if (loggingOut.value) return;
  loggingOut.value = true;
  try {
    await api.logoutAdmin();
    await loadBootstrap(true);
    setPendingUsersCount(0);
    success('已退出登录');
    await router.push('/admin/login');
  } catch (err) {
    error(err instanceof Error ? err.message : '退出登录失败');
  } finally {
    loggingOut.value = false;
  }
}
</script>

<template>
  <div class="ak-app" :class="{ 'is-collapsed': collapsed }">
    <header class="ak-topbar">
      <div class="ak-topbar-start">
        <button
          type="button"
          class="ak-icon-btn"
          aria-label="折叠或展开侧栏"
          :aria-expanded="!collapsed"
          @click="toggleSidebar"
        >
          <i class="ak-ico" :class="collapsed ? 'ak-ico-sidebar-expand' : 'ak-ico-sidebar-collapse'" aria-hidden="true"></i>
        </button>
        <RouterLink class="ak-brand" to="/admin">
          <span class="ak-brand-mark" aria-hidden="true">AK</span>
          <span class="ak-brand-name">{{ siteName }}</span>
          <span class="ak-brand-sub">管理面板</span>
        </RouterLink>
      </div>

      <div class="ak-topbar-end">
        <span class="ak-admin-who" :title="`当前管理员：${adminName}`">
          <span class="ak-avatar" aria-hidden="true">{{ adminName.slice(0, 1).toUpperCase() }}</span>
          <span class="ak-admin-who-name">{{ adminName }}</span>
        </span>
        <ThemeSwitcher />
        <RouterLink class="ak-btn is-secondary is-sm" to="/">
          <i class="ak-ico ak-ico-globe is-sm" aria-hidden="true"></i>
          <span class="ak-admin-hide-xs">返回站点</span>
        </RouterLink>
        <button type="button" class="ak-btn is-ghost is-sm" :disabled="loggingOut" @click="logout">
          <i class="ak-ico ak-ico-logout is-sm" aria-hidden="true"></i>
          <span class="ak-admin-hide-xs">注销</span>
        </button>
      </div>
    </header>

    <div class="ak-layout">
      <div
        class="ak-nav-overlay"
        :class="{ 'is-visible': drawerOpen }"
        aria-hidden="true"
        @click="closeDrawer"
      ></div>

      <aside class="ak-sidebar" :class="{ 'is-open': drawerOpen }" aria-label="管理导航">
        <div class="ak-sidebar-head">
          <span>管理导航</span>
          <button type="button" class="ak-icon-btn is-sm" aria-label="关闭导航" @click="closeDrawer">
            <i class="ak-ico ak-ico-x" aria-hidden="true"></i>
          </button>
        </div>

        <nav class="ak-nav">
          <div v-for="group in navGroups" :key="group.caption" class="ak-nav-group">
            <div class="ak-nav-group-head">
              <span class="ak-nav-caption">{{ group.caption }}</span>
            </div>
            <RouterLink
              v-for="item in group.items"
              :key="item.to"
              class="ak-nav-item"
              :class="{ 'is-active': isActive(item) }"
              :to="item.to"
              :aria-current="isActive(item) ? 'page' : undefined"
            >
              <span class="ak-nav-icon" aria-hidden="true">
                <i class="ak-ico" :class="`ak-ico-${item.icon}`"></i>
              </span>
              <span class="ak-nav-label">{{ item.label }}</span>
              <span v-if="item.badgeKey === 'pendingUsers' && pendingUsers > 0" class="ak-nav-count">{{ pendingUsers }}</span>
              <span class="ak-nav-tip">{{ item.label }}</span>
            </RouterLink>
          </div>
        </nav>

        <div class="ak-sidebar-foot">
          <RouterLink class="ak-nav-item" to="/admin/links">
            <span class="ak-nav-icon" aria-hidden="true">
              <i class="ak-ico ak-ico-plus"></i>
            </span>
            <span class="ak-nav-label">查看短链列表</span>
            <span class="ak-nav-tip">查看短链列表</span>
          </RouterLink>
        </div>
      </aside>

      <main class="ak-inset">
        <div class="ak-page">
          <RouterView />
        </div>
      </main>
    </div>
  </div>
</template>

<style scoped>
.ak-admin-who {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  padding: 0 4px;
  color: var(--ak-ink-2);
  font-size: var(--ak-fs-small);
  font-weight: 550;
}

.ak-admin-who-name {
  max-width: 120px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

@media (max-width: 767.98px) {
  .ak-admin-who-name,
  .ak-admin-hide-xs {
    display: none;
  }
}
</style>
