// 直接测试OCR信息提取逻辑

// 复制OCR提取函数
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

// 模拟您提供的费用报销单的OCR文本
const mockOCRText = `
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

function testOCRLogic() {
  console.log('=== OCR信息提取逻辑测试 ===\n');
  
  console.log('📝 模拟OCR识别文本:');
  console.log('----------------------------------------');
  console.log(mockOCRText);
  console.log('----------------------------------------\n');
  
  try {
    // 测试费用报销单信息提取
    console.log('🔍 开始信息提取...');
    const result = extractExpenseInfo(mockOCRText, 'expense');
    
    console.log('✅ 信息提取完成\n');
    
    console.log('📋 提取结果:');
    console.log('----------------------------------------');
    console.log(JSON.stringify(result, null, 2));
    console.log('----------------------------------------\n');
    
    console.log('📊 字段详情:');
    console.log('----------------------------------------');
    const fields = result.extracted_fields;
    console.log(`👤 报销人: "${fields.reimburser || '未识别'}"`);
    console.log(`📅 报销年份: ${fields.year || '未识别'}`);
    console.log(`📅 报销月份: ${fields.month || '未识别'}`);
    console.log(`📅 出差日期: "${fields.trip_date || '未识别'}"`);
    console.log(`🏢 报销部门: "${fields.department || '未识别'}"`);
    console.log(`📋 项目简介: "${fields.project || '未识别'}"`);
    console.log(`📝 报销内容: "${fields.content || '未识别'}"`);
    console.log(`💰 报销金额: ${fields.amount || '未识别'}元`);
    console.log(`💳 是否支付: ${fields.is_paid ? '是' : '否'}`);
    console.log(`📊 是否提交财务: ${fields.submitted_finance ? '是' : '否'}`);
    console.log(`🎯 识别置信度: ${Math.round((fields.confidence || 0) * 100)}%`);
    console.log('----------------------------------------\n');
    
    // 与预期结果对比
    console.log('🔍 与预期结果对比:');
    console.log('----------------------------------------');
    const expected = {
      reimburser: '叶敢',
      year: 2025,
      month: 8,
      trip_date: '2025-8-7',
      department: '销售三部',
      project: '用途管制三期',
      content: '验收打印+专家费',
      amount: 1937
    };
    
    let matchCount = 0;
    let totalCount = Object.keys(expected).length;
    
    Object.keys(expected).forEach(key => {
      const actual = fields[key];
      const exp = expected[key];
      const match = actual === exp ? '✅' : '❌';
      if (actual === exp) matchCount++;
      console.log(`${match} ${key}: 预期"${exp}" -> 实际"${actual}"`);
    });
    
    console.log('----------------------------------------');
    console.log(`📊 匹配率: ${matchCount}/${totalCount} (${Math.round(matchCount/totalCount*100)}%)`);
    
    if (matchCount === totalCount) {
      console.log('🎉 完美匹配！所有字段都正确识别');
    } else if (matchCount >= totalCount * 0.8) {
      console.log('👍 识别效果良好，大部分字段正确');
    } else {
      console.log('⚠️ 识别效果一般，建议优化算法');
    }
    
    console.log('\n💡 识别结果可以直接用于表单填充！');
    
  } catch (error) {
    console.error('❌ 测试失败:', error.message);
  }
}

// 运行测试
testOCRLogic();
