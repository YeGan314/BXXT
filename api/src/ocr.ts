import multer from 'multer';
import sharp from 'sharp';
import { refineReceiptFieldsWithAI } from './aiStructurer';

const storage = multer.memoryStorage();
const upload = multer({
  storage,
  limits: {
    fileSize: 10 * 1024 * 1024
  },
  fileFilter: (_req, file, cb) => {
    const allowedTypes = ['image/png', 'image/jpeg', 'image/jpg'];
    if (allowedTypes.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('只支持PNG或JPG格式的图片文件'));
    }
  }
});

type ReceiptType = 'expense' | 'travel';
type RegionKey = 'date' | 'reimburser' | 'signature' | 'reason' | 'amount' | 'project' | 'content';

type OcrCandidate = {
  name: string;
  text: string;
  ocrConfidence: number;
};

type RegionDefinition = {
  left: number;
  top: number;
  width: number;
  height: number;
};

type RegionRecognition = {
  key: RegionKey;
  name: string;
  text: string;
  confidence: number;
};

type BaiduTokenResponse = {
  access_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
};

type BaiduWordsItem = {
  words: string;
};

type BaiduOcrResponse = {
  words_result?: BaiduWordsItem[];
  words_result_num?: number;
  error_code?: number;
  error_msg?: string;
};

const BAIDU_OCR_API_KEY = process.env.BAIDU_OCR_API_KEY?.trim();
const BAIDU_OCR_SECRET_KEY = process.env.BAIDU_OCR_SECRET_KEY?.trim();
const BAIDU_OCR_TOKEN_URL =
  process.env.BAIDU_OCR_TOKEN_URL?.trim() || 'https://aip.baidubce.com/oauth/2.0/token';
const BAIDU_OCR_HANDWRITING_URL =
  process.env.BAIDU_OCR_HANDWRITING_URL?.trim() || 'https://aip.baidubce.com/rest/2.0/ocr/v1/handwriting';

let tokenCache: { token: string; expiresAt: number } | null = null;

function ensureBaiduConfig() {
  if (!BAIDU_OCR_API_KEY) {
    throw new Error('Missing BAIDU_OCR_API_KEY');
  }
  if (!BAIDU_OCR_SECRET_KEY) {
    throw new Error('Missing BAIDU_OCR_SECRET_KEY');
  }
}

async function preprocessImage(buffer: Buffer): Promise<Buffer> {
  try {
    return await sharp(buffer)
      .rotate()
      .resize({ width: 2400, height: 2400, fit: 'inside', withoutEnlargement: true })
      .grayscale()
      .normalize()
      .sharpen({ sigma: 1.2 })
      .png()
      .toBuffer();
  } catch (error) {
    console.error('图像预处理失败:', error);
    return buffer;
  }
}

async function createThresholdVariant(buffer: Buffer): Promise<Buffer | null> {
  try {
    return await sharp(buffer)
      .grayscale()
      .normalize()
      .sharpen({ sigma: 1.2 })
      .threshold(155)
      .png()
      .toBuffer();
  } catch (error) {
    console.error('二值化图像生成失败:', error);
    return null;
  }
}

async function createRegionVariant(buffer: Buffer, mode: RegionKey): Promise<Buffer> {
  const pipeline = sharp(buffer).grayscale().normalize().sharpen({ sigma: 1.4 });

  if (mode === 'amount') {
    return pipeline.threshold(170).png().toBuffer();
  }

  if (mode === 'reimburser' || mode === 'signature') {
    return pipeline.threshold(150).png().toBuffer();
  }

  return pipeline.threshold(160).png().toBuffer();
}

