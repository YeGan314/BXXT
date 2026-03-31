// 测试OCR API - 使用真实图片
const FormData = require('form-data');
const fs = require('fs');
const axios = require('axios');
const path = require('path');

// API配置
const API_BASE_URL = 'http://localhost:8080';
const APP_TOKEN = 'bxt-expense-token';

async function testOCRWithImage() {
  console.log('=== 测试OCR API（使用真实图片）===\n');
  
  // 检查是否有测试图片
  const imagePath = '/tmp/test_receipt.png';
  if (!fs.existsSync(imagePath)) {
    console.log('❌ 找不到测试图片:', imagePath);
    console.log('💡 请先上传您提供的费用报销单图片到 /tmp/test_receipt.png');
    console.log('📸 或者使用以下命令复制图片:');
    console.log('   cp /path/to/your/receipt/image.png /tmp/test_receipt.png');
    return;
  }
  
  try {
    console.log('📷 使用测试图片:', imagePath);
    const imageStats = fs.statSync(imagePath);
    console.log('📏 图片大小:', imageStats.size, 'bytes');
    
    // 准备表单数据
    const form = new FormData();
    form.append('image', fs.createReadStream(imagePath));
    form.append('type', 'expense');
    
    console.log('📤 发送请求到:', `${API_BASE_URL}/api/ocr/extract`);
    console.log('🔧 凭证类型: expense (费用报销单)');
    
    // 发送请求
    const response = await axios.post(`${API_BASE_URL}/api/ocr/extract`, form, {
      headers: {
        ...form.getHeaders(),
        'Authorization': `Bearer ${APP_TOKEN}`,
        'Content-Type': 'multipart/form-data'
      },
      timeout: 60000 // 60秒超时，OCR可能需要较长时间
    });
    
    console.log('\n✅ API响应状态:', response.status);
    console.log('📄 完整响应:');
    console.log(JSON.stringify(response.data, null, 2));
    
    // 验证识别结果
    if (response.data.success) {
      console.log('\n🎉 识别成功！');
      const fields = response.data.data;
      
      console.log('\n📋 字段提取结果:');
      console.log(`报销人: "${fields.reimburser || '未识别'}"`);
      console.log(`年份: ${fields.year || '未识别'}`);
      console.log(`月份: ${fields.month || '未识别'}`);
      console.log(`日期: "${fields.trip_date || '未识别'}"`);
      console.log(`项目: "${fields.project || '未识别'}"`);
      console.log(`内容: "${fields.content || '未识别'}"`);
      console.log(`金额: ${fields.amount || '未识别'}`);
      console.log(`部门: "${fields.department || '未识别'}"`);
      console.log(`是否支付: ${fields.is_paid}`);
      console.log(`是否提交财务: ${fields.submitted_finance}`);
      console.log(`置信度: ${Math.round((fields.confidence || 0) * 100)}%`);
      
      // 显示原始OCR文本
      if (response.data.raw_text) {
        console.log('\n📝 原始OCR文本:');
        console.log('---');
        console.log(response.data.raw_text);
        console.log('---');
      }
      
      // 验证预期结果
      console.log('\n🔍 与预期结果对比:');
      const expected = {
        reimburser: '叶敢',
        year: 2025,
        month: 8,
        trip_date: '2025-8-7',
        project: '用途管制三期',
        content: '验收打印+专家费',
        amount: 1937,
        department: '销售三部'
      };
      
      Object.keys(expected).forEach(key => {
        const actual = fields[key];
        const exp = expected[key];
        const match = actual === exp ? '✅' : '❌';
        console.log(`${match} ${key}: 预期"${exp}" -> 实际"${actual}"`);
      });
      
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
      console.log('💡 请确保API服务正在运行: npm start (在api目录)');
    } else {
      console.error('其他错误:', error.message);
    }
  }
}

// 运行测试
testOCRWithImage().then(() => {
  console.log('\n🏁 测试完成');
}).catch(error => {
  console.error('💥 测试执行失败:', error);
});
