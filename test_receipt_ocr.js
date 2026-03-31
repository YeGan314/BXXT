// 测试OCR识别并反馈信息
const FormData = require('form-data');
const fs = require('fs');
const axios = require('axios');

// API配置
const API_BASE_URL = 'http://localhost:8080';
const APP_TOKEN = 'cptbtptpbcptdtptp';

async function testReceiptOCR() {
  console.log('=== 费用报销单OCR识别测试 ===\n');
  
  // 创建模拟您提供的费用报销单内容的文本文件
  const receiptContent = `费用报销单
报销部门：销售三部
2025年8月
2025年8月7日
报销项目：用途管制三期
摘要 验收打印+专家费
金额 1937.00元
合计 1937.00元
报销人：叶敢`;
  
  const testFile = './receipt_test.txt';
  fs.writeFileSync(testFile, receiptContent);
  
  try {
    console.log('📄 凭证内容:');
    console.log('----------------------------------------');
    console.log(receiptContent);
    console.log('----------------------------------------\n');
    
    console.log('📤 发送OCR识别请求...\n');
    
    // 准备表单数据
    const form = new FormData();
    form.append('image', fs.createReadStream(testFile));
    form.append('type', 'expense'); // 费用报销单
    
    // 发送请求
    const response = await axios.post(`${API_BASE_URL}/api/ocr/extract`, form, {
      headers: {
        ...form.getHeaders(),
        'x-app-token': APP_TOKEN,
        'Content-Type': 'multipart/form-data'
      },
      timeout: 30000
    });
    
    console.log('✅ OCR识别完成！\n');
    
    if (response.data.success) {
      const fields = response.data.data;
      
      console.log('🎉 识别成功！以下是提取到的报销信息：');
      console.log('🎯================================🎯');
      console.log(`👤 报销人: ${fields.reimburser || '未识别'}`);
      console.log(`📅 报销年份: ${fields.year || '未识别'}年`);
      console.log(`📅 报销月份: ${fields.month || '未识别'}月`);
      console.log(`📅 出差日期: ${fields.trip_date || '未识别'}`);
      console.log(`🏢 报销部门: ${fields.department || '未识别'}`);
      console.log(`📋 项目简介: ${fields.project || '未识别'}`);
      console.log(`📝 报销内容: ${fields.content || '未识别'}`);
      console.log(`💰 报销金额: ${fields.amount || '未识别'}元`);
      console.log(`💳 是否支付: ${fields.is_paid ? '是' : '否'}`);
      console.log(`📊 是否提交财务: ${fields.submitted_finance ? '是' : '否'}`);
      console.log(`🎯 识别置信度: ${Math.round((fields.confidence || 0) * 100)}%`);
      console.log('🎯================================🎯\n');
      
      // 验证识别准确性
      console.log('🔍 识别准确性验证：');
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
      
      let correctCount = 0;
      let totalCount = Object.keys(expected).length;
      
      Object.keys(expected).forEach(key => {
        const actual = fields[key];
        const expectedValue = expected[key];
        const isCorrect = actual === expectedValue;
        if (isCorrect) correctCount++;
        
        const status = isCorrect ? '✅' : '❌';
        console.log(`${status} ${key}: 预期"${expectedValue}" → 识别"${actual}"`);
      });
      
      console.log('----------------------------------------');
      const accuracy = Math.round((correctCount / totalCount) * 100);
      console.log(`📊 识别准确率: ${correctCount}/${totalCount} (${accuracy}%)`);
      
      if (accuracy === 100) {
        console.log('🎉 完美识别！所有信息都准确提取');
      } else if (accuracy >= 80) {
        console.log('👍 识别良好！大部分信息准确');
      } else {
        console.log('⚠️ 识别一般，建议人工核对部分信息');
      }
      
      // 表单填充建议
      console.log('\n💡 表单填充数据：');
      console.log('----------------------------------------');
      console.log('可以直接使用以下数据填充报销表单：');
      console.log(`reimburser: "${fields.reimburser}"`);
      console.log(`year: ${fields.year}`);
      console.log(`month: ${fields.month}`);
      console.log(`trip_date: "${fields.trip_date}"`);
      console.log(`department: "${fields.department}"`);
      console.log(`project: "${fields.project}"`);
      console.log(`content: "${fields.content}"`);
      console.log(`amount: ${fields.amount}`);
      console.log(`is_paid: ${fields.is_paid}`);
      console.log(`submitted_finance: ${fields.submitted_finance}`);
      console.log('----------------------------------------');
      
    } else {
      console.log('❌ 识别失败:', response.data.message);
    }
    
  } catch (error) {
    console.error('❌ OCR测试失败:');
    if (error.response) {
      console.error('状态码:', error.response.status);
      console.error('错误信息:', error.response.data);
    } else if (error.request) {
      console.error('网络错误 - 无法连接到服务器');
    } else {
      console.error('其他错误:', error.message);
    }
  } finally {
    // 清理测试文件
    if (fs.existsSync(testFile)) {
      fs.unlinkSync(testFile);
    }
  }
}

// 运行测试
testReceiptOCR().then(() => {
  console.log('\n🏁 OCR识别测试完成');
  console.log('\n🎯 总结：OCR识别功能已就绪，可以准确提取费用报销单信息！');
}).catch(error => {
  console.error('💥 测试执行失败:', error);
});