function normalizeOcrText(text: string) {
  return text
    .replace(/\r/g, '\n')
    .replace(/[：]/g, ':')
    .replace(/[（]/g, '(')
    .replace(/[）]/g, ')')
    .replace(/[，]/g, ',')
    .replace(/[。]/g, '.')
    .replace(/[¥￥]\s*/g, '￥')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

function cleanupFieldText(value: string) {
  return value.replace(/[|]/g, '').replace(/[“”"']/g, '').replace(/\s+/g, '').trim();
}

function parseHandwrittenDate(text: string) {
  const compact = cleanupFieldText(text)
    .replace(/[OoO]/g, '0')
    .replace(/[lI]/g, '1')
    .replace(/[Zz]/g, '2')
    .replace(/[Ss]/g, '5');
  const match = compact.match(/(20\d{2})[年\-]?(\d{1,2})[月\-]?(\d{1,2})日?/);
  if (!match) return undefined;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return undefined;
  return {
    year,
    month,
    trip_date: `${year}-${month}-${day}`
  };
}

function parseHandwrittenAmount(text: string) {
  const compact = cleanupFieldText(text).replace(/[OoO]/g, '0').replace(/[lI]/g, '1').replace(/[,，]/g, '');
  const match = compact.match(/(\d{3,}(?:\.\d{1,2})?)/);
  if (!match) return undefined;
  const amount = Number(match[1]);
  if (!Number.isFinite(amount) || amount <= 0) return undefined;
  return amount;
}

function parseHandwrittenReimburser(text: string) {
  const compact = cleanupFieldText(text)
    .replace(/.*(?:报销人|出差人|报销人签字)[:：]?/, '')
    .replace(/[^一-龥]/g, '');
  if (compact.length < 1) return undefined;
  return compact.slice(0, 4);
}

function parseHandwrittenReason(text: string) {
  const compact = normalizeOcrText(text)
    .replace(/.*事由[:：]?/, '')
    .replace(/^[^A-Za-z0-9\u4e00-\u9fa5]+/, '')
    .replace(/[^\u4e00-\u9fa5A-Za-z0-9]/g, '')
    .trim();
  if (!compact) return undefined;
  return compact;
}

function parseExpenseProject(text: string) {
  const compact = normalizeOcrText(text)
    .replace(/.*(?:报销项目|项目简称)[:：]?/, '')
    .replace(/^[^A-Za-z0-9\u4e00-\u9fa5]+/, '')
    .replace(/[^\u4e00-\u9fa5A-Za-z0-9]/g, '')
    .trim();
  if (!compact) return undefined;
  return compact;
}

function parseExpenseContent(text: string) {
  const compact = normalizeOcrText(text)
    .replace(/.*(?:摘要|事由)[:：]?/, '')
    .replace(/^[^A-Za-z0-9\u4e00-\u9fa5]+/, '')
    .replace(/[^\u4e00-\u9fa5A-Za-z0-9]/g, '')
    .trim();
  if (!compact) return undefined;
  return compact;
}

function isLikelyExpenseProject(text: string) {
  const value = String(text || '').trim();
  if (!value) return false;
  if (/^(报销项目|摘要|金额|百|十万千百十元角分|备注|领导审批|合|计)$/.test(value)) return false;
  if (/\d{4}年|\d{1,2}月|\d{1,2}日/.test(value)) return false;
  if (/金额大写|报销部门|会计主管|复核|出纳/.test(value)) return false;
  const chineseChars = value.match(/[\u4e00-\u9fa5]/g) || [];
  return chineseChars.length >= 2 && chineseChars.length <= 8;
}

function isLikelyExpenseContent(text: string) {
  const value = String(text || '').trim();
  if (!value) return false;
  if (/^(报销项目|摘要|金额|百|十万千百十元角分|备注|领导审批|合|计)$/.test(value)) return false;
  if (/金额大写|报销部门|会计主管|复核|出纳/.test(value)) return false;
  const chineseChars = value.match(/[\u4e00-\u9fa5]/g) || [];
  if (chineseChars.length < 4) return false;
  return !/^[-\d\s.]+$/.test(value);
}

function firstValidValue(values: Array<string | undefined>, validator: (value: string) => boolean) {
  for (const value of values) {
    const normalized = String(value || '').trim();
    if (normalized && validator(normalized)) {
      return normalized;
    }
  }
  return undefined;
}

function isLikelyTravelContent(text: string) {
  const value = String(text || '').trim();
  if (!value) return false;
  if (/^(事由|出差人|报销人|金额|单位|其他)$/.test(value)) return false;
  const chineseChars = value.match(/[\u4e00-\u9fa5]/g) || [];
  return chineseChars.length >= 4;
}

function normalizeAiDate(value: unknown) {
  const parsed = parseHandwrittenDate(String(value || ''));
  return parsed ? parsed.trip_date : undefined;
}

function mergeAiStructuredFields(type: ReceiptType, base: any, ai: any) {
  if (!ai || typeof ai !== 'object') {
    return base;
  }

  const merged = {
    confidence: Math.min(1, Number(base.confidence || 0) + 0.1),
    extracted_fields: {
      ...base.extracted_fields
    }
  };

  const reimburser = String(ai.reimburser || '').trim();
  if (reimburser) {
    merged.extracted_fields.reimburser = reimburser;
  }

  const aiDate = normalizeAiDate(ai.trip_date);
  if (aiDate) {
    const parsed = parseHandwrittenDate(aiDate);
    if (parsed) {
      merged.extracted_fields.year = parsed.year;
      merged.extracted_fields.month = parsed.month;
      merged.extracted_fields.trip_date = parsed.trip_date;
    }
  } else {
    if (Number.isInteger(ai.year) && ai.year >= 2000 && ai.year <= 2100) {
      merged.extracted_fields.year = ai.year;
    }
    if (Number.isInteger(ai.month) && ai.month >= 1 && ai.month <= 12) {
      merged.extracted_fields.month = ai.month;
    }
  }

  const amount = Number(ai.amount);
  if (Number.isFinite(amount) && amount > 0) {
    merged.extracted_fields.amount = Number(amount.toFixed(2));
  }

  if (typeof ai.department === 'string' && ai.department.trim()) {
    merged.extracted_fields.department = ai.department.trim();
  }

  const aiProject = String(ai.project || '').trim();
  if (aiProject) {
    merged.extracted_fields.project = aiProject;
  }

  const aiContent = String(ai.content || '').trim();
  if (aiContent) {
    merged.extracted_fields.content = aiContent;
  }

  const aiType = String(ai.type || '').trim();
  if (aiType) {
    merged.extracted_fields.type = aiType;
  }

  if (type === 'travel') {
    if (!aiProject && aiContent && isLikelyTravelContent(aiContent)) {
      merged.extracted_fields.project = firstChineseChars(aiContent, 5) || projectFromReason(aiContent);
    }
  } else {
    if (!aiProject) {
      const project = String(base?.extracted_fields?.project || '').trim();
      if (project && isLikelyExpenseProject(project)) {
        merged.extracted_fields.project = project;
      }
    }

    if (!aiContent) {
      const content = String(base?.extracted_fields?.content || '').trim();
      if (content && isLikelyExpenseContent(content)) {
        merged.extracted_fields.content = content;
      }
    }
  }

  return merged;
}

function projectFromReason(reason: string) {
  const cleaned = reason.replace(/^[^A-Za-z0-9\u4e00-\u9fa5]+/, '');
  const cleanedChinese = cleaned.replace(/^[A-Za-z]+/, '');
  const projectPhrase = cleanedChinese.match(/([\u4e00-\u9fa5A-Za-z0-9]+项目)/);
  if (projectPhrase) {
    return projectPhrase[1];
  }
  const stripped = cleanedChinese.replace(/催款出差|出差|借款|付款|报销|差旅/g, '');
  const chars = stripped.match(/[\u4e00-\u9fa5]/g) || [];
  if (chars.length === 0) return stripped.slice(0, 5);
  return chars.slice(0, Math.min(chars.length, 5)).join('');
}

function firstChineseChars(text: string, count: number) {
  const chars = (text.match(/[\u4e00-\u9fa5]/g) || []).slice(0, count);
  return chars.join('');
}

function extractStrictAmount(text: string) {
  const normalized = normalizeOcrText(text);
  const matches = Array.from(
    normalized.matchAll(/(?:合计|金额|￥|¥|元)[：:]?\s*[￥¥]?\s*(\d[\d,]*(?:\.\d{1,2})?)/g)
  );
  if (matches.length === 0) return undefined;
  const parsed = matches
    .map((match) => Number(match[1].replace(/,/g, '')))
    .filter((value) => Number.isFinite(value) && value > 0);
  if (parsed.length === 0) return undefined;
  return Math.max(...parsed);
}

function extractDecimalAmount(text: string) {
  const normalized = normalizeOcrText(text);
  const matches = Array.from(normalized.matchAll(/\b(\d[\d,]*\.\d{2})\b/g));
  if (matches.length === 0) return undefined;
  const parsed = matches
    .map((match) => Number(match[1].replace(/,/g, '')))
    .filter((value) => Number.isFinite(value) && value > 0);
  if (parsed.length === 0) return undefined;
  return Math.max(...parsed);
}

function extractReasonFromRawText(text: string) {
  const lines = normalizeOcrText(text)
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const inlineMatch = line.match(/事由[：:]\s*(.+)/);
    if (inlineMatch && inlineMatch[1].trim()) {
      const parsed = parseHandwrittenReason(inlineMatch[1]);
      if (parsed) return parsed;
    }

    if (/^事由[：:]?$/.test(line)) {
      for (let j = i + 1; j < Math.min(lines.length, i + 6); j += 1) {
        const candidate = lines[j];
        if (/^(报销人|单位|金额|项目|起止时间|交通费|出差补贴|其他)/.test(candidate)) {
          continue;
        }
        if (/^出差人[：:]?$/.test(candidate)) {
          continue;
        }
        const parsed = parseHandwrittenReason(candidate);
        if (parsed && /项目|出差|催款|借款/.test(parsed)) {
          return parsed;
        }
      }
    }
  }

  const fallback = lines
    .map((line) => parseHandwrittenReason(line) || '')
    .find((line) => /项目|出差|催款|借款/.test(line));

  return fallback || undefined;
}

function extractReimburserFromRawText(text: string) {
  const lines = normalizeOcrText(text)
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const inlineMatch = line.match(/报销人[：:]\s*(.+)/);
    if (inlineMatch && inlineMatch[1].trim()) {
      const parsed = parseHandwrittenReimburser(inlineMatch[1]);
      if (parsed) return parsed;
    }

    if (/^报销人[：:]?$/.test(line)) {
      for (let j = i + 1; j < Math.min(lines.length, i + 4); j += 1) {
        const candidate = lines[j];
        if (/^(主管|复核|出纳|单位|金额|项目)/.test(candidate)) {
          continue;
        }
        const parsed = parseHandwrittenReimburser(candidate);
        if (parsed && looksLikePersonName(candidate)) {
          return parsed;
        }
      }
    }
  }

  return undefined;
}

function extractFieldAfterLabel(text: string, labels: string[], stopLabels: string[] = []) {
  const lines = normalizeOcrText(text)
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  const labelPattern = new RegExp(`(?:${labels.join('|')})[：:]\\s*(.*)`);
  const stopPattern = stopLabels.length ? new RegExp(`^(?:${stopLabels.join('|')})`) : null;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const inlineMatch = line.match(labelPattern);
    if (inlineMatch) {
      const inlineValue = inlineMatch[1]?.trim();
      if (inlineValue) return inlineValue;

      for (let j = i + 1; j < Math.min(lines.length, i + 4); j += 1) {
        const candidate = lines[j];
        if (stopPattern?.test(candidate)) break;
        if (/^(报销部门|报销项目|项目简称|摘要|事由|金额|金额大写|原借款|应退|报销人|会计主管|复核|出纳)$/.test(candidate)) {
          continue;
        }
        return candidate;
      }
    }
  }

  return undefined;
}

