/**
 * Book & Stationery and School Uniform Store API router.
 * Mounted at /api/v1/store in backend/src/app.ts.
 *
 * Every endpoint enforces:
 *  - authenticateToken + requireRole(['ADMIN'])
 *  - School-level opt-in module toggle (`book_store` / `uniform_store`, default OFF)
 *  - Independent per-action RBAC key (`store:book:*` / `store:uniform:*`, default OFF)
 *  - Strict school_id tenant scoping
 */
import { Router, Request } from 'express';
import { authenticateToken } from '../../middlewares/auth.middleware';
import { requireRole } from '../../middlewares/rbac.middleware';
import { feeErrorHandler, h, ok, me, badRequest } from '../fees/fee.lib';
import { STORE_PERM, requireStorePermission, userHasStorePerm } from './store.permissions';
import {
  idSchema,
  uuidSchema,
  createBookSetSchema,
  updateBookSetSchema,
  createBookItemSchema,
  updateBookItemSchema,
  copySessionSchema,
  createUniformItemSchema,
  updateUniformItemSchema,
  createUniformVariantSchema,
  updateUniformVariantSchema,
  createSaleSchema,
  addPaymentSchema,
  cancelSaleSchema,
  salesListQuerySchema,
  reportFilterQuerySchema,
  StoreDomain,
} from './store.schemas';
import {
  listBookSets,
  getBookSetById,
  getApplicableBookSetsForStudent,
  createBookSet,
  updateBookSet,
  addBookItem,
  updateBookItem,
  copyBookMasterAcrossSessions,
} from './store.books.service';
import {
  listUniformItems,
  getApplicableUniformsForStudent,
  createUniformItem,
  updateUniformItem,
  addUniformVariant,
  updateUniformVariant,
  copyUniformMasterAcrossSessions,
} from './store.uniforms.service';
import {
  createSale,
  addSalePayment,
  cancelSale,
  getSaleDetail,
  listSales,
  recordReceiptReprint,
} from './store.sales.service';
import { generateStoreReport } from './store.reports.service';
import { renderSaleReceiptPdf, renderReportExcel, renderReportPdf } from './store.exports';

const router = Router();
router.use(authenticateToken, requireRole(['ADMIN']) as any);

function readIdempotencyKey(req: Request, bodyKey?: string): string | undefined {
  if (bodyKey) return bodyKey;
  const hdr = req.headers['idempotency-key'];
  if (typeof hdr === 'string' && hdr.trim()) return hdr.trim().slice(0, 100);
  return undefined;
}

// ===========================================================================
// 1. BOOK & STATIONERY MASTER
// ===========================================================================
router.get(
  '/books/sets',
  requireStorePermission(STORE_PERM.BOOK_MASTER_VIEW, STORE_PERM.BOOK_SALE_CREATE),
  h(async (req, res) => {
    const { schoolId } = me(req);
    const sessionId = req.query.sessionId ? uuidSchema.parse(req.query.sessionId) : undefined;
    const classId = req.query.classId ? uuidSchema.parse(req.query.classId) : undefined;
    const includeInactive = req.query.includeInactive === 'true';
    ok(res, await listBookSets(schoolId, { sessionId, classId, includeInactive }));
  })
);

router.get(
  '/books/sets/:setId',
  requireStorePermission(STORE_PERM.BOOK_MASTER_VIEW, STORE_PERM.BOOK_SALE_CREATE),
  h(async (req, res) => {
    const { schoolId } = me(req);
    ok(res, await getBookSetById(schoolId, idSchema.parse(req.params.setId)));
  })
);

router.get(
  '/books/applicable/:studentId',
  requireStorePermission(STORE_PERM.BOOK_SALE_CREATE, STORE_PERM.BOOK_MASTER_VIEW),
  h(async (req, res) => {
    const { schoolId } = me(req);
    const studentId = uuidSchema.parse(req.params.studentId);
    const sessionId = uuidSchema.parse(req.query.sessionId);
    ok(res, await getApplicableBookSetsForStudent(schoolId, studentId, sessionId));
  })
);

router.post(
  '/books/sets',
  requireStorePermission(STORE_PERM.BOOK_MASTER_EDIT),
  h(async (req, res) => {
    const { schoolId, userId } = me(req);
    ok(res, await createBookSet(schoolId, userId, createBookSetSchema.parse(req.body)), 201);
  })
);

router.put(
  '/books/sets/:setId',
  requireStorePermission(STORE_PERM.BOOK_MASTER_EDIT),
  h(async (req, res) => {
    const { schoolId, userId } = me(req);
    ok(res, await updateBookSet(schoolId, userId, idSchema.parse(req.params.setId), updateBookSetSchema.parse(req.body)));
  })
);

router.post(
  '/books/sets/:setId/items',
  requireStorePermission(STORE_PERM.BOOK_MASTER_EDIT),
  h(async (req, res) => {
    const { schoolId, userId } = me(req);
    ok(res, await addBookItem(schoolId, userId, idSchema.parse(req.params.setId), createBookItemSchema.parse(req.body)), 201);
  })
);

