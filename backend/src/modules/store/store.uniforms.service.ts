/**
 * School Uniform Master Service:
 * - Class-wise (or all-class NULL) items, Summer/Winter/All-Season categories
 * - Multiple sizes + free-size variants with individual prices
 * - Active/inactive flags & copy across sessions
 * - Applicable items for a student strictly match (class_id = $studentClassId OR class_id IS NULL)
 */
import { feePool, withTx, one, many, own, toPaise, sqlAmt, notFound, badRequest, conflict } from '../fees/fee.lib';
import { storeAudit } from './store.lib';

export async function listUniformItems(
  schoolId: string,
  filters: {
    sessionId?: string;
    classId?: string;
    includeCommonForClass?: boolean;
    season?: string;
    includeInactive?: boolean;
  }
) {
  const params: unknown[] = [schoolId];
  const where: string[] = ['ui.school_id = $1'];
  if (filters.sessionId) {
    params.push(filters.sessionId);
    where.push(`ui.session_id = $${params.length}`);
  }
  if (filters.classId) {
    params.push(filters.classId);
    if (filters.includeCommonForClass) {
      where.push(`(ui.class_id = $${params.length} OR ui.class_id IS NULL)`);
    } else {
      where.push(`ui.class_id = $${params.length}`);
    }
  }
  if (filters.season) {
    params.push(filters.season);
    where.push(`ui.season = $${params.length}`);
  }
  if (!filters.includeInactive) {
    where.push('ui.is_active = TRUE');
  }

  const items = await many(
    feePool,
    `SELECT ui.*, c.name AS class_name, ay.label AS session_label
     FROM store_uniform_items ui
     LEFT JOIN classes c ON c.id = ui.class_id
     JOIN academic_years ay ON ay.id = ui.session_id
     WHERE ${where.join(' AND ')}
     ORDER BY ui.season, ui.sort_order, ui.item_name`,
    params
  );

  if (items.length === 0) return [];

  const itemIds = items.map((i) => i.id);
  const variants = await many(
    feePool,
    `SELECT * FROM store_uniform_variants
     WHERE school_id = $1 AND uniform_item_id = ANY($2::bigint[])
       ${filters.includeInactive ? '' : 'AND is_active = TRUE'}
     ORDER BY sort_order, size_label`,
    [schoolId, itemIds]
  );

  const byItem = new Map<number, any[]>();
  for (const v of variants) {
    const arr = byItem.get(v.uniform_item_id) ?? [];
    arr.push(v);
    byItem.set(v.uniform_item_id, arr);
  }

  return items.map((it) => ({ ...it, variants: byItem.get(it.id) ?? [] }));
}

export async function getApplicableUniformsForStudent(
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

  if (!student.current_class_id) {
    const items = await many(
      feePool,
      `SELECT ui.*, NULL::text AS class_name, ay.label AS session_label
       FROM store_uniform_items ui
       JOIN academic_years ay ON ay.id = ui.session_id
       WHERE ui.school_id = $1 AND ui.session_id = $2 AND ui.class_id IS NULL AND ui.is_active = TRUE
       ORDER BY ui.season, ui.sort_order, ui.item_name`,
      [schoolId, sessionId]
    );
    return { studentId, classId: null, items };
  }

  const items = await listUniformItems(schoolId, {
    sessionId,
    classId: student.current_class_id,
    includeCommonForClass: true, // Strictly returns (class_id = $studentClassId OR class_id IS NULL)
    includeInactive: false,
  });
  return { studentId, classId: student.current_class_id, items };
}

export async function createUniformItem(
  schoolId: string,
  userId: string,
  input: {
    sessionId: string;
    classId?: string | null;
    season: string;
    itemName: string;
    gender?: string;
    description?: string | null;
    isActive?: boolean;
    sortOrder?: number;
  }
) {
  return withTx(async (c) => {
    await own(c, 'session', input.sessionId, schoolId);
    if (input.classId) await own(c, 'class', input.classId, schoolId);

    const row = await one(
      c,
      `INSERT INTO store_uniform_items (
         school_id, session_id, class_id, season, item_name, gender, description, is_active, sort_order, created_by, updated_by
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10)
       RETURNING *`,
      [
        schoolId,
        input.sessionId,
        input.classId ?? null,
        input.season,
        input.itemName,
        input.gender ?? 'UNISEX',
        input.description ?? null,
        input.isActive ?? true,
        input.sortOrder ?? 0,
        userId,
      ]
    );
    await storeAudit(c, schoolId, input.sessionId, 'UNIFORM', userId, 'MASTER_CREATE', 'store_uniform_items', row.id, {
      itemName: input.itemName,
      season: input.season,
      classId: input.classId ?? null,
    });
    return { ...row, variants: [] };
  });
}