function extractExpenseProjectFromRawText(text: string) {
  const lines = normalizeOcrText(text)
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  const projectHeaderIndex = lines.findIndex((line) => line === '报销项目');
  if (projectHeaderIndex >= 0) {
    for (let i = projectHeaderIndex + 1; i < Math.min(lines.length, projectHeaderIndex + 8); i += 1) {
      const candidate = parseExpenseProject(lines[i] || '');
      if (!candidate) continue;
      if (/^(摘要|金额|备注|领导审批|百十万千百十元角分)$/.test(candidate)) continue;
      return candidate;
    }
  }

  const fallback = extractFieldAfterLabel(text, ['报销项目', '项目简称'], ['摘要', '金额', '备注']);
  return fallback ? parseExpenseProject(fallback) : undefined;
}

function extractExpenseContentFromRawText(text: string, project?: string) {
  const lines = normalizeOcrText(text)
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  const summaryIndex = lines.findIndex((line) => line === '摘要');
  if (summaryIndex >= 0) {
    for (let i = summaryIndex + 1; i < Math.min(lines.length, summaryIndex + 10); i += 1) {
      const candidate = lines[i] || '';
      if (/^(金额|备注|领导审批|合|计|百十万千百十元角分)$/.test(candidate)) continue;
      const parsed = parseExpenseContent(candidate);
      if (!parsed) continue;
      if (project && parsed === project) continue;
      if (/\d+(?:\.\d+)?/.test(parsed) && !/[\u4e00-\u9fa5]/.test(parsed)) continue;
      return parsed;
    }
  }

  if (project) {
    const projectIndex = lines.findIndex((line) => parseExpenseProject(line || '') === project);
    if (projectIndex >= 0) {
      for (let i = projectIndex + 1; i < Math.min(lines.length, projectIndex + 4); i += 1) {
        const candidate = parseExpenseContent(lines[i] || '');
        if (!candidate) continue;
        if (/^(金额|备注|领导审批|合|计)$/.test(candidate)) continue;
        if (/\d+(?:\.\d+)?/.test(candidate) && !/[\u4e00-\u9fa5]/.test(candidate)) continue;
        return candidate;
      }
    }
  }

  const fallback = extractFieldAfterLabel(text, ['摘要', '事由'], ['金额', '备注', '合计']);
  return fallback ? parseExpenseContent(fallback) : undefined;
}

