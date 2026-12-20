<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { RouterLink, RouterView, useRoute } from 'vue-router';
import BookmarkletModal from '@/components/common/BookmarkletModal.vue';
import ThemeSwitcher from '@/components/common/ThemeSwitcher.vue';
import { useAppState } from '@/composables/useAppState';

const route = useRoute();
const { state } = useAppState();

const drawerOpen = ref(false);
const bookmarkletOpen = ref(false);

const site = computed(() => state.data.site);
const auth = computed(() => state.data.auth);
const siteName = computed(() => site.value.name || 'AzureKiln Link');
const hasLogoImage = computed(() => site.value.logoType === 1);

/** Normalize a stored logo path so it resolves from the site root on any route. */
function assetUrl(value: string): string {
  if (!value) return '';
  if (/^(?:https?:)?\/\//i.test(value) || value.startsWith('/')) return value;
  return `/${value.replace(/^\.?\//, '')}`;
}

const logoLight = computed(() => assetUrl(site.value.logoLight) || 'img/logo-light.png');
const logoDark = computed(() => assetUrl(site.value.logoDark) || logoLight.value);

interface NavItem {
  name: string;
  label: string;
}

const navItems: NavItem[] = [
  { name: 'home', label: '首页' },
  { name: 'statics', label: '公开统计' },
  { name: 'api-docs', label: 'API 接口' },
  { name: 'about', label: '关于我们' },
  { name: 'contact', label: '联系我们' },
  { name: 'tos', label: '使用许可' },
];

const drawerItems = [
  { name: 'home', label: '首页', icon: 'link' },
  { name: 'statics', label: '公开统计', icon: 'bar-chart' },
  { name: 'api-docs', label: 'API 接口', icon: 'code' },
  { name: 'about', label: '关于我们', icon: 'info' },
  { name: 'contact', label: '联系我们', icon: 'mail' },
  { name: 'tos', label: '使用许可', icon: 'shield' },
];

function isNavActive(name: string): boolean {
  if (name === 'statics') {
    return route.name === 'statics' || route.name === 'stats' || route.name === 'created';
  }
  return route.name === name;
}

const adminEntry = computed(() =>
  auth.value.admin ? { name: 'admin-overview' } : { name: 'admin-login' }
);

watch(
  () => route.fullPath,
  () => {
    drawerOpen.value = false;
  }
);
</script>

<template>
  <div class="ak-app is-public">
    <header class="ak-topbar">
      <div class="ak-topbar-start" style="flex: 1 1 auto">
        <button
          type="button"
          class="ak-icon-btn ak-topbar-menu-btn"
          aria-label="打开导航菜单"
          :aria-expanded="drawerOpen"
          @click="drawerOpen = true"
        >
          <i class="ak-ico is-lg ak-ico-menu" aria-hidden="true"></i>
        </button>
        <RouterLink class="ak-brand" :to="{ name: 'home' }" :aria-label="`${siteName} 首页`">
          <span v-if="hasLogoImage" class="ak-brand-mark is-logo">
            <img class="ak-logo-light" :src="logoLight" :alt="`${siteName} Logo`" />
            <img class="ak-logo-dark" :src="logoDark" :alt="`${siteName} Logo`" />
          </span>
          <span v-else class="ak-brand-mark" aria-hidden="true">A</span>
          <span class="ak-brand-text"><span class="ak-brand-name">{{ siteName }}</span></span>
        </RouterLink>
        <span class="ak-topbar-divider" aria-hidden="true"></span>
        <nav class="ak-topnav" aria-label="主导航">
          <RouterLink
            v-for="item in navItems"
            :key="item.name"
            class="ak-topnav-link"
            :class="{ 'is-active': isNavActive(item.name) }"
            :to="{ name: item.name }"
          >
            {{ item.label }}
          </RouterLink>
        </nav>
      </div>
      <div class="ak-topbar-end">
        <button
          type="button"
          class="ak-btn is-secondary is-sm"
          title="收藏夹快捷功能"
          @click="bookmarkletOpen = true"
        >
          <i class="ak-ico is-sm ak-ico-zap" aria-hidden="true"></i>
          <span class="ak-hide-sm">快捷缩短</span>
        </button>
        <RouterLink
          v-if="auth.user"
          class="ak-btn is-ghost is-sm"
          :to="{ name: 'my-links' }"
          title="我的短链"
        >
          <i class="ak-ico is-sm ak-ico-list" aria-hidden="true"></i>
          <span class="ak-hide-sm">我的短链</span>
        </RouterLink>
        <RouterLink class="ak-icon-btn" :to="{ name: 'account' }" aria-label="用户账户" title="用户账户">
          <i class="ak-ico ak-ico-user" aria-hidden="true"></i>
        </RouterLink>
        <ThemeSwitcher class="ak-hide-sm" />
        <RouterLink class="ak-icon-btn" :to="adminEntry" aria-label="管理后台" title="管理后台">
          <i class="ak-ico ak-ico-dashboard" aria-hidden="true"></i>
        </RouterLink>
      </div>
    </header>

    <div
      class="ak-nav-overlay ak-public-scrim"
      :class="{ 'is-visible': drawerOpen }"
      @click="drawerOpen = false"
    ></div>

    <aside
      class="ak-sidebar ak-public-drawer"
      :class="{ 'is-open': drawerOpen }"
      aria-label="站点导航"
    >
      <div class="ak-sidebar-head">
        <span class="ak-brand-name">{{ siteName }}</span>
        <button type="button" class="ak-icon-btn is-sm" aria-label="关闭导航菜单" @click="drawerOpen = false">
          <i class="ak-ico is-sm ak-ico-x" aria-hidden="true"></i>
        </button>
      </div>
      <nav class="ak-nav">
        <div class="ak-nav-group">
          <div class="ak-nav-group-head"><span class="ak-nav-caption">站点导航</span></div>
          <RouterLink
            v-for="item in drawerItems"
            :key="item.name"
            class="ak-nav-item"
            :class="{ 'is-active': isNavActive(item.name) }"
            :to="{ name: item.name }"
          >
            <span class="ak-nav-icon">
              <i class="ak-ico" :class="`ak-ico-${item.icon}`" aria-hidden="true"></i>
            </span>
            <span class="ak-nav-label">{{ item.label }}</span>
          </RouterLink>
        </div>
        <div class="ak-nav-group">
          <div class="ak-nav-group-head"><span class="ak-nav-caption">工作台</span></div>
          <button
            type="button"
            class="ak-nav-item"
            @click="bookmarkletOpen = true; drawerOpen = false"
          >
            <span class="ak-nav-icon"><i class="ak-ico ak-ico-zap" aria-hidden="true"></i></span>
            <span class="ak-nav-label">快捷缩短</span>
          </button>
          <RouterLink v-if="auth.user" class="ak-nav-item" :to="{ name: 'my-links' }">
            <span class="ak-nav-icon"><i class="ak-ico ak-ico-list" aria-hidden="true"></i></span>
            <span class="ak-nav-label">我的短链</span>
          </RouterLink>
          <RouterLink class="ak-nav-item" :to="{ name: 'account' }">
            <span class="ak-nav-icon"><i class="ak-ico ak-ico-user" aria-hidden="true"></i></span>
            <span class="ak-nav-label">用户账户</span>
          </RouterLink>
          <RouterLink class="ak-nav-item" :to="adminEntry">
            <span class="ak-nav-icon"><i class="ak-ico ak-ico-dashboard" aria-hidden="true"></i></span>
            <span class="ak-nav-label">管理后台</span>
          </RouterLink>
        </div>
      </nav>
      <div class="ak-drawer-block">
        <p class="ak-drawer-caption">主题</p>
        <ThemeSwitcher />
      </div>
    </aside>

    <main class="ak-inset">
      <div class="ak-page">
        <RouterView />
      </div>
    </main>

    <BookmarkletModal :open="bookmarkletOpen" @close="bookmarkletOpen = false" />
  </div>
</template>