export async function updateUniformItem(
  schoolId: string,
  userId: string,
  itemId: number,
  input: {
    classId?: string | null;
    season?: string;
    itemName?: string;
    gender?: string;
    description?: string | null;
    isActive?: boolean;
    sortOrder?: number;
  }
) {
  return withTx(async (c) => {
    const existing = await one(c, 'SELECT * FROM store_uniform_items WHERE id = $1 AND school_id = $2', [itemId, schoolId]);
    if (!existing) throw notFound('Uniform item');
    if (input.classId) await own(c, 'class', input.classId, schoolId);

    const row = await one(
      c,
      `UPDATE store_uniform_items
       SET class_id = CASE WHEN $1::boolean THEN $2 ELSE class_id END,
           season = COALESCE($3, season),
           item_name = COALESCE($4, item_name),
           gender = COALESCE($5, gender),
           description = CASE WHEN $6::boolean THEN $7 ELSE description END,
           is_active = COALESCE($8, is_active),
           sort_order = COALESCE($9, sort_order),
           updated_by = $10,
           updated_at = now()
       WHERE id = $11 AND school_id = $12
       RETURNING *`,
      [
        input.classId !== undefined,
        input.classId ?? null,
        input.season ?? null,
        input.itemName ?? null,
        input.gender ?? null,
        input.description !== undefined,
        input.description ?? null,
        input.isActive ?? null,
        input.sortOrder ?? null,
        userId,
        itemId,
        schoolId,
      ]
    );
    await storeAudit(c, schoolId, existing.session_id, 'UNIFORM', userId, 'MASTER_EDIT', 'store_uniform_items', itemId, input);
    return row;
  });
}

export async function addUniformVariant(
  schoolId: string,
  userId: string,
  itemId: number,
  input: {
    sizeLabel: string;
    isFreeSize?: boolean;
    sku?: string | null;
    unitPrice: number;
    isActive?: boolean;
    trackStock?: boolean;
    stockQty?: number | null;
    lowStockThreshold?: number | null;
    sortOrder?: number;
  }
) {
  return withTx(async (c) => {
    const item = await one(c, 'SELECT id, session_id FROM store_uniform_items WHERE id = $1 AND school_id = $2', [itemId, schoolId]);
    if (!item) throw notFound('Uniform item');

    const row = await one(
      c,
      `INSERT INTO store_uniform_variants (
         school_id, uniform_item_id, size_label, is_free_size, sku, unit_price,
         is_active, track_stock, stock_qty, low_stock_threshold, sort_order
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       RETURNING *`,
      [
        schoolId,
        itemId,
        input.sizeLabel,
        input.isFreeSize ?? false,
        input.sku ?? null,
        sqlAmt(toPaise(input.unitPrice)),
        input.isActive ?? true,
        input.trackStock ?? false,
        input.stockQty ?? null,
        input.lowStockThreshold ?? null,
        input.sortOrder ?? 0,
      ]
    );
    await storeAudit(c, schoolId, item.session_id, 'UNIFORM', userId, 'MASTER_CREATE', 'store_uniform_variants', row.id, {
      uniformItemId: itemId,
      sizeLabel: input.sizeLabel,
      unitPrice: row.unit_price,
    });
    return row;
  });
}

