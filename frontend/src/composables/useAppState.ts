import { reactive, readonly, ref } from 'vue';
import { api } from '@/api/client';
import type { BootstrapResponse, RedirectStatePayload, ThemeMode } from '@/types/api';

declare global {
  interface Window {
    __AK_REDIRECT__?: RedirectStatePayload;
  }
}

export interface ToastItem {
  id: number;
  tone: 'info' | 'success' | 'warning' | 'danger';
  message: string;
}

const DEFAULT_BOOTSTRAP: BootstrapResponse = {
  csrfToken: '',
  baseUrl: typeof window !== 'undefined' ? window.location.origin : '',
  site: {
    name: 'AzureKiln Link',
    url: '',
    logoLight: 'img/logo-light.png',
    logoDark: 'img/logo-dark.png',
    logoType: 1,
    redirectEnabled: true,
    waitSeconds: 3,
    customCss: '',
    email: '',
  },
  ads: { ad1: '', ad2: '', ad3: '', ad4: '' },
  stats: { totalClicks: 0, totalLinks: 0, todayLinks: 0 },
  auth: {
    user: null,
    admin: null,
    canCreate: false,
    oauth2UserEnabled: false,
    oauth2AdminEnabled: false,
    allowLegacyAdminLogin: false,
  },
};

const state = reactive<{
  loaded: boolean;
  loading: boolean;
  error: string;
  data: BootstrapResponse;
  pendingUsersCount: number;
}>({
  loaded: false,
  loading: false,
  error: '',
  data: structuredClone(DEFAULT_BOOTSTRAP),
  pendingUsersCount: 0,
});

const toasts = ref<ToastItem[]>([]);
let nextToastId = 1;

const THEME_STORAGE_KEY = 'ak-theme';

function readInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'system';
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark' || saved === 'system') {
      return saved;
    }
  } catch {
    // ignore storage errors
  }
  return 'system';
}

const themeMode = ref<ThemeMode>(readInitialTheme());

export function applyTheme(mode: ThemeMode): void {
  themeMode.value = mode;
  if (typeof document !== 'undefined') {
    if (mode === 'system') {
      document.documentElement.removeAttribute('data-theme');
    } else {
      document.documentElement.setAttribute('data-theme', mode);
    }
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, mode);
    } catch {
      // ignore storage errors
    }
  }
}

export function useTheme() {
  return {
    themeMode: readonly(themeMode),
    setTheme: applyTheme,
  };
}

export function useToast() {
  function push(message: string, tone: ToastItem['tone'] = 'info', durationMs = 3600): void {
    const id = nextToastId++;
    toasts.value = [...toasts.value, { id, tone, message }];
    if (durationMs > 0 && typeof window !== 'undefined') {
      window.setTimeout(() => dismiss(id), durationMs);
    }
  }

  function dismiss(id: number): void {
    toasts.value = toasts.value.filter((item) => item.id !== id);
  }

  return {
    toasts: readonly(toasts),
    push,
    success: (msg: string) => push(msg, 'success'),
    error: (msg: string) => push(msg, 'danger', 5000),
    warning: (msg: string) => push(msg, 'warning', 4500),
    info: (msg: string) => push(msg, 'info'),
    dismiss,
  };
}

export function applyCustomCss(css: string, enabled: boolean): void {
  if (typeof document === 'undefined') return;
  const id = 'ak-custom-site-style';
  let styleEl = document.getElementById(id) as HTMLStyleElement | null;
  if (!enabled || !css.trim()) {
    if (styleEl) styleEl.remove();
    return;
  }
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = id;
    document.head.appendChild(styleEl);
  }
  styleEl.textContent = css;
}

export function consumeInjectedRedirectState(): RedirectStatePayload | null {
  if (typeof window === 'undefined' || !window.__AK_REDIRECT__) {
    return null;
  }
  const payload = window.__AK_REDIRECT__;
  delete window.__AK_REDIRECT__;
  return payload;
}

export async function loadBootstrap(force = false): Promise<BootstrapResponse> {
  if (state.loaded && !force) {
    return state.data;
  }
  state.loading = true;
  state.error = '';
  try {
    const data = await api.getBootstrap();
    state.data = data;
    state.loaded = true;
    return data;
  } catch (err) {
    state.error = err instanceof Error ? err.message : '无法加载站点配置';
    return state.data;
  } finally {
    state.loading = false;
  }
}

export function setPendingUsersCount(count: number): void {
  state.pendingUsersCount = count;
}

export function useAppState() {
  return {
    state,
    loadBootstrap,
    setPendingUsersCount,
  };
}
