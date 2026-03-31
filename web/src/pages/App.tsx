import { useEffect, useMemo, useState } from 'react';
import {
  Button,
  Card,
  Col,
  DatePicker,
  Form,
  Input,
  InputNumber,
  message,
  Modal,
  Pagination,
  Row,
  Select,
  Space,
  Switch,
  Table,
  Typography,
  Statistic
} from 'antd';
import { DownloadOutlined, FileTextOutlined, WalletOutlined } from '@ant-design/icons';
import type { ColumnsType, TablePaginationConfig } from 'antd/es/table';
import dayjs, { Dayjs } from 'dayjs';
import { Column, Line, Pie } from '@ant-design/plots';
import * as XLSX from 'xlsx';
import { api, type Expense, type Meta, type OcrExtractedData, type ReceiptType } from '../api';
import ExpenseReceiptUpload from '../components/ExpenseReceiptUpload';

type ListResponse = {
  total: number;
  page: number;
  pageSize: number;
  totalAmount: string;
  items: Expense[];
};

type Filters = {
  year?: number;
  month?: number;
  reimburser?: string;
  project?: string;
  department?: string;
  type?: string;
  is_paid?: boolean;
  submitted_finance?: boolean;
  trip_date_range?: [Dayjs, Dayjs];
};

type ListQueryParams = {
  page: number;
  pageSize: number;
  year?: number;
  month?: number;
  reimburser?: string;
  project?: string;
  department?: string;
  type?: string;
  is_paid?: boolean;
  submitted_finance?: boolean;
  trip_date_from?: string;
  trip_date_to?: string;
  sort?: string;
  order?: string;
};

type ExpenseFormValues = {
  reimburser: string;
  year: number;
  month: number;
  trip_date: Dayjs;
  project?: string;
  content: string;
  amount: number;
  is_paid: boolean;
  department: string;
  type: string;
  submitted_finance: boolean;
};

function toYmd(d: Dayjs) {
  return d.format('YYYY-MM-DD');
}

function formatCurrency(value: number) {
  return `¥${Number(value || 0).toFixed(2)}`;
}

function getErrorMessage(error: any) {
  const data = error?.response?.data;
  const direct = data?.error ?? error?.message;
  if (typeof direct === 'string' && direct.trim()) return direct;
  if (direct && typeof direct === 'object') return JSON.stringify(direct);
  return '操作失败';
}

