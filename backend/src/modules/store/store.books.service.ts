/**
 * Book & Stationery Master Service:
 * - Session & class-wise sets with mandatory vs optional (Notebook) totals
 * - Item CRUD with optional future inventory fields
 * - Copy master sets & items across academic sessions
 * - Fetch applicable set(s) for a student's current class
 */
import { feePool, withTx, one, many, own, toPaise, toRupees, sqlAmt, notFound, badRequest, conflict } from '../fees/fee.lib';
import { storeAudit } from './store.lib';

interface SetTotals {
  mandatoryTotal: number;
  optionalTotal: number;
  grandTotal: number;
  itemCount: number;
  mandatoryCount: number;
  optionalCount: number;
}

function computeTotals(items: Array<{ unit_price: any; default_qty: number; is_optional: boolean; is_active: boolean }>): SetTotals {
  let mandPaise = 0;
  let optPaise = 0;
  let mandCount = 0;
  let optCount = 0;
  for (const it of items) {
    if (!it.is_active) continue;
    const linePaise = toPaise(it.unit_price) * Number(it.default_qty || 1);
    if (it.is_optional) {
      optPaise += linePaise;
      optCount += 1;
    } else {
      mandPaise += linePaise;
      mandCount += 1;
    }
  }
  return {
    mandatoryTotal: toRupees(mandPaise),
    optionalTotal: toRupees(optPaise),
    grandTotal: toRupees(mandPaise + optPaise),
    itemCount: mandCount + optCount,
    mandatoryCount: mandCount,
    optionalCount: optCount,
  };
}

export async function listBookSets(
  schoolId: string,
  filters: { sessionId?: string; classId?: string; includeInactive?: boolean }
) {
  const params: unknown[] = [schoolId];
  const where: string[] = ['bs.school_id = $1'];
  if (filters.sessionId) {
    params.push(filters.sessionId);
    where.push(`bs.session_id = $${params.length}`);
  }
  if (filters.classId) {
    params.push(filters.classId);
    where.push(`bs.class_id = $${params.length}`);
  }
  if (!filters.includeInactive) {
    where.push('bs.is_active = TRUE');
  }

  const sets = await many(
    feePool,
    `SELECT bs.*, c.name AS class_name, ay.label AS session_label
     FROM store_book_sets bs
     JOIN classes c ON c.id = bs.class_id
     JOIN academic_years ay ON ay.id = bs.session_id
     WHERE ${where.join(' AND ')}
     ORDER BY c.sort_order NULLS LAST, c.name, bs.name`,
    params
  );

  if (sets.length === 0) return [];

  const setIds = sets.map((s) => s.id);
  const items = await many(
    feePool,
    `SELECT * FROM store_book_items
     WHERE school_id = $1 AND book_set_id = ANY($2::bigint[])
     ORDER BY sort_order, category, item_name`,
    [schoolId, setIds]
  );

  const bySet = new Map<number, any[]>();
  for (const it of items) {
    const arr = bySet.get(it.book_set_id) ?? [];
    arr.push(it);
    bySet.set(it.book_set_id, arr);
  }

  return sets.map((s) => {
    const list = bySet.get(s.id) ?? [];
    return { ...s, items: list, totals: computeTotals(list) };
  });
}

export async function getBookSetById(schoolId: string, setId: number) {
  const set = await one(
    feePool,
    `SELECT bs.*, c.name AS class_name, ay.label AS session_label
     FROM store_book_sets bs
     JOIN classes c ON c.id = bs.class_id
     JOIN academic_years ay ON ay.id = bs.session_id
     WHERE bs.id = $1 AND bs.school_id = $2`,
    [setId, schoolId]
  );
  if (!set) throw notFound('Book set');

  const items = await many(
    feePool,
    `SELECT * FROM store_book_items
     WHERE school_id = $1 AND book_set_id = $2
     ORDER BY sort_order, category, item_name`,
    [schoolId, setId]
  );
  return { ...set, items, totals: computeTotals(items) };
}

export async function getApplicableBookSetsForStudent(
  schoolId: string,
  studentId: string,
  sessionId: string
) {
  await own(feePool, 'session', sessionId, schoolId);
  const student = await one<{ id: string; current_class_id: string | null }>(
    feePool,
    `SELECT sp.id, sp.current_class_id
     FROM student_profiles sp
     JOIN users u ON u.id = sp.user_id
     WHERE sp.id = $1 AND u.school_id = $2`,
    [studentId, schoolId]
  );
  if (!student) throw notFound('Student');
  if (!student.current_class_id) return { studentId, classId: null, sets: [] };

  const sets = await listBookSets(schoolId, {
    sessionId,
    classId: student.current_class_id,
    includeInactive: false,
  });
  return { studentId, classId: student.current_class_id, sets };
}

