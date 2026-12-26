/**
 * Store Sales, Payments, Soft-Cancellation & Receipt Service.
 *
 * Guarantees:
 *  - Transactional integrity via withTx() and FOR UPDATE row locks
 *  - Idempotency keys on both sale creation and payment collection
 *  - Server-side price lookup & immutable historical snapshots
 *  - Integer-paise math (zero floating-point drift)
 *  - Atomic sequential receipt numbers (BK/, UN/, BKP/, UNP/)
 *  - Sale cancellation cascades CANCELLED to all ACTIVE payments in same tx
 */
import { feePool, withTx, one, many, own, toPaise, sqlAmt, today, notFound, badRequest, conflict } from '../fees/fee.lib';
import { StoreDomain, StorePaymentMode } from './store.schemas';
import { nextStoreReceiptCode, storeAudit } from './store.lib';

export interface CreateSaleInput {
  sessionId: string;
  studentId: string;
  saleDate?: string;
  items: Array<{
    bookItemId?: number;
    uniformItemId?: number;
    uniformVariantId?: number;
    qty: number;
  }>;
  discountAmount?: number;
  discountReason?: string | null;
  remarks?: string | null;
  idempotencyKey?: string;
  payment?: {
    paymentDate?: string;
    paymentMode: StorePaymentMode;
    amount: number;
    referenceNo?: string | null;
    bankName?: string | null;
    remarks?: string | null;
  } | null;
}

