import { createRouter, createWebHistory } from 'vue-router';
import { applyCustomCss, loadBootstrap, useAppState } from '@/composables/useAppState';

const PublicLayout = () => import('@/layouts/PublicLayout.vue');
const AdminLayout = () => import('@/layouts/AdminLayout.vue');

export const router = createRouter({
  history: createWebHistory(),
  scrollBehavior() {
    return { top: 0 };
  },
  routes: [
    // Legacy PHP URL redirects
    { path: '/index.php', redirect: '/' },
    { path: '/about.php', redirect: '/about' },
    { path: '/api-about.php', redirect: '/api-docs' },
    { path: '/contact.php', redirect: '/contact' },
    { path: '/tos.php', redirect: '/tos' },
    { path: '/statics.php', redirect: '/statics' },
    { path: '/account.php', redirect: '/account' },
    { path: '/my-links.php', redirect: '/my-links' },
    {
      path: '/stats.php',
      redirect: (to) => {
        const id = typeof to.query.id === 'string' ? to.query.id.trim() : '';
        return id ? `/stats/${encodeURIComponent(id)}` : '/statics';
      },
    },
    { path: '/404.php', redirect: '/404' },
    { path: '/install/index.html', redirect: '/install' },
    { path: '/admin/index.php', redirect: '/admin' },
    { path: '/admin/login.php', redirect: '/admin/login' },
    { path: '/admin/links.php', redirect: '/admin/links' },
    { path: '/admin/users.php', redirect: '/admin/users' },
    { path: '/admin/blocked-domains.php', redirect: '/admin/blocked-domains' },
    { path: '/admin/audit.php', redirect: '/admin/audit' },
    { path: '/admin/settings.php', redirect: '/admin/settings' },

    // Public & User routes
    {
      path: '/',
      component: PublicLayout,
      meta: { applyCustomCss: true },
      children: [
        {
          path: '',
          name: 'home',
          component: () => import('@/views/public/HomeView.vue'),
          meta: { title: '首页' },
        },
        {
          path: 'created/:alias',
          name: 'created',
          component: () => import('@/views/public/CreatedView.vue'),
          meta: { title: '生成成功' },
        },
        {
          path: 'stats/:alias',
          name: 'stats',
          component: () => import('@/views/public/StatsView.vue'),
          meta: { title: '短链统计' },
        },
        {
          path: 'statics',
          name: 'statics',
          component: () => import('@/views/public/StaticsView.vue'),
          meta: { title: '公开统计' },
        },
        {
          path: 'account',
          name: 'account',
          component: () => import('@/views/public/AccountView.vue'),
          meta: { title: '用户账户' },
        },
        {
          path: 'my-links',
          name: 'my-links',
          component: () => import('@/views/public/MyLinksView.vue'),
          meta: { title: '我的短链' },
        },
        {
          path: 'about',
          name: 'about',
          component: () => import('@/views/public/AboutView.vue'),
          meta: { title: '关于我们' },
        },
        {
          path: 'api-docs',
          name: 'api-docs',
          component: () => import('@/views/public/ApiDocsView.vue'),
          meta: { title: 'API 接口' },
        },
        {
          path: 'contact',
          name: 'contact',
          component: () => import('@/views/public/ContactView.vue'),
          meta: { title: '联系我们' },
        },
        {
          path: 'tos',
          name: 'tos',
          component: () => import('@/views/public/TosView.vue'),
          meta: { title: '使用许可' },
        },
        {
          path: 'install',
          name: 'install',
          component: () => import('@/views/public/InstallView.vue'),
          meta: { title: '安装或升级', applyCustomCss: false },
        },
        {
          path: 'r/:alias/password',
          name: 'redirect-password',
          component: () => import('@/views/public/PasswordGateView.vue'),
          meta: { title: '受保护的链接' },
        },
        {
          path: 'r/:alias/splash',
          name: 'redirect-splash',
          component: () => import('@/views/public/SplashRedirectView.vue'),
          meta: { title: '即将跳转' },
        },
        {
          path: 'error',
          name: 'error',
          component: () => import('@/views/public/ErrorView.vue'),
          meta: { title: '访问错误' },
        },
        {
          path: '404',
          name: 'not-found',
          component: () => import('@/views/public/NotFoundView.vue'),
          meta: { title: '404 Not Found' },
        },
      ],
    },

    // Admin Login (standalone gate)
    {
      path: '/admin/login',
      name: 'admin-login',
      component: () => import('@/views/admin/AdminLoginView.vue'),
      meta: { title: '登录管理面板', applyCustomCss: false },
    },

    // Admin Console (inset sidebar shell)
    {
      path: '/admin',
      component: AdminLayout,
      meta: { requiresAdmin: true, applyCustomCss: false },
      children: [
        {
          path: '',
          name: 'admin-overview',
          component: () => import('@/views/admin/AdminOverviewView.vue'),
          meta: { title: '运营概览' },
        },
        {
          path: 'links',
          name: 'admin-links',
          component: () => import('@/views/admin/AdminLinksView.vue'),
          meta: { title: '链接管理' },
        },
        {
          path: 'users',
          name: 'admin-users',
          component: () => import('@/views/admin/AdminUsersView.vue'),
          meta: { title: '用户审核' },
        },
        {
          path: 'blocked-domains',
          name: 'admin-blocked-domains',
          component: () => import('@/views/admin/AdminBlockedDomainsView.vue'),
          meta: { title: '域名黑名单' },
        },
        {
          path: 'audit',
          name: 'admin-audit',
          component: () => import('@/views/admin/AdminAuditView.vue'),
          meta: { title: '审计日志' },
        },
        {
          path: 'settings',
          name: 'admin-settings',
          component: () => import('@/views/admin/AdminSettingsView.vue'),
          meta: { title: '网站设置' },
        },
      ],
    },

    // Fallback for injected redirect pages or unknown routes
    {
      path: '/:pathMatch(.*)*',
      component: PublicLayout,
      children: [
        {
          path: '',
          name: 'catch-all',
          component: () => import('@/views/public/NotFoundView.vue'),
          meta: { title: '404 Not Found' },
        },
      ],
    },
  ],
});

router.beforeEach(async (to) => {
  const { state } = useAppState();
  if (!state.loaded) {
    await loadBootstrap();
  }

  if (to.meta.requiresAdmin && !state.data.auth.admin) {
    return { name: 'admin-login', query: { redirect: to.fullPath } };
  }
  if (to.name === 'admin-login' && state.data.auth.admin) {
    return { name: 'admin-overview' };
  }
  return true;
});

router.afterEach((to) => {
  const { state } = useAppState();
  const siteName = state.data.site.name || 'AzureKiln Link';
  const pageTitle = typeof to.meta.title === 'string' ? to.meta.title : '';
  document.title = pageTitle && to.name !== 'home' ? `${pageTitle} - ${siteName}` : siteName;

  const shouldApplyCss = to.matched.every((r) => r.meta.applyCustomCss !== false);
  applyCustomCss(state.data.site.customCss, shouldApplyCss);
});

export default router;
