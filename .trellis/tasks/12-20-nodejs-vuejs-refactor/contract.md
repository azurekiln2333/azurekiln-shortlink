# AzureKiln Link — Node.js + Vue 3 + @azurekiln/webui Refactor Contract

## 1. Non-Negotiable Principles
- **Database Schema 100% Unchanged**: MySQL/MariaDB with exact same 9 tables (`settings`, `ads`, `links`, `shortny_users`, `shortny_clicks`, `shortny_api_keys`, `shortny_rate_limits`, `shortny_blocked_domains`, `shortny_audit_logs`), column names (including `links.URL`, `settings.URL`, ``settings.`cstm-style` ``, `settings.logo_url` semicolon-separated `light;dark`), enums, and indexes.
- **Keep `install/shortny.sql`, `install/shortny-upgrade.sql`, `img/logo-light.png`, `img/logo-dark.png`** intact.
- **Password & API Key Compatibility**:
  - Support existing PHP `$2y$` bcrypt hashes + `$2a$`/`$2b$` bcrypt hashes + legacy plaintext link password comparison (`verifyPassword(plain, stored, true)`).
  - API Key format `ak_` + 48 hex chars, `key_prefix` = first 12 chars, `key_hash` = SHA-256 hex.
- **Backward-Compatible URLs**:
  - Short links: BOTH `/:alias` AND `/link.php?id=:alias` (GET & POST with `txtpass`).
  - OAuth2 callbacks: BOTH `/api/auth/admin/oauth2` + `/api/auth/admin/oauth2/callback` AND `/admin/login.php?op=oauth2` + `/admin/login.php?op=oauth2_callback`; BOTH `/api/auth/user/oauth2` + `/api/auth/user/oauth2/callback` AND `/account.php?op=oauth2` + `/account.php?op=oauth2_callback`.
  - External API: BOTH `POST /api/v1/links` AND `POST /api.php` (plus `OPTIONS` CORS via `SHORTNY_API_ORIGINS`, Bearer API key or Session+CSRF, single or batch `urls` max 50, rate limit 60/hr).
  - QR Code: BOTH `GET /api/qr?text=...&size=...` AND `GET /qr/api.php?text=...&size=...` returning `image/png`.
  - Installer: BOTH `POST /api/install` AND `POST /install/i.php` honoring `APP_INSTALL_LOCK=1` -> 403.
  - Health probe (no DB): `GET /health`, `GET /health.php`, `GET /api/health` -> 200 `ok`.
- **UI Design System (`@azurekiln/webui` v0.2.0)**:
  - Import `@azurekiln/webui/layered.css`, `@azurekiln/webui/console.layered.css`, `@azurekiln/webui/icons.layered.css`.
  - Blue-white Material 3 flat surfaces, 1px borders, corner scale `4/6/8/12/16px` (`9999px` switches/avatars only), ZERO gradients/glow/glass panels/hover-lift/icon KPI bloat.
  - Full light/dark/system theme support via `<html data-theme="light"|"dark">` or attribute removal.
  - Use built-in `.ak-ico.ak-ico-*` icons (ZERO external Google Fonts / Material Symbols CDN calls!).
  - Full feature parity: every old feature, button, filter, pagination, tab, modal, ad slot, custom CSS, and disclaimer must be preserved.

## 2. Backend API Contract (Implemented by Pi 1 & Pi 2)

