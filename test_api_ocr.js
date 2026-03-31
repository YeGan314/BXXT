// 测试OCR API功能
const FormData = require('form-data');
const fs = require('fs');
const axios = require('axios');

// API配置
const API_BASE_URL = 'http://localhost:8080';
const APP_TOKEN = process.env.APP_TOKEN || 'bxt-expense-token';

// 创建测试图片（模拟您提供的费用报销单）
function createTestImage() {
  // 这里我们创建一个简单的测试文本文件来模拟OCR结果
  // 在实际使用中，您需要上传真实的图片文件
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
  
  // 创建一个临时的文本文件用于测试
  fs.writeFileSync('/tmp/test_receipt.txt', testText);
  return '/tmp/test_receipt.txt';
}

async function testOCR_API() {
  console.log('=== 测试OCR API ===\n');
  
  try {
    // 创建测试文件
    const testFilePath = createTestImage();
    console.log('✅ 创建测试文件:', testFilePath);
    
    // 准备表单数据
    const form = new FormData();
    form.append('image', fs.createReadStream(testFilePath));
    form.append('type', 'expense');
    
    console.log('📤 发送请求到:', `${API_BASE_URL}/api/ocr/extract`);
    
    // 发送请求
    const response = await axios.post(`${API_BASE_URL}/api/ocr/extract`, form, {
      headers: {
        ...form.getHeaders(),
        'Authorization': `Bearer ${APP_TOKEN}`,
        'Content-Type': 'multipart/form-data'
      },
      timeout: 30000 // 30秒超时
    });
    
    console.log('✅ API响应状态:', response.status);
    console.log('📄 识别结果:');
    console.log(JSON.stringify(response.data, null, 2));
    
    // 验证识别结果
    if (response.data.success) {
      console.log('\n🎉 识别成功！');
      const fields = response.data.data;
      
      console.log('\n📋 字段提取结果:');
      console.log(`报销人: ${fields.reimburser || '未识别'}`);
      console.log(`年份: ${fields.year || '未识别'}`);
      console.log(`月份: ${fields.month || '未识别'}`);
      console.log(`日期: ${fields.trip_date || '未识别'}`);
      console.log(`项目: ${fields.project || '未识别'}`);
      console.log(`内容: ${fields.content || '未识别'}`);
      console.log(`金额: ${fields.amount || '未识别'}`);
      console.log(`部门: ${fields.department || '未识别'}`);
      console.log(`置信度: ${Math.round((fields.confidence || 0) * 100)}%`);
    } else {
      console.log('❌ 识别失败:', response.data.message);
    }
    
  } catch (error) {
    console.error('❌ API测试失败:');
    if (error.response) {
      console.error('状态码:', error.response.status);
      console.error('响应数据:', error.response.data);
    } else if (error.request) {
      console.error('网络错误 - 无法连接到服务器');
    } else {
      console.error('其他错误:', error.message);
    }
  } finally {
    // 清理测试文件
    try {
      fs.unlinkSync('/tmp/test_receipt.txt');
      console.log('🧹 清理测试文件完成');
    } catch (e) {
      // 忽略清理错误
    }
  }
}

// 运行测试
testOCR_API();
