# Web

React + Ant Design 前端管理界面。

## 运行（开发）

1. 复制 `.env.example` 为 `.env`，配置：
   - `VITE_API_BASE_URL`（如 `http://127.0.0.1:8080` 或线上域名）
   - `VITE_APP_TOKEN`（需与 API 的 `APP_TOKEN` 一致）
2. 安装依赖并启动：

```bash
npm install
npm run dev
```

## 构建（生产）

```bash
npm install
npm run build
```

产物在 `dist/`，可用 Nginx 直接托管静态文件，并反代 `/api` 到后端。