### Shared Exports Already in `server/src/`
- `types.ts`: `DbClient`, `SettingsRow`, `AdsRow`, `LinkRow`, `UserRow`, `ClickRow`, `ApiKeyRow`, `BlockedDomainRow`, `AuditLogRow`, `OAuth2Identity`
- `config.ts`: `appConfig`, `platformEnv`, `parseDbHostAndPort`, `parseCommaList`, `REPO_ROOT`, `setConfigFilePathForTesting`, `resetConfigCache`
- `db.ts`: `createMysqlDbClient`, `getDb`, `setDbForTesting`, `closeDb`
- `schema.ts`: `ensureUserSchema`, `ensurePlatformSchema`, `resetSchemaReadyForTesting`
- `middleware/csrf.ts`: `getCsrfToken`, `isCsrfValid`, `extractCsrfFromRequest`, `requireCsrf`
- `services/platform.ts`: `requestIpAddress`, `privacyHash`, `rateLimitSubject`, `rateLimitAllow`, `normalizedUrlHost`, `isDestinationDomainBlocked`, `parseUserAgent`, `recordClickEvent`, `auditEvent`, `extractBearerToken`, `authenticateApiKey`, `createUserApiKey`
- `services/auth.ts`: `isAdminSessionActive`, `requireAdmin`, `getCurrentUserRecord`, `getApprovedUserOrAdmin`, `syncOAuth2UserIdentity`, `oauth2IdentitySubject`, `oauth2IdentityEmail`, `oauth2IdentityDisplayName`
- `services/password.ts`: `hashPassword`, `verifyPassword`
- `services/url.ts`: `requestScheme`, `requestHost`, `publicBaseUrl`, `publicUrl`, `shortLinkUrl`, `legacyShortLinkUrl`, `statsUrl`
- `services/time.ts`: `formatMysqlDateTime`, `formatDateValue`, `parseDateTimestamp`, `timeAgo`

### Pi 1 Endpoints (`server/src/routes/{public,auth,user,api,redirect,qr,install}.ts`, `services/{oauth2,shortlink,installer,mail}.ts`, `app.ts`, `index.ts`)
- `GET /health`, `GET /health.php`, `GET /api/health` -> `200 text/plain "ok"`
- `GET /api/bootstrap` -> `BootstrapResponse` (site, ads, stats, auth, csrfToken, baseUrl)
- `GET /api/statics` -> `StaticsResponse` (`latest`, `popular`, `recent` top 10 where `pass='' AND status='active' AND (expires_at IS NULL OR expires_at > NOW())`)
- `GET /api/stats/:alias` -> `LinkStatsResponse` (MUST select `id` from `links` so 30-day `shortny_clicks` analytics work!)
- `POST /api/links` (approved user or admin + CSRF + rate limit `create` 30/hr) -> `CreatedLinkResponse`
- `POST /api/contact` (CSRF + validate name<=100, email<=255, message<=5000 + optional SMTP via nodemailer + audit log) -> `{ success: true, message }`
- `GET /api/qr` & `GET /qr/api.php` (`?text=&size=`) -> `image/png` (or usage HTML when `text` omitted)
- `GET /api/install/status` -> `{ locked: boolean }`
- `POST /api/install` & `POST /install/i.php` -> runs `install/shortny.sql` (option=0) or `install/shortny-upgrade.sql` (option=1), returns numeric code for `/install/i.php` (`0, 400, 403, 405, 1045, 1049, 2002, 5000`) and `{ success, code, message }` for `/api/install`
- `GET /api/auth/user/oauth2` & `GET /account.php?op=oauth2` -> OAuth2 PKCE redirect (rate limit `oauth2-user-start` 10/600s)
- `GET /api/auth/user/oauth2/callback` & `GET /account.php?op=oauth2_callback` -> sync user, regenerate session, redirect `/account` (or `/account?error=...`)
- `POST /api/auth/user/logout` (CSRF) -> clears user session keys
- `GET /api/auth/admin/oauth2` & `GET /admin/login.php?op=oauth2` -> OAuth2 PKCE redirect (rate limit `oauth2-admin-start` 10/600s)
- `GET /api/auth/admin/oauth2/callback` & `GET /admin/login.php?op=oauth2_callback` -> verify `oauth2IsAdmin`, sync user autoApprove=true, set admin session, redirect `/admin` (or `/admin/login?error=...`)
- `POST /api/auth/admin/login` (CSRF + `ALLOW_LEGACY_ADMIN_LOGIN === '1'`) -> verifies `settings.admin_user` & `settings.admin_pass` via `verifyPassword`
- `POST /api/auth/admin/logout` (CSRF) -> destroys session
- `POST /api.php` & `POST /api/v1/links` (+ `OPTIONS`) -> CORS via `SHORTNY_API_ORIGINS`, Bearer API key or Session+CSRF, single (`url`, `cust`, `pass`, `expires_at`, `max_hits`) or batch (`urls` max 50), rate limit `api-create` 60/hr, audit log `link.created`
- `GET /api/me/links?q=&page=&pageSize=`, `PATCH /api/me/links/:id`, `POST /api/me/links/:id/toggle`, `DELETE /api/me/links/:id` (approved user, ownership enforced, CSRF on mutations, audit logs)
- `GET /api/me/api-keys`, `POST /api/me/api-keys` (rate limit 5/hr, returns full `token` once), `DELETE /api/me/api-keys/:id`
- `GET /api/redirect/:alias` & `POST /api/redirect/:alias/unlock`
- `GET/POST /link.php` (`?id=:alias`) & `GET/POST /:alias` (non-reserved `/^[A-Za-z0-9_-]{1,16}$/`):
  - Checks active, expires_at, max_hits (`410`), rate limit `redirect` 300/600s (`429`), not found (`404`)
  - Password check (`pass !== ''`): supports POST `txtpass`; if invalid/missing, serves SPA HTML injecting `window.__AK_REDIRECT__ = { kind: 'password_required', alias, invalidPassword }`
  - Atomic increment `UPDATE links SET hits = hits + 1, last_visit = NOW() WHERE id = ? AND (status = 'active' OR status IS NULL) AND (expires_at IS NULL OR expires_at > NOW()) AND (max_hits IS NULL OR hits < max_hits)` + `recordClickEvent`
  - If `settings.redirect == 1`: serves SPA HTML injecting `window.__AK_REDIRECT__ = { kind: 'splash', alias, targetUrl, waitSeconds, ads: { ad3, ad4 } }`
  - If `settings.redirect == 0`: `302 Found` `Location: <url>`
