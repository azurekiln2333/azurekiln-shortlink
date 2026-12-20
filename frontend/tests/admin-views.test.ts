import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createMemoryHistory, createRouter } from 'vue-router';
import type { Component } from 'vue';

const apiMock = vi.hoisted(() => ({
  loginAdminLegacy: vi.fn(),
  getAdminOverview: vi.fn(),
  cleanOldLinks: vi.fn(),
  getAdminUsers: vi.fn(),
  updateAdminUserStatus: vi.fn(),
  getBlockedDomains: vi.fn(),
  addBlockedDomain: vi.fn(),
  setBlockedDomainEnabled: vi.fn(),
  deleteBlockedDomain: vi.fn(),
  getAdminSettings: vi.fn(),
  updateAdminGeneralSettings: vi.fn(),
  updateAdminAdsSettings: vi.fn(),
  updateAdminCssSettings: vi.fn(),
  updateAdminCredentials: vi.fn(),
  getAdminLinks: vi.fn(),
  toggleAdminLink: vi.fn(),
  deleteAdminLink: vi.fn(),
  getAdminAuditLogs: vi.fn(),
  logoutAdmin: vi.fn(),
  getBootstrap: vi.fn(),
}));

vi.mock('@/api/client', () => ({
  api: apiMock,
  ApiError: class ApiError extends Error {
    status: number;
    constructor(message: string, status = 400) {
      super(message);
      this.status = status;
    }
  },
  setCsrfToken: vi.fn(),
  getCsrfToken: vi.fn(() => ''),
}));

import AdminLoginView from '@/views/admin/AdminLoginView.vue';
import AdminOverviewView from '@/views/admin/AdminOverviewView.vue';
import AdminUsersView from '@/views/admin/AdminUsersView.vue';
import AdminBlockedDomainsView from '@/views/admin/AdminBlockedDomainsView.vue';
import AdminSettingsView from '@/views/admin/AdminSettingsView.vue';
import { loadBootstrap, useAppState } from '@/composables/useAppState';

const Blank = { template: '<div />' };

function buildRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: Blank },
      { path: '/admin', component: Blank },
      { path: '/admin/users', component: Blank },
      { path: '/admin/links', component: Blank },
      { path: '/admin/login', component: Blank },
      { path: '/stats/:alias', component: Blank },
      { path: '/:pathMatch(.*)*', component: Blank },
    ],
  });
}

async function mountView(component: Component, options: { route?: string } = {}) {
  const router = buildRouter();
  const route = options.route || '/admin';
  await router.push(route);
  await router.isReady();
  const wrapper = mount(component, {
    global: {
      plugins: [router],
      stubs: { Teleport: true },
    },
  });
  await flushPromises();
  return { wrapper, router };
}

function setBootstrapAuth(partial: {
  oauth2AdminEnabled?: boolean;
  allowLegacyAdminLogin?: boolean;
  admin?: { username: string; oauth2: boolean } | null;
}): void {
  const { state } = useAppState();
  state.data.auth.oauth2AdminEnabled = partial.oauth2AdminEnabled ?? false;
  state.data.auth.allowLegacyAdminLogin = partial.allowLegacyAdminLogin ?? false;
  state.data.auth.admin = partial.admin ?? { username: 'root', oauth2: false };
}

beforeEach(() => {
  vi.clearAllMocks();
  setBootstrapAuth({});
  apiMock.getBootstrap.mockResolvedValue(useAppState().state.data);
});