export async function updateUniformVariant(
  schoolId: string,
  userId: string,
  variantId: number,
  input: Record<string, any>
) {
  return withTx(async (c) => {
    const existing = await one(
      c,
      `SELECT uv.*, ui.session_id
       FROM store_uniform_variants uv
       JOIN store_uniform_items ui ON ui.id = uv.uniform_item_id
       WHERE uv.id = $1 AND uv.school_id = $2`,
      [variantId, schoolId]
    );
    if (!existing) throw notFound('Uniform size variant');

    const row = await one(
      c,
      `UPDATE store_uniform_variants
       SET size_label = COALESCE($1, size_label),
           is_free_size = COALESCE($2, is_free_size),
           sku = CASE WHEN $3::boolean THEN $4 ELSE sku END,
           unit_price = COALESCE($5, unit_price),
           is_active = COALESCE($6, is_active),
           track_stock = COALESCE($7, track_stock),
           stock_qty = CASE WHEN $8::boolean THEN $9 ELSE stock_qty END,
           low_stock_threshold = CASE WHEN $10::boolean THEN $11 ELSE low_stock_threshold END,
           sort_order = COALESCE($12, sort_order),
           updated_at = now()
       WHERE id = $13 AND school_id = $14
       RETURNING *`,
      [
        input.sizeLabel ?? null,
        input.isFreeSize ?? null,
        input.sku !== undefined,
        input.sku ?? null,
        input.unitPrice !== undefined ? sqlAmt(toPaise(input.unitPrice)) : null,
        input.isActive ?? null,
        input.trackStock ?? null,
        input.stockQty !== undefined,
        input.stockQty ?? null,
        input.lowStockThreshold !== undefined,
        input.lowStockThreshold ?? null,
        input.sortOrder ?? null,
        variantId,
        schoolId,
      ]
    );
    await storeAudit(c, schoolId, existing.session_id, 'UNIFORM', userId, 'MASTER_EDIT', 'store_uniform_variants', variantId, input);
    return row;
  });
}

export async function copyUniformMasterAcrossSessions(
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
      classFilter = `AND (class_id = $${params.length} OR class_id IS NULL)`;
    }

    const srcItems = await many(
      c,
      `SELECT * FROM store_uniform_items
       WHERE school_id = $1 AND session_id = $2 AND is_active = TRUE ${classFilter}
       ORDER BY id`,
      params
    );
    if (srcItems.length === 0) {
      throw conflict('NO_SOURCE_DATA', 'No active uniform items found in the source session to copy');
    }

    let copiedItems = 0;
    let copiedVariants = 0;
    let skippedItems = 0;

    for (const it of srcItems) {
      const exists = await one(
        c,
        `SELECT id FROM store_uniform_items
         WHERE school_id = $1 AND session_id = $2
           AND COALESCE(class_id, '00000000-0000-0000-0000-000000000000'::uuid) = COALESCE($3::uuid, '00000000-0000-0000-0000-000000000000'::uuid)
           AND season = $4 AND lower(item_name) = lower($5)`,
        [schoolId, input.targetSessionId, it.class_id, it.season, it.item_name]
      );
      if (exists) {
        skippedItems += 1;
        continue;
      }

      const newItem = await one<{ id: number }>(
        c,
        `INSERT INTO store_uniform_items (
           school_id, session_id, class_id, season, item_name, gender, description, is_active, sort_order, created_by, updated_by
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,TRUE,$8,$9,$9)
         RETURNING id`,
        [schoolId, input.targetSessionId, it.class_id, it.season, it.item_name, it.gender, it.description, it.sort_order, userId]
      );
      copiedItems += 1;

      const ins = await c.query(
        `INSERT INTO store_uniform_variants (
           school_id, uniform_item_id, size_label, is_free_size, sku, unit_price,
           is_active, track_stock, stock_qty, low_stock_threshold, sort_order
         )
         SELECT $1, $2, size_label, is_free_size, sku, unit_price,
                is_active, track_stock, NULL, low_stock_threshold, sort_order
         FROM store_uniform_variants
         WHERE school_id = $1 AND uniform_item_id = $3 AND is_active = TRUE`,
        [schoolId, newItem!.id, it.id]
      );
      copiedVariants += ins.rowCount ?? 0;
    }

    await storeAudit(c, schoolId, input.targetSessionId, 'UNIFORM', userId, 'SESSION_COPY', 'store_uniform_items', null, {
      sourceSessionId: input.sourceSessionId,
      targetSessionId: input.targetSessionId,
      classId: input.classId ?? null,
      copiedItems,
      copiedVariants,
      skippedItems,
    });

    return { copiedItems, copiedVariants, skippedItems };
  });
}