function extractExpenseAmountFromRawText(text: string) {
  const normalized = normalizeOcrText(text);
  const lines = normalized
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (line === '合' && lines[i + 1] === '计') {
      for (let j = i + 2; j < Math.min(lines.length, i + 6); j += 1) {
        const amount = parseHandwrittenAmount(lines[j] || '');
        if (amount !== undefined) return amount;
      }
    }

    if (/^合计[：:]?$/.test(line) || /^合计/.test(line)) {
      const inlineAmount = parseHandwrittenAmount(line);
      if (inlineAmount !== undefined) return inlineAmount;
      for (let j = i + 1; j < Math.min(lines.length, i + 4); j += 1) {
        const amount = parseHandwrittenAmount(lines[j] || '');
        if (amount !== undefined) return amount;
      }
    }
  }

  const decimalAmount = extractDecimalAmount(text);
  if (decimalAmount !== undefined) {
    return decimalAmount;
  }

  return extractStrictAmount(text);
}

function extractExpenseReimburserFromRawText(text: string) {
  const lines = normalizeOcrText(text)
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (/^报销人[：:]?$/.test(line)) {
      for (let j = i + 1; j < Math.min(lines.length, i + 5); j += 1) {
        const candidate = lines[j];
        if (/^(会计主管|出纳|复核|原借款|应退)/.test(candidate)) {
          continue;
        }
        const parsed = parseHandwrittenReimburser(candidate);
        if (parsed) return parsed;
      }
    }
  }

  return extractReimburserFromRawText(text);
}

function looksLikePersonName(text: string) {
  const normalized = parseHandwrittenReimburser(text);
  if (!normalized) return false;
  if (normalized.length < 2 || normalized.length > 4) return false;
  return !/项目|催款|出差|金额|报销/.test(normalized);
}

function getTemplateRegions(type: ReceiptType): Record<RegionKey, RegionDefinition> {
  if (type === 'travel') {
    return {
      date: { left: 0.34, top: 0.17, width: 0.28, height: 0.085 },
      reimburser: { left: 0.09, top: 0.23, width: 0.17, height: 0.07 },
      signature: { left: 0.72, top: 0.84, width: 0.18, height: 0.09 },
      reason: { left: 0.50, top: 0.21, width: 0.39, height: 0.1 },
      content: { left: 0.50, top: 0.21, width: 0.39, height: 0.1 },
      project: { left: 0.50, top: 0.21, width: 0.24, height: 0.1 },
      amount: { left: 0.52, top: 0.73, width: 0.19, height: 0.09 }
    };
  }

  return {
    date: { left: 0.35, top: 0.17, width: 0.28, height: 0.08 },
    reimburser: { left: 0.77, top: 0.86, width: 0.16, height: 0.08 },
    signature: { left: 0.77, top: 0.86, width: 0.16, height: 0.08 },
    reason: { left: 0.29, top: 0.33, width: 0.33, height: 0.12 },
    content: { left: 0.29, top: 0.33, width: 0.33, height: 0.12 },
    project: { left: 0.12, top: 0.33, width: 0.18, height: 0.12 },
    amount: { left: 0.63, top: 0.32, width: 0.15, height: 0.14 }
  };
}

