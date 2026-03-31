import { z } from 'zod';

const QueryBool = z.preprocess((v) => {
  if (v === undefined || v === null || v === '') return undefined;
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v === 1 ? true : v === 0 ? false : v;
  if (typeof v !== 'string') return v;
  const s = v.trim().toLowerCase();
  if (['true', '1', 'yes', 'y', '是'].includes(s)) return true;
  if (['false', '0', 'no', 'n', '否'].includes(s)) return false;
  return v;
}, z.boolean());

export const ExpenseCreateSchema = z.object({
  reimburser: z.string().trim().min(1).max(200),
  year: z.number().int().min(2000).max(2100),
  month: z.number().int().min(1).max(12),
  trip_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  project: z.string().trim().max(200).default(''),
  content: z.string().trim().min(1).max(2000),
  amount: z.number().positive(),
  is_paid: z.boolean().optional(),
  department: z.string().trim().min(1).max(200),
  type: z.string().trim().min(1).max(200),
  submitted_finance: z.boolean().optional()
});

export const ExpenseUpdateSchema = ExpenseCreateSchema.partial().refine(
  (v) => Object.keys(v).length > 0,
  { message: 'No fields to update' }
);

export const ListQuerySchema = z.object({
  year: z.coerce.number().int().min(2000).max(2100).optional(),
  month: z.coerce.number().int().min(1).max(12).optional(),
  reimburser: z.string().trim().min(1).max(200).optional(),
  project: z.string().trim().min(1).max(200).optional(),
  department: z.string().trim().min(1).max(200).optional(),
  type: z.string().trim().min(1).max(200).optional(),
  is_paid: QueryBool.optional(),
  submitted_finance: QueryBool.optional(),
  trip_date_from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  trip_date_to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(20),
  sort: z
    .enum(['trip_date', 'year', 'month', 'amount', 'created_at', 'updated_at'])
    .default('trip_date'),
  order: z.enum(['asc', 'desc']).default('desc')
});