describe('AdminLoginView', () => {
  it('hides the legacy password form when only OAuth2 is enabled', async () => {
    setBootstrapAuth({ oauth2AdminEnabled: true, allowLegacyAdminLogin: false, admin: null });

    const { wrapper } = await mountView(AdminLoginView, { route: '/admin/login' });

    expect(wrapper.find('.ak-gate-card').exists()).toBe(true);
    expect(wrapper.find('a[href="/api/auth/admin/oauth2"]').exists()).toBe(true);
    expect(wrapper.find('#admin-username').exists()).toBe(false);
    expect(wrapper.find('form').exists()).toBe(false);
  });

  it('shows the legacy form when allowLegacyAdminLogin is true and submits credentials', async () => {
    setBootstrapAuth({ oauth2AdminEnabled: true, allowLegacyAdminLogin: true, admin: null });
    apiMock.loginAdminLegacy.mockResolvedValue({ success: true, username: 'root' });

    const { wrapper } = await mountView(AdminLoginView, { route: '/admin/login' });

    expect(wrapper.find('#admin-username').exists()).toBe(true);
    expect(wrapper.find('#admin-password').exists()).toBe(true);

    await wrapper.find('#admin-username').setValue('root');
    await wrapper.find('#admin-password').setValue('secret');
    await wrapper.find('form').trigger('submit');
    await flushPromises();

    expect(apiMock.loginAdminLegacy).toHaveBeenCalledWith({ username: 'root', password: 'secret' });
  });

  it('surfaces OAuth2 callback errors from the query string', async () => {
    setBootstrapAuth({ oauth2AdminEnabled: true, admin: null });

    const { wrapper } = await mountView(AdminLoginView, {
      route: '/admin/login?error=oauth2_denied',
    });

    expect(wrapper.find('.ak-alert.is-danger').text()).toContain('oauth2_denied');
  });
});

describe('AdminOverviewView', () => {
  const overviewPayload = {
    adminUser: 'root',
    stats: { totalClicks: 1200, totalLinks: 340, todayLinks: 12, pendingUsers: 4 },
    latestLinks: [
      {
        id: 7,
        alias: 'promo',
        url: 'https://example.com/very/long/path',
        shortUrl: 'https://s.example.com/promo',
        hits: 42,
        status: 'active' as const,
        effectiveStatus: 'active' as const,
        date: '2026-01-05 10:00:00',
        dateAgo: '2 天前',
      },
    ],
  };

  it('renders the four KPI metrics and the latest link table', async () => {
    apiMock.getAdminOverview.mockResolvedValue(overviewPayload);

    const { wrapper } = await mountView(AdminOverviewView);

    const metrics = wrapper.findAll('.ak-summary-item');
    expect(metrics).toHaveLength(4);
    expect(metrics[0].text()).toContain('总点击');
    expect(metrics[0].text()).toContain('1,200');
    expect(metrics[1].text()).toContain('340');
    expect(metrics[2].text()).toContain('12');
    expect(metrics[3].text()).toContain('4');
    expect(metrics[3].find('a').attributes('href')).toBe('/admin/users');
    expect(useAppState().state.pendingUsersCount).toBe(4);

    expect(wrapper.find('table').text()).toContain('promo');
    expect(wrapper.find('table').text()).toContain('42');
  });

  it('asks for confirmation before cleaning old links and reports results', async () => {
    apiMock.getAdminOverview.mockResolvedValue(overviewPayload);
    apiMock.cleanOldLinks.mockResolvedValue({
      success: true,
      days: 30,
      retentionDays: 180,
      deletedLinks: 5,
      deletedClicks: 90,
      deletedRateLimits: 3,
      message: '清理成功',
    });

    const { wrapper } = await mountView(AdminOverviewView);
    expect(apiMock.cleanOldLinks).not.toHaveBeenCalled();

    const cleanButton = wrapper.findAll('button').find((btn) => btn.text() === '删除');
    expect(cleanButton).toBeTruthy();
    await cleanButton!.trigger('click');
    await flushPromises();

    expect(wrapper.text()).toContain('确认清理旧链接');
    expect(apiMock.cleanOldLinks).not.toHaveBeenCalled();

    const confirmButton = wrapper.findAll('button').find((btn) => btn.text() === '确认删除');
    expect(confirmButton).toBeTruthy();
    await confirmButton!.trigger('click');
    await flushPromises();

    expect(apiMock.cleanOldLinks).toHaveBeenCalledWith(30);
    expect(wrapper.text()).toContain('已删除链接 5 条');
    expect(wrapper.text()).toContain('90');
  });
});

