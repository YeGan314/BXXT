// 创建测试图片的脚本
const sharp = require('sharp');
const fs = require('fs');

async function createTestReceiptImage() {
  console.log('🎨 创建测试报销凭证图片...');
  
  // 创建一个包含测试文本的SVG
  const svg = `
    <svg width="600" height="400" xmlns="http://www.w3.org/2000/svg">
      <rect width="600" height="400" fill="white" stroke="black" stroke-width="2"/>
      
      <!-- 标题 -->
      <text x="300" y="40" font-family="Arial, sans-serif" font-size="24" font-weight="bold" text-anchor="middle">
        费用报销单
      </text>
      
      <!-- 左上角信息 -->
      <text x="50" y="80" font-family="Arial, sans-serif" font-size="14">
        报销部门：销售三部
      </text>
      
      <!-- 右上角信息 -->
      <text x="400" y="80" font-family="Arial, sans-serif" font-size="14">
        2025年8月
      </text>
      <text x="400" y="100" font-family="Arial, sans-serif" font-size="14">
        2025年8月7日
      </text>
      
      <!-- 项目信息 -->
      <text x="50" y="140" font-family="Arial, sans-serif" font-size="14">
        报销项目：用途管制三期
      </text>
      
      <!-- 摘要和金额 -->
      <text x="50" y="180" font-family="Arial, sans-serif" font-size="14">
        摘要 验收打印+专家费
      </text>
      <text x="50" y="200" font-family="Arial, sans-serif" font-size="14">
        金额 1937.00元
      </text>
      <text x="50" y="220" font-family="Arial, sans-serif" font-size="14">
        合计 1937.00元
      </text>
      
      <!-- 右下角签名 -->
      <text x="450" y="350" font-family="Arial, sans-serif" font-size="14">
        报销人：叶敢
      </text>
    </svg>
  `;
  
  try {
    // 使用sharp创建PNG图片
    const imageBuffer = await sharp(Buffer.from(svg))
      .png()
      .toBuffer();
    
    // 保存图片文件
    const imagePath = '/tmp/test_receipt.png';
    fs.writeFileSync(imagePath, imageBuffer);
    
    console.log('✅ 测试图片创建成功:', imagePath);
    console.log('📏 图片大小:', imageBuffer.length, 'bytes');
    
    return imagePath;
  } catch (error) {
    console.error('❌ 创建测试图片失败:', error);
    throw error;
  }
}

// 如果直接运行此脚本
if (require.main === module) {
  createTestReceiptImage()
    .then(path => {
      console.log('🎉 可以使用以下路径进行测试:', path);
      process.exit(0);
    })
    .catch(error => {
      console.error('💥 脚本执行失败:', error);
      process.exit(1);
    });
}

module.exports = { createTestReceiptImage };
