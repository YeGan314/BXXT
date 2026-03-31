# API

## 运行（开发）

1. 复制 `.env.example` 为 `.env`，配置 `DATABASE_URL`、`APP_TOKEN`，以及后续要接入的百度 OCR 配置
2. 安装依赖并启动：

```bash
npm install
npm run dev
```

## 运行（生产）

```bash
npm install
npm run build
npm start
```

## 鉴权（无登录）

所有 `/api/*`（除 `/api/health`）都需要请求头：

- `x-app-token: <APP_TOKEN>`

## OCR 配置

项目中的报销凭证识别入口仍为 `POST /api/ocr/extract`，但手写识别方案文档已切换为百度智能云 OCR。

需要在 `api/.env` 中配置：

```env
BAIDU_OCR_API_KEY=
BAIDU_OCR_SECRET_KEY=
BAIDU_OCR_TOKEN_URL=https://aip.baidubce.com/oauth/2.0/token
BAIDU_OCR_HANDWRITING_URL=https://aip.baidubce.com/rest/2.0/ocr/v1/handwriting
```

详细接入说明见根目录的 [`OCR_DESIGN.md`](../OCR_DESIGN.md)。

## 端点

- `GET /api/health`
- `GET /api/meta`（部门/类型字典）
- `POST /api/ocr/extract`（上传报销凭证图片并返回 OCR 识别结果）
- `GET /api/expenses`（列表/筛选/分页）
- `POST /api/expenses`
- `PUT /api/expenses/:id`
- `PATCH /api/expenses/:id`
- `DELETE /api/expenses/:id`