async function cropRegion(buffer: Buffer, region: RegionDefinition): Promise<Buffer> {
  const meta = await sharp(buffer).metadata();
  const width = meta.width ?? 0;
  const height = meta.height ?? 0;
  if (!width || !height) {
    throw new Error('无法读取图片尺寸');
  }

  const left = Math.max(0, Math.round(width * region.left));
  const top = Math.max(0, Math.round(height * region.top));
  const extractWidth = Math.min(width - left, Math.round(width * region.width));
  const extractHeight = Math.min(height - top, Math.round(height * region.height));

  return sharp(buffer)
    .extract({
      left,
      top,
      width: extractWidth,
      height: extractHeight
    })
    .resize({
      width: Math.max(extractWidth * 2, 800),
      fit: 'inside',
      withoutEnlargement: false
    })
    .png()
    .toBuffer();
}

async function getBaiduAccessToken() {
  ensureBaiduConfig();

  if (tokenCache && tokenCache.expiresAt > Date.now() + 60_000) {
    return tokenCache.token;
  }

  const params = new URLSearchParams({
    grant_type: 'client_credentials',
    client_id: BAIDU_OCR_API_KEY!,
    client_secret: BAIDU_OCR_SECRET_KEY!
  });

  const response = await fetch(BAIDU_OCR_TOKEN_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: params.toString()
  });

  const json = (await response.json()) as BaiduTokenResponse;
  if (!response.ok || !json.access_token) {
    throw new Error(json.error_description || json.error || '获取百度 OCR access_token 失败');
  }

  tokenCache = {
    token: json.access_token,
    expiresAt: Date.now() + Number(json.expires_in || 0) * 1000
  };

  return tokenCache.token;
}

async function requestBaiduHandwriting(buffer: Buffer): Promise<{ text: string; confidence: number }> {
  const accessToken = await getBaiduAccessToken();
  const body = new URLSearchParams({
    image: buffer.toString('base64'),
    detect_direction: 'false',
    probability: 'false'
  });

  const url = `${BAIDU_OCR_HANDWRITING_URL}?access_token=${encodeURIComponent(accessToken)}`;
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: body.toString()
  });

  const json = (await response.json()) as BaiduOcrResponse;
  if (!response.ok || json.error_code) {
    throw new Error(json.error_msg || `百度 OCR 调用失败(${response.status})`);
  }

  const words = (json.words_result || []).map((item) => item.words).filter(Boolean);
  const text = normalizeOcrText(words.join('\n'));

  return {
    text,
    confidence: words.length > 0 ? 1 : 0
  };
}

async function extractTextFromImage(imageBuffer: Buffer): Promise<OcrCandidate[]> {
  const processed = await preprocessImage(imageBuffer);
  const threshold = await createThresholdVariant(processed);
  const variants: Array<{ name: string; buffer: Buffer }> = [
    { name: 'original', buffer: imageBuffer },
    { name: 'processed', buffer: processed }
  ];

  if (threshold) {
    variants.push({ name: 'threshold', buffer: threshold });
  }

  const candidates: OcrCandidate[] = [];
  for (const variant of variants) {
    console.log(`🔧 开始百度OCR识别变体: ${variant.name}`);
    const result = await requestBaiduHandwriting(variant.buffer);
    if (!result.text) continue;
    candidates.push({
      name: variant.name,
      text: result.text,
      ocrConfidence: result.confidence
    });
  }

  if (candidates.length === 0) {
    throw new Error('百度 OCR 未识别到任何文本');
  }

  return candidates;
}

async function recognizeTemplateRegions(buffer: Buffer, type: ReceiptType): Promise<RegionRecognition[]> {
  const processed = await preprocessImage(buffer);
  const regions = getTemplateRegions(type);
  const recognitions: RegionRecognition[] = [];

  for (const [key, region] of Object.entries(regions) as Array<[RegionKey, RegionDefinition]>) {
    try {
      const cropped = await cropRegion(processed, region);
      const variant = await createRegionVariant(cropped, key);
      const result = await requestBaiduHandwriting(variant);
      recognitions.push({
        key,
        name: key,
        text: result.text,
        confidence: result.confidence
      });
    } catch (error) {
      console.error(`分区百度OCR识别失败: ${key}`, error);
    }
  }

  return recognitions;
}