export async function createBookSet(
  schoolId: string,
  userId: string,
  input: { sessionId: string; classId: string; name: string; description?: string | null; isActive?: boolean }
) {
  return withTx(async (c) => {
    await own(c, 'session', input.sessionId, schoolId);
    await own(c, 'class', input.classId, schoolId);

    const row = await one(
      c,
      `INSERT INTO store_book_sets (school_id, session_id, class_id, name, description, is_active, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $7)
       RETURNING *`,
      [schoolId, input.sessionId, input.classId, input.name, input.description ?? null, input.isActive ?? true, userId]
    );
    await storeAudit(c, schoolId, input.sessionId, 'BOOK', userId, 'MASTER_CREATE', 'store_book_sets', row.id, {
      name: input.name,
      classId: input.classId,
    });
    return { ...row, items: [], totals: computeTotals([]) };
  });
}

export async function updateBookSet(
  schoolId: string,
  userId: string,
  setId: number,
  input: { name?: string; description?: string | null; isActive?: boolean }
) {
  return withTx(async (c) => {
    const existing = await one(c, 'SELECT * FROM store_book_sets WHERE id = $1 AND school_id = $2', [setId, schoolId]);
    if (!existing) throw notFound('Book set');

    const row = await one(
      c,
      `UPDATE store_book_sets
       SET name = COALESCE($1, name),
           description = CASE WHEN $2::boolean THEN $3 ELSE description END,
           is_active = COALESCE($4, is_active),
           updated_by = $5,
           updated_at = now()
       WHERE id = $6 AND school_id = $7
       RETURNING *`,
      [
        input.name ?? null,
        input.description !== undefined,
        input.description ?? null,
        input.isActive ?? null,
        userId,
        setId,
        schoolId,
      ]
    );
    await storeAudit(c, schoolId, existing.session_id, 'BOOK', userId, 'MASTER_EDIT', 'store_book_sets', setId, input);
    return row;
  });
}

export async function addBookItem(
  schoolId: string,
  userId: string,
  setId: number,
  input: {
    category: string;
    itemName: string;
    publisherOrBrand?: string | null;
    isbnOrSku?: string | null;
    unitPrice: number;
    defaultQty?: number;
    isOptional?: boolean;
    isActive?: boolean;
    trackStock?: boolean;
    stockQty?: number | null;
    lowStockThreshold?: number | null;
    sortOrder?: number;
  }
) {
  return withTx(async (c) => {
    const set = await one(c, 'SELECT id, session_id FROM store_book_sets WHERE id = $1 AND school_id = $2', [setId, schoolId]);
    if (!set) throw notFound('Book set');

    // Default Notebooks to optional unless explicitly specified
    const isOptional = input.isOptional ?? input.category === 'NOTEBOOK';
    const row = await one(
      c,
      `INSERT INTO store_book_items (
         school_id, book_set_id, category, item_name, publisher_or_brand, isbn_or_sku,
         unit_price, default_qty, is_optional, is_active, track_stock, stock_qty, low_stock_threshold, sort_order
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
       RETURNING *`,
      [
        schoolId,
        setId,
        input.category,
        input.itemName,
        input.publisherOrBrand ?? null,
        input.isbnOrSku ?? null,
        sqlAmt(toPaise(input.unitPrice)),
        input.defaultQty ?? 1,
        isOptional,
        input.isActive ?? true,
        input.trackStock ?? false,
        input.stockQty ?? null,
        input.lowStockThreshold ?? null,
        input.sortOrder ?? 0,
      ]
    );
    await storeAudit(c, schoolId, set.session_id, 'BOOK', userId, 'MASTER_CREATE', 'store_book_items', row.id, {
      bookSetId: setId,
      itemName: input.itemName,
      category: input.category,
      unitPrice: row.unit_price,
      isOptional,
    });
    return row;
  });
}

