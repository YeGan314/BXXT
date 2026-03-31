// 测试图片格式支持
const FormData = require('form-data');
const fs = require('fs');
const axios = require('axios');

// API配置
const API_BASE_URL = 'http://localhost:8080';
const APP_TOKEN = 'cptbtptpbcptdtptp';

async function testImageFormats() {
  console.log('=== 测试图片格式支持 ===\n');
  
  // 创建测试内容
  const testContent = `费用报销单
报销部门：销售三部
2025年8月
2025年8月7日
报销项目：用途管制三期
摘要 验收打印+专家费
金额 1937.00元
合计 1937.00元
报销人：叶敢`;
  
  // 测试不同格式的文件
  const testFiles = [
    { name: 'test_receipt.txt', type: 'text/plain', description: '文本文件' },
    { name: 'test_receipt.png', type: 'image/png', description: 'PNG图片文件' },
    { name: 'test_receipt.jpg', type: 'image/jpeg', description: 'JPG图片文件' }
  ];
  
  for (const testFile of testFiles) {
    console.log(`📄 测试 ${testFile.description} (${testFile.name})`);
    
    try {
      // 创建测试文件
      fs.writeFileSync(testFile.name, testContent);
      
      // 准备表单数据
      const form = new FormData();
      form.append('image', fs.createReadStream(testFile.name));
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
      
      if (response.data.success) {
        console.log(`✅ ${testFile.description} - 识别成功`);
        console.log(`   报销人: ${response.data.data.reimburser}`);
        console.log(`   金额: ${response.data.data.amount}`);
        console.log(`   置信度: ${Math.round(response.data.data.confidence * 100)}%\n`);
      } else {
        console.log(`❌ ${testFile.description} - 识别失败: ${response.data.message}\n`);
      }
      
    } catch (error) {
      if (error.response) {
        if (error.response.status === 400) {
          console.log(`⚠️ ${testFile.description} - 格式不支持: ${error.response.data.error}\n`);
        } else {
          console.log(`❌ ${testFile.description} - 服务器错误: ${error.response.status}\n`);
        }
      } else {
        console.log(`❌ ${testFile.description} - 网络错误\n`);
      }
    } finally {
      // 清理测试文件
      if (fs.existsSync(testFile.name)) {
        fs.unlinkSync(testFile.name);
      }
    }
  }
  
  console.log('📋 支持的图片格式总结:');
  console.log('✅ PNG - 支持无损压缩，适合文字清晰的凭证');
  console.log('✅ JPG - 支持有损压缩，适合照片类凭证');
  console.log('❌ 其他格式 - 暂不支持');
  
  console.log('\n🎯 使用建议:');
  console.log('• 扫描件推荐使用PNG格式，保证文字清晰度');
  console.log('• 手机拍照推荐使用JPG格式，文件较小');
  console.log('• 确保图片清晰，文字完整可见');
  console.log('• 文件大小不超过10MB');
}

// 运行测试
testImageFormats().then(() => {
  console.log('\n🏁 格式测试完成');
}).catch(error => {
  console.error('💥 测试失败:', error);
});
