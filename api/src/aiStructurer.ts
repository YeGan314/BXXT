type ReceiptType = 'expense' | 'travel';

type RegionRecognitionInput = {
  key: string;
  text: string;
  confidence: number;
};

type ExtractedFieldsInput = Record<string, unknown>;

type StructuredReceiptFields = {
  reimburser: string | null;
  year: number | null;
  month: number | null;
  trip_date: string | null;
  project: string | null;
  content: string | null;
  amount: number | null;
  department: string | null;
  type: string | null;
};

const DEEPSEEK_API_KEY = process.env.DEEPSEEK_API_KEY?.trim();
const DEEPSEEK_BASE_URL = process.env.DEEPSEEK_BASE_URL?.trim() || 'https://api.deepseek.com';
const DEEPSEEK_RECEIPT_MODEL = process.env.DEEPSEEK_RECEIPT_MODEL?.trim() || 'deepseek-chat';

function canUseAiStructurer() {
  return Boolean(DEEPSEEK_API_KEY);
}

function getDeepSeekEndpoint() {
  const baseUrl = DEEPSEEK_BASE_URL.replace(/\/$/, '');
  return baseUrl.endsWith('/v1') ? `${baseUrl}/chat/completions` : `${baseUrl}/v1/chat/completions`;
}

function buildSystemPrompt(receiptType: ReceiptType) {
  if (receiptType === 'travel') {
    return [
      '你是报销凭证结构化助手。',
      '任务是根据 OCR 原文、分区识别结果和已有字段，输出最终字段 JSON。',
      '你必须输出合法 json。',
      '这是差旅费报销单。',
      '规则:',
      '1. reimburser 优先取右下角报销人签字或报销人字段。',
      '2. content 取事由区域的完整手写内容。',
      '3. project 从 content 派生，通常取前五个汉字或完整的“...项目”。',
      '4. amount 取合计金额，不要取表头编号或金额大写中的杂字。',
      '5. 只返回指定字段，无法确定时返回 null。',
      '返回 json 格式示例:',
      '{"reimburser":null,"year":null,"month":null,"trip_date":null,"project":null,"content":null,"amount":null,"department":null,"type":null}'
    ].join('\n');
  }

  return [
    '你是报销凭证结构化助手。',
    '任务是根据 OCR 原文、分区识别结果和已有字段，输出最终字段 JSON。',
    '你必须输出合法 json。',
    '这是费用报销单。',
    '规则:',
    '1. reimburser 优先取右下角报销人签字，不要误取会计主管、出纳、复核。',
    '2. project 取“报销项目”栏的手写值。',
    '3. content 取“摘要”栏的手写完整内容。',
    '4. amount 取合计金额或金额栏中的手写数值，保留两位小数。',
    '5. 不要把表头、日期、金额大写、百十万千百十元角分等内容写入 project 或 content。',
    '6. 只返回指定字段，无法确定时返回 null。',
    '返回 json 格式示例:',
    '{"reimburser":null,"year":null,"month":null,"trip_date":null,"project":null,"content":null,"amount":null,"department":null,"type":null}'
  ].join('\n');
}

function buildUserPayload(
  receiptType: ReceiptType,
  rawText: string,
  regions: RegionRecognitionInput[],
  extractedFields: ExtractedFieldsInput
) {
  return JSON.stringify(
    {
      receipt_type: receiptType,
      raw_text: rawText,
      regions: regions.map((region) => ({
        key: region.key,
        text: region.text,
        confidence: region.confidence
      })),
      current_fields: extractedFields
    },
    null,
    2
  );
}

function extractStructuredJson(responseJson: any): StructuredReceiptFields | null {
  const textCandidates: string[] = [];

  const choiceContent = responseJson?.choices?.[0]?.message?.content;
  if (typeof choiceContent === 'string' && choiceContent.trim()) {
    textCandidates.push(choiceContent.trim());
  }

  if (Array.isArray(choiceContent)) {
    for (const item of choiceContent) {
      if (typeof item?.text === 'string' && item.text.trim()) {
        textCandidates.push(item.text.trim());
      }
    }
  }

  for (const candidate of textCandidates) {
    try {
      return JSON.parse(candidate) as StructuredReceiptFields;
    } catch {
      const fenced = candidate.match(/```json\s*([\s\S]+?)\s*```|```([\s\S]+?)```/i);
      const rawJson = fenced?.[1] || fenced?.[2];
      if (!rawJson) continue;
      try {
        return JSON.parse(rawJson) as StructuredReceiptFields;
      } catch {
        continue;
      }
    }
  }

  return null;
}

export async function refineReceiptFieldsWithAI(input: {
  receiptType: ReceiptType;
  rawText: string;
  regions: RegionRecognitionInput[];
  extractedFields: ExtractedFieldsInput;
}): Promise<StructuredReceiptFields | null> {
  if (!canUseAiStructurer()) {
    console.log('🤖 DeepSeek结构化整理未启用：缺少 DEEPSEEK_API_KEY');
    return null;
  }

  const endpoint = getDeepSeekEndpoint();
  console.log(`🤖 调用 DeepSeek 结构化整理: model=${DEEPSEEK_RECEIPT_MODEL}, endpoint=${endpoint}`);

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${DEEPSEEK_API_KEY}`
    },
    body: JSON.stringify({
      model: DEEPSEEK_RECEIPT_MODEL,
      messages: [
        {
          role: 'system',
          content: buildSystemPrompt(input.receiptType)
        },
        {
          role: 'user',
          content: buildUserPayload(input.receiptType, input.rawText, input.regions, input.extractedFields)
        }
      ],
      response_format: {
        type: 'json_object'
      },
      temperature: 0.1,
      max_tokens: 800,
      stream: false
    })
  });

  const responseJson: any = await response.json();
  if (!response.ok) {
    throw new Error(responseJson?.error?.message || `DeepSeek Chat API 调用失败(${response.status})`);
  }

  const structured = extractStructuredJson(responseJson);
  if (!structured) {
    console.error('DeepSeek 返回成功，但未能解析结构化 JSON:', JSON.stringify(responseJson, null, 2));
    return null;
  }

  return structured;
}