export async function createSale(
  schoolId: string,
  userId: string,
  domain: StoreDomain,
  input: CreateSaleInput
) {
  // Fast idempotency short-circuit before starting write work
  if (input.idempotencyKey) {
    const existing = await one<{ id: number; domain: string }>(
      feePool,
      'SELECT id, domain FROM store_sales WHERE school_id = $1 AND idempotency_key = $2',
      [schoolId, input.idempotencyKey]
    );
    if (existing) {
      if (existing.domain !== domain) {
        throw conflict('IDEMPOTENCY_CONFLICT', 'Idempotency key was already used for a different store domain');
      }
      const detail = await getSaleDetail(schoolId, domain, existing.id);
      return { ...detail, idempotentReplay: true };
    }
  }

  return withTx(async (c) => {
    await own(c, 'session', input.sessionId, schoolId);

    // Fetch student & snapshot class/section
    const student = await one<{
      id: string;
      current_class_id: string | null;
      current_section_id: string | null;
    }>(
      c,
      `SELECT sp.id, sp.current_class_id, sp.current_section_id
       FROM student_profiles sp
       JOIN users u ON u.id = sp.user_id
       WHERE sp.id = $1 AND u.school_id = $2`,
      [input.studentId, schoolId]
    );
    if (!student) throw notFound('Student');

    type SnapshotItem = {
      bookItemId: number | null;
      uniformItemId: number | null;
      uniformVariantId: number | null;
      itemName: string;
      category: string;
      sizeLabel: string | null;
      isOptional: boolean;
      unitPricePaise: number;
      qty: number;
    };

    const snapshots: SnapshotItem[] = [];

    if (domain === 'BOOK') {
      const bookIds = input.items.map((it) => {
        if (!it.bookItemId) throw badRequest('MISSING_ITEM', 'bookItemId is required for book sales');
        return it.bookItemId;
      });
      const dbItems = await many(
        c,
        `SELECT bi.id, bi.item_name, bi.category, bi.unit_price, bi.is_optional, bi.is_active, bs.is_active AS set_active
         FROM store_book_items bi
         JOIN store_book_sets bs ON bs.id = bi.book_set_id
         WHERE bi.school_id = $1 AND bi.id = ANY($2::bigint[])`,
        [schoolId, bookIds]
      );
      const map = new Map<number, any>(dbItems.map((r) => [r.id, r]));

      for (const reqItem of input.items) {
        const dbItem = map.get(reqItem.bookItemId!);
        if (!dbItem) throw notFound(`Book item #${reqItem.bookItemId}`);
        if (!dbItem.is_active || !dbItem.set_active) {
          throw badRequest('ITEM_INACTIVE', `Book item "${dbItem.item_name}" is inactive`);
        }
        snapshots.push({
          bookItemId: dbItem.id,
          uniformItemId: null,
          uniformVariantId: null,
          itemName: dbItem.item_name,
          category: dbItem.category,
          sizeLabel: null,
          isOptional: Boolean(dbItem.is_optional),
          unitPricePaise: toPaise(dbItem.unit_price),
          qty: reqItem.qty,
        });
      }
    } else {
      const variantIds = input.items.map((it) => {
        if (!it.uniformVariantId) throw badRequest('MISSING_VARIANT', 'uniformVariantId is required for uniform sales');
        return it.uniformVariantId;
      });
      const dbVariants = await many(
        c,
        `SELECT uv.id AS variant_id, uv.uniform_item_id, uv.size_label, uv.unit_price, uv.is_active AS var_active,
                ui.item_name, ui.season, ui.is_active AS item_active
         FROM store_uniform_variants uv
         JOIN store_uniform_items ui ON ui.id = uv.uniform_item_id
         WHERE uv.school_id = $1 AND uv.id = ANY($2::bigint[])`,
        [schoolId, variantIds]
      );
      const map = new Map<number, any>(dbVariants.map((r) => [r.variant_id, r]));

      for (const reqItem of input.items) {
        const dbVar = map.get(reqItem.uniformVariantId!);
        if (!dbVar) throw notFound(`Uniform variant #${reqItem.uniformVariantId}`);
        if (reqItem.uniformItemId && reqItem.uniformItemId !== dbVar.uniform_item_id) {
          throw badRequest('VARIANT_MISMATCH', 'uniformVariantId does not belong to the specified uniformItemId');
        }
        if (!dbVar.var_active || !dbVar.item_active) {
          throw badRequest('ITEM_INACTIVE', `Uniform "${dbVar.item_name} (${dbVar.size_label})" is inactive`);
        }
        snapshots.push({
          bookItemId: null,
          uniformItemId: dbVar.uniform_item_id,
          uniformVariantId: dbVar.variant_id,
          itemName: dbVar.item_name,
          category: dbVar.season,
          sizeLabel: dbVar.size_label,
          isOptional: false,
          unitPricePaise: toPaise(dbVar.unit_price),
          qty: reqItem.qty,
        });
      }
    }

    let mandatoryPaise = 0;
    let optionalPaise = 0;
    for (const s of snapshots) {
      const line = s.unitPricePaise * s.qty;
      if (s.isOptional) optionalPaise += line;
      else mandatoryPaise += line;
    }
    const grossPaise = mandatoryPaise + optionalPaise;
    const discountPaise = toPaise(input.discountAmount ?? 0);
    if (discountPaise > grossPaise) {
      throw badRequest('DISCOUNT_EXCEEDS_TOTAL', 'Discount cannot exceed gross total');
    }
    const netPaise = grossPaise - discountPaise;

    let initialPayPaise = 0;
    if (input.payment) {
      initialPayPaise = toPaise(input.payment.amount);
      if (initialPayPaise <= 0) {
        throw badRequest('INVALID_PAYMENT', 'Payment amount must be greater than zero');
      }
      if (initialPayPaise > netPaise) {
        throw badRequest('OVERPAYMENT', 'Payment amount cannot exceed net payable amount');
      }
    }

    const { seqNo, receiptCode } = await nextStoreReceiptCode(c, schoolId, input.sessionId, domain);
    const saleDate = input.saleDate || today();

    const saleRow = await one<{ id: number }>(
      c,
      `INSERT INTO store_sales (
         school_id, session_id, domain, sale_no, receipt_code, sale_date,
         student_id, class_id, section_id,
         subtotal_mandatory, subtotal_optional, gross_total, discount_amount, discount_reason,
         net_payable, paid_total, status, remarks, idempotency_key, sold_by
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,'ACTIVE',$17,$18,$19)
       RETURNING id`,
      [
        schoolId,
        input.sessionId,
        domain,
        seqNo,
        receiptCode,
        saleDate,
        input.studentId,
        student.current_class_id,
        student.current_section_id,
        sqlAmt(mandatoryPaise),
        sqlAmt(optionalPaise),
        sqlAmt(grossPaise),
        sqlAmt(discountPaise),
        input.discountReason ?? null,
        sqlAmt(netPaise),
        sqlAmt(initialPayPaise),
        input.remarks ?? null,
        input.idempotencyKey ?? null,
        userId,
      ]
    );
    const saleId = saleRow!.id;

    for (const s of snapshots) {
      await c.query(
        `INSERT INTO store_sale_items (
           school_id, sale_id, domain, book_item_id, uniform_item_id, uniform_variant_id,
           item_name_snapshot, category_snapshot, size_label_snapshot, is_optional_snapshot,
           unit_price_snapshot, qty
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [
          schoolId,
          saleId,
          domain,
          s.bookItemId,
          s.uniformItemId,
          s.uniformVariantId,
          s.itemName,
          s.category,
          s.sizeLabel,
          s.isOptional,
          sqlAmt(s.unitPricePaise),
          s.qty,
        ]
      );
    }

    let createdPaymentId: number | null = null;
    if (input.payment && initialPayPaise > 0) {
      const payDomain = domain === 'BOOK' ? 'BOOK_PAY' : 'UNIFORM_PAY';
      const { receiptCode: payReceiptCode } = await nextStoreReceiptCode(c, schoolId, input.sessionId, payDomain);
      const payRow = await one<{ id: number }>(
        c,
        `INSERT INTO store_payments (
           school_id, session_id, sale_id, domain, payment_receipt_code, payment_date,
           payment_mode, amount, reference_no, bank_name, status, remarks, idempotency_key, collected_by
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'ACTIVE',$11,$12,$13)
         RETURNING id`,
        [
          schoolId,
          input.sessionId,
          saleId,
          domain,
          payReceiptCode,
          input.payment.paymentDate || saleDate,
          input.payment.paymentMode,
          sqlAmt(initialPayPaise),
          input.payment.referenceNo ?? null,
          input.payment.bankName ?? null,
          input.payment.remarks ?? null,
          input.idempotencyKey ? `${input.idempotencyKey}:PAY` : null,
          userId,
        ]
      );
      createdPaymentId = payRow!.id;
    }

    await storeAudit(c, schoolId, input.sessionId, domain, userId, 'SALE_CREATE', 'store_sales', saleId, {
      receiptCode,
      studentId: input.studentId,
      grossTotal: sqlAmt(grossPaise),
      discountAmount: sqlAmt(discountPaise),
      netPayable: sqlAmt(netPaise),
      initialPaid: sqlAmt(initialPayPaise),
      itemCount: snapshots.length,
    });
    if (createdPaymentId) {
      await storeAudit(c, schoolId, input.sessionId, domain, userId, 'PAYMENT_ADD', 'store_payments', createdPaymentId, {
        saleId,
        paymentMode: input.payment!.paymentMode,
        amount: sqlAmt(initialPayPaise),
      });
    }

    return getSaleDetailTx(c, schoolId, domain, saleId);
  });
}

export async function addSalePayment(
  schoolId: string,
  userId: string,
  domain: StoreDomain,
  saleId: number,
  input: {
    paymentDate?: string;
    paymentMode: StorePaymentMode;
    amount: number;
    referenceNo?: string | null;
    bankName?: string | null;
    remarks?: string | null;
    idempotencyKey?: string;
  }
) {
  if (input.idempotencyKey) {
    const existingPay = await one<{ id: number; sale_id: number; domain: string }>(
      feePool,
      'SELECT id, sale_id, domain FROM store_payments WHERE school_id = $1 AND idempotency_key = $2',
      [schoolId, input.idempotencyKey]
    );
    if (existingPay) {
      if (existingPay.domain !== domain || existingPay.sale_id !== saleId) {
        throw conflict('IDEMPOTENCY_CONFLICT', 'Idempotency key was already used for another payment');
      }
      const detail = await getSaleDetail(schoolId, domain, saleId);
      return { ...detail, idempotentReplay: true };
    }
  }

  return withTx(async (c) => {
    const sale = await one<{
      id: number;
      session_id: string;
      status: string;
      net_payable: any;
      paid_total: any;
      receipt_code: string;
    }>(
      c,
      `SELECT id, session_id, status, net_payable, paid_total, receipt_code
       FROM store_sales
       WHERE id = $1 AND school_id = $2 AND domain = $3
       FOR UPDATE`,
      [saleId, schoolId, domain]
    );
    if (!sale) throw notFound('Sale');
    if (sale.status !== 'ACTIVE') {
      throw badRequest('SALE_CANCELLED', 'Cannot add payment to a cancelled sale');
    }

    const payPaise = toPaise(input.amount);
    const netPaise = toPaise(sale.net_payable);
    const paidPaise = toPaise(sale.paid_total);
    const balancePaise = netPaise - paidPaise;

    if (payPaise <= 0) throw badRequest('INVALID_PAYMENT', 'Payment amount must be greater than zero');
    if (payPaise > balancePaise) {
      throw badRequest(
        'OVERPAYMENT',
        `Payment exceeds balance due (${sqlAmt(balancePaise)})`
      );
    }

    const payDomain = domain === 'BOOK' ? 'BOOK_PAY' : 'UNIFORM_PAY';
    const { receiptCode: payReceiptCode } = await nextStoreReceiptCode(c, schoolId, sale.session_id, payDomain);
    const payDate = input.paymentDate || today();

    const payRow = await one<{ id: number }>(
      c,
      `INSERT INTO store_payments (
         school_id, session_id, sale_id, domain, payment_receipt_code, payment_date,
         payment_mode, amount, reference_no, bank_name, status, remarks, idempotency_key, collected_by
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'ACTIVE',$11,$12,$13)
       RETURNING id`,
      [
        schoolId,
        sale.session_id,
        saleId,
        domain,
        payReceiptCode,
        payDate,
        input.paymentMode,
        sqlAmt(payPaise),
        input.referenceNo ?? null,
        input.bankName ?? null,
        input.remarks ?? null,
        input.idempotencyKey ?? null,
        userId,
      ]
    );

    await c.query(
      `UPDATE store_sales
       SET paid_total = $1, updated_at = now()
       WHERE id = $2 AND school_id = $3`,
      [sqlAmt(paidPaise + payPaise), saleId, schoolId]
    );

    await storeAudit(c, schoolId, sale.session_id, domain, userId, 'PAYMENT_ADD', 'store_payments', payRow!.id, {
      saleId,
      saleReceiptCode: sale.receipt_code,
      paymentReceiptCode: payReceiptCode,
      paymentMode: input.paymentMode,
      amount: sqlAmt(payPaise),
      newBalanceDue: sqlAmt(balancePaise - payPaise),
    });

    return getSaleDetailTx(c, schoolId, domain, saleId);
  });
}

export async function cancelSale(
  schoolId: string,
  userId: string,
  domain: StoreDomain,
  saleId: number,
  reason: string
) {
  return withTx(async (c) => {
    const sale = await one<{ id: number; session_id: string; status: string; receipt_code: string; paid_total: any }>(
      c,
      `SELECT id, session_id, status, receipt_code, paid_total
       FROM store_sales
       WHERE id = $1 AND school_id = $2 AND domain = $3
       FOR UPDATE`,
      [saleId, schoolId, domain]
    );
    if (!sale) throw notFound('Sale');
    if (sale.status === 'CANCELLED') {
      throw conflict('ALREADY_CANCELLED', 'This sale is already cancelled');
    }

    await c.query(
      `UPDATE store_sales
       SET status = 'CANCELLED',
           cancelled_at = now(),
           cancelled_by = $1,
           cancel_reason = $2,
           updated_at = now()
       WHERE id = $3 AND school_id = $4`,
      [userId, reason, saleId, schoolId]
    );

    // Cascade soft-cancel to all ACTIVE payments in the same transaction
    const cancelledPays = await c.query(
      `UPDATE store_payments
       SET status = 'CANCELLED',
           cancelled_at = now(),
           cancelled_by = $1,
           cancel_reason = $2
       WHERE sale_id = $3 AND school_id = $4 AND status = 'ACTIVE'`,
      [userId, `Sale cancelled: ${reason}`, saleId, schoolId]
    );

    await storeAudit(c, schoolId, sale.session_id, domain, userId, 'SALE_CANCEL', 'store_sales', saleId, {
      receiptCode: sale.receipt_code,
      reason,
      cancelledPaymentsCount: cancelledPays.rowCount ?? 0,
      previousPaidTotal: sale.paid_total,
    });

    return getSaleDetailTx(c, schoolId, domain, saleId);
  });
}

async function getSaleDetailTx(db: any, schoolId: string, domain: StoreDomain, saleId: number) {
  const sale = await one(
    db,
    `SELECT ss.*,
            ay.label AS session_label,
            s.name AS school_name, s.address AS school_address, s.contact_phone AS school_phone, s.contact_email AS school_email,
            sp.admission_number,
            TRIM(CONCAT(sp.first_name, ' ', COALESCE(sp.last_name, ''))) AS student_name,
            sp.father_name,
            c.name AS class_name,
            sec.name AS section_name,
            COALESCE(NULLIF(TRIM(CONCAT(stf.first_name, ' ', COALESCE(stf.last_name, ''))), ''), u.identifier) AS sold_by_name
     FROM store_sales ss
     JOIN schools s ON s.id = ss.school_id
     JOIN academic_years ay ON ay.id = ss.session_id
     JOIN student_profiles sp ON sp.id = ss.student_id
     LEFT JOIN classes c ON c.id = ss.class_id
     LEFT JOIN sections sec ON sec.id = ss.section_id
     LEFT JOIN users u ON u.id = ss.sold_by
     LEFT JOIN staff_profiles stf ON stf.user_id = u.id
     WHERE ss.id = $1 AND ss.school_id = $2 AND ss.domain = $3`,
    [saleId, schoolId, domain]
  );
  if (!sale) throw notFound('Sale');

  const [items, payments] = await Promise.all([
    many(
      db,
      `SELECT * FROM store_sale_items
       WHERE sale_id = $1 AND school_id = $2
       ORDER BY id`,
      [saleId, schoolId]
    ),
    many(
      db,
      `SELECT p.*,
              COALESCE(NULLIF(TRIM(CONCAT(stf.first_name, ' ', COALESCE(stf.last_name, ''))), ''), u.identifier) AS collected_by_name
       FROM store_payments p
       LEFT JOIN users u ON u.id = p.collected_by
       LEFT JOIN staff_profiles stf ON stf.user_id = u.id
       WHERE p.sale_id = $1 AND p.school_id = $2
       ORDER BY p.id`,
      [saleId, schoolId]
    ),
  ]);

  return { ...sale, items, payments };
}

export async function getSaleDetail(schoolId: string, domain: StoreDomain, saleId: number) {
  return getSaleDetailTx(feePool, schoolId, domain, saleId);
}

export async function listSales(
  schoolId: string,
  domain: StoreDomain,
  filters: {
    sessionId?: string;
    studentId?: string;
    classId?: string;
    sectionId?: string;
    fromDate?: string;
    toDate?: string;
    status?: 'ACTIVE' | 'CANCELLED' | 'ALL';
    paymentMode?: string;
    q?: string;
    page: number;
    limit: number;
  }
) {
  const params: unknown[] = [schoolId, domain];
  const where: string[] = ['ss.school_id = $1', 'ss.domain = $2'];

  if (filters.sessionId) {
    params.push(filters.sessionId);
    where.push(`ss.session_id = $${params.length}`);
  }
  if (filters.studentId) {
    params.push(filters.studentId);
    where.push(`ss.student_id = $${params.length}`);
  }
  if (filters.classId) {
    params.push(filters.classId);
    where.push(`ss.class_id = $${params.length}`);
  }
  if (filters.sectionId) {
    params.push(filters.sectionId);
    where.push(`ss.section_id = $${params.length}`);
  }
  if (filters.fromDate) {
    params.push(filters.fromDate);
    where.push(`ss.sale_date >= $${params.length}`);
  }
  if (filters.toDate) {
    params.push(filters.toDate);
    where.push(`ss.sale_date <= $${params.length}`);
  }
  if (filters.status && filters.status !== 'ALL') {
    params.push(filters.status);
    where.push(`ss.status = $${params.length}`);
  }
  if (filters.paymentMode) {
    params.push(filters.paymentMode);
    where.push(
      `EXISTS (SELECT 1 FROM store_payments spm WHERE spm.sale_id = ss.id AND spm.status = 'ACTIVE' AND spm.payment_mode = $${params.length})`
    );
  }
  if (filters.q) {
    params.push(`%${filters.q}%`);
    where.push(
      `(ss.receipt_code ILIKE $${params.length} OR sp.admission_number ILIKE $${params.length} OR sp.first_name ILIKE $${params.length} OR sp.last_name ILIKE $${params.length})`
    );
  }

  const whereSql = where.join(' AND ');
  const countRow = await one<{ total: number }>(
    feePool,
    `SELECT count(*)::int AS total
     FROM store_sales ss
     JOIN student_profiles sp ON sp.id = ss.student_id
     WHERE ${whereSql}`,
    params
  );

  const offset = (filters.page - 1) * filters.limit;
  params.push(filters.limit, offset);

  const rows = await many(
    feePool,
    `SELECT ss.id, ss.receipt_code, ss.sale_date, ss.domain, ss.session_id,
            ay.label AS session_label,
            ss.student_id, sp.admission_number,
            TRIM(CONCAT(sp.first_name, ' ', COALESCE(sp.last_name, ''))) AS student_name,
            c.name AS class_name, sec.name AS section_name,
            ss.subtotal_mandatory, ss.subtotal_optional, ss.gross_total,
            ss.discount_amount, ss.net_payable, ss.paid_total, ss.balance_due,
            ss.status, ss.created_at,
            (SELECT count(*)::int FROM store_sale_items si WHERE si.sale_id = ss.id) AS item_count,
            (SELECT string_agg(DISTINCT pm.payment_mode, ', ') FROM store_payments pm WHERE pm.sale_id = ss.id AND pm.status = 'ACTIVE') AS payment_modes
     FROM store_sales ss
     JOIN academic_years ay ON ay.id = ss.session_id
     JOIN student_profiles sp ON sp.id = ss.student_id
     LEFT JOIN classes c ON c.id = ss.class_id
     LEFT JOIN sections sec ON sec.id = ss.section_id
     WHERE ${whereSql}
     ORDER BY ss.sale_date DESC, ss.id DESC
     LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );

  return {
    rows,
    total: Number(countRow?.total ?? 0),
    page: filters.page,
    limit: filters.limit,
  };
}

export async function recordReceiptReprint(schoolId: string, userId: string, domain: StoreDomain, saleId: number) {
  const sale = await one<{ id: number; session_id: string; receipt_code: string }>(
    feePool,
    'SELECT id, session_id, receipt_code FROM store_sales WHERE id = $1 AND school_id = $2 AND domain = $3',
    [saleId, schoolId, domain]
  );
  if (!sale) throw notFound('Sale');
  await storeAudit(feePool, schoolId, sale.session_id, domain, userId, 'RECEIPT_REPRINT', 'store_sales', saleId, {
    receiptCode: sale.receipt_code,
  });
}
