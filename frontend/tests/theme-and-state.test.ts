import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  applyCustomCss,
  consumeInjectedRedirectState,
  loadBootstrap,
  setPendingUsersCount,
  useAppState,
  useTheme,
  useToast,
} from '@/composables/useAppState';

const bootstrapPayload = {
  csrfToken: 'csrf-token',
  baseUrl: 'https://links.example.com',
  site: {
    name: 'AzureKiln Link',
    url: 'https://links.example.com',
    logoLight: 'img/logo-light.png',
    logoDark: 'img/logo-dark.png',
    logoType: 1,
    redirectEnabled: true,
    waitSeconds: 3,
    customCss: '.ak-hero { color: red; }',
    email: 'hello@example.com',
  },
  ads: { ad1: '', ad2: '', ad3: '', ad4: '' },
  stats: { totalClicks: 100, totalLinks: 10, todayLinks: 2 },
  auth: {
    user: null,
    admin: { username: 'root', oauth2: false },
    canCreate: false,
    oauth2UserEnabled: true,
    oauth2AdminEnabled: true,
    allowLegacyAdminLogin: false,
  },
};

const fetchMock = vi.fn();

beforeEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
  document.head.querySelectorAll('#ak-custom-site-style').forEach((node) => node.remove());
  delete window.__AK_REDIRECT__;

  fetchMock.mockReset();
  fetchMock.mockResolvedValue({
    ok: true,
    status: 200,
    headers: new Headers({ 'content-type': 'application/json' }),
    json: async () => bootstrapPayload,
  });
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.documentElement.removeAttribute('data-theme');
  window.localStorage.clear();
  delete window.__AK_REDIRECT__;
  vi.useRealTimers();
});

describe('useTheme', () => {
  it('removes data-theme for the system mode', () => {
    document.documentElement.setAttribute('data-theme', 'dark');
    const { setTheme } = useTheme();

    setTheme('system');

    expect(document.documentElement.hasAttribute('data-theme')).toBe(false);
    expect(window.localStorage.getItem('ak-theme')).toBe('system');
  });

  it('sets data-theme to light or dark and persists the choice', () => {
    const { themeMode, setTheme } = useTheme();

    setTheme('dark');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(window.localStorage.getItem('ak-theme')).toBe('dark');
    expect(themeMode.value).toBe('dark');

    setTheme('light');
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(window.localStorage.getItem('ak-theme')).toBe('light');
    expect(themeMode.value).toBe('light');
  });

  it('ignores stored values that are not a valid theme mode', () => {
    window.localStorage.setItem('ak-theme', 'neon');
    const { themeMode } = useTheme();

    expect(['system', 'light', 'dark']).toContain(themeMode.value);
    expect(themeMode.value).not.toBe('neon');
  });
});

describe('useToast', () => {
  it('pushes, auto-dismisses and manually dismisses toasts', () => {
    vi.useFakeTimers();
    const { toasts, success, error, dismiss } = useToast();
    const baseline = toasts.value.length;

    success('保存成功');
    error('保存失败');

    expect(toasts.value).toHaveLength(baseline + 2);
    const pushed = toasts.value.slice(-2);
    expect(pushed[0].tone).toBe('success');
    expect(pushed[0].message).toBe('保存成功');
    expect(pushed[1].tone).toBe('danger');

    vi.advanceTimersByTime(3600);
    expect(toasts.value.find((item) => item.id === pushed[0].id)).toBeUndefined();
    expect(toasts.value.some((item) => item.id === pushed[1].id)).toBe(true);

    dismiss(pushed[1].id);
    expect(toasts.value.some((item) => item.id === pushed[1].id)).toBe(false);
  });

  it('exposes the danger tone for errors and warning tone for warnings', () => {
    const { toasts, warning } = useToast();
    const baseline = toasts.value.length;

    warning('请检查输入');

    const latest = toasts.value[toasts.value.length - 1];
    expect(toasts.value).toHaveLength(baseline + 1);
    expect(latest.tone).toBe('warning');
  });
});

describe('bootstrap state', () => {
  it('loads bootstrap data once unless a force refresh is requested', async () => {
    const { state } = useAppState();

    await loadBootstrap(true);
    const firstCalls = fetchMock.mock.calls.length;
    expect(fetchMock).toHaveBeenCalledWith('/api/bootstrap', expect.objectContaining({ credentials: 'same-origin' }));
    expect(state.data.site.name).toBe('AzureKiln Link');
    expect(state.loaded).toBe(true);

    await loadBootstrap();
    expect(fetchMock.mock.calls.length).toBe(firstCalls);

    await loadBootstrap(true);
    expect(fetchMock.mock.calls.length).toBe(firstCalls + 1);
  });

  it('tracks the pending users badge count in shared state', () => {
    const { state } = useAppState();

    setPendingUsersCount(7);
    expect(state.pendingUsersCount).toBe(7);

    setPendingUsersCount(0);
    expect(state.pendingUsersCount).toBe(0);
  });

  it('records a bootstrap error without throwing', async () => {
    const { state } = useAppState();
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 500,
      headers: new Headers({ 'content-type': 'application/json' }),
      json: async () => ({ error: '服务器错误' }),
    });

    await loadBootstrap(true);

    expect(state.error).toBe('服务器错误');
    expect(state.loading).toBe(false);
  });
});

describe('custom css injection', () => {
  it('injects and removes the custom style element', () => {
    applyCustomCss('body { color: red; }', true);
    const styleEl = document.getElementById('ak-custom-site-style') as HTMLStyleElement | null;
    expect(styleEl).not.toBeNull();
    expect(styleEl!.textContent).toContain('color: red');

    applyCustomCss('body { color: blue; }', true);
    expect(document.querySelectorAll('#ak-custom-site-style')).toHaveLength(1);

    applyCustomCss('', false);
    expect(document.getElementById('ak-custom-site-style')).toBeNull();
  });
});

describe('injected redirect state', () => {
  it('consumes window.__AK_REDIRECT__ exactly once', () => {
    window.__AK_REDIRECT__ = { kind: 'password_required', alias: 'promo' };

    const payload = consumeInjectedRedirectState();
    expect(payload).toEqual({ kind: 'password_required', alias: 'promo' });
    expect(window.__AK_REDIRECT__).toBeUndefined();
    expect(consumeInjectedRedirectState()).toBeNull();
  });
});
