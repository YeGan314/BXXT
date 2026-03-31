import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { pool } from './db';
import { requireAppToken } from './auth';
import { ExpenseCreateSchema, ExpenseUpdateSchema, ListQuerySchema } from './validation';
import { upload, processReceiptImage } from './ocr';

const app = express();

const corsOrigin = process.env.CORS_ORIGIN?.trim();
app.use(
  cors({
    origin: corsOrigin && corsOrigin.length > 0 ? corsOrigin : true,
    credentials: false
  })
);
app.use(helmet());
app.use(express.json({ limit: '1mb' }));

// OCR识别路由 - 需要app token
app.post('/api/ocr/extract', requireAppToken, upload.single('image'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ success: false, message: '请上传图片文件' });
    }

    const receiptType = req.body.type as 'expense' | 'travel';
    if (!receiptType || !['expense', 'travel'].includes(receiptType)) {
      return res.status(400).json({ success: false, message: '请指定正确的凭证类型' });
    }

    console.log(`开始处理${receiptType === 'expense' ? '费用' : '差旅'}报销凭证...`);
    
    const result = await processReceiptImage(req.file.buffer, receiptType);
    
    if (result.success) {
      res.json(result);
    } else {
      res.status(500).json(result);
    }
    
  } catch (error: any) {
    console.error('OCR处理失败:', error);
    res.status(500).json({ 
      success: false, 
      message: error.message || 'OCR处理失败' 
    });
  }
});
app.use(
  rateLimit({
    windowMs: 60_000,
    max: 300
  })
);

app.get('/api/health', async (_req, res) => {
  const r = await pool.query('select 1 as ok');
  res.json({ ok: true, db: r.rows[0]?.ok === 1 });
});

// Everything below requires the app token (no login, but not open write access).
app.use('/api', requireAppToken);

app.get('/api/meta', async (_req, res) => {
  const [deps, types] = await Promise.all([
    pool.query('select name from departments order by name asc'),
    pool.query('select name from expense_types order by name asc')
  ]);
  res.json({
    departments: deps.rows.map((r) => r.name),
    types: types.rows.map((r) => r.name)
  });
});

// Stats
app.get('/api/stats/years', async (_req, res) => {
  const r = await pool.query(
    `select
       year,
       count(*)::int as trip_count,
       coalesce(sum(amount), 0)::numeric as total_amount
     from expenses
     group by year
     order by year asc`
  );
  res.json({ items: r.rows });
});

app.get('/api/stats/monthly', async (req, res) => {
  const y = z.coerce.number().int().min(2000).max(2100).safeParse(req.query.year);
  if (!y.success) return res.status(400).json({ error: 'Invalid year' });

  const r = await pool.query(
    `select
       month,
       count(*)::int as trip_count,
       coalesce(sum(amount), 0)::numeric as total_amount
     from expenses
     where year = $1
     group by month
     order by month asc`,
    [y.data]
  );

  // fill 1..12
  const map = new Map<number, { month: number; trip_count: number; total_amount: string }>();
  for (const row of r.rows) {
    map.set(Number(row.month), {
      month: Number(row.month),
      trip_count: Number(row.trip_count),
      total_amount: String(row.total_amount)
    });
  }
  const items = Array.from({ length: 12 }, (_, i) => i + 1).map((m) => map.get(m) ?? { month: m, trip_count: 0, total_amount: '0' });
  res.json({ year: y.data, items });
});

app.get('/api/stats/unpaid', async (_req, res) => {
  const r = await pool.query(
    `select
       count(*)::int as unpaid_count,
       coalesce(sum(amount), 0)::numeric as unpaid_amount
     from expenses
     where is_paid = false`
  );
  res.json({
    unpaid_count: r.rows[0].unpaid_count,
    unpaid_amount: String(r.rows[0].unpaid_amount)
  });
});

app.get('/api/stats/types', async (req, res) => {
  const y = z.coerce.number().int().min(2000).max(2100).safeParse(req.query.year);
  if (!y.success) return res.status(400).json({ error: 'Invalid year' });

  const r = await pool.query(
    `select
       type,
       count(*)::int as trip_count,
       coalesce(sum(amount), 0)::numeric as total_amount
     from expenses
     where year = $1
     group by type
     order by total_amount desc`,
    [y.data]
  );
  res.json({ year: y.data, items: r.rows });
});