describe('AdminUsersView', () => {
  const users = [
    {
      id: 1,
      provider: 'oauth2',
      subject: 'sub-pending',
      email: 'pending@example.com',
      displayName: '待审核用户',
      status: 'pending' as const,
      createdAt: '2026-01-01 10:00:00',
      lastLoginAt: null,
      approvedAt: null,
      approvedBy: '',
    },
    {
      id: 2,
      provider: 'oauth2',
      subject: 'sub-approved',
      email: 'approved@example.com',
      displayName: '已批准用户',
      status: 'approved' as const,
      createdAt: '2025-12-01 10:00:00',
      lastLoginAt: '2026-01-02 09:00:00',
      approvedAt: '2025-12-02 10:00:00',
      approvedBy: 'root',
    },
  ];

  it('lists users and approves a pending account', async () => {
    apiMock.getAdminUsers.mockResolvedValue({ items: users });
    apiMock.updateAdminUserStatus.mockResolvedValue({ success: true, status: 'approved', message: '用户已批准。' });

    const { wrapper } = await mountView(AdminUsersView, { route: '/admin/users' });

    expect(wrapper.text()).toContain('待审核用户');
    expect(wrapper.text()).toContain('sub-pending');
    expect(useAppState().state.pendingUsersCount).toBe(1);

    const approveButton = wrapper.findAll('button').find((btn) => btn.text() === '批准');
    expect(approveButton).toBeTruthy();
    await approveButton!.trigger('click');
    await flushPromises();

    expect(apiMock.updateAdminUserStatus).toHaveBeenCalledWith(1, 'approve');
    expect(apiMock.getAdminUsers).toHaveBeenCalledTimes(2);
  });

  it('filters by status chip', async () => {
    apiMock.getAdminUsers.mockResolvedValue({ items: users });

    const { wrapper } = await mountView(AdminUsersView, { route: '/admin/users' });

    const chips = wrapper.findAll('.ak-stat-chip');
    const approvedChip = chips.find((chip) => chip.text().includes('已批准'));
    expect(approvedChip).toBeTruthy();
    await approvedChip!.trigger('click');

    const rows = wrapper.findAll('tbody tr');
    expect(rows).toHaveLength(1);
    expect(rows[0].text()).toContain('已批准用户');
  });
});

describe('AdminBlockedDomainsView', () => {
  const domains = [
    {
      id: 5,
      hostname: 'spam.example.com',
      note: '垃圾推广',
      enabled: true,
      createdAt: '2026-01-03 08:00:00',
      createdBy: 'root',
    },
  ];

  it('adds a normalized hostname to the blacklist', async () => {
    apiMock.getBlockedDomains.mockResolvedValue({ items: domains });
    apiMock.addBlockedDomain.mockResolvedValue({ success: true, message: '域名已加入黑名单。' });

    const { wrapper } = await mountView(AdminBlockedDomainsView, { route: '/admin' });

    await wrapper.find('#blocked-hostname').setValue('https://Evil.Example.com/path');
    await wrapper.find('#blocked-note').setValue('测试');
    await wrapper.find('form').trigger('submit');
    await flushPromises();

    expect(apiMock.addBlockedDomain).toHaveBeenCalledWith({ hostname: 'evil.example.com', note: '测试' });
    expect(apiMock.getBlockedDomains).toHaveBeenCalledTimes(2);
  });

  it('disables a rule and deletes it after confirmation', async () => {
    apiMock.getBlockedDomains.mockResolvedValue({ items: domains });
    apiMock.setBlockedDomainEnabled.mockResolvedValue({ success: true, message: '域名规则已停用。' });
    apiMock.deleteBlockedDomain.mockResolvedValue({ success: true, message: '域名规则已删除。' });

    const { wrapper } = await mountView(AdminBlockedDomainsView, { route: '/admin' });

    const disableButton = wrapper.findAll('button').find((btn) => btn.text() === '停用');
    expect(disableButton).toBeTruthy();
    await disableButton!.trigger('click');
    await flushPromises();
    expect(apiMock.setBlockedDomainEnabled).toHaveBeenCalledWith(5, false);

    const deleteButton = wrapper.findAll('button').find((btn) => btn.text() === '删除');
    expect(deleteButton).toBeTruthy();
    await deleteButton!.trigger('click');
    await flushPromises();
    expect(wrapper.text()).toContain('删除黑名单规则');
    expect(apiMock.deleteBlockedDomain).not.toHaveBeenCalled();

    const confirmButton = wrapper.findAll('button').find((btn) => btn.text() === '确认删除');
    await confirmButton!.trigger('click');
    await flushPromises();
    expect(apiMock.deleteBlockedDomain).toHaveBeenCalledWith(5);
  });
});

