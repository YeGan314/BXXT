// 模拟OCR测试 - 直接测试信息提取逻辑
const { extractExpenseInfo } = require('./api/dist/ocr.js');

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

function testMockOCR() {
  console.log('=== 模拟OCR信息提取测试 ===\n');
  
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
    
    console.log('\n💡 建议:');
    if (!fields.content) {
      console.log('- 内容字段未识别，可能是正则表达式需要调整');
    }
    if (!fields.amount) {
      console.log('- 金额字段未识别，检查金额格式匹配');
    }
    
  } catch (error) {
    console.error('❌ 测试失败:', error.message);
  }
}

// 运行测试
testMockOCR();
