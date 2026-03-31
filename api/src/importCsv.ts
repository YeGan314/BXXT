import 'dotenv/config';
import fs from 'node:fs';
import { parse } from 'csv-parse/sync';
import { pool } from './db';

type Row = Record<string, string>;

const STRICT_DICT = process.env.IMPORT_STRICT_DICT === '1';

function usageAndExit() {
  // eslint-disable-next-line no-console
  console.log(
    [
      '用法：',
      '  npm run import:csv -- /path/to/expenses.csv',
      '',
      '可选环境变量：',
      '  IMPORT_STRICT_DICT=1  开启字典严格模式（部门/类型必须预先存在，否则该行跳过）',
      '',
      'CSV 需要包含这些字段（英文或中文表头都可以）：',
      '  报销人, 报销年份, 报销月份, 出差日期, 项目简称, 内容, 金额, 是否支付, 报销部门, 类型, 是否提交财务',
      '',
      '提示：日期建议为 YYYY-MM-DD；金额为数字；是否字段支持：是/否、true/false、1/0'
    ].join('\n')
  );
  process.exit(1);
}

const file = process.argv[2];
if (!file) usageAndExit();
if (!fs.existsSync(file)) {
  // eslint-disable-next-line no-console
  console.error(`文件不存在：${file}`);
  process.exit(1);
}

function pick(row: Row, keys: string[]): string | undefined {
  for (const k of keys) {
    const v = row[k];
    if (v !== undefined && String(v).trim().length > 0) return String(v).trim();
  }
  return undefined;
}

function parseYearMonth(v?: string): { year: number; month: number } | undefined {
  if (!v) return undefined;
  const s = v.trim();
  // 2026-03 / 2026/3 / 2026.03 / 202603
  let m = s.match(/^(\d{4})[./-](\d{1,2})$/);
  if (m) return { year: Number(m[1]), month: Number(m[2]) };
  m = s.match(/^(\d{4})(\d{2})$/);
  if (m) return { year: Number(m[1]), month: Number(m[2]) };
  return undefined;
}

function parseBool(v?: string): boolean | undefined {
  if (v === undefined) return undefined;
  const s = v.trim().toLowerCase();
  if (['是', 'y', 'yes', 'true', '1'].includes(s)) return true;
  if (['否', 'n', 'no', 'false', '0'].includes(s)) return false;
  return undefined;
}

function parseNumber(v?: string): number | undefined {
  if (v === undefined) return undefined;
  const s = v.replace(/,/g, '').trim();
  if (!s) return undefined;
  const n = Number(s);
  return Number.isFinite(n) ? n : undefined;
}

