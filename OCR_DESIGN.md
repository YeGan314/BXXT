# 百度智能云手写 OCR 接入说明

本文档替换原有本地 `tesseract.js` 手写识别设计，后续 `/api/ocr/extract` 将改为调用百度智能云 OCR 的手写文字识别能力。

## 1. 目标

- 保留现有前端上传入口：`web/src/components/ExpenseReceiptUpload.tsx`
- 保留现有业务接口：`POST /api/ocr/extract`
- 将后端识别实现替换为：`百度智能云 OCR -> 业务字段提取 -> 表单回填`

## 2. 接入架构

```text
前端上传图片
  -> /api/ocr/extract
  -> 后端读取图片并转 base64
  -> 获取百度 access_token
  -> 调用百度手写文字识别 API
  -> 返回 words_result
  -> 提取 报销人 / 日期 / 事由 / 金额 / 项目简称
  -> 回填前端表单
```

## 3. 百度智能云接口

### 3.1 鉴权

使用 `API Key + Secret Key` 获取 `access_token`。

- Token URL:
  - `https://aip.baidubce.com/oauth/2.0/token`
- Method:
  - `POST`
- Query/Form 参数:
  - `grant_type=client_credentials`
  - `client_id=<BAIDU_OCR_API_KEY>`
  - `client_secret=<BAIDU_OCR_SECRET_KEY>`

### 3.2 手写文字识别

- OCR URL:
  - `https://aip.baidubce.com/rest/2.0/ocr/v1/handwriting`
- Method:
  - `POST`
- Content-Type:
  - `application/x-www-form-urlencoded`
- 核心参数:
  - `image=<base64后的图片内容>`
  - `detect_direction=false`
  - `probability=false`
  - `access_token=<上一步获取的token>`

### 3.3 返回结构

后端主要使用以下字段：

```json
{
  "words_result_num": 4,
  "words_result": [
    { "words": "2026年3月23日" },
    { "words": "叶敢" },
    { "words": "黄石三调项目催款出差" },
    { "words": "19331.00" }
  ]
}
```

## 4. 环境变量

在 `api/.env` 中增加以下配置：

```env
BAIDU_OCR_API_KEY=
BAIDU_OCR_SECRET_KEY=
BAIDU_OCR_TOKEN_URL=https://aip.baidubce.com/oauth/2.0/token
BAIDU_OCR_HANDWRITING_URL=https://aip.baidubce.com/rest/2.0/ocr/v1/handwriting
```

说明：

- `BAIDU_OCR_API_KEY`：百度智能云应用 API Key
- `BAIDU_OCR_SECRET_KEY`：百度智能云应用 Secret Key
- `BAIDU_OCR_TOKEN_URL`：默认不需要改
- `BAIDU_OCR_HANDWRITING_URL`：默认不需要改

## 5. 后端改造方案

### 5.1 保留的接口

- `POST /api/ocr/extract`

请求格式不变：

- `multipart/form-data`
- 字段：
  - `image`
  - `type`，可选值：`expense | travel`

### 5.2 后端内部步骤

1. 校验上传文件
2. 将图片 Buffer 转为 base64
3. 调用百度 Token 接口获取 `access_token`
4. 调用百度手写文字识别接口
5. 将 `words_result[].words` 拼接为文本
6. 复用现有业务字段提取逻辑，映射出：
   - `reimburser`
   - `year`
   - `month`
   - `trip_date`
   - `project`
   - `content`
   - `amount`
   - `type`
   - `is_paid`
   - `submitted_finance`
7. 返回给前端

### 5.3 建议的模块拆分

建议后续将 `api/src/ocr.ts` 拆成：

- `api/src/ocr/baiduClient.ts`
  - 获取 token
  - 调用百度 OCR
- `api/src/ocr/extractors.ts`
  - 业务字段提取
- `api/src/ocr/index.ts`
  - Express 上传处理与统一响应

## 6. 字段提取规则

百度 OCR 返回的是逐行文本，建议后端做以下规则提取：

- 日期：
  - 匹配 `2026年3月23日`
  - 标准化为 `2026-03-23`
- 报销人 / 出差人：
  - 匹配 `报销人`、`出差人`
  - 若未命中标签，可回退到 2 至 4 个连续汉字
- 事由：
  - 匹配 `事由:`
  - 若无标签，则从手写主文本中提取最长有效中文串
- 金额：
  - 匹配 `19331.00`
  - 去掉千分位逗号
- 项目简称：
  - 从 `content` 去掉 `出差/催款/借款/付款/报销` 等尾词后截取前 4 至 6 个汉字

## 7. 错误处理

后端建议统一返回：

```json
{
  "success": false,
  "message": "百度 OCR 调用失败"
}
```

常见失败场景：

- 未配置 `BAIDU_OCR_API_KEY`
- 未配置 `BAIDU_OCR_SECRET_KEY`
- Token 获取失败
- OCR 接口返回鉴权错误
- OCR 接口返回限流
- `words_result` 为空

## 8. 调试建议

- 记录百度 OCR 原始返回，但不要打印密钥
- 保留 `raw_text`
- 在前端继续显示置信度/人工核对提示
- 在开发环境下增加开关，打印 `words_result`

## 9. 当前阶段结论

当前文档已切换为百度智能云手写 OCR 方案。下一步实际代码改造时，按本说明将本地 `tesseract.js` 识别逻辑替换为百度接口调用即可。