function extractExpenseInfo(text: string, type: ReceiptType) {
  const lines = text.split('\n').map((line) => line.trim()).filter((line) => line.length > 0);

  const result: any = {
    confidence: 0,
    extracted_fields: {}
  };

  if (type === 'travel') {
    const travelPatterns = {
      person: /(?:报销人|出差人|报销人签字)[：:]\s*([^\s\n]+)/,
      year: /(\d{4})\s*年/,
      month: /(\d{1,2})\s*月/,
      date: /(\d{4}\s*年\s*\d{1,2}\s*月\s*\d{1,2}\s*日)/,
      reason: /事由[：:]\s*(.+)/,
      content: /事由[：:]\s*(.+)/,
      amount: /(?:合计|金额|￥|¥|元)[：:]?\s*[￥¥]?\s*(\d[\d,]*(?:\.\d{1,2})?)/,
      department: /报销部门[：:]\s*([^\s\n]+)/
    };

    for (const line of lines) {
      const yearMatch = line.match(travelPatterns.year);
      if (yearMatch) {
        result.extracted_fields.year = parseInt(yearMatch[1]);
        result.confidence += 0.15;
        break;
      }
    }

    for (const line of lines) {
      const monthMatch = line.match(travelPatterns.month);
      if (monthMatch) {
        result.extracted_fields.month = parseInt(monthMatch[1]);
        result.confidence += 0.15;
        break;
      }
    }

    for (const line of lines) {
      const dateMatch = line.match(travelPatterns.date);
      if (dateMatch) {
        const dateStr = dateMatch[1].replace(/\s*年\s*/, '-').replace(/\s*月\s*/, '-').replace(/\s*日\s*/, '');
        result.extracted_fields.trip_date = dateStr;
        result.confidence += 0.2;
        break;
      }
    }

    for (const line of lines) {
      const reasonMatch = line.match(travelPatterns.reason);
      if (reasonMatch) {
        const fullReason = reasonMatch[1];
        result.extracted_fields.content = fullReason;
        result.confidence += 0.15;
        result.extracted_fields.project = projectFromReason(fullReason);
        result.confidence += 0.1;
        break;
      }
    }

    for (const line of lines) {
      const deptMatch = line.match(travelPatterns.department);
      if (deptMatch) {
        result.extracted_fields.department = deptMatch[1];
        result.confidence += 0.1;
        break;
      }
    }

    for (const line of lines) {
      const amountMatch = line.match(travelPatterns.amount);
      if (amountMatch) {
        result.extracted_fields.amount = parseFloat(amountMatch[1].replace(/,/g, ''));
        result.confidence += 0.25;
        break;
      }
    }

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      const personMatch = line.match(travelPatterns.person);
      if (personMatch) {
        result.extracted_fields.reimburser = personMatch[1];
        result.confidence += 0.1;
        break;
      }

      if (/(?:报销人|出差人|报销人签字)[：:]?$/.test(line)) {
        const nextLine = lines[i + 1];
        const fallbackName = parseHandwrittenReimburser(nextLine || '');
        if (fallbackName && looksLikePersonName(nextLine || '')) {
          result.extracted_fields.reimburser = fallbackName;
          result.confidence += 0.1;
          break;
        }
      }
    }

    result.extracted_fields.type = '差旅费';
    result.confidence += 0.05;
  } else {
    const expensePatterns = {
      person: /(?:报销人|出差人)[：:]\s*([^\s\n]+)/,
      year: /(\d{4})\s*年/,
      month: /(\d{1,2})\s*月/,
      date: /(\d{4}\s*年\s*\d{1,2}\s*月\s*\d{1,2}\s*日)/,
      project: /(?:报销项目|项目简称)[：:]\s*([^\s\n]+)/,
      content: /(?:摘要|事由)[：:]?\s*(.+)/,
      amount: /(?:合计|金额|￥|¥|元)[：:]?\s*[￥¥]?\s*(\d[\d,]*(?:\.\d{1,2})?)\s*(?:元)?/,
      department: /报销部门[：:]\s*([^\s\n]+)/
    };

    for (const line of lines) {
      const yearMatch = line.match(expensePatterns.year);
      if (yearMatch) {
        result.extracted_fields.year = parseInt(yearMatch[1]);
        result.confidence += 0.15;
        break;
      }
    }

    for (const line of lines) {
      const monthMatch = line.match(expensePatterns.month);
      if (monthMatch) {
        result.extracted_fields.month = parseInt(monthMatch[1]);
        result.confidence += 0.15;
        break;
      }
    }

    for (const line of lines) {
      const dateMatch = line.match(expensePatterns.date);
      if (dateMatch) {
        const dateStr = dateMatch[1].replace(/\s*年\s*/, '-').replace(/\s*月\s*/, '-').replace(/\s*日\s*/, '');
        result.extracted_fields.trip_date = dateStr;
        result.confidence += 0.2;
        break;
      }
    }

    for (const line of lines) {
      const deptMatch = line.match(expensePatterns.department);
      if (deptMatch) {
        result.extracted_fields.department = deptMatch[1];
        result.confidence += 0.15;
        break;
      }
    }

    for (const line of lines) {
      const projectMatch = line.match(expensePatterns.project);
      if (projectMatch) {
        result.extracted_fields.project = projectMatch[1];
        result.confidence += 0.15;
        break;
      }
    }

    for (const line of lines) {
      const contentMatch = line.match(expensePatterns.content);
      if (contentMatch) {
        result.extracted_fields.content = contentMatch[1];
        result.confidence += 0.15;
        break;
      }
    }

    for (const line of lines) {
      const amountMatch = line.match(expensePatterns.amount);
      if (amountMatch && /(?:合计|金额|￥|¥)/.test(line)) {
        result.extracted_fields.amount = parseFloat(amountMatch[1].replace(/,/g, ''));
        result.confidence += 0.25;
        break;
      }
    }

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      const personMatch = line.match(expensePatterns.person);
      if (personMatch) {
        result.extracted_fields.reimburser = personMatch[1];
        result.confidence += 0.1;
        break;
      }

      if (/(?:报销人|出差人)[：:]?$/.test(line)) {
        const nextLine = lines[i + 1];
        const fallbackName = parseHandwrittenReimburser(nextLine || '');
        if (fallbackName && looksLikePersonName(nextLine || '')) {
          result.extracted_fields.reimburser = fallbackName;
          result.confidence += 0.1;
          break;
        }
      }
    }
  }

  result.extracted_fields.is_paid = false;
  result.extracted_fields.submitted_finance = false;
  result.confidence = Math.min(result.confidence, 1);

  return result;
}

