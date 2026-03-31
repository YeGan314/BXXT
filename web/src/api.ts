import axios from 'axios';

export const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || '/api'
});

api.interceptors.request.use((config) => {
  const token = import.meta.env.VITE_APP_TOKEN || 'cptbtptpbcptdtptp';
  if (token) {
    config.headers = config.headers ?? {};
    config.headers['x-app-token'] = token;
  }
  return config;
});

export type Expense = {
  id: number;
  reimburser: string;
  year: number;
  month: number;
  trip_date: string; // YYYY-MM-DD
  project: string;
  content: string;
  amount: string; // numeric -> string
  is_paid: boolean;
  department: string;
  type: string;
  submitted_finance: boolean;
  created_at: string;
  updated_at: string;
};

export type Meta = {
  departments: string[];
  types: string[];
};

export type ReceiptType = 'expense' | 'travel';

export type OcrExtractedData = {
  reimburser?: string;
  year?: number;
  month?: number;
  trip_date?: string;
  project?: string;
  content?: string;
  amount?: number;
  is_paid?: boolean;
  department?: string;
  type?: string;
  submitted_finance?: boolean;
  confidence?: number;
};

export type OcrExtractResponse = {
  success: boolean;
  data: OcrExtractedData;
  confidence: number;
  raw_text?: string;
  message?: string;
};