export async function updateBookItem(
  schoolId: string,
  userId: string,
  itemId: number,
  input: Record<string, any>
) {
  return withTx(async (c) => {
    const existing = await one(
      c,
      `SELECT bi.*, bs.session_id
       FROM store_book_items bi
       JOIN store_book_sets bs ON bs.id = bi.book_set_id
       WHERE bi.id = $1 AND bi.school_id = $2`,
      [itemId, schoolId]
    );
    if (!existing) throw notFound('Book item');

    const row = await one(
      c,
      `UPDATE store_book_items
       SET category = COALESCE($1, category),
           item_name = COALESCE($2, item_name),
           publisher_or_brand = CASE WHEN $3::boolean THEN $4 ELSE publisher_or_brand END,
           isbn_or_sku = CASE WHEN $5::boolean THEN $6 ELSE isbn_or_sku END,
           unit_price = COALESCE($7, unit_price),
           default_qty = COALESCE($8, default_qty),
           is_optional = COALESCE($9, is_optional),
           is_active = COALESCE($10, is_active),
           track_stock = COALESCE($11, track_stock),
           stock_qty = CASE WHEN $12::boolean THEN $13 ELSE stock_qty END,
           low_stock_threshold = CASE WHEN $14::boolean THEN $15 ELSE low_stock_threshold END,
           sort_order = COALESCE($16, sort_order),
           updated_at = now()
       WHERE id = $17 AND school_id = $18
       RETURNING *`,
      [
        input.category ?? null,
        input.itemName ?? null,
        input.publisherOrBrand !== undefined,
        input.publisherOrBrand ?? null,
        input.isbnOrSku !== undefined,
        input.isbnOrSku ?? null,
        input.unitPrice !== undefined ? sqlAmt(toPaise(input.unitPrice)) : null,
        input.defaultQty ?? null,
        input.isOptional ?? null,
        input.isActive ?? null,
        input.trackStock ?? null,
        input.stockQty !== undefined,
        input.stockQty ?? null,
        input.lowStockThreshold !== undefined,
        input.lowStockThreshold ?? null,
        input.sortOrder ?? null,
        itemId,
        schoolId,
      ]
    );
    await storeAudit(c, schoolId, existing.session_id, 'BOOK', userId, 'MASTER_EDIT', 'store_book_items', itemId, input);
    return row;
  });
}

export async function copyBookMasterAcrossSessions(
  schoolId: string,
  userId: string,
  input: { sourceSessionId: string; targetSessionId: string; classId?: string }
) {
  if (input.sourceSessionId === input.targetSessionId) {
    throw badRequest('SAME_SESSION', 'Source and target sessions must be different');
  }

  return withTx(async (c) => {
    await own(c, 'session', input.sourceSessionId, schoolId);
    await own(c, 'session', input.targetSessionId, schoolId);
    if (input.classId) await own(c, 'class', input.classId, schoolId);

    const params: unknown[] = [schoolId, input.sourceSessionId];
    let classFilter = '';
    if (input.classId) {
      params.push(input.classId);
      classFilter = `AND class_id = $${params.length}`;
    }

    const srcSets = await many(
      c,
      `SELECT * FROM store_book_sets
       WHERE school_id = $1 AND session_id = $2 AND is_active = TRUE ${classFilter}
       ORDER BY id`,
      params
    );
    if (srcSets.length === 0) {
      throw conflict('NO_SOURCE_DATA', 'No active book sets found in the source session to copy');
    }

    let copiedSets = 0;
    let copiedItems = 0;
    let skippedSets = 0;

    for (const s of srcSets) {
      const exists = await one(
        c,
        `SELECT id FROM store_book_sets
         WHERE school_id = $1 AND session_id = $2 AND class_id = $3 AND name = $4`,
        [schoolId, input.targetSessionId, s.class_id, s.name]
      );
      if (exists) {
        skippedSets += 1;
        continue;
      }

      const newSet = await one<{ id: number }>(
        c,
        `INSERT INTO store_book_sets (school_id, session_id, class_id, name, description, is_active, created_by, updated_by)
         VALUES ($1, $2, $3, $4, $5, TRUE, $6, $6)
         RETURNING id`,
        [schoolId, input.targetSessionId, s.class_id, s.name, s.description, userId]
      );
      copiedSets += 1;

      const ins = await c.query(
        `INSERT INTO store_book_items (
           school_id, book_set_id, category, item_name, publisher_or_brand, isbn_or_sku,
           unit_price, default_qty, is_optional, is_active, track_stock, stock_qty, low_stock_threshold, sort_order
         )
         SELECT $1, $2, category, item_name, publisher_or_brand, isbn_or_sku,
                unit_price, default_qty, is_optional, is_active, track_stock, NULL, low_stock_threshold, sort_order
         FROM store_book_items
         WHERE school_id = $1 AND book_set_id = $3 AND is_active = TRUE`,
        [schoolId, newSet!.id, s.id]
      );
      copiedItems += ins.rowCount ?? 0;
    }

    await storeAudit(c, schoolId, input.targetSessionId, 'BOOK', userId, 'SESSION_COPY', 'store_book_sets', null, {
      sourceSessionId: input.sourceSessionId,
      targetSessionId: input.targetSessionId,
      classId: input.classId ?? null,
      copiedSets,
      copiedItems,
      skippedSets,
    });

    return { copiedSets, copiedItems, skippedSets };
  });
}