function normalizeDate(v?: string): string | undefined {
  if (!v) return undefined;
  const s = v.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  // Accept yyyy/m/d or yyyy.m.d
  const m = s.match(/^(\d{4})[./-](\d{1,2})[./-](\d{1,2})$/);
  if (!m) return undefined;
  const yyyy = m[1];
  const mm = String(Number(m[2])).padStart(2, '0');
  const dd = String(Number(m[3])).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

const content = fs.readFileSync(file, 'utf8');
const rows = parse(content, {
  columns: true,
  skip_empty_lines: true,
  bom: true,
  relax_column_count: true,
  trim: true
}) as Row[];

if (!rows.length) {
  // eslint-disable-next-line no-console
  console.log('CSV 没有数据行。');
  process.exit(0);
}

const header = Object.keys(rows[0] ?? {});
// eslint-disable-next-line no-console
console.log(`读取到 ${rows.length} 行，表头：${header.join(' | ')}`);

const nowYear = new Date().getFullYear();

function required(label: string, v?: string) {
  if (v === undefined) throw new Error(`缺少字段：${label}`);
  return v;
}

let inserted = 0;
let skipped = 0;

async function run() {
  const client = await pool.connect();
  try {
    await client.query('begin');

    const depsR = await client.query('select name from departments');
    const typesR = await client.query('select name from expense_types');
    const knownDeps = new Set<string>(depsR.rows.map((r) => String(r.name)));
    const knownTypes = new Set<string>(typesR.rows.map((r) => String(r.name)));

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      try {
        // isolate each row so one failure doesn't abort the whole transaction
        await client.query('savepoint row_sp');

        const reimburser = required('报销人', pick(r, ['reimburser', '报销人']));
        const yearRaw = pick(r, ['year', '报销年份', '年份']);
        const monthRaw = pick(r, ['month', '报销月份', '月份']);
        const yearMonthRaw = pick(r, ['year_month', '年月', '报销年月']);
        const tripDate = required('出差日期', normalizeDate(pick(r, ['trip_date', '出差日期', '日期', '出差时间'])));
        const project = pick(r, ['project', '项目简称', '项目']) ?? '';
        const content = required('内容', pick(r, ['content', '内容', '报销内容', '摘要']));
        const amount = parseNumber(required('金额', pick(r, ['amount', '金额', '报销金额'])));
        const department = required(
          '报销部门',
          pick(r, ['department', '报销部门', '部门', '部门简称'])
        );
        const type = required('类型', pick(r, ['type', '类型', '类别']));

        const isPaid = parseBool(pick(r, ['is_paid', '是否支付', '已支付'])) ?? false;
        const submittedFinance =
          parseBool(pick(r, ['submitted_finance', '是否提交财务', '提交财务', '已提交财务', '是否提交'])) ?? false;

        // If year/month not provided, infer from trip_date
        const d = new Date(`${tripDate}T00:00:00Z`);
        const inferredYear = Number.isFinite(d.getUTCFullYear()) ? d.getUTCFullYear() : nowYear;
        const inferredMonth = Number.isFinite(d.getUTCMonth()) ? d.getUTCMonth() + 1 : 1;
        const ym = parseYearMonth(yearMonthRaw);
        const year = parseNumber(yearRaw) ?? ym?.year ?? inferredYear;
        const month = parseNumber(monthRaw) ?? ym?.month ?? inferredMonth;

        if (amount === undefined) throw new Error('金额不是有效数字');

        if (!knownDeps.has(department)) {
          if (STRICT_DICT) throw new Error(`部门不存在于字典：${department}`);
          await client.query('insert into departments(name) values ($1) on conflict do nothing', [department]);
          knownDeps.add(department);
        }
        if (!knownTypes.has(type)) {
          if (STRICT_DICT) throw new Error(`类型不存在于字典：${type}`);
          await client.query('insert into expense_types(name) values ($1) on conflict do nothing', [type]);
          knownTypes.add(type);
        }

        await client.query(
          `insert into expenses
           (reimburser, year, month, trip_date, project, content, amount, is_paid, department, type, submitted_finance)
           values ($1,$2,$3,$4::date,$5,$6,$7,$8,$9,$10,$11)`,
          [reimburser, year, month, tripDate, project, content, amount, isPaid, department, type, submittedFinance]
        );
        inserted++;

        await client.query('release savepoint row_sp');
      } catch (e: any) {
        skipped++;
        try {
          await client.query('rollback to savepoint row_sp');
          await client.query('release savepoint row_sp');
        } catch {
          // ignore savepoint rollback errors
        }
        // eslint-disable-next-line no-console
        console.warn(`第 ${i + 1} 行跳过：${e?.message ?? String(e)}`);
      }
    }

    await client.query('commit');
  } catch (e) {
    await client.query('rollback');
    throw e;
  } finally {
    client.release();
  }
}

run()
  .then(() => {
    // eslint-disable-next-line no-console
    console.log(`导入完成：成功 ${inserted} 行，跳过 ${skipped} 行。`);
    process.exit(0);
  })
  .catch((e) => {
    // eslint-disable-next-line no-console
    console.error(e);
    process.exit(1);
  });

