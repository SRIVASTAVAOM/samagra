/**
 * N+1-free Store Reports Service:
 *  - Book & Stationery Reports
 *  - School Uniform Reports
 *  - Combined Dashboard (strictly scoped to caller's permitted domain(s))
 *
 * Uses composite indexes on (school_id, session_id, domain, sale_date/payment_date, status).
 */
import { feePool, one, many } from '../fees/fee.lib';
import { StoreDomain } from './store.schemas';

export interface ReportFilters {
  sessionId?: string;
  fromDate?: string;
  toDate?: string;
  classId?: string;
  sectionId?: string;
  itemName?: string;
  category?: string;
  paymentMode?: string;
  status?: 'ACTIVE' | 'CANCELLED' | 'ALL';
}

function buildSaleWhere(schoolId: string, domains: StoreDomain[], filters: ReportFilters) {
  const params: unknown[] = [schoolId, domains];
  const where: string[] = ['ss.school_id = $1', 'ss.domain = ANY($2::varchar[])'];

  if (filters.sessionId) {
    params.push(filters.sessionId);
    where.push(`ss.session_id = $${params.length}`);
  }
  if (filters.fromDate) {
    params.push(filters.fromDate);
    where.push(`ss.sale_date >= $${params.length}`);
  }
  if (filters.toDate) {
    params.push(filters.toDate);
    where.push(`ss.sale_date <= $${params.length}`);
  }
  if (filters.classId) {
    params.push(filters.classId);
    where.push(`ss.class_id = $${params.length}`);
  }
  if (filters.sectionId) {
    params.push(filters.sectionId);
    where.push(`ss.section_id = $${params.length}`);
  }
  if (filters.status && filters.status !== 'ALL') {
    params.push(filters.status);
    where.push(`ss.status = $${params.length}`);
  }
  if (filters.paymentMode) {
    params.push(filters.paymentMode);
    where.push(
      `EXISTS (SELECT 1 FROM store_payments pm WHERE pm.sale_id = ss.id AND pm.status = 'ACTIVE' AND pm.payment_mode = $${params.length})`
    );
  }
  if (filters.itemName) {
    params.push(`%${filters.itemName}%`);
    where.push(
      `EXISTS (SELECT 1 FROM store_sale_items si WHERE si.sale_id = ss.id AND si.item_name_snapshot ILIKE $${params.length})`
    );
  }
  if (filters.category) {
    params.push(filters.category);
    where.push(
      `EXISTS (SELECT 1 FROM store_sale_items si WHERE si.sale_id = ss.id AND si.category_snapshot = $${params.length})`
    );
  }

  return { params, whereSql: where.join(' AND ') };
}

