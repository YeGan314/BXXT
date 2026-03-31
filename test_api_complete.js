// 完整API测试 - 使用文本文件模拟图片
const FormData = require('form-data');
const fs = require('fs');
const axios = require('axios');

// API配置
const API_BASE_URL = 'http://localhost:8080';
const APP_TOKEN = 'cptbtptpbcptdtptp';

async function testCompleteAPI() {
  console.log('=== 完整API测试 ===\n');
  
  // 创建测试文本文件
  const testContent = `费用报销单
报销部门：销售三部
2025年8月
2025年8月7日
报销项目：用途管制三期
摘要 验收打印+专家费
金额 1937.00元
合计 1937.00元
报销人：叶敢`;
  
  const testFile = './test_api_input.txt';
  fs.writeFileSync(testFile, testContent);
  
  try {
    console.log('📄 创建测试文件:', testFile);
    console.log('📤 发送API请求...\n');
    
    // 准备表单数据
    const form = new FormData();
    form.append('image', fs.createReadStream(testFile));
    form.append('type', 'expense');
    
    // 发送请求
    const response = await axios.post(`${API_BASE_URL}/api/ocr/extract`, form, {
      headers: {
        ...form.getHeaders(),
        'x-app-token': APP_TOKEN,
        'Content-Type': 'multipart/form-data'
      },
      timeout: 30000
    });
    
    console.log('✅ API响应成功！');
    console.log('📊 状态码:', response.status);
    
    if (response.data.success) {
      console.log('\n🎉 OCR识别成功！');
      const fields = response.data.data;
      
      console.log('\n📋 识别到的报销信息:');
      console.log('----------------------------------------');
      console.log(`👤 报销人: ${fields.reimburser}`);
      console.log(`📅 年份: ${fields.year}`);
      console.log(`📅 月份: ${fields.month}`);
      console.log(`📅 日期: ${fields.trip_date}`);
      console.log(`🏢 部门: ${fields.department}`);
      console.log(`📋 项目: ${fields.project}`);
      console.log(`📝 内容: ${fields.content}`);
      console.log(`💰 金额: ${fields.amount}元`);
      console.log(`💳 支付状态: ${fields.is_paid ? '是' : '否'}`);
      console.log(`📊 财务提交: ${fields.submitted_finance ? '是' : '否'}`);
      console.log(`🎯 置信度: ${Math.round(fields.confidence * 100)}%`);
      console.log('----------------------------------------');
      
      // 验证表单填充数据
      console.log('\n🔧 可用于表单填充的数据:');
      console.log('----------------------------------------');
      console.log('const formData = {');
      console.log(`  reimburser: "${fields.reimburser}",`);
      console.log(`  year: ${fields.year},`);
      console.log(`  month: ${fields.month},`);
      console.log(`  trip_date: "${fields.trip_date}",`);
      console.log(`  department: "${fields.department}",`);
      console.log(`  project: "${fields.project}",`);
      console.log(`  content: "${fields.content}",`);
      console.log(`  amount: ${fields.amount},`);
      console.log(`  is_paid: ${fields.is_paid},`);
      console.log(`  submitted_finance: ${fields.submitted_finance}`);
      console.log('};');
      console.log('----------------------------------------');
      
      console.log('\n🎯 识别结果评估:');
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
      Object.keys(expected).forEach(key => {
        if (fields[key] === expected[key]) matchCount++;
      });
      
      const matchRate = Math.round(matchCount / Object.keys(expected).length * 100);
      console.log(`📊 字段匹配率: ${matchCount}/${Object.keys(expected).length} (${matchRate}%)`);
      
      if (matchRate === 100) {
        console.log('🎉 完美！可以直接用于表单自动填充');
      } else if (matchRate >= 80) {
        console.log('👍 良好！大部分字段正确，少量需要人工核对');
      } else {
        console.log('⚠️ 需要优化算法或人工核对');
      }
      
    } else {
      console.log('❌ 识别失败:', response.data.message);
    }
    
  } catch (error) {
    console.error('❌ API测试失败:');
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
      console.log('🧹 清理测试文件完成');
    }
  }
}

// 运行测试
testCompleteAPI().then(() => {
  console.log('\n🏁 API测试完成');
  console.log('\n💡 下一步: 可以在前端上传真实图片进行测试');
}).catch(error => {
  console.error('💥 测试失败:', error);
});
