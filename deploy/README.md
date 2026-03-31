# 部署（Windows Server + PostgreSQL + 公网）

## 1. 数据库初始化

在 PostgreSQL 中新建数据库（例如 `expenses`），然后执行：

- `db/init.sql`

## 2. 后端 API（Node）

在服务器目录（示例：`D:\apps\bxt\api`）中：

```bash
npm install
npm run build
```

配置环境变量（两种方式二选一）：

- **方式 A**：复制 `api/.env.example` 为 `api/.env` 并修改
- **方式 B**：使用 PM2 ecosystem 文件（见 `deploy/pm2.ecosystem.config.js.example`）

建议用 PM2 常驻：

```bash
pm2 start pm2.ecosystem.config.js
pm2 save
```

## 3. 前端 Web（静态文件）

在服务器目录（示例：`D:\apps\bxt\web`）中：

```bash
npm install
npm run build
```

将 `web/dist` 作为静态站点目录交给 Nginx 托管。

## 4. Nginx 反代

参考 `deploy/nginx.conf.example`：

- `/` -> 前端静态文件（SPA）
- `/api` -> 反代到 `http://127.0.0.1:8080`

## 5. 公网安全建议（无登录前提）

- **必须启用 APP_TOKEN**：前端与后端一致
- **限制 CORS**：API 端 `.env` 里设置 `CORS_ORIGIN` 为你的站点域名
- **优先加 HTTPS**：用域名 + 证书（或在阿里云层做 HTTPS/转发）

