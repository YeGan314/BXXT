// 使用真实图片测试OCR识别
const FormData = require('form-data');
const fs = require('fs');
const axios = require('axios');
const path = require('path');

// API配置
const API_BASE_URL = 'http://localhost:8080';
const APP_TOKEN = 'cptbtptpbcptdtptp';

async function testRealImageOCR() {
  console.log('=== 使用真实图片测试OCR识别 ===\n');
  
  // 检查图片文件是否存在（假设用户已将图片保存为test_receipt.png）
  const imagePath = './test_receipt.png';
  
  if (!fs.existsSync(imagePath)) {
    console.log('❌ 找不到测试图片:', imagePath);
    console.log('💡 请将您提供的费用报销单图片保存为 test_receipt.png');
    console.log('📸 或者修改脚本中的图片路径');
    return;
  }
  
  try {
    console.log('📷 使用图片:', imagePath);
    const imageStats = fs.statSync(imagePath);
    console.log('📏 图片大小:', imageStats.size, 'bytes');
    
    // 准备表单数据
    const form = new FormData();
    form.append('image', fs.createReadStream(imagePath));
    form.append('type', 'expense'); // 费用报销单类型
    
    console.log('📤 发送OCR请求...');
    console.log('🔧 凭证类型: expense (费用报销单)');
    
    // 发送请求
    const response = await axios.post(`${API_BASE_URL}/api/ocr/extract`, form, {
      headers: {
        ...form.getHeaders(),
        'x-app-token': APP_TOKEN,
        'Content-Type': 'multipart/form-data'
      },
      timeout: 60000 // 60秒超时
    });
    
    console.log('\n✅ OCR识别完成！');
    console.log('📊 响应状态:', response.status);
    
    if (response.data.success) {
      console.log('\n🎉 识别成功！');
      const fields = response.data.data;
      
      console.log('\n📋 提取的报销信息:');
      console.log('----------------------------------------');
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
      console.log('----------------------------------------');
      
      // 显示原始OCR文本
      if (response.data.raw_text) {
        console.log('\n📝 原始OCR识别文本:');
        console.log('----------------------------------------');
        console.log(response.data.raw_text);
        console.log('----------------------------------------');
      }
      
      // 与预期结果对比
      console.log('\n🔍 与预期结果对比:');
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
        console.log('⚠️ 识别效果一般，建议优化算法或人工核对');
      }
      
    } else {
      console.log('❌ 识别失败:', response.data.message);
      if (response.data.raw_text) {
        console.log('📝 原始文本:', response.data.raw_text);
      }
    }
    
  } catch (error) {
    console.error('❌ 测试失败:');
    if (error.response) {
      console.error('状态码:', error.response.status);
      console.error('错误信息:', error.response.data);
    } else if (error.request) {
      console.error('网络错误 - 无法连接到服务器');
      console.log('💡 请确保API服务正在运行');
    } else {
      console.error('其他错误:', error.message);
    }
  }
}

// 运行测试
console.log('🚀 开始OCR识别测试...\n');
testRealImageOCR().then(() => {
  console.log('\n🏁 测试完成');
}).catch(error => {
  console.error('💥 测试执行失败:', error);
});