- Static assets: `/img/*` -> `REPO_ROOT/img`, SPA dist -> `REPO_ROOT/frontend/dist`, SPA history fallback for frontend routes.

### Pi 2 Endpoints (`server/src/routes/admin.ts`) + Tests + Infra
All routes mounted at `/api/admin` require `requireAdmin`; mutating routes require `requireCsrf`:
- `GET /api/admin/overview` -> `AdminOverviewResponse`
- `POST /api/admin/clean` (`{ days }`) -> deletes links with `last_visit < DATE_SUB(CURDATE(), INTERVAL ? DAY)`, deletes clicks older than `SHORTNY_ANALYTICS_RETENTION_DAYS`, deletes rate limits older than 2 days, writes `links.cleaned` audit log, returns `AdminCleanResponse`
- `GET /api/admin/links?q=&status=&sortBy=&sortDir=&page=&pageSize=` -> `PaginatedResponse<AdminLinkItem>` (safe whitelist for `sortBy`: `id`, `hits`, `date`, `last_visit`)
- `POST /api/admin/links/:id/toggle` -> pause/resume + audit log `link.paused` / `link.resumed`
- `DELETE /api/admin/links/:id` -> deletes clicks + link + audit log `link.deleted`
- `GET /api/admin/users?status=` -> `{ items: AdminUserItem[] }` ordered by `FIELD(status, 'pending', 'approved', 'suspended', 'rejected'), created_at DESC`
- `POST /api/admin/users/:id/status` (`{ action: 'approve'|'suspend'|'reject' }`) -> updates status/approved_at/approved_by + audit log `user.<action>`
- `GET /api/admin/blocked-domains` -> `{ items: BlockedDomainItem[] }`
- `POST /api/admin/blocked-domains` (`{ hostname, note }`) -> validates & normalizes hostname, upsert `enabled=1`, audit log `blocked_domain.created`
- `PATCH /api/admin/blocked-domains/:id` (`{ enabled: boolean }`) -> toggles enabled + audit log `blocked_domain.enable` / `blocked_domain.disable`
- `DELETE /api/admin/blocked-domains/:id` -> delete + audit log `blocked_domain.delete`
- `GET /api/admin/audit?page=&pageSize=&action=` -> `PaginatedResponse<AuditLogItem>` (default pageSize 50)
- `GET /api/admin/settings` -> `AdminSettingsResponse`
- `PUT /api/admin/settings/general` -> updates `settings` (`name`, `URL`, `logo_url` as `${logoLight};${logoDark}`, `email`, `redirect`, `logo_type`, `wait`) + audit log
- `PUT /api/admin/settings/ads` -> updates `ads` (`ad1`..`ad4`) + audit log
- `PUT /api/admin/settings/css` -> updates ``settings.`cstm-style` `` + audit log
- `PUT /api/admin/settings/admin` -> validates matching `password` & `passwordConfirmation`, hashes with `hashPassword`, updates `admin_user` & `admin_pass` + audit log
