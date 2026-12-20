# azurekiln-shortlink

防红短链平台：短链生成、密码保护、二维码、外部 API、自定义后缀、用户体系与运营后台。

基于 Shortny v2.0.1 重构为 **Node.js + Vue 3**，界面使用内部设计系统 [`@azurekiln/webui`](https://github.com/azurekiln2333/azurekiln-webui) v0.2.0，**沿用原有的 MySQL/MariaDB 数据库结构与全部历史数据**。

- 后端：Node.js 22 + Express 4 + MySQL（`mysql2`）、bcrypt（`bcryptjs`）、`qrcode`
- 前端：Vue 3 + Vue Router + Vite（SPA），`@azurekiln/webui` 设计系统
- 数据库：9 张表（`settings`、`ads`、`links`、`shortny_users`、`shortny_clicks`、`shortny_api_keys`、`shortny_rate_limits`、`shortny_blocked_domains`、`shortny_audit_logs`），列名、枚举与索引与 PHP 版本完全一致

## 目录结构

```
server/                 Express API（src/routes|services|middleware）+ Vitest 测试
frontend/               Vue 3 SPA（Vite 构建，产物 frontend/dist）
install/                shortny.sql（全新安装）/ shortny-upgrade.sql（旧库升级）
img/logo-light.png      站点 Logo（logo-dark.png 为夜间模式版本）
Dockerfile              多阶段构建镜像
docker-compose.yaml     部署编排（app + watchtower）
```

## 功能

**前台**：创建短链、自定义后缀、密码保护、链接统计、公开榜单、二维码、小书签、联系表单、广告位与自定义 CSS。

**用户体系**：OAuth2/OIDC 登录，首次登录为待审核，管理员批准后可创建短链，可在“我的短链”编辑目标地址、暂停/恢复、设置过期时间与最大点击数、查看来源/设备/浏览器/系统与最近 30 天趋势，并可自助创建 API Key。

**后台**：运营概览、链接管理（搜索、状态筛选、排序、分页、暂停、删除、按天清理）、用户审核、目标域名黑名单、审计日志、网站设置（常规/广告/自定义 CSS/管理员账号）。

## 本地开发

前置：Node.js ≥ 20（建议 22）、可访问的 MySQL/MariaDB 实例。

```bash
npm ci                      # 安装 server + frontend 两个 workspace
cp .env.example .env        # 填写 SHORTNY_DB_* 等参数
npm run dev:server          # http://127.0.0.1:3000
npm run dev:frontend        # http://127.0.0.1:5173（/api 已代理到 3000）
```

常用脚本（根目录）：

| 命令 | 作用 |
| --- | --- |
| `npm run typecheck` | 服务端 `tsc` + 前端 `vue-tsc` 类型检查 |
| `npm test` | 服务端与前端 Vitest 测试 |
| `npm run test:server` | 仅服务端测试（无需真实数据库） |
| `npm run build` | 构建 `frontend/dist` 与 `server/dist` |
| `npm start` | 以 `node server/dist/index.js` 启动生产服务 |

首次运行需要初始化数据库：打开 `/install`（或旧路径 `/install/index.html`）执行安装或升级脚本，完成后把 `APP_INSTALL_LOCK` 设为 `1`。安装器只负责建表/升级，不会修改配置文件。

## Docker 部署

CI 在推送 `v*` 标签时构建镜像并发布到 GHCR（`ghcr.io/azurekiln2333/azurekiln-shortlink`，同时打 `:版本号` 与预发布除外 `:latest`）。服务器用 Docker Compose 运行，Watchtower 每 600 秒轮询镜像更新并自动重建容器。

```bash
git clone https://github.com/azurekiln2333/azurekiln-shortlink.git azurekiln-link
cd azurekiln-link
cp .env.example .env
# 编辑 .env：数据库账号、SESSION_SECRET、OAuth2 参数，APP_PORT/APP_BIND_HOST 按需调整
docker compose up -d
# 打开安装页初始化数据库：http://服务器:8080/install
# 数据库主机填 host.docker.internal（不是 127.0.0.1）
# 安装成功后编辑 .env 将 APP_INSTALL_LOCK 改为 1 并 docker compose up -d
```

容器内服务监听 `PORT=80`，默认只把 `127.0.0.1:8080` 映射到宿主机供反向代理转发；需要直接对外时在 `.env` 设 `APP_BIND_HOST=0.0.0.0`、`APP_PORT=80`。镜像已内置 `HEALTHCHECK`（Node 原生 `fetch` 探测 `/health`，不依赖 `curl`）。

从源码构建（不依赖 GHCR）：把 `docker-compose.yaml` 中 `image:` 下方的 `# build: .` 取消注释，然后 `docker compose up -d --build`。

`.env` 是可选文件（`env_file: required: false`），缺失时镜像内置的默认值生效。`docker-compose.yaml` 与 `.env.example` 变更后，`.github/workflows/sync-deploy.yaml` 会先跑 `docker compose config -q` 校验，再把这两个文件同步到独立的 `deploy` 分支，服务器可只拉该分支。

GHCR 首次发布的镜像默认私有，需一次性公开后服务器才能免登录拉取：仓库页面右侧 Packages → `azurekiln-shortlink` → Package settings → Danger Zone → Change visibility → Public。若保持私有，则在服务器执行 `docker login ghcr.io`（使用勾选 `read:packages` 的 PAT），并取消 `docker-compose.yaml` 中 watchtower 挂载 `~/.docker/config.json` 那行注释。

容器采用桥接网络，通过 `host.docker.internal:host-gateway` 连接宿主机 MySQL（比 `network_mode: host` 更安全，保留端口映射和隔离性）。宿主机 MySQL 需要两处配合：

```ini
# /etc/mysql/mysql.conf.d/mysqld.cnf：默认 bind-address = 127.0.0.1 只接受本机，
# 改为监听所有地址（或至少 docker0 的 172.17.0.1），改完重启 MySQL。
bind-address = 0.0.0.0
```

```sql
-- 授权 Docker 桥接网段访问（Compose 自建网络通常是 172.18.0.0/16 起）。
CREATE USER 'shortny'@'%' IDENTIFIED BY 'your-db-password';
GRANT ALL ON your-db-name.* TO 'shortny'@'%';
FLUSH PRIVILEGES;
```

日常更新由 Watchtower 自动完成；手动更新用 `docker compose pull && docker compose up -d`。发版流程：本地修改后推送 `git tag v1.0.1 && git push github v1.0.1`，CI 构建推送镜像，服务器最迟 10 分钟内自动生效。

## 配置

部署参数集中在环境变量（`.env` / 容器环境）与可选的 `config.json`：

**优先级：环境变量 > `config.json` > 内置默认值。** 已设置的空值同样覆盖 `config.json`，因此空串表示“确实为空”。数据库密码保留前后空格，不会被裁剪。

```json
{
  "SHORTNY_DB_HOST": "127.0.0.1",
  "SHORTNY_DB_PORT": "3306",
  "SHORTNY_DB_USER": "shortny",
  "SHORTNY_DB_PASS": "your-db-password",
  "SHORTNY_DB_NAME": "shortny"
}
```

`SHORTNY_DB_HOST` 兼容旧写法 `host:port`。站点名称、Logo、广告与自定义 CSS 等后台可编辑项仍保存在数据库。真实数据库密码与 OAuth2 secret 只放在部署环境的 `.env` / 环境变量中，不要提交。

主要变量见 `.env.example`：

| 变量 | 说明 |
| --- | --- |
| `PORT` | 容器内监听端口，默认 `80`（与 compose 映射 `:80` 对应） |
| `APP_DEBUG` / `TRUST_PROXY` | 调试输出 / 信任反向代理的 `X-Forwarded-*` |
| `APP_INSTALL_LOCK` | 设为 `1` 后安装接口返回 403 |
| `SESSION_SECRET` | 会话签名密钥；留空则每次启动随机生成 |
| `SHORTNY_DB_*` | MySQL 主机、端口、账号、密码、库名 |
| `OAUTH2_*` | OIDC discovery 或显式端点、客户端凭据、两个回调地址、管理员白名单 |
| `ALLOW_LEGACY_ADMIN_LOGIN` | 是否允许后台密码登录（默认关闭） |
| `SHORTNY_API_ORIGINS` | 外部 API 跨域白名单，逗号分隔；空表示仅同源 |
| `SHORTNY_ANALYTICS_*` | 访问统计开关、IP 哈希盐值、点击数据保留天数 |
| `SMTP_*` | 可选，联系表单邮件投递 |

## OAuth2 管理员登录

后台登录页支持 OIDC 授权码 + PKCE（S256）。在 OAuth2 管理端注册一个启用 `openid`、`profile`、`email` scope 的 confidential client，然后设置：

```
OAUTH2_ISSUER=https://sso.azurekiln.cn
OAUTH2_CLIENT_ID=your-client-id
OAUTH2_CLIENT_SECRET=your-client-secret
OAUTH2_REDIRECT_URI=https://link.example.com/api/auth/admin/oauth2/callback
OAUTH2_USER_REDIRECT_URI=https://link.example.com/api/auth/user/oauth2/callback
OAUTH2_SCOPES=openid profile email
OAUTH2_ADMIN_EMAILS=admin@example.com
# 或使用稳定的 OAuth2 subject：
OAUTH2_ADMIN_SUBJECTS=provider-user-subject
```

旧回调地址 `/admin/login.php?op=oauth2_callback` 与 `/account.php?op=oauth2_callback` 仍然可用，历史 OAuth2 客户端登记无需改动。身份以 PKCE 交换后的 userinfo 响应为准；本站使用 `sub` 作为唯一用户 ID，不复制 OAuth2 管理端的密码。管理员白名单必须至少设置 `OAUTH2_ADMIN_EMAILS` 或 `OAUTH2_ADMIN_SUBJECTS` 之一。

若部署环境无法访问 discovery，可将 `OAUTH2_ISSUER` 留空，直接填写 `OAUTH2_AUTHORIZATION_ENDPOINT`、`OAUTH2_TOKEN_ENDPOINT`、`OAUTH2_USERINFO_ENDPOINT`。

生产环境默认禁用管理员密码登录；只有 `ALLOW_LEGACY_ADMIN_LOGIN=1` 时才启用密码回退。已存在的 PHP `$2y$` bcrypt 密码哈希可直接使用。

## API

外部 API 同时支持 `POST /api/v1/links` 与旧地址 `POST /api.php`，跨域 `OPTIONS` 由 `SHORTNY_API_ORIGINS` 控制。认证方式二选一：

- `Authorization: Bearer ak_xxxxxxxx…`（在“我的短链 → API Key”创建，完整密钥只显示一次，服务端仅保存 SHA-256 哈希）
- 浏览器会话 + CSRF token（`X-CSRF-Token` 或表单字段 `csrf_token`）

单条创建：

```bash
curl -X POST https://link.example.com/api/v1/links \
  -H "Authorization: Bearer ak_your_api_key" \
  -H "Content-Type: application/json" \
  -d '{"url":"https://example.com/target","cust":"my-alias","pass":"optional","expires_at":"2026-12-31 23:59:59","max_hits":100}'
```

批量创建传 `urls` 数组，单次最多 50 条；创建接口限流 60 次/小时。

| 端点 | 说明 |
| --- | --- |
| `GET /api/bootstrap` | 站点配置、广告、统计、登录态与 CSRF token |
| `GET /api/statics` | 最新/热门/最近公开短链 |
| `GET /api/stats/:alias` | 单链统计含 30 天分析与二维码地址 |
| `POST /api/links` / `/api/v1/links` / `/api.php` | 创建短链（单条或批量） |
| `GET /api/qr?text=&size=` | 二维码 PNG（旧 `/qr/api.php` 同样可用） |
| `GET /api/me/links` 等 | 用户自己的短链与 API Key 管理 |
| `GET /api/admin/overview` 等 | 后台接口，需管理员会话 + CSRF |
| `GET /health`、`/api/health` | 健康探针，不访问数据库 |

历史短链的两种地址都继续有效：`https://域名/<短码>` 与 `https://域名/link.php?id=<短码>`（含密码表单 `POST txtpass`）。生成地址时会使用当前请求的域名与协议，不强制跳回设置中的旧域名。

## 数据库与升级

`install/shortny.sql` 用于全新安装，`install/shortny-upgrade.sql` 用于一次性升级旧库。运行时也会尝试增量补充新表与 `links` 的新列/索引，因此数据库账号需要 `CREATE`、`ALTER` 与 `information_schema` 查询权限。升级前请先备份数据库；重复执行升级脚本前先确认新增列和索引是否已存在。

后台“清理链接”会按天删除 `last_visit` 过期链接、按 `SHORTNY_ANALYTICS_RETENTION_DAYS` 清理 `shortny_clicks`、清理超过 2 天的 `shortny_rate_limits`，但**永不删除审计日志**。

## 注意

- 生产反向代理应只接收你实际拥有的域名，并正确传递 `Host` 与 `X-Forwarded-Proto`；`TRUST_PROXY=1` 时服务端会信任这些头。
- 多个域名或子域名指向同一套站点后，历史短码无需重新生成。
- `SHORTNY_ANALYTICS_SALT` 未设置时不会保存可用于识别来源 IP 的哈希；建议设置为长随机字符串。
- 只有需要兼容以前已分享的 `/<短码>` 地址才需要额外的反向代理重写规则；新部署直接由服务端处理。
