import type {
  AdminCleanResponse,
  AdminLinkItem,
  AdminOverviewResponse,
  AdminSettingsResponse,
  AdminUserItem,
  ApiKeyItem,
  AuditLogItem,
  BlockedDomainItem,
  BootstrapResponse,
  CreatedApiKeyResponse,
  CreatedLinkResponse,
  LinkStatsResponse,
  PaginatedResponse,
  RedirectStatePayload,
  SiteAds,
  StaticsResponse,
  UserLinkItem,
} from '@/types/api';

let currentCsrfToken = '';

export function setCsrfToken(token: string): void {
  currentCsrfToken = token;
}

export function getCsrfToken(): string {
  return currentCsrfToken;
}

export class ApiError extends Error {
  status: number;
  code?: number | string;

  constructor(message: string, status: number, code?: number | string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

async function requestJson<T>(url: string, init: RequestInit = {}): Promise<T> {
  const method = (init.method || 'GET').toUpperCase();
  const headers = new Headers(init.headers || {});
  headers.set('Accept', 'application/json');

  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && currentCsrfToken) {
    headers.set('X-CSRF-Token', currentCsrfToken);
  }

  const res = await fetch(url, {
    ...init,
    method,
    credentials: 'same-origin',
    headers,
  });

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : null;

  if (!res.ok) {
    const message =
      (data && typeof data.error === 'string' && data.error) ||
      (data && typeof data.message === 'string' && data.message) ||
      `请求失败（HTTP ${res.status}）`;
    throw new ApiError(message, res.status, data?.code);
  }

  return data as T;
}

export const api = {
  // Bootstrap & Public
  async getBootstrap(): Promise<BootstrapResponse> {
    const data = await requestJson<BootstrapResponse>('/api/bootstrap');
    if (data.csrfToken) {
      setCsrfToken(data.csrfToken);
    }
    return data;
  },

  getStatics(): Promise<StaticsResponse> {
    return requestJson<StaticsResponse>('/api/statics');
  },

  getLinkStats(alias: string): Promise<LinkStatsResponse> {
    return requestJson<LinkStatsResponse>(`/api/stats/${encodeURIComponent(alias)}`);
  },

  createLink(payload: {
    longurl: string;
    cust?: string;
    pass?: string;
    expires_at?: string;
    max_hits?: number | null;
  }): Promise<CreatedLinkResponse> {
    return requestJson<CreatedLinkResponse>('/api/links', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  submitContact(payload: {
    name: string;
    email: string;
    message: string;
  }): Promise<{ success: true; message: string }> {
    return requestJson<{ success: true; message: string }>('/api/contact', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  // Redirect
  getRedirectState(alias: string): Promise<RedirectStatePayload> {
    return requestJson<RedirectStatePayload>(`/api/redirect/${encodeURIComponent(alias)}`);
  },

  unlockProtectedLink(
    alias: string,
    password: string
  ): Promise<{
    success: true;
    url: string;
    splash: boolean;
    waitSeconds: number;
    ads: { ad3: string; ad4: string };
  }> {
    return requestJson(`/api/redirect/${encodeURIComponent(alias)}/unlock`, {
      method: 'POST',
      body: JSON.stringify({ password }),
    });
  },

  // Install
  getInstallStatus(): Promise<{ locked: boolean }> {
    return requestJson<{ locked: boolean }>('/api/install/status');
  },

  runInstall(payload: {
    dbhost: string;
    dbuser: string;
    dbpass: string;
    dbname: string;
    option: 0 | 1;
  }): Promise<{ success: boolean; code: number; message: string }> {
    return requestJson('/api/install', {
      method: 'POST',
      body: JSON.stringify({ ...payload, req: 'poop' }),
    });
  },

  // Auth
  logoutUser(): Promise<{ success: true }> {
    return requestJson('/api/auth/user/logout', { method: 'POST' });
  },

  loginAdminLegacy(payload: {
    username: string;
    password: string;
  }): Promise<{ success: true; username: string }> {
    return requestJson('/api/auth/admin/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  logoutAdmin(): Promise<{ success: true }> {
    return requestJson('/api/auth/admin/logout', { method: 'POST' });
  },

  // User Workspace
  getMyLinks(params: {
    q?: string;
    page?: number;
    pageSize?: number;
  }): Promise<PaginatedResponse<UserLinkItem>> {
    const qs = new URLSearchParams();
    if (params.q) qs.set('q', params.q);
    if (params.page !== undefined) qs.set('page', String(params.page));
    if (params.pageSize !== undefined) qs.set('pageSize', String(params.pageSize));
    const query = qs.toString();
    return requestJson(`/api/me/links${query ? `?${query}` : ''}`);
  },

  updateMyLink(
    id: number,
    payload: { longurl: string; expires_at?: string; max_hits?: number | null }
  ): Promise<{ success: true; message: string }> {
    return requestJson(`/api/me/links/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  toggleMyLink(id: number): Promise<{ success: true; status: 'active' | 'paused'; message: string }> {
    return requestJson(`/api/me/links/${id}/toggle`, { method: 'POST' });
  },

  deleteMyLink(id: number): Promise<{ success: true; message: string }> {
    return requestJson(`/api/me/links/${id}`, { method: 'DELETE' });
  },

  getMyApiKeys(): Promise<{ items: ApiKeyItem[] }> {
    return requestJson('/api/me/api-keys');
  },

  createMyApiKey(label: string): Promise<CreatedApiKeyResponse> {
    return requestJson('/api/me/api-keys', {
      method: 'POST',
      body: JSON.stringify({ label }),
    });
  },

  revokeMyApiKey(id: number): Promise<{ success: true; message: string }> {
    return requestJson(`/api/me/api-keys/${id}`, { method: 'DELETE' });
  },

  // Admin Console
  getAdminOverview(): Promise<AdminOverviewResponse> {
    return requestJson('/api/admin/overview');
  },

  cleanOldLinks(days: number): Promise<AdminCleanResponse> {
    return requestJson('/api/admin/clean', {
      method: 'POST',
      body: JSON.stringify({ days }),
    });
  },

  getAdminLinks(params: {
    q?: string;
    status?: string;
    sortBy?: string;
    sortDir?: 'asc' | 'desc';
    page?: number;
    pageSize?: number;
  }): Promise<PaginatedResponse<AdminLinkItem>> {
    const qs = new URLSearchParams();
    if (params.q) qs.set('q', params.q);
    if (params.status && params.status !== 'all') qs.set('status', params.status);
    if (params.sortBy) qs.set('sortBy', params.sortBy);
    if (params.sortDir) qs.set('sortDir', params.sortDir);
    if (params.page !== undefined) qs.set('page', String(params.page));
    if (params.pageSize !== undefined) qs.set('pageSize', String(params.pageSize));
    const query = qs.toString();
    return requestJson(`/api/admin/links${query ? `?${query}` : ''}`);
  },

  toggleAdminLink(
    id: number
  ): Promise<{ success: true; status: 'active' | 'paused'; message: string }> {
    return requestJson(`/api/admin/links/${id}/toggle`, { method: 'POST' });
  },

  deleteAdminLink(id: number): Promise<{ success: true; message: string }> {
    return requestJson(`/api/admin/links/${id}`, { method: 'DELETE' });
  },

  getAdminUsers(status?: string): Promise<{ items: AdminUserItem[] }> {
    const query = status && status !== 'all' ? `?status=${encodeURIComponent(status)}` : '';
    return requestJson(`/api/admin/users${query}`);
  },

  updateAdminUserStatus(
    id: number,
    action: 'approve' | 'suspend' | 'reject'
  ): Promise<{ success: true; status: string; message: string }> {
    return requestJson(`/api/admin/users/${id}/status`, {
      method: 'POST',
      body: JSON.stringify({ action }),
    });
  },

  getBlockedDomains(): Promise<{ items: BlockedDomainItem[] }> {
    return requestJson('/api/admin/blocked-domains');
  },

  addBlockedDomain(payload: {
    hostname: string;
    note?: string;
  }): Promise<{ success: true; message: string }> {
    return requestJson('/api/admin/blocked-domains', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  setBlockedDomainEnabled(
    id: number,
    enabled: boolean
  ): Promise<{ success: true; message: string }> {
    return requestJson(`/api/admin/blocked-domains/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ enabled }),
    });
  },

  deleteBlockedDomain(id: number): Promise<{ success: true; message: string }> {
    return requestJson(`/api/admin/blocked-domains/${id}`, { method: 'DELETE' });
  },

  getAdminAuditLogs(params: {
    page?: number;
    pageSize?: number;
    action?: string;
  }): Promise<PaginatedResponse<AuditLogItem>> {
    const qs = new URLSearchParams();
    if (params.page !== undefined) qs.set('page', String(params.page));
    if (params.pageSize !== undefined) qs.set('pageSize', String(params.pageSize));
    if (params.action) qs.set('action', params.action);
    const query = qs.toString();
    return requestJson(`/api/admin/audit${query ? `?${query}` : ''}`);
  },

  getAdminSettings(): Promise<AdminSettingsResponse> {
    return requestJson('/api/admin/settings');
  },

  updateAdminGeneralSettings(payload: {
    name: string;
    url: string;
    logoLight: string;
    logoDark: string;
    logoType: boolean;
    redirect: boolean;
    wait: number;
    email: string;
  }): Promise<{ success: true; message: string }> {
    return requestJson('/api/admin/settings/general', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  updateAdminAdsSettings(payload: SiteAds): Promise<{ success: true; message: string }> {
    return requestJson('/api/admin/settings/ads', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  updateAdminCssSettings(css: string): Promise<{ success: true; message: string }> {
    return requestJson('/api/admin/settings/css', {
      method: 'PUT',
      body: JSON.stringify({ css }),
    });
  },

  updateAdminCredentials(payload: {
    username: string;
    password: string;
    passwordConfirmation: string;
  }): Promise<{ success: true; message: string }> {
    return requestJson('/api/admin/settings/admin', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },
};
