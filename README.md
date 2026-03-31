# 费用报销记录系统（无登录版）

一个无需登录的小型 Web 系统，用于记录日常报销并支持筛选、编辑与状态更新。

## 模块

- `db/`：PostgreSQL 建表与初始化字典数据
- `api/`：Node.js + Express API（CRUD + 简单访问口令保护）
- `web/`：React + Ant Design 管理界面（表格筛选 + 新增/编辑）

## OCR 说明

报销凭证识别保留统一业务入口 `POST /api/ocr/extract`。手写识别方案文档已切换为百度智能云 OCR，配置与接入说明见：

- [`OCR_DESIGN.md`](/Users/mac/Documents/Code/BXXT/OCR_DESIGN.md)
- [`api/.env.example`](/Users/mac/Documents/Code/BXXT/api/.env.example)

## 字段

报销记录包含：

- 报销人、报销年份、报销月份、出差日期、项目简称、内容、金额
- 是否支付、报销部门、类型、是否提交财务

其中字典固定为：

- 报销部门：`销售三部`、`大数据部门`、`管理部`
- 类型：`差旅费`、`招待费`、`聚餐费`
- 项目简称：自由填写（不做下拉）

## 部署概览（Windows Server + PostgreSQL）

1. 在 PostgreSQL 里执行 `db/init.sql`
2. 在 `api/` 配置 `.env` 并启动 API（建议用 PM2 常驻）
3. 在 `web/` 构建静态文件，使用 Nginx 托管并反代 `/api`

## Docker 部署

1. 配置 `api/.env`
2. 可选：在根目录创建 `.env`，填入 `VITE_APP_TOKEN`
3. 构建并启动：

```bash
docker compose up -d --build
```

启动后：
- 前端：`http://localhost`
- API：`http://localhost:8080`

停止：

```bash
docker compose down
```

## 导入历史数据（推荐 CSV）

截图无法可靠识别所有行数据。请将 Excel 导出为 CSV（UTF-8），然后在 `api/` 执行：

```bash
npm install
npm run import:csv -- /path/to/expenses.csv
```

CSV 支持中英文表头映射（如：`报销人/报销年份/报销月份/出差日期/项目简称/内容/金额/是否支付/报销部门/类型/是否提交财务`）。