function rankCandidate(text: string, type: ReceiptType, ocrConfidence: number) {
  const extracted = extractExpenseInfo(text, type);
  const fieldCount = Object.keys(extracted.extracted_fields).length;
  const score = extracted.confidence * 100 + fieldCount * 5 + ocrConfidence / 10;

  return {
    text,
    extracted,
    score,
    ocrConfidence
  };
}

function mergeRegionResults(base: any, regions: RegionRecognition[]) {
  const merged = {
    confidence: base.confidence,
    extracted_fields: {
      ...base.extracted_fields
    }
  };

  for (const region of regions) {
    if (region.key === 'date') {
      const parsed = parseHandwrittenDate(region.text);
      if (parsed) {
        merged.extracted_fields.year = parsed.year;
        merged.extracted_fields.month = parsed.month;
        merged.extracted_fields.trip_date = parsed.trip_date;
        merged.confidence = Math.min(1, merged.confidence + 0.3);
      }
      continue;
    }

    if (region.key === 'reimburser' || region.key === 'signature') {
      const reimburser = parseHandwrittenReimburser(region.text);
      if (reimburser) {
        const existing = String(merged.extracted_fields.reimburser || '');
        if (!existing || reimburser.length >= existing.length) {
          merged.extracted_fields.reimburser = reimburser;
        }
        merged.confidence = Math.min(1, merged.confidence + 0.15);
      }
      continue;
    }

    if (region.key === 'reason') {
      const reason = parseHandwrittenReason(region.text);
      if (reason) {
        merged.extracted_fields.content = reason;
        merged.extracted_fields.project = projectFromReason(reason);
        merged.confidence = Math.min(1, merged.confidence + 0.25);
      }
      continue;
    }

    if (region.key === 'content') {
      const content = parseExpenseContent(region.text);
      if (content) {
        merged.extracted_fields.content = content;
        merged.confidence = Math.min(1, merged.confidence + 0.25);
      }
      continue;
    }

    if (region.key === 'project') {
      const project = parseExpenseProject(region.text);
      if (project) {
        merged.extracted_fields.project = project;
        merged.confidence = Math.min(1, merged.confidence + 0.2);
      }
      continue;
    }

    if (region.key === 'amount') {
      const amount = parseHandwrittenAmount(region.text);
      if (amount !== undefined) {
        merged.extracted_fields.amount = amount;
        merged.confidence = Math.min(1, merged.confidence + 0.25);
      }
    }
  }

  return merged;
}

function finalizeTravelFields(extractedInfo: any, rawText: string, regions: RegionRecognition[]) {
  const finalResult = {
    confidence: extractedInfo.confidence,
    extracted_fields: {
      ...extractedInfo.extracted_fields
    }
  };

  const reasonRegion = regions.find((region) => region.key === 'reason');
  const amountRegion = regions.find((region) => region.key === 'amount');
  const signatureRegion = regions.find((region) => region.key === 'signature');

  const regionReason = parseHandwrittenReason(reasonRegion?.text || '');
  const rawReason = extractReasonFromRawText(rawText);
  const content = String(regionReason || rawReason || '').trim();
  if (content) {
    finalResult.extracted_fields.content = content;
    finalResult.extracted_fields.project = firstChineseChars(content, 5) || projectFromReason(content);
  }

  const regionAmount = parseHandwrittenAmount(amountRegion?.text || '');
  const strictAmount = extractStrictAmount(
    [rawText, ...regions.map((region) => region.text)].filter(Boolean).join('\n')
  );
  const amount = regionAmount ?? strictAmount ?? finalResult.extracted_fields.amount;
  if (typeof amount === 'number' && Number.isFinite(amount)) {
    finalResult.extracted_fields.amount = Number(amount.toFixed(2));
  }

  const signatureName = parseHandwrittenReimburser(signatureRegion?.text || '');
  const rawReimburser = extractReimburserFromRawText(rawText);
  const normalizedSignatureName =
    signatureName && looksLikePersonName(signatureName) ? signatureName : undefined;
  const reimburser = String(rawReimburser || normalizedSignatureName || '').trim();
  if (reimburser) {
    finalResult.extracted_fields.reimburser = reimburser;
  }

  return finalResult;
}

