/**
 * Zod validation schemas for Book & Stationery and School Uniform Store.
 */
import { z } from 'zod';

export const uuidSchema = z.string().uuid();
export const isoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD');
export const idSchema = z.coerce.number().int().positive();
export const moneySchema = z.coerce.number().finite().min(0).max(99_999_999.99);
export const positiveMoneySchema = z.coerce.number().finite().positive().max(99_999_999.99);

export const storeDomainSchema = z.enum(['BOOK', 'UNIFORM']);
export type StoreDomain = z.infer<typeof storeDomainSchema>;

export const bookCategorySchema = z.enum(['TEXTBOOK', 'WORKBOOK', 'NOTEBOOK', 'STATIONERY', 'OTHER']);
export const uniformSeasonSchema = z.enum(['SUMMER', 'WINTER', 'ALL_SEASON']);
export const uniformGenderSchema = z.enum(['BOYS', 'GIRLS', 'UNISEX']);
export const paymentModeSchema = z.enum(['CASH', 'UPI', 'CARD', 'BANK_TRANSFER', 'CHEQUE', 'OTHER']);
export type StorePaymentMode = z.infer<typeof paymentModeSchema>;

// ---------- Books Master ----------
export const createBookSetSchema = z.object({
  sessionId: uuidSchema,
  classId: uuidSchema,
  name: z.string().trim().min(1).max(150),
  description: z.string().trim().max(500).optional().nullable(),
  isActive: z.boolean().optional().default(true),
});

export const updateBookSetSchema = z.object({
  name: z.string().trim().min(1).max(150).optional(),
  description: z.string().trim().max(500).optional().nullable(),
  isActive: z.boolean().optional(),
});

export const createBookItemSchema = z.object({
  category: bookCategorySchema,
  itemName: z.string().trim().min(1).max(200),
  publisherOrBrand: z.string().trim().max(150).optional().nullable(),
  isbnOrSku: z.string().trim().max(80).optional().nullable(),
  unitPrice: moneySchema,
  defaultQty: z.coerce.number().int().positive().max(500).optional().default(1),
  isOptional: z.boolean().optional(),
  isActive: z.boolean().optional().default(true),
  trackStock: z.boolean().optional().default(false),
  stockQty: z.coerce.number().int().min(0).optional().nullable(),
  lowStockThreshold: z.coerce.number().int().min(0).optional().nullable(),
  sortOrder: z.coerce.number().int().min(0).max(10000).optional().default(0),
});

export const updateBookItemSchema = createBookItemSchema.partial();

export const copySessionSchema = z.object({
  sourceSessionId: uuidSchema,
  targetSessionId: uuidSchema,
  classId: uuidSchema.optional(),
});

// ---------- Uniforms Master ----------
export const createUniformItemSchema = z.object({
  sessionId: uuidSchema,
  classId: uuidSchema.optional().nullable(),
  season: uniformSeasonSchema,
  itemName: z.string().trim().min(1).max(200),
  gender: uniformGenderSchema.optional().default('UNISEX'),
  description: z.string().trim().max(500).optional().nullable(),
  isActive: z.boolean().optional().default(true),
  sortOrder: z.coerce.number().int().min(0).max(10000).optional().default(0),
});

export const updateUniformItemSchema = z.object({
  classId: uuidSchema.optional().nullable(),
  season: uniformSeasonSchema.optional(),
  itemName: z.string().trim().min(1).max(200).optional(),
  gender: uniformGenderSchema.optional(),
  description: z.string().trim().max(500).optional().nullable(),
  isActive: z.boolean().optional(),
  sortOrder: z.coerce.number().int().min(0).max(10000).optional(),
});

export const createUniformVariantSchema = z.object({
  sizeLabel: z.string().trim().min(1).max(40),
  isFreeSize: z.boolean().optional().default(false),
  sku: z.string().trim().max(80).optional().nullable(),
  unitPrice: moneySchema,
  isActive: z.boolean().optional().default(true),
  trackStock: z.boolean().optional().default(false),
  stockQty: z.coerce.number().int().min(0).optional().nullable(),
  lowStockThreshold: z.coerce.number().int().min(0).optional().nullable(),
  sortOrder: z.coerce.number().int().min(0).max(10000).optional().default(0),
});

export const updateUniformVariantSchema = createUniformVariantSchema.partial();

// ---------- Sales & Payments ----------
export const paymentEntrySchema = z.object({
  paymentDate: isoDateSchema.optional(),
  paymentMode: paymentModeSchema,
  amount: positiveMoneySchema,
  referenceNo: z.string().trim().max(100).optional().nullable(),
  bankName: z.string().trim().max(120).optional().nullable(),
  remarks: z.string().trim().max(500).optional().nullable(),
});

export const createSaleSchema = z.object({
  sessionId: uuidSchema,
  studentId: uuidSchema,
  saleDate: isoDateSchema.optional(),
  items: z
    .array(
      z.object({
        // For BOOK sales pass bookItemId; for UNIFORM sales pass uniformItemId + uniformVariantId
        bookItemId: idSchema.optional(),
        uniformItemId: idSchema.optional(),
        uniformVariantId: idSchema.optional(),
        qty: z.coerce.number().int().positive().max(100),
      })
    )
    .min(1, 'At least one item is required')
    .max(200),
  discountAmount: moneySchema.optional().default(0),
  discountReason: z.string().trim().max(300).optional().nullable(),
  remarks: z.string().trim().max(500).optional().nullable(),
  idempotencyKey: z.string().trim().min(1).max(100).optional(),
  payment: paymentEntrySchema.optional().nullable(),
});

export const addPaymentSchema = paymentEntrySchema.extend({
  idempotencyKey: z.string().trim().min(1).max(100).optional(),
});

export const cancelSaleSchema = z.object({
  reason: z.string().trim().min(2, 'Cancellation reason is required').max(500),
});

// ---------- Queries & Report Filters ----------
export const salesListQuerySchema = z.object({
  sessionId: uuidSchema.optional(),
  studentId: uuidSchema.optional(),
  classId: uuidSchema.optional(),
  sectionId: uuidSchema.optional(),
  fromDate: isoDateSchema.optional(),
  toDate: isoDateSchema.optional(),
  status: z.enum(['ACTIVE', 'CANCELLED', 'ALL']).optional().default('ALL'),
  paymentMode: paymentModeSchema.optional(),
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().positive().optional().default(1),
  limit: z.coerce.number().int().positive().max(100).optional().default(25),
});

export const reportFilterQuerySchema = z.object({
  sessionId: uuidSchema.optional(),
  fromDate: isoDateSchema.optional(),
  toDate: isoDateSchema.optional(),
  classId: uuidSchema.optional(),
  sectionId: uuidSchema.optional(),
  itemName: z.string().trim().max(150).optional(),
  category: z.string().trim().max(30).optional(),
  paymentMode: paymentModeSchema.optional(),
  status: z.enum(['ACTIVE', 'CANCELLED', 'ALL']).optional().default('ACTIVE'),
});
