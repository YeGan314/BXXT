// 简单测试OCR API
const FormData = require('form-data');
const fs = require('fs');
const axios = require('axios');

// API配置
const API_BASE_URL = 'http://localhost:8080';
const APP_TOKEN = 'cptbtptpbcptdtptp'; // 从.env.example获取

async function testOCRWithTextFile() {
  console.log('=== 测试OCR API（文本文件）===\n');
  
  // 使用文本文件进行测试
  const filePath = './test_receipt.txt';
  
  if (!fs.existsSync(filePath)) {
    console.log('❌ 找不到测试文件:', filePath);
    return;
  }
  
  try {
    console.log('📄 使用测试文件:', filePath);
    const fileStats = fs.statSync(filePath);
    console.log('📏 文件大小:', fileStats.size, 'bytes');
    
    // 准备表单数据
    const form = new FormData();
    form.append('image', fs.createReadStream(filePath));
    form.append('type', 'expense');
    
    console.log('📤 发送请求到:', `${API_BASE_URL}/api/ocr/extract`);
    
    // 发送请求
    const response = await axios.post(`${API_BASE_URL}/api/ocr/extract`, form, {
      headers: {
        ...form.getHeaders(),
        'x-app-token': APP_TOKEN,
        'Content-Type': 'multipart/form-data'
      },
      timeout: 30000
    });
    
    console.log('\n✅ API响应状态:', response.status);
    console.log('📄 识别结果:');
    console.log(JSON.stringify(response.data, null, 2));
    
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
      console.log(`置信度: ${Math.round((fields.confidence || 0) * 100)}%`);
      
      // 显示原始OCR文本
      if (response.data.raw_text) {
        console.log('\n📝 原始OCR文本:');
        console.log('---');
        console.log(response.data.raw_text);
        console.log('---');
      }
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
  }
}

// 运行测试
testOCRWithTextFile();
