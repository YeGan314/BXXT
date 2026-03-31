// 测试OCR识别功能的脚本
// 模拟您提供的费用报销单的OCR文本

const testText = `
费用报销单
报销部门：销售三部
2025年8月
2025年8月7日
报销项目：用途管制三期
摘要 验收打印+专家费
金额 1937.00元
合计 1937.00元
报销人：叶敢
`;

// 模拟OCR信息提取函数
function extractExpenseInfo(text, type) {
  const lines = text.split('\n').map(line => line.trim()).filter(line => line.length > 0);
  
  const result = {
    confidence: 0,
    extracted_fields: {}
  };

  // 费用报销单专用正则表达式
  const expensePatterns = {
    // 报销人 - 右下角
    person: /报销人[：:]\s*([^\s\n]+)/,
    // 年份 - 右上角
    year: /(\d{4})\s*年/,
    // 月份 - 右上角
    month: /(\d{1,2})\s*月/,
    // 出差日期 - 右上角完整日期
    date: /(\d{4}\s*年\s*\d{1,2}\s*月\s*\d{1,2}\s*日)/,
    // 项目简介 - 报销项目字段
    project: /报销项目[：:]\s*([^\s\n]+)/,
    // 内容 - 摘要字段（支持空格分隔）
    content: /摘要\s+([^\s\n]+)/,
    // 金额 - 合计字段或金额字段
    amount: /(?:合计|金额)[：:]?\s*(\d+(?:\.\d{1,2})?)\s*元/,
    // 报销部门 - 左上角
    department: /报销部门[：:]\s*([^\s\n]+)/,
  };

  // 提取报销年份
  for (const line of lines) {
    const yearMatch = line.match(expensePatterns.year);
    if (yearMatch) {
      result.extracted_fields.year = parseInt(yearMatch[1]);
      result.confidence += 0.15;
      break;
    }
  }

  // 提取月份
  for (const line of lines) {
    const monthMatch = line.match(expensePatterns.month);
    if (monthMatch) {
      result.extracted_fields.month = parseInt(monthMatch[1]);
      result.confidence += 0.15;
      break;
    }
  }

  // 提取完整日期
  for (const line of lines) {
    const dateMatch = line.match(expensePatterns.date);
    if (dateMatch) {
      const dateStr = dateMatch[1]
        .replace(/\s*年\s*/, '-')
        .replace(/\s*月\s*/, '-')
        .replace(/\s*日\s*/, '');
      result.extracted_fields.trip_date = dateStr;
      result.confidence += 0.2;
      break;
    }
  }

  // 提取报销部门
  for (const line of lines) {
    const deptMatch = line.match(expensePatterns.department);
    if (deptMatch) {
      result.extracted_fields.department = deptMatch[1];
      result.confidence += 0.15;
      break;
    }
  }

  // 提取项目简介
  for (const line of lines) {
    const projectMatch = line.match(expensePatterns.project);
    if (projectMatch) {
      result.extracted_fields.project = projectMatch[1];
      result.confidence += 0.15;
      break;
    }
  }

  // 提取内容
  for (const line of lines) {
    const contentMatch = line.match(expensePatterns.content);
    if (contentMatch) {
      result.extracted_fields.content = contentMatch[1];
      result.confidence += 0.15;
      break;
    }
  }

  // 提取金额（最重要字段）
  for (const line of lines) {
    const amountMatch = line.match(expensePatterns.amount);
    if (amountMatch) {
      result.extracted_fields.amount = parseFloat(amountMatch[1]);
      result.confidence += 0.25;
      break;
    }
  }

  // 提取报销人
  for (const line of lines) {
    const personMatch = line.match(expensePatterns.person);
    if (personMatch) {
      result.extracted_fields.reimburser = personMatch[1];
      result.confidence += 0.1;
      break;
    }
  }

  // 设置默认值
  result.extracted_fields.is_paid = false;
  result.extracted_fields.submitted_finance = false;

  // 确保置信度不超过1
  result.confidence = Math.min(result.confidence, 1);

  return result;
}

// 运行测试
console.log('=== OCR识别测试 ===\n');
console.log('输入文本:');
console.log(testText);
console.log('\n识别结果:');

const result = extractExpenseInfo(testText, 'expense');
console.log(JSON.stringify(result, null, 2));

console.log('\n=== 预期结果对比 ===');
console.log('报销人: 叶敢 ->', result.extracted_fields.reimburser || '未识别');
console.log('年份: 2025 ->', result.extracted_fields.year || '未识别');
console.log('月份: 8 ->', result.extracted_fields.month || '未识别');
console.log('日期: 2025-8-7 ->', result.extracted_fields.trip_date || '未识别');
console.log('项目: 用途管制三期 ->', result.extracted_fields.project || '未识别');
console.log('内容: 验收打印+专家费 ->', result.extracted_fields.content || '未识别');
console.log('金额: 1937.00 ->', result.extracted_fields.amount || '未识别');
console.log('部门: 销售三部 ->', result.extracted_fields.department || '未识别');
console.log('置信度:', Math.round(result.confidence * 100) + '%');