function normalizeDateValue(value?: string) {
  if (!value) return undefined;
  const normalized = value.replace(/\./g, '-').replace(/\//g, '-');
  const parsed = dayjs(normalized);
  return parsed.isValid() ? parsed : undefined;
}

function getReceiptTypeFallback(receiptType: ReceiptType, availableTypes: string[]) {
  const candidates =
    receiptType === 'travel'
      ? ['差旅费', '差旅', '差旅报销']
      : ['费用报销', '日常报销', '其他费用'];
  return candidates.find((item) => availableTypes.includes(item));
}

export default function App() {
  const [meta, setMeta] = useState<Meta>({ departments: [], types: [] });
  const [loading, setLoading] = useState(false);
  const [items, setItems] = useState<Expense[]>([]);
  const [total, setTotal] = useState(0);
  const [totalAmount, setTotalAmount] = useState('0');
  const [pagination, setPagination] = useState<TablePaginationConfig>({
    current: 1,
    pageSize: 20,
    showSizeChanger: true
  });
  const [tableSort, setTableSort] = useState<{ sort?: string; order?: string }>({});
  const [exporting, setExporting] = useState(false);

  const [filtersForm] = Form.useForm<Filters>();

  const [editOpen, setEditOpen] = useState(false);
  const [editing, setEditing] = useState<Expense | null>(null);
  const [editForm] = Form.useForm<ExpenseFormValues>();
  const [msg, ctx] = message.useMessage();

  const [statsYears, setStatsYears] = useState<Array<{ year: number; trip_count: number; total_amount: string }>>(
    []
  );
  const [statsYearSelected, setStatsYearSelected] = useState<number>(dayjs().year());
  const [statsMonthly, setStatsMonthly] = useState<
    Array<{ month: number; trip_count: number; total_amount: string }>
  >([]);
  const [statsTypes, setStatsTypes] = useState<
    Array<{ type: string; trip_count: number; total_amount: string }>
  >([]);
  const [unpaidStats, setUnpaidStats] = useState<{ unpaid_count: number; unpaid_amount: string }>({
    unpaid_count: 0,
    unpaid_amount: '0'
  });
  const DEBUG_STATS = import.meta.env.DEV;

  useEffect(() => {
    (async () => {
      try {
        const r = await api.get<Meta>('/meta');
        setMeta(r.data);
      } catch (e: any) {
        msg.error(e?.response?.data?.error?.toString?.() || '加载字典失败（请检查 API 与 token）');
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function loadStatsYears() {
    const r = await api.get<{ items: Array<{ year: number; trip_count: number; total_amount: string }> }>(
      '/stats/years'
    );
    setStatsYears(r.data.items);
    if (r.data.items.length) {
      const years = r.data.items.map((x) => Number(x.year)).filter((x) => Number.isFinite(x));
      if (years.length && !years.includes(statsYearSelected)) {
        // 默认选择最新有数据的年份
        setStatsYearSelected(years[years.length - 1]);
      }
    }
  }

  async function loadStatsForYear(year: number) {
    const [m, t, u] = await Promise.all([
      api.get<{ year: number; items: Array<{ month: number; trip_count: number; total_amount: string }> }>(
        '/stats/monthly',
        { params: { year } }
      ),
      api.get<{ year: number; items: Array<{ type: string; trip_count: number; total_amount: string }> }>(
        '/stats/types',
        { params: { year } }
      ),
      api.get<{ unpaid_count: number; unpaid_amount: string }>('/stats/unpaid')
    ]);
    setStatsMonthly(m.data.items);
    setStatsTypes(t.data.items);
    setUnpaidStats(u.data);
  }

  async function loadUnpaidStats() {
    const r = await api.get<{ unpaid_count: number; unpaid_amount: string }>('/stats/unpaid');
    setUnpaidStats(r.data);
  }

  function handleReceiptExtracted(response: OcrExtractedData, context: { receiptType: ReceiptType }) {
    console.log('📥 收到OCR识别结果:', response);

    const formValues: Partial<ExpenseFormValues> = {};
    const recognizedDate = normalizeDateValue(response.trip_date);

    if (response.reimburser) {
      formValues.reimburser = response.reimburser;
    }

    if (typeof response.amount === 'number') {
      formValues.amount = response.amount;
    }

    if (response.content) {
      formValues.content = response.content;
    }

    if (response.project) {
      formValues.project = response.project;
    }

    if (recognizedDate) {
      formValues.trip_date = recognizedDate;
    }

    formValues.year = response.year ?? recognizedDate?.year() ?? dayjs().year();
    formValues.month = response.month ?? (recognizedDate ? recognizedDate.month() + 1 : dayjs().month() + 1);

    if (response.department && meta.departments.includes(response.department)) {
      formValues.department = response.department;
    }

    if (response.type && meta.types.includes(response.type)) {
      formValues.type = response.type;
    } else {
      const typeFallback = getReceiptTypeFallback(context.receiptType, meta.types);
      if (typeFallback) {
        formValues.type = typeFallback;
      }
    }

    if (response.is_paid !== undefined) {
      formValues.is_paid = response.is_paid;
    }

    if (response.submitted_finance !== undefined) {
      formValues.submitted_finance = response.submitted_finance;
    }

    editForm.setFieldsValue(formValues);
    const confidence = response.confidence || 0;
    const confidencePercent = Math.round(confidence * 100);
    msg.success(`凭证识别完成，已回填表单，置信度 ${confidencePercent}%`);

    if (confidence < 0.7) {
      msg.warning('识别置信度较低，请仔细核对填写的信息');
    }

    const filledFields = Object.keys(formValues).length;
    msg.info(`已自动填充 ${filledFields} 个字段，确认后点保存即可写入下面列表`);
  }

  const columns: ColumnsType<Expense> = useMemo(
    () => [
      {
        title: '出差日期',
        dataIndex: 'trip_date',
        width: 110,
        sorter: true,
        render: (v: string) => dayjs(v).format('YYYY-M-D')
      },
      { title: '报销人', dataIndex: 'reimburser', width: 110 },
      { title: '年月', width: 100, render: (_, r) => `${r.year}-${String(r.month).padStart(2, '0')}` },
      { title: '项目简称', dataIndex: 'project', width: 140, ellipsis: true },
      { title: '内容', dataIndex: 'content', ellipsis: true },
      {
        title: '金额',
        dataIndex: 'amount',
        width: 110,
        align: 'right',
        render: (v) => Number(v).toFixed(2)
      },
      {
        title: '已支付',
        dataIndex: 'is_paid',
        width: 90,
        render: (_v, r) => (
          <Switch
            checked={r.is_paid}
            onChange={async (checked) => {
              try {
                const resp = await api.patch<Expense>(`/expenses/${r.id}`, { is_paid: checked });
                setItems((prev) => prev.map((x) => (x.id === r.id ? resp.data : x)));
              } catch (e: any) {
                msg.error(e?.response?.data?.error?.toString?.() || '更新失败');
              }
            }}
          />
        )
      },
      {
        title: '提交财务',
        dataIndex: 'submitted_finance',
        width: 100,
        render: (_v, r) => (
          <Switch
            checked={r.submitted_finance}
            onChange={async (checked) => {
              try {
                const resp = await api.patch<Expense>(`/expenses/${r.id}`, {
                  submitted_finance: checked
                });
                setItems((prev) => prev.map((x) => (x.id === r.id ? resp.data : x)));
              } catch (e: any) {
                msg.error(e?.response?.data?.error?.toString?.() || '更新失败');
              }
            }}
          />
        )
      },
      { title: '部门', dataIndex: 'department', width: 120 },
      { title: '类型', dataIndex: 'type', width: 110 },
      {
        title: '操作',
        width: 190,
        fixed: 'right',
        render: (_, r) => (
          <Space>
            <Button size="small" onClick={() => openEdit(r)}>
              编辑
            </Button>
            <Button
              size="small"
              onClick={() => {
                openEdit({
                  ...r,
                  id: 0
                });
              }}
            >
              复制
            </Button>
            <Button
              size="small"
              danger
              onClick={async () => {
                Modal.confirm({
                  title: '确认删除？',
                  content: `将删除：${r.reimburser} / ${r.trip_date} / ${Number(r.amount).toFixed(2)}`,
                  okText: '删除',
                  cancelText: '取消',
                  okButtonProps: { danger: true },
                  onOk: async () => {
                    try {
                      await api.delete(`/expenses/${r.id}`);
                      await refresh();
                      msg.success('已删除');
                    } catch (e: any) {
                      msg.error(e?.response?.data?.error?.toString?.() || '删除失败');
                    }
                  }
                });
              }}
            >
              删除
            </Button>
          </Space>
        )
      }
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [msg]
  );

  function getDefaultDepartment() {
    return meta.departments.includes('销售三部') ? '销售三部' : meta.departments[0];
  }

  function openEdit(r?: Expense) {
    if (!r || r.id === 0) {
      setEditing(null);
      editForm.setFieldsValue({
        reimburser: r?.reimburser ?? '',
        year: r?.year ?? dayjs().year(),
        month: r?.month ?? dayjs().month() + 1,
        trip_date: r?.trip_date ? dayjs(r.trip_date) : dayjs(),
        project: r?.project ?? '',
        content: r?.content ?? '',
        amount: r?.amount ? Number(r.amount) : 0,
        is_paid: r?.is_paid ?? false,
        department: r?.department ?? getDefaultDepartment(),
        type: r?.type ?? meta.types[0],
        submitted_finance: r?.submitted_finance ?? false
      });
    } else {
      setEditing(r);
      editForm.setFieldsValue({
        reimburser: r.reimburser,
        year: r.year,
        month: r.month,
        trip_date: dayjs(r.trip_date),
        project: r.project,
        content: r.content,
        amount: Number(r.amount),
        is_paid: r.is_paid,
        department: r.department,
        type: r.type,
        submitted_finance: r.submitted_finance
      });
    }
    setEditOpen(true);
  }

  function buildListParams(next?: Partial<{ page: number; pageSize: number; sort?: string; order?: string }>) {
    const f = (filtersForm.getFieldsValue() ?? {}) as Filters;
    const current = Number(next?.page ?? pagination.current ?? 1);
    const pageSize = Number(next?.pageSize ?? pagination.pageSize ?? 20);
    const sort = next?.sort ?? tableSort.sort;
    const order = next?.order ?? tableSort.order;

    const params: ListQueryParams = {
      page: current,
      pageSize
    };

    if (f.year) params.year = f.year;
    if (f.month) params.month = f.month;
    if (f.reimburser) params.reimburser = f.reimburser;
    if (f.project) params.project = f.project;
    if (f.department) params.department = f.department;
    if (f.type) params.type = f.type;
    if (typeof f.is_paid === 'boolean') params.is_paid = f.is_paid;
    if (typeof f.submitted_finance === 'boolean') params.submitted_finance = f.submitted_finance;
    if (f.trip_date_range?.[0]) params.trip_date_from = toYmd(f.trip_date_range[0]);
    if (f.trip_date_range?.[1]) params.trip_date_to = toYmd(f.trip_date_range[1]);
    if (sort) params.sort = sort;
    if (order) params.order = order;

    return { params, current, pageSize, sort, order };
  }

  async function refresh(next?: Partial<{ page: number; pageSize: number; sort?: string; order?: string }>) {
    const { params, current, pageSize, sort, order } = buildListParams(next);

    setLoading(true);
    try {
      const r = await api.get<ListResponse>('/expenses', { params });
      setItems(r.data.items);
      setTotal(r.data.total);
      setTotalAmount(r.data.totalAmount);
      setPagination((p) => ({ ...p, current, pageSize }));
      setTableSort({ sort, order });
      // 重新加载未支付统计数据
      await loadUnpaidStats();
    } catch (e: any) {
      msg.error(e?.response?.data?.error?.toString?.() || '加载失败（请检查 API 与 token）');
    } finally {
      setLoading(false);
    }
  }

  async function handleExport() {
    setExporting(true);
    try {
      const exportPageSize = 200;
      const { params } = buildListParams({ page: 1, pageSize: exportPageSize });
      const first = await api.get<ListResponse>('/expenses', { params });

      let records = [...first.data.items];
      const totalRecords = Number(first.data.total || 0);

      if (records.length < totalRecords) {
        const totalPages = Math.ceil(totalRecords / exportPageSize);

        for (let page = 2; page <= totalPages; page += 1) {
          const resp = await api.get<ListResponse>('/expenses', {
            params: { ...params, page }
          });
          records = records.concat(resp.data.items);
        }
      }

      if (!records.length) {
        msg.warning('当前列表没有可导出的数据');
        return;
      }

      const rows = records.map((item) => ({
        出差日期: dayjs(item.trip_date).format('YYYY-M-D'),
        报销人: item.reimburser,
        年月: `${item.year}-${String(item.month).padStart(2, '0')}`,
        项目简称: item.project || '',
        内容: item.content,
        金额: Number(item.amount).toFixed(2),
        已支付: item.is_paid ? '是' : '否',
        提交财务: item.submitted_finance ? '是' : '否',
        部门: item.department,
        类型: item.type,
        创建时间: dayjs(item.created_at).format('YYYY-MM-DD HH:mm:ss'),
        更新时间: dayjs(item.updated_at).format('YYYY-MM-DD HH:mm:ss')
      }));

      const worksheet = XLSX.utils.json_to_sheet(rows);
      worksheet['!cols'] = [
        { wch: 14 },
        { wch: 12 },
        { wch: 10 },
        { wch: 18 },
        { wch: 28 },
        { wch: 12 },
        { wch: 10 },
        { wch: 10 },
        { wch: 14 },
        { wch: 12 },
        { wch: 20 },
        { wch: 20 }
      ];

      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, '报销记录');
      const filename = `报销记录_${dayjs().format('YYYYMMDD_HHmmss')}.xlsx`;
      XLSX.writeFile(workbook, filename);
      msg.success(`已导出 ${records.length} 条数据`);
    } catch (e: any) {
      msg.error(getErrorMessage(e));
    } finally {
      setExporting(false);
    }
  }

  useEffect(() => {
    // 默认只看未支付
    filtersForm.setFieldsValue({ is_paid: false });
    refresh({ page: 1 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    (async () => {
      try {
        await loadStatsYears();
        await loadUnpaidStats();
      } catch (e: any) {
        msg.error(e?.response?.data?.error?.toString?.() || '加载统计失败（years）');
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    (async () => {
      try {
        await loadStatsForYear(statsYearSelected);
      } catch (e: any) {
        msg.error(e?.response?.data?.error?.toString?.() || '加载统计失败（monthly/types）');
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statsYearSelected]);

  return (
    <div className="page">
      {ctx}
      <Space direction="vertical" size={14} style={{ width: '100%' }}>
        <Card>
          <Row gutter={[12, 12]} align="middle" justify="space-between">
            <Col>
              <Typography.Title level={3} style={{ margin: 0 }}>
                报销记录
              </Typography.Title>
            </Col>
            <Col>
              <Space>
                <Button onClick={() => refresh()}>刷新</Button>
                <Button type="primary" onClick={() => openEdit()}>
                  新增
                </Button>
              </Space>
            </Col>
          </Row>
        </Card>

        <Row gutter={[16, 16]}>
          <Col xs={24} sm={12}>
            <Card style={{ background: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)', border: 'none' }}>
              <Statistic
                title={<span style={{ color: 'rgba(255,255,255,0.85)' }}>剩余未报销金额</span>}
                value={Number(unpaidStats.unpaid_amount)}
                precision={2}
                prefix={<WalletOutlined style={{ color: 'rgba(255,255,255,0.85)' }} />}
                valueStyle={{ color: '#fff', fontSize: '28px', fontWeight: 'bold' }}
                suffix="元"
              />
            </Card>
          </Col>
          <Col xs={24} sm={12}>
            <Card style={{ background: 'linear-gradient(135deg, #f093fb 0%, #f5576c 100%)', border: 'none' }}>
              <Statistic
                title={<span style={{ color: 'rgba(255,255,255,0.85)' }}>剩余未报销笔数</span>}
                value={unpaidStats.unpaid_count}
                prefix={<FileTextOutlined style={{ color: 'rgba(255,255,255,0.85)' }} />}
                valueStyle={{ color: '#fff', fontSize: '28px', fontWeight: 'bold' }}
                suffix="笔"
              />
            </Card>
          </Col>
        </Row>

        <Card styles={{ body: { padding: '20px 20px 10px' } }}>
          <Form<Filters>
            form={filtersForm}
            layout="vertical"
            initialValues={{ is_paid: false }}
            onFinish={() => refresh({ page: 1 })}
          >
            <Row gutter={[10, 4]}>
              <Col xs={24} sm={12} md={8} lg={3}>
                <Form.Item label="年份" name="year" style={{ marginBottom: 10 }}>
                  <InputNumber style={{ width: '100%' }} placeholder="如 2026" />
                </Form.Item>
              </Col>
              <Col xs={24} sm={12} md={8} lg={3}>
                <Form.Item label="月份" name="month" style={{ marginBottom: 10 }}>
                  <InputNumber style={{ width: '100%' }} min={1} max={12} placeholder="1-12" />
                </Form.Item>
              </Col>
              <Col xs={24} sm={12} md={8} lg={5}>
                <Form.Item label="出差日期范围" name="trip_date_range" style={{ marginBottom: 10 }}>
                  <DatePicker.RangePicker style={{ width: '100%' }} />
                </Form.Item>
              </Col>
              <Col xs={24} sm={12} md={8} lg={4}>
                <Form.Item label="报销人" name="reimburser" style={{ marginBottom: 10 }}>
                  <Input allowClear placeholder="模糊搜索" />
                </Form.Item>
              </Col>
              <Col xs={24} sm={12} md={8} lg={5}>
                <Form.Item label="项目简称" name="project" style={{ marginBottom: 10 }}>
                  <Input allowClear placeholder="模糊搜索" />
                </Form.Item>
              </Col>

              <Col xs={24} sm={12} md={8} lg={3}>
                <Form.Item label="部门" name="department" style={{ marginBottom: 10 }}>
                  <Select
                    allowClear
                    options={meta.departments.map((d) => ({ value: d, label: d }))}
                    placeholder="全部"
                  />
                </Form.Item>
              </Col>
              <Col xs={24} sm={12} md={8} lg={3}>
                <Form.Item label="类型" name="type" style={{ marginBottom: 10 }}>
                  <Select
                    allowClear
                    options={meta.types.map((t) => ({ value: t, label: t }))}
                    placeholder="全部"
                  />
                </Form.Item>
              </Col>
              <Col xs={24} sm={12} md={8} lg={3}>
                <Form.Item label="是否支付" name="is_paid" valuePropName="checked" style={{ marginBottom: 10 }}>
                  <Switch checkedChildren="是" unCheckedChildren="否" />
                </Form.Item>
              </Col>
              <Col xs={24} sm={12} md={8} lg={3}>
                <Form.Item label="是否提交财务" name="submitted_finance" style={{ marginBottom: 10 }}>
                  <Select
                    allowClear
                    placeholder="全部"
                    options={[
                      { value: true, label: '是' },
                      { value: false, label: '否' }
                    ]}
                  />
                </Form.Item>
              </Col>

              <Col xs={24} sm={12} md={8} lg={5}>
                <Form.Item label=" " colon={false} style={{ marginBottom: 10 }}>
                  <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                    <Space size={10}>
                      <Button type="primary" htmlType="submit">
                        查询
                      </Button>
                      <Button
                        onClick={() => {
                          filtersForm.resetFields();
                          refresh({ page: 1 });
                        }}
                      >
                        重置
                      </Button>
                    </Space>
                  </div>
                </Form.Item>
              </Col>
            </Row>
          </Form>
        </Card>

        <Card styles={{ body: { padding: 0 } }}>
          <Table<Expense>
            rowKey="id"
            loading={loading}
            columns={columns}
            dataSource={items}
            scroll={{ x: 1200 }}
            pagination={false}
            onChange={(p, _filters, sorter) => {
              const s = Array.isArray(sorter) ? sorter[0] : sorter;
              const sort = s?.field ? String(s.field) : undefined;
              const order = s?.order === 'ascend' ? 'asc' : s?.order === 'descend' ? 'desc' : undefined;
              refresh({
                page: Number(p.current ?? 1),
                pageSize: Number(p.pageSize ?? 20),
                sort,
                order
              });
            }}
          />
          <div className="table-toolbar">
            <Button icon={<DownloadOutlined />} loading={exporting} onClick={handleExport}>
              导出
            </Button>
            <Pagination
              current={Number(pagination.current ?? 1)}
              pageSize={Number(pagination.pageSize ?? 20)}
              total={total}
              showSizeChanger
              onChange={(page, pageSize) => {
                refresh({ page, pageSize });
              }}
            />
          </div>
        </Card>

        <Card title="出差统计">
          <Typography.Text type="secondary">当前选中年份：{statsYearSelected}</Typography.Text>
          <Row gutter={[16, 16]}>
            <Col xs={24} lg={8}>
              <Typography.Text type="secondary">各年度报销金额（点击柱子选择年份）</Typography.Text>
              <div style={{ height: 320 }}>
                <Column
                  data={statsYears.map((x) => ({
                    year: String(x.year),
                    amount: parseFloat(x.total_amount) || 0,
                    amountLabel: formatCurrency(parseFloat(x.total_amount) || 0)
                  }))}
                  xField="year"
                  yField="amount"
                  colorField="year"
                  label={{
                    text: 'amountLabel',
                    position: 'top',
                    dy: -20,
                    style: {
                      fill: '#666',
                      fontSize: 12,
                      fontWeight: 'bold'
                    }
                  }}
                  interactions={[{ type: 'element-active' }, { type: 'element-selected' }]}
                  legend={false}
                  columnStyle={(d: any) => ({
                    fillOpacity: String(d.year) === String(statsYearSelected) ? 1 : 0.35
                  })}
                  tooltip={{
                    formatter: (d: any) => ({
                      name: `${d.year}年`,
                      value: formatCurrency(d.amount)
                    })
                  }}
                  onReady={(plot) => {
                    if (DEBUG_STATS) {
                      // eslint-disable-next-line no-console
                      console.log('[stats] years plot ready', plot);
                    }
                    try {
                      // Prefer chart-level events (more reliable across versions)
                      plot?.chart?.off?.('element:click');
                      plot?.chart?.off?.('interval:click');
                      plot?.chart?.off?.('plot:click');
                    } catch {
                      // ignore
                    }
                    const handler = (evt: any) => {
                      if (DEBUG_STATS) {
                        // eslint-disable-next-line no-console
                        console.log('[stats] click event', evt);
                      }
                      const datum = evt?.data?.data ?? evt?.data?.datum ?? evt?.data;
                      const year = datum?.year;
                      if (DEBUG_STATS) {
                        // eslint-disable-next-line no-console
                        console.log('[stats] extracted year', year, 'datum=', datum);
                      }
                      if (year !== undefined && year !== null && String(year).trim().length > 0) {
                        setStatsYearSelected(Number(year));
                      }
                    };
                    plot?.chart?.on?.('interval:click', handler);
                    plot?.chart?.on?.('element:click', handler);
                    plot?.chart?.on?.('plot:click', (evt: any) => {
                      if (DEBUG_STATS) {
                        // eslint-disable-next-line no-console
                        console.log('[stats] plot:click', evt);
                      }
                    });
                  }}
                />
              </div>
            </Col>

            <Col xs={24} lg={10}>
              <Typography.Text type="secondary">
                {statsYearSelected} 年各月份报销金额
              </Typography.Text>
              <div style={{ height: 320 }}>
                <Line
                  data={statsMonthly.map((x) => ({
                    month: `${x.month}月`,
                    amount: Number(x.total_amount) || 0,
                    amountLabel: formatCurrency(Number(x.total_amount) || 0)
                  }))}
                  xField="month"
                  yField="amount"
                  label={{
                    text: 'amountLabel',
                    position: 'top',
                    style: {
                      fill: '#666',
                      fontSize: 11
                    }
                  }}
                  point={{ size: 3, shape: 'circle' }}
                  smooth
                  tooltip={{
                    showMarkers: false,
                    formatter: (d: any) => {
                      const amount = d.amount || d.data?.amount || d.y || d.value || d.total_amount || 0;
                      const month = d.month || d.data?.month || d.x || d.category || d.name;
                      return {
                        name: `${month}报销金额`,
                        value: formatCurrency(amount)
                      };
                    }
                  }}
                />
              </div>
            </Col>

            <Col xs={24} lg={6}>
              <Typography.Text type="secondary">{statsYearSelected} 年报销类型占比</Typography.Text>
              <div style={{ height: 320 }}>
                <Pie
                  data={statsTypes.map((x) => ({
                    type: x.type,
                    value: Number(x.total_amount) || 0,
                    count: Number(x.trip_count) || 0,
                    amountLabel: formatCurrency(Number(x.total_amount) || 0)
                  }))}
                  angleField="value"
                  colorField="type"
                  radius={0.8}
                  innerRadius={0.6}
                  label={{
                    text: 'amountLabel',
                    position: 'outside',
                    style: {
                      fontSize: 11,
                      fontWeight: 'bold'
                    }
                  }}
                  legend={{ position: 'bottom' }}
                  tooltip={{
                    fields: ['type', 'value', 'count'],
                    formatter: (d: any) => ({
                      name: d.type,
                      value: `金额 ${formatCurrency(d.value)} / 次数 ${d.count}次`
                    })
                  }}
                />
              </div>
            </Col>
          </Row>
        </Card>
      </Space>

      <Modal
        title={editing ? `编辑 #${editing.id}` : '新增'}
        open={editOpen}
        onCancel={() => setEditOpen(false)}
        okText="保存"
        cancelText="取消"
        destroyOnHidden
        width={800}
        onOk={async () => {
          const v = await editForm.validateFields();
          const payload = {
            reimburser: v.reimburser,
            year: v.year,
            month: v.month,
            trip_date: toYmd(v.trip_date),
            project: v.project ?? '',
            content: v.content,
            amount: v.amount,
            is_paid: v.is_paid,
            department: v.department,
            type: v.type,
            submitted_finance: v.submitted_finance
          };

          try {
            if (editing) {
              await api.put(`/expenses/${editing.id}`, payload);
              msg.success('已保存');
            } else {
              await api.post('/expenses', payload);
              msg.success('已新增');
            }
            setEditOpen(false);
            await refresh();
          } catch (e: any) {
            msg.error(e?.response?.data?.error?.toString?.() || '保存失败');
          }
        }}
      >
        <Space direction="vertical" style={{ width: '100%' }}>
          {!editing && <ExpenseReceiptUpload key={editOpen ? 'upload-' + Date.now() : 'upload'} onExtracted={handleReceiptExtracted} />}
          
          <Form<ExpenseFormValues>
            form={editForm}
            layout="vertical"
            initialValues={{
              year: dayjs().year(),
              month: dayjs().month() + 1,
              trip_date: dayjs(),
              is_paid: false,
              submitted_finance: false
            }}
          >
          <Row gutter={12}>
            <Col span={12}>
              <Form.Item label="报销人" name="reimburser" rules={[{ required: true, message: '必填' }]}>
                <Input />
              </Form.Item>
            </Col>
            <Col span={6}>
              <Form.Item label="报销年份" name="year" rules={[{ required: true, message: '必填' }]}>
                <InputNumber style={{ width: '100%' }} min={2000} max={2100} />
              </Form.Item>
            </Col>
            <Col span={6}>
              <Form.Item label="报销月份" name="month" rules={[{ required: true, message: '必填' }]}>
                <InputNumber style={{ width: '100%' }} min={1} max={12} />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item label="出差日期" name="trip_date" rules={[{ required: true, message: '必填' }]}>
                <DatePicker style={{ width: '100%' }} />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item label="项目简称" name="project">
                <Input placeholder="自由填写" />
              </Form.Item>
            </Col>
            <Col span={24}>
              <Form.Item label="内容" name="content" rules={[{ required: true, message: '必填' }]}>
                <Input.TextArea rows={3} />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item label="金额" name="amount" rules={[{ required: true, message: '必填' }]}>
                <InputNumber style={{ width: '100%' }} min={0} precision={2} />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item label="报销部门" name="department" rules={[{ required: true, message: '必填' }]}>
                <Select options={meta.departments.map((d) => ({ value: d, label: d }))} />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item label="类型" name="type" rules={[{ required: true, message: '必填' }]}>
                <Select options={meta.types.map((t) => ({ value: t, label: t }))} />
              </Form.Item>
            </Col>
            <Col span={6}>
              <Form.Item label="是否支付" name="is_paid" valuePropName="checked">
                <Switch />
              </Form.Item>
            </Col>
            <Col span={6}>
              <Form.Item label="是否提交财务" name="submitted_finance" valuePropName="checked">
                <Switch />
              </Form.Item>
            </Col>
          </Row>
        </Form>
      </Space>
      </Modal>
    </div>
  );
}
