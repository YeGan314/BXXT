import { useState, useCallback, useEffect } from 'react';
import { Upload, Button, Select, Space, Typography, Card, Progress, message } from 'antd';
import { CameraOutlined } from '@ant-design/icons';
import type { UploadProps } from 'antd/es/upload/interface';
import { api, type OcrExtractResponse, type ReceiptType } from '../api';

const { Option } = Select;
const { Dragger } = Upload;

interface ExpenseReceiptUploadProps {
  onExtracted: (data: OcrExtractResponse['data'], context: { receiptType: ReceiptType }) => void;
}

export default function ExpenseReceiptUpload({ onExtracted }: ExpenseReceiptUploadProps) {
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [receiptType, setReceiptType] = useState<ReceiptType>('travel');
  const [previewImage, setPreviewImage] = useState<string>();
  const [uploaded, setUploaded] = useState(false);

  // 组件卸载时清理预览URL
  useEffect(() => {
    return () => {
      if (previewImage) {
        URL.revokeObjectURL(previewImage);
      }
    };
  }, [previewImage]);

  // 重置上传状态
  const resetUpload = () => {
    setPreviewImage(undefined);
    setUploaded(false);
    setProgress(0);
  };

  const handleUpload = useCallback(async (file: File) => {
    setUploading(true);
    setProgress(0);
    setUploaded(true);

    if (previewImage) {
      URL.revokeObjectURL(previewImage);
    }

    // 生成预览URL
    const previewUrl = URL.createObjectURL(file);
    setPreviewImage(previewUrl);

    try {
      const formData = new FormData();
      formData.append('image', file);
      formData.append('type', receiptType);

      // 模拟上传进度
      const progressInterval = setInterval(() => {
        setProgress(prev => Math.min(prev + 10, 90));
      }, 200);

      const response = await api.post<OcrExtractResponse>('/ocr/extract', formData, {
        headers: {
          'Content-Type': 'multipart/form-data',
        },
        onUploadProgress: (progressEvent) => {
          const percent = Math.round((progressEvent.loaded * 100) / (progressEvent.total || 1));
          setProgress(percent);
        },
      });

      clearInterval(progressInterval);
      setProgress(100);

      if (!response.data.success) {
        throw new Error(response.data.message || '凭证识别失败');
      }

      message.success('凭证识别成功，结果已回填到表单');
      onExtracted(response.data.data, { receiptType });
    } catch (error: any) {
      console.log('❌ API请求失败:', error);
      setUploaded(false);
      setProgress(0);
      message.error(error?.response?.data?.message || error?.message || 'OCR 服务调用失败');
    } finally {
      setUploading(false);
      setTimeout(() => setProgress(0), 1000);
    }
  }, [onExtracted, previewImage, receiptType]);

  const uploadProps: UploadProps = {
    name: 'file',
    multiple: false,
    accept: 'image/png,image/jpeg,image/jpg',
    beforeUpload: (file) => {
      // 检查文件大小（限制10MB）
      const isLt10M = file.size / 1024 / 1024 < 10;
      if (!isLt10M) {
        message.error('图片大小不能超过10MB！');
        return false;
      }

      // 检查文件类型
      const isImage = file.type.startsWith('image/');
      if (!isImage) {
        message.error('只能上传图片文件（PNG/JPG格式）！');
        return false;
      }

      // 检查具体格式
      const validTypes = ['image/png', 'image/jpeg', 'image/jpg'];
      if (!validTypes.includes(file.type)) {
        message.error('只支持PNG或JPG格式的图片！');
        return false;
      }

      handleUpload(file);
      return false; // 阻止默认上传行为
    },
    showUploadList: false,
  };

  return (
    <Card title="智能识别报销凭证" style={{ marginBottom: 16 }}>
      <Space direction="vertical" style={{ width: '100%' }}>
        <div>
          <Typography.Text strong>凭证类型：</Typography.Text>
          <Select 
            value={receiptType} 
            onChange={setReceiptType}
            style={{ marginLeft: 8, width: 200 }}
            disabled={uploaded}
          >
            <Option value="expense">费用报销单</Option>
            <Option value="travel">差旅费报销单</Option>
          </Select>
          {uploaded && (
            <Button 
              type="link" 
              onClick={resetUpload}
              style={{ marginLeft: 8 }}
            >
              重新上传
            </Button>
          )}
        </div>

        {uploaded && previewImage && (
          <div>
            <Typography.Text strong>凭证预览：</Typography.Text>
            <img 
              src={previewImage} 
              alt="凭证预览" 
              style={{ 
                width: '100%',
                maxWidth: '600px',
                height: 'auto',
                marginTop: 8,
                border: '1px solid #d9d9d9',
                borderRadius: 4
              }} 
            />
          </div>
        )}

        {!uploaded && (
          <Dragger {...uploadProps} disabled={uploading}>
            <p className="ant-upload-drag-icon">
              <CameraOutlined style={{ fontSize: 48, color: '#1890ff' }} />
            </p>
            <p className="ant-upload-text">
              {uploading ? '正在识别中...' : '点击或拖拽上传报销凭证图片'}
            </p>
            <p className="ant-upload-hint">
              支持 PNG、JPG 格式，文件大小不超过 10MB
            </p>
          </Dragger>
        )}

        {uploading && (
          <div>
            <Typography.Text>识别进度：</Typography.Text>
            <Progress percent={progress} status={progress === 100 ? 'success' : 'active'} />
          </div>
        )}
      </Space>
    </Card>
  );
}