app.get('/api/expenses', async (req, res) => {
  const q = ListQuerySchema.safeParse(req.query);
  if (!q.success) return res.status(400).json({ error: q.error.flatten() });

  const {
    year,
    month,
    reimburser,
    project,
    department,
    type,
    is_paid,
    submitted_finance,
    trip_date_from,
    trip_date_to,
    page,
    pageSize,
    sort,
    order
  } = q.data;

  const where: string[] = [];
  const params: unknown[] = [];
  const push = (sql: string, value: unknown) => {
    params.push(value);
    where.push(sql.replace('?', `$${params.length}`));
  };

  if (year !== undefined) push('year = ?', year);
  if (month !== undefined) push('month = ?', month);
  if (department) push('department = ?', department);
  if (type) push('type = ?', type);
  if (is_paid !== undefined) push('is_paid = ?', is_paid);
  if (submitted_finance !== undefined) push('submitted_finance = ?', submitted_finance);
  if (reimburser) push('reimburser ilike ?', `%${reimburser}%`);
  if (project) push('project ilike ?', `%${project}%`);
  if (trip_date_from) push('trip_date >= ?::date', trip_date_from);
  if (trip_date_to) push('trip_date <= ?::date', trip_date_to);

  const whereSql = where.length ? `where ${where.join(' and ')}` : '';
  const offset = (page - 1) * pageSize;

  const sortCol = (() => {
    switch (sort) {
      case 'year':
      case 'month':
      case 'amount':
      case 'created_at':
      case 'updated_at':
        return sort;
      case 'trip_date':
      default:
        return 'trip_date';
    }
  })();

  const [countR, listR, sumR] = await Promise.all([
    pool.query(`select count(*)::int as total from expenses ${whereSql}`, params),
    pool.query(
      `select *
       from expenses
       ${whereSql}
       order by ${sortCol} ${order}, id ${order}
       limit $${params.length + 1}
       offset $${params.length + 2}`,
      [...params, pageSize, offset]
    ),
    pool.query(`select coalesce(sum(amount), 0)::numeric as total_amount from expenses ${whereSql}`, params)
  ]);

  res.json({
    total: countR.rows[0].total,
    page,
    pageSize,
    totalAmount: sumR.rows[0].total_amount,
    items: listR.rows
  });
});

app.post('/api/expenses', async (req, res) => {
  const parsed = ExpenseCreateSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const v = parsed.data;

  const r = await pool.query(
    `insert into expenses
     (reimburser, year, month, trip_date, project, content, amount, is_paid, department, type, submitted_finance)
     values ($1,$2,$3,$4::date,$5,$6,$7,$8,$9,$10,$11)
     returning *`,
    [
      v.reimburser,
      v.year,
      v.month,
      v.trip_date,
      v.project ?? '',
      v.content,
      v.amount,
      v.is_paid ?? false,
      v.department,
      v.type,
      v.submitted_finance ?? false
    ]
  );
  res.status(201).json(r.rows[0]);
});

app.put('/api/expenses/:id', async (req, res) => {
  const id = z.coerce.number().int().positive().safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ error: 'Invalid id' });

  const parsed = ExpenseCreateSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const v = parsed.data;

  const r = await pool.query(
    `update expenses set
       reimburser=$1,
       year=$2,
       month=$3,
       trip_date=$4::date,
       project=$5,
       content=$6,
       amount=$7,
       is_paid=$8,
       department=$9,
       type=$10,
       submitted_finance=$11
     where id=$12
     returning *`,
    [
      v.reimburser,
      v.year,
      v.month,
      v.trip_date,
      v.project ?? '',
      v.content,
      v.amount,
      v.is_paid ?? false,
      v.department,
      v.type,
      v.submitted_finance ?? false,
      id.data
    ]
  );
  if (r.rowCount === 0) return res.status(404).json({ error: 'Not found' });
  res.json(r.rows[0]);
});

app.patch('/api/expenses/:id', async (req, res) => {
  const id = z.coerce.number().int().positive().safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ error: 'Invalid id' });

  const parsed = ExpenseUpdateSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const v = parsed.data;

  const sets: string[] = [];
  const params: unknown[] = [];
  const set = (col: string, value: unknown, cast?: string) => {
    params.push(value);
    sets.push(`${col} = $${params.length}${cast ?? ''}`);
  };

  if (v.reimburser !== undefined) set('reimburser', v.reimburser);
  if (v.year !== undefined) set('year', v.year);
  if (v.month !== undefined) set('month', v.month);
  if (v.trip_date !== undefined) set('trip_date', v.trip_date, '::date');
  if (v.project !== undefined) set('project', v.project);
  if (v.content !== undefined) set('content', v.content);
  if (v.amount !== undefined) set('amount', v.amount);
  if (v.is_paid !== undefined) set('is_paid', v.is_paid);
  if (v.department !== undefined) set('department', v.department);
  if (v.type !== undefined) set('type', v.type);
  if (v.submitted_finance !== undefined) set('submitted_finance', v.submitted_finance);

  params.push(id.data);
  const r = await pool.query(
    `update expenses set ${sets.join(', ')}
     where id = $${params.length}
     returning *`,
    params
  );
  if (r.rowCount === 0) return res.status(404).json({ error: 'Not found' });
  res.json(r.rows[0]);
});

app.delete('/api/expenses/:id', async (req, res) => {
  const id = z.coerce.number().int().positive().safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ error: 'Invalid id' });
  const r = await pool.query('delete from expenses where id = $1', [id.data]);
  if (r.rowCount === 0) return res.status(404).json({ error: 'Not found' });
  res.status(204).end();
});

app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  // eslint-disable-next-line no-console
  console.error(err);
  res.status(500).json({ error: 'Internal Server Error' });
});

const port = Number(process.env.PORT ?? 8080);
app.listen(port, () => {
  // eslint-disable-next-line no-console
  console.log(`[api] listening on :${port}`);
});

