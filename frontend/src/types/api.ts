export type UserStatus = 'pending' | 'approved' | 'suspended' | 'rejected';
export type LinkStatus = 'active' | 'paused';
export type ThemeMode = 'system' | 'light' | 'dark';

export interface SiteConfig {
  name: string;
  url: string;
  logoLight: string;
  logoDark: string;
  logoType: number;
  redirectEnabled: boolean;
  waitSeconds: number;
  customCss: string;
  email: string;
}

export interface SiteAds {
  ad1: string;
  ad2: string;
  ad3: string;
  ad4: string;
}

export interface ServiceStats {
  totalClicks: number;
  totalLinks: number;
  todayLinks: number;
}

export interface AuthUser {
  id: number;
  provider: string;
  subject: string;
  email: string;
  displayName: string;
  status: UserStatus;
  createdAt: string;
  lastLoginAt: string | null;
}

export interface AuthAdmin {
  username: string;
  oauth2: boolean;
}

export interface AuthState {
  user: AuthUser | null;
  admin: AuthAdmin | null;
  canCreate: boolean;
  oauth2UserEnabled: boolean;
  oauth2AdminEnabled: boolean;
  allowLegacyAdminLogin: boolean;
}

export interface BootstrapResponse {
  csrfToken: string;
  baseUrl: string;
  site: SiteConfig;
  ads: SiteAds;
  stats: ServiceStats;
  auth: AuthState;
}

export interface CreatedLinkResponse {
  success: true;
  id: number;
  alias: string;
  longurl: string;
  shorturl: string;
  stats: string;
  expires_at: string | null;
  max_hits: number | null;
}

export interface PublicLinkSummary {
  id: number;
  alias: string;
  url: string;
  shortUrl: string;
  statsUrl: string;
  hits: number;
  date: string;
  lastVisit: string;
  lastVisitAgo: string;
}

export interface StaticsResponse {
  latest: PublicLinkSummary[];
  popular: PublicLinkSummary[];
  recent: PublicLinkSummary[];
}

export interface BreakdownItem {
  label: string;
  count: number;
}

export interface DailyPoint {
  day: string;
  count: number;
}

export interface LinkStatsResponse {
  id: number;
  alias: string;
  url: string;
  shortUrl: string;
  statsUrl: string;
  qrUrl: string;
  hits: number;
  hasPassword: boolean;
  status: LinkStatus;
  effectiveStatus: 'active' | 'paused' | 'expired' | 'limit_reached';
  date: string;
  lastVisit: string;
  lastVisitAgo: string;
  expiresAt: string | null;
  maxHits: number | null;
  analytics: {
    totalClicks30d: number;
    daily: DailyPoint[];
    referrers: BreakdownItem[];
    devices: BreakdownItem[];
    browsers: BreakdownItem[];
    operatingSystems: BreakdownItem[];
  };
}

export interface UserLinkItem {
  id: number;
  alias: string;
  url: string;
  shortUrl: string;
  statsUrl: string;
  hits: number;
  status: LinkStatus;
  effectiveStatus: 'active' | 'paused' | 'expired' | 'limit_reached';
  date: string;
  lastVisit: string;
  lastVisitAgo: string;
  expiresAt: string | null;
  maxHits: number | null;
  hasPassword: boolean;
}

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface ApiKeyItem {
  id: number;
  label: string;
  keyPrefix: string;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

export interface CreatedApiKeyResponse {
  id: number;
  label: string;
  keyPrefix: string;
  token: string;
}

export interface RedirectStatePayload {
  kind: 'password_required' | 'splash' | 'error';
  alias?: string;
  httpStatus?: number;
  errorMessage?: string;
  invalidPassword?: boolean;
  targetUrl?: string;
  waitSeconds?: number;
  ads?: {
    ad2?: string;
    ad3?: string;
    ad4?: string;
  };
}

export interface AdminOverviewResponse {
  adminUser: string;
  stats: ServiceStats & { pendingUsers: number };
  latestLinks: Array<{
    id: number;
    alias: string;
    url: string;
    shortUrl: string;
    hits: number;
    status: LinkStatus;
    effectiveStatus: 'active' | 'paused' | 'expired' | 'limit_reached';
    date: string;
    dateAgo: string;
  }>;
}

export interface AdminCleanResponse {
  success: true;
  days: number;
  retentionDays: number;
  deletedLinks: number;
  deletedClicks: number;
  deletedRateLimits: number;
  message: string;
}

export interface AdminLinkItem extends UserLinkItem {
  ownerUserId: number | null;
  ownerLabel: string;
  custom: boolean;
}

export interface AdminUserItem {
  id: number;
  provider: string;
  subject: string;
  email: string;
  displayName: string;
  status: UserStatus;
  createdAt: string;
  lastLoginAt: string | null;
  approvedAt: string | null;
  approvedBy: string;
}

export interface BlockedDomainItem {
  id: number;
  hostname: string;
  note: string;
  enabled: boolean;
  createdAt: string;
  createdBy: string;
}

export interface AuditLogItem {
  id: number;
  actorType: string;
  actorUserId: number | null;
  action: string;
  targetType: string;
  targetId: number | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface AdminSettingsResponse {
  general: {
    name: string;
    url: string;
    logoLight: string;
    logoDark: string;
    logoType: boolean;
    redirect: boolean;
    wait: number;
    email: string;
  };
  ads: SiteAds;
  css: string;
  adminUser: string;
}