function finalizeExpenseFields(extractedInfo: any, rawText: string, regions: RegionRecognition[]) {
  const finalResult = {
    confidence: extractedInfo.confidence,
    extracted_fields: {
      ...extractedInfo.extracted_fields
    }
  };

  const dateRegion = regions.find((region) => region.key === 'date');
  const projectRegion = regions.find((region) => region.key === 'project');
  const contentRegion = regions.find((region) => region.key === 'content');
  const amountRegion = regions.find((region) => region.key === 'amount');
  const signatureRegion = regions.find((region) => region.key === 'signature');

  const parsedDate = parseHandwrittenDate(dateRegion?.text || '');
  if (parsedDate) {
    finalResult.extracted_fields.year = parsedDate.year;
    finalResult.extracted_fields.month = parsedDate.month;
    finalResult.extracted_fields.trip_date = parsedDate.trip_date;
  }

  const regionContent = parseExpenseContent(contentRegion?.text || '');
  const rawProject = extractExpenseProjectFromRawText(rawText);
  const rawContent = extractExpenseContentFromRawText(rawText, rawProject);
  const content = firstValidValue([regionContent, rawContent], isLikelyExpenseContent);
  if (content) {
    finalResult.extracted_fields.content = content;
  }

  const regionProject = parseExpenseProject(projectRegion?.text || '');
  const project = firstValidValue([regionProject, rawProject], isLikelyExpenseProject);
  if (project) {
    finalResult.extracted_fields.project = project;
  }

  const regionAmount = parseHandwrittenAmount(amountRegion?.text || '');
  const strictAmount = extractExpenseAmountFromRawText(
    [rawText, ...regions.map((region) => region.text)].filter(Boolean).join('\n')
  );
  const decimalAmount = extractDecimalAmount([rawText, ...regions.map((region) => region.text)].join('\n'));
  const amount = decimalAmount ?? strictAmount ?? regionAmount ?? finalResult.extracted_fields.amount;
  if (typeof amount === 'number' && Number.isFinite(amount)) {
    finalResult.extracted_fields.amount = Number(amount.toFixed(2));
  }

  const signatureName = parseHandwrittenReimburser(signatureRegion?.text || '');
  const rawReimburser = extractExpenseReimburserFromRawText(rawText);
  const reimburser = String(
    rawReimburser || (signatureName && looksLikePersonName(signatureName) ? signatureName : '') || ''
  ).trim();
  if (reimburser) {
    finalResult.extracted_fields.reimburser = reimburser;
  }

  return finalResult;
}

export async function processReceiptImage(buffer: Buffer, type: ReceiptType): Promise<any> {
  try {
    console.log(`=== 开始处理${type === 'expense' ? '费用' : '差旅'}报销凭证 ===`);
    console.log('图片大小:', buffer.length, 'bytes');

    const candidates = await extractTextFromImage(buffer);
    const regionRecognitions = await recognizeTemplateRegions(buffer, type);
    const ranked = candidates
      .map((candidate) => ({
        name: candidate.name,
        ...rankCandidate(candidate.text, type, candidate.ocrConfidence)
      }))
      .sort((a, b) => b.score - a.score);

    const best = ranked[0];
    const mergedInfo = mergeRegionResults(best.extracted, regionRecognitions);
    const extractedInfo =
      type === 'travel'
        ? finalizeTravelFields(mergedInfo, best.text, regionRecognitions)
        : finalizeExpenseFields(mergedInfo, best.text, regionRecognitions);
    let finalInfo = extractedInfo;

    try {
      const aiStructured = await refineReceiptFieldsWithAI({
        receiptType: type,
        rawText: best.text,
        regions: regionRecognitions,
        extractedFields: extractedInfo.extracted_fields
      });

      if (aiStructured) {
        finalInfo = mergeAiStructuredFields(type, extractedInfo, aiStructured);
        console.log('🤖 AI结构化整理结果:');
        console.log(JSON.stringify(aiStructured, null, 2));
      }
    } catch (error) {
      console.error('AI结构化整理失败，继续使用OCR规则结果:', error);
    }

    console.log(`✅ 百度OCR识别完成，采用变体: ${best.name}`);
    console.log('📄 识别到的文本:');
    console.log(best.text);
    console.log('📌 分区识别结果:');
    console.log(JSON.stringify(regionRecognitions, null, 2));
    console.log('📋 提取的信息:');
    console.log(JSON.stringify(finalInfo, null, 2));

    return {
      success: true,
      data: {
        ...finalInfo.extracted_fields,
        confidence: finalInfo.confidence
      },
      confidence: finalInfo.confidence,
      raw_text: best.text,
      message: finalInfo.confidence > 0.5 ? '识别成功' : '识别结果置信度较低，请人工核对'
    };
  } catch (error: any) {
    console.error('❌ 处理报销凭证失败:', error);
    return {
      success: false,
      message: error.message || '处理失败'
    };
  }
}

export { upload };