router.put(
  '/books/items/:itemId',
  requireStorePermission(STORE_PERM.BOOK_MASTER_EDIT),
  h(async (req, res) => {
    const { schoolId, userId } = me(req);
    ok(res, await updateBookItem(schoolId, userId, idSchema.parse(req.params.itemId), updateBookItemSchema.parse(req.body)));
  })
);

router.post(
  '/books/copy-session',
  requireStorePermission(STORE_PERM.BOOK_MASTER_EDIT),
  h(async (req, res) => {
    const { schoolId, userId } = me(req);
    ok(res, await copyBookMasterAcrossSessions(schoolId, userId, copySessionSchema.parse(req.body)));
  })
);

// ===========================================================================
// 2. SCHOOL UNIFORM MASTER
// ===========================================================================
router.get(
  '/uniforms/items',
  requireStorePermission(STORE_PERM.UNIFORM_MASTER_VIEW, STORE_PERM.UNIFORM_SALE_CREATE),
  h(async (req, res) => {
    const { schoolId } = me(req);
    const sessionId = req.query.sessionId ? uuidSchema.parse(req.query.sessionId) : undefined;
    const classId = req.query.classId ? uuidSchema.parse(req.query.classId) : undefined;
    const season = req.query.season ? String(req.query.season) : undefined;
    const includeInactive = req.query.includeInactive === 'true';
    ok(res, await listUniformItems(schoolId, { sessionId, classId, season, includeInactive }));
  })
);

router.get(
  '/uniforms/applicable/:studentId',
  requireStorePermission(STORE_PERM.UNIFORM_SALE_CREATE, STORE_PERM.UNIFORM_MASTER_VIEW),
  h(async (req, res) => {
    const { schoolId } = me(req);
    const studentId = uuidSchema.parse(req.params.studentId);
    const sessionId = uuidSchema.parse(req.query.sessionId);
    ok(res, await getApplicableUniformsForStudent(schoolId, studentId, sessionId));
  })
);

router.post(
  '/uniforms/items',
  requireStorePermission(STORE_PERM.UNIFORM_MASTER_EDIT),
  h(async (req, res) => {
    const { schoolId, userId } = me(req);
    ok(res, await createUniformItem(schoolId, userId, createUniformItemSchema.parse(req.body)), 201);
  })
);

router.put(
  '/uniforms/items/:itemId',
  requireStorePermission(STORE_PERM.UNIFORM_MASTER_EDIT),
  h(async (req, res) => {
    const { schoolId, userId } = me(req);
    ok(res, await updateUniformItem(schoolId, userId, idSchema.parse(req.params.itemId), updateUniformItemSchema.parse(req.body)));
  })
);

router.post(
  '/uniforms/items/:itemId/variants',
  requireStorePermission(STORE_PERM.UNIFORM_MASTER_EDIT),
  h(async (req, res) => {
    const { schoolId, userId } = me(req);
    ok(res, await addUniformVariant(schoolId, userId, idSchema.parse(req.params.itemId), createUniformVariantSchema.parse(req.body)), 201);
  })
);

router.put(
  '/uniforms/variants/:variantId',
  requireStorePermission(STORE_PERM.UNIFORM_MASTER_EDIT),
  h(async (req, res) => {
    const { schoolId, userId } = me(req);
    ok(res, await updateUniformVariant(schoolId, userId, idSchema.parse(req.params.variantId), updateUniformVariantSchema.parse(req.body)));
  })
);

router.post(
  '/uniforms/copy-session',
  requireStorePermission(STORE_PERM.UNIFORM_MASTER_EDIT),
  h(async (req, res) => {
    const { schoolId, userId } = me(req);
    ok(res, await copyUniformMasterAcrossSessions(schoolId, userId, copySessionSchema.parse(req.body)));
  })
);