export async function generateStoreReport(
  schoolId: string,
  domains: StoreDomain[],
  filters: ReportFilters
) {
  if (domains.length === 0) {
    return {
      domains: [],
      summary: { totalBills: 0, grossTotal: 0, discountTotal: 0, netPayable: 0, paidTotal: 0, balanceDue: 0, mandatoryTotal: 0, optionalTotal: 0 },
      byDomain: [],
      byPaymentMode: [],
      byClass: [],
      byCategory: [],
      topItems: [],
      transactions: [],
    };
  }

  const { params, whereSql } = buildSaleWhere(schoolId, domains, filters);

  const [summary, byDomain, byPaymentMode, byClass, byCategory, topItems, transactions] = await Promise.all([
    one(
      feePool,
      `SELECT count(*)::int AS total_bills,
              COALESCE(SUM(ss.subtotal_mandatory), 0)::numeric(12,2) AS mandatory_total,
              COALESCE(SUM(ss.subtotal_optional), 0)::numeric(12,2) AS optional_total,
              COALESCE(SUM(ss.gross_total), 0)::numeric(12,2) AS gross_total,
              COALESCE(SUM(ss.discount_amount), 0)::numeric(12,2) AS discount_total,
              COALESCE(SUM(ss.net_payable), 0)::numeric(12,2) AS net_payable,
              COALESCE(SUM(ss.paid_total), 0)::numeric(12,2) AS paid_total,
              COALESCE(SUM(ss.balance_due), 0)::numeric(12,2) AS balance_due
       FROM store_sales ss
       WHERE ${whereSql}`,
      params
    ),
    many(
      feePool,
      `SELECT ss.domain,
              count(*)::int AS total_bills,
              COALESCE(SUM(ss.gross_total), 0)::numeric(12,2) AS gross_total,
              COALESCE(SUM(ss.discount_amount), 0)::numeric(12,2) AS discount_total,
              COALESCE(SUM(ss.net_payable), 0)::numeric(12,2) AS net_payable,
              COALESCE(SUM(ss.paid_total), 0)::numeric(12,2) AS paid_total,
              COALESCE(SUM(ss.balance_due), 0)::numeric(12,2) AS balance_due
       FROM store_sales ss
       WHERE ${whereSql}
       GROUP BY ss.domain
       ORDER BY ss.domain`,
      params
    ),
    many(
      feePool,
      `SELECT pm.payment_mode,
              count(*)::int AS txn_count,
              COALESCE(SUM(pm.amount), 0)::numeric(12,2) AS total_amount
       FROM store_payments pm
       JOIN store_sales ss ON ss.id = pm.sale_id
       WHERE ${whereSql} AND pm.status = 'ACTIVE'
       GROUP BY pm.payment_mode
       ORDER BY total_amount DESC`,
      params
    ),
    many(
      feePool,
      `SELECT COALESCE(c.name, 'Unassigned') AS class_name,
              count(*)::int AS total_bills,
              COALESCE(SUM(ss.net_payable), 0)::numeric(12,2) AS net_payable,
              COALESCE(SUM(ss.paid_total), 0)::numeric(12,2) AS paid_total,
              COALESCE(SUM(ss.balance_due), 0)::numeric(12,2) AS balance_due
       FROM store_sales ss
       LEFT JOIN classes c ON c.id = ss.class_id
       WHERE ${whereSql}
       GROUP BY c.name, c.sort_order
       ORDER BY c.sort_order NULLS LAST, class_name`,
      params
    ),
    many(
      feePool,
      `SELECT si.domain,
              si.category_snapshot AS category,
              COALESCE(SUM(si.qty), 0)::int AS qty_sold,
              COALESCE(SUM(si.line_total), 0)::numeric(12,2) AS total_amount
       FROM store_sale_items si
       JOIN store_sales ss ON ss.id = si.sale_id
       WHERE ${whereSql}
       GROUP BY si.domain, si.category_snapshot
       ORDER BY si.domain, total_amount DESC`,
      params
    ),
    many(
      feePool,
      `SELECT si.domain,
              si.item_name_snapshot AS item_name,
              si.category_snapshot AS category,
              COALESCE(si.size_label_snapshot, '-') AS size_label,
              COALESCE(SUM(si.qty), 0)::int AS qty_sold,
              COALESCE(SUM(si.line_total), 0)::numeric(12,2) AS total_amount
       FROM store_sale_items si
       JOIN store_sales ss ON ss.id = si.sale_id
       WHERE ${whereSql}
       GROUP BY si.domain, si.item_name_snapshot, si.category_snapshot, si.size_label_snapshot
       ORDER BY total_amount DESC
       LIMIT 50`,
      params
    ),
    many(
      feePool,
      `SELECT ss.receipt_code, ss.domain, ss.sale_date,
              sp.admission_number,
              TRIM(CONCAT(sp.first_name, ' ', COALESCE(sp.last_name, ''))) AS student_name,
              COALESCE(c.name, '-') AS class_name,
              COALESCE(sec.name, '-') AS section_name,
              ss.gross_total, ss.discount_amount, ss.net_payable, ss.paid_total, ss.balance_due,
              ss.status,
              COALESCE((SELECT string_agg(DISTINCT pm.payment_mode, ', ') FROM store_payments pm WHERE pm.sale_id = ss.id AND pm.status = 'ACTIVE'), '-') AS payment_modes
       FROM store_sales ss
       JOIN student_profiles sp ON sp.id = ss.student_id
       LEFT JOIN classes c ON c.id = ss.class_id
       LEFT JOIN sections sec ON sec.id = ss.section_id
       WHERE ${whereSql}
       ORDER BY ss.sale_date DESC, ss.id DESC
       LIMIT 1000`,
      params
    ),
  ]);

  return {
    domains,
    summary,
    byDomain,
    byPaymentMode,
    byClass,
    byCategory,
    topItems,
    transactions,
  };
}