describe('AdminSettingsView', () => {
  const settingsPayload = {
    general: {
      name: 'AzureKiln Link',
      url: 'https://short.example.com',
      logoLight: 'img/logo-light.png',
      logoDark: 'img/logo-dark.png',
      logoType: true,
      redirect: true,
      wait: 5,
      email: 'admin@example.com',
    },
    ads: { ad1: '<b>ad1</b>', ad2: '', ad3: '', ad4: '' },
    css: 'body { color: red; }',
    adminUser: 'root',
  };

  it('switches between the four tabs and syncs the URL hash', async () => {
    apiMock.getAdminSettings.mockResolvedValue(settingsPayload);

    const { wrapper, router } = await mountView(AdminSettingsView, { route: '/admin/settings' });

    expect(wrapper.find('#setting-name').exists()).toBe(true);

    const tabs = wrapper.findAll('.ak-tab');
    expect(tabs).toHaveLength(4);

    await tabs[1].trigger('click');
    await flushPromises();
    expect(wrapper.find('#ad1').exists()).toBe(true);
    expect(router.currentRoute.value.hash).toBe('#ads');

    await tabs[2].trigger('click');
    await flushPromises();
    expect(wrapper.find('#setting-css').exists()).toBe(true);
    expect(router.currentRoute.value.hash).toBe('#css');

    await tabs[3].trigger('click');
    await flushPromises();
    expect(wrapper.find('#setting-admin-user').exists()).toBe(true);
    expect(router.currentRoute.value.hash).toBe('#admin');
  });

  it('opens the tab requested through the URL hash', async () => {
    apiMock.getAdminSettings.mockResolvedValue(settingsPayload);

    const { wrapper } = await mountView(AdminSettingsView, { route: '/admin/settings#css' });

    expect(wrapper.find('#setting-css').exists()).toBe(true);
    const activeTab = wrapper.find('.ak-tab.is-active');
    expect(activeTab.text()).toContain('自定义 CSS');
  });

  it('saves general settings with the expected payload', async () => {
    apiMock.getAdminSettings.mockResolvedValue(settingsPayload);
    apiMock.updateAdminGeneralSettings.mockResolvedValue({ success: true, message: '设置已更新' });

    const { wrapper } = await mountView(AdminSettingsView, { route: '/admin/settings' });

    await wrapper.find('#setting-name').setValue('新的站点名');
    await wrapper.find('#setting-wait').setValue(9);
    await wrapper.find('form').trigger('submit');
    await flushPromises();

    expect(apiMock.updateAdminGeneralSettings).toHaveBeenCalledWith({
      name: '新的站点名',
      url: 'https://short.example.com',
      logoLight: 'img/logo-light.png',
      logoDark: 'img/logo-dark.png',
      logoType: true,
      redirect: true,
      wait: 9,
      email: 'admin@example.com',
    });
  });

  it('blocks saving admin credentials when the passwords differ', async () => {
    apiMock.getAdminSettings.mockResolvedValue(settingsPayload);

    const { wrapper } = await mountView(AdminSettingsView, { route: '/admin/settings#admin' });

    await wrapper.find('#setting-admin-pass').setValue('new-secret');
    await wrapper.find('#setting-admin-confirm').setValue('different');
    await wrapper.find('form').trigger('submit');
    await flushPromises();

    expect(apiMock.updateAdminCredentials).not.toHaveBeenCalled();
    expect(wrapper.find('.ak-field-error').text()).toContain('两次输入的密码不一致');

    await wrapper.find('#setting-admin-confirm').setValue('new-secret');
    apiMock.updateAdminCredentials.mockResolvedValue({ success: true, message: '管理员账号已更新' });
    await wrapper.find('form').trigger('submit');
    await flushPromises();

    expect(apiMock.updateAdminCredentials).toHaveBeenCalledWith({
      username: 'root',
      password: 'new-secret',
      passwordConfirmation: 'new-secret',
    });
  });
});

describe('bootstrap refresh integration', () => {
  it('loadBootstrap can be re-run after admin logout', async () => {
    const { state } = useAppState();
    apiMock.getBootstrap.mockResolvedValue(state.data);

    await loadBootstrap(true);

    expect(apiMock.getBootstrap).toHaveBeenCalled();
  });
});