// ===========================================================================
// 3. SALES, PAYMENTS, RECEIPTS & CANCELLATIONS (BOOK & UNIFORM)
// ===========================================================================
function mountSaleRoutes(prefix: string, domain: StoreDomain) {
  const perms =
    domain === 'BOOK'
      ? {
          create: STORE_PERM.BOOK_SALE_CREATE,
          view: STORE_PERM.BOOK_SALES_VIEW,
          pay: STORE_PERM.BOOK_PAYMENT,
          cancel: STORE_PERM.BOOK_SALE_CANCEL,
        }
      : {
          create: STORE_PERM.UNIFORM_SALE_CREATE,
          view: STORE_PERM.UNIFORM_SALES_VIEW,
          pay: STORE_PERM.UNIFORM_PAYMENT,
          cancel: STORE_PERM.UNIFORM_SALE_CANCEL,
        };

  router.post(
    `/${prefix}/sales`,
    requireStorePermission(perms.create),
    h(async (req, res) => {
      const { schoolId, userId } = me(req);
      const parsed = createSaleSchema.parse(req.body);
      const idempotencyKey = readIdempotencyKey(req, parsed.idempotencyKey);
      const data = await createSale(schoolId, userId, domain, { ...parsed, idempotencyKey });
      ok(res, data, 201);
    })
  );

  router.get(
    `/${prefix}/sales`,
    requireStorePermission(perms.view),
    h(async (req, res) => {
      const { schoolId } = me(req);
      const filters = salesListQuerySchema.parse(req.query);
      ok(res, await listSales(schoolId, domain, filters));
    })
  );

  router.get(
    `/${prefix}/sales/:saleId`,
    requireStorePermission(perms.view, perms.pay),
    h(async (req, res) => {
      const { schoolId } = me(req);
      ok(res, await getSaleDetail(schoolId, domain, idSchema.parse(req.params.saleId)));
    })
  );

  router.post(
    `/${prefix}/sales/:saleId/payments`,
    requireStorePermission(perms.pay),
    h(async (req, res) => {
      const { schoolId, userId } = me(req);
      const parsed = addPaymentSchema.parse(req.body);
      const idempotencyKey = readIdempotencyKey(req, parsed.idempotencyKey);
      ok(res, await addSalePayment(schoolId, userId, domain, idSchema.parse(req.params.saleId), { ...parsed, idempotencyKey }));
    })
  );

  router.post(
    `/${prefix}/sales/:saleId/cancel`,
    requireStorePermission(perms.cancel),
    h(async (req, res) => {
      const { schoolId, userId } = me(req);
      const { reason } = cancelSaleSchema.parse(req.body);
      ok(res, await cancelSale(schoolId, userId, domain, idSchema.parse(req.params.saleId), reason));
    })
  );

  router.get(
    `/${prefix}/sales/:saleId/receipt.pdf`,
    requireStorePermission(perms.view, perms.pay),
    h(async (req, res) => {
      const { schoolId, userId } = me(req);
      const saleId = idSchema.parse(req.params.saleId);
      const isReprint = req.query.reprint === 'true';
      const sale = await getSaleDetail(schoolId, domain, saleId);
      if (isReprint) {
        await recordReceiptReprint(schoolId, userId, domain, saleId);
      }
      const pdfBytes = await renderSaleReceiptPdf(sale, isReprint);
      const filename = `${String(sale.receipt_code).replace(/[^A-Za-z0-9_-]/g, '_')}.pdf`;
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
      res.send(Buffer.from(pdfBytes));
    })
  );
}

mountSaleRoutes('books', 'BOOK');
mountSaleRoutes('uniforms', 'UNIFORM');

// ===========================================================================
// 4. REPORTS & EXPORTS (EXCEL / PDF)
// ===========================================================================
async function sendReportResponse(res: any, report: any, title: string, format: string, baseName: string) {
  if (format === 'xlsx' || format === 'excel') {
    const buf = await renderReportExcel(report, title);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${baseName}.xlsx"`);
    res.send(buf);
    return;
  }
  if (format === 'pdf') {
    const pdf = await renderReportPdf(report, title);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${baseName}.pdf"`);
    res.send(Buffer.from(pdf));
    return;
  }
  ok(res, report);
}

router.get(
  '/reports/books',
  requireStorePermission(STORE_PERM.BOOK_REPORTS),
  h(async (req, res) => {
    const { schoolId } = me(req);
    const filters = reportFilterQuerySchema.parse(req.query);
    const format = String(req.query.format || 'json').toLowerCase();
    const report = await generateStoreReport(schoolId, ['BOOK'], filters);
    await sendReportResponse(res, report, 'Book & Stationery Sales Report', format, 'book_sales_report');
  })
);

router.get(
  '/reports/uniforms',
  requireStorePermission(STORE_PERM.UNIFORM_REPORTS),
  h(async (req, res) => {
    const { schoolId } = me(req);
    const filters = reportFilterQuerySchema.parse(req.query);
    const format = String(req.query.format || 'json').toLowerCase();
    const report = await generateStoreReport(schoolId, ['UNIFORM'], filters);
    await sendReportResponse(res, report, 'School Uniform Sales Report', format, 'uniform_sales_report');
  })
);

router.get(
  '/reports/combined',
  requireStorePermission(STORE_PERM.BOOK_REPORTS, STORE_PERM.UNIFORM_REPORTS),
  h(async (req, res) => {
    const { schoolId } = me(req);
    const filters = reportFilterQuerySchema.parse(req.query);
    const format = String(req.query.format || 'json').toLowerCase();

    // Strictly scope data to the domain(s) this user is permitted to report on
    const canBook = await userHasStorePerm(req, STORE_PERM.BOOK_REPORTS);
    const canUniform = await userHasStorePerm(req, STORE_PERM.UNIFORM_REPORTS);
    const domains: StoreDomain[] = [];
    if (canBook) domains.push('BOOK');
    if (canUniform) domains.push('UNIFORM');
    if (domains.length === 0) throw badRequest('NO_REPORT_ACCESS', 'No report domain is enabled or permitted');

    const report = await generateStoreReport(schoolId, domains, filters);
    await sendReportResponse(res, report, 'Book & Uniform Combined Report', format, 'store_combined_report');
  })
);

router.use(feeErrorHandler);

export default router;
