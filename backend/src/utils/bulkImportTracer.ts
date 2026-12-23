import { AsyncLocalStorage } from 'async_hooks';
import type { NextFunction, Request, Response } from 'express';
import type { Pool, PoolClient, QueryResult, QueryResultRow } from 'pg';
import { logger } from './logger';

export type BulkImportEntity = 'students' | 'staff';

export type DbQueryCategory =
  | 'tx_begin'
  | 'tx_commit'
  | 'tx_rollback'
  | 'insert_user'
  | 'insert_profile'
  | 'insert_role'
  | 'insert_other'
  | 'update_user'
  | 'update_profile'
  | 'delete_other'
  | 'select'
  | 'other';

export interface MemorySnapshotMb {
  heap_used_mb: number;
  heap_total_mb: number;
  rss_mb: number;
  external_mb: number;
}

export interface PoolStatsSnapshot {
  total_count: number;
  idle_count: number;
  waiting_count: number;
}

export interface TrappedImportError {
  row_index: number | null;
  phase: string;
  stage?: string;
  error_code: string;
  error_message: string;
  timestamp: string;
}

export interface BulkImportChunkStat {
  chunk_index: number;
  start_row: number;
  end_row: number;
  rows: number;
  duration_ms: number;
  bcrypt_ms: number;
  db_insert_ms: number;
  db_total_ms: number;
}

export interface BulkImportOutcome {
  status: 'ok' | 'error';
  http_status?: number;
  created?: number;
  updated?: number;
  skipped?: number;
  error?: unknown;
}

interface TracerOptions {
  requestId: string;
  entity: BulkImportEntity;
  schoolId?: string | null;
  payloadBytes: number;
  rowCount: number;
  chunkSize?: number;
  slowQueryMs?: number;
}

const MAX_RECORDED_ERRORS = 50;
const BYTES_PER_MB = 1024 * 1024;
const NS_PER_MS = 1_000_000;

const bulkImportStorage = new AsyncLocalStorage<BulkImportTracer>();

export function getActiveBulkImportTracer(): BulkImportTracer | undefined {
  return bulkImportStorage.getStore();
}

function roundMs(ns: bigint): number {
  return Number((Number(ns) / NS_PER_MS).toFixed(3));
}

function roundMb(bytes: number): number {
  return Number((bytes / BYTES_PER_MB).toFixed(3));
}

function captureMemory(): MemorySnapshotMb {
  const usage = process.memoryUsage();
  return {
    heap_used_mb: roundMb(usage.heapUsed),
    heap_total_mb: roundMb(usage.heapTotal),
    rss_mb: roundMb(usage.rss),
    external_mb: roundMb(usage.external),
  };
}

function capturePoolStats(pool?: Pool): PoolStatsSnapshot | undefined {
  if (!pool) return undefined;
  try {
    return {
      total_count: pool.totalCount,
      idle_count: pool.idleCount,
      waiting_count: pool.waitingCount,
    };
  } catch {
    return undefined;
  }
}

function extractQueryText(queryTextOrConfig: unknown): string {
  if (typeof queryTextOrConfig === 'string') return queryTextOrConfig;
  if (
    queryTextOrConfig &&
    typeof queryTextOrConfig === 'object' &&
    'text' in queryTextOrConfig &&
    typeof (queryTextOrConfig as { text?: unknown }).text === 'string'
  ) {
    return (queryTextOrConfig as { text: string }).text;
  }
  return '';
}

function classifyQuery(sql: string): DbQueryCategory {
  const normalized = sql.trim().replace(/\s+/g, ' ').toUpperCase();
  if (normalized === 'BEGIN' || normalized.startsWith('BEGIN ')) return 'tx_begin';
  if (normalized === 'COMMIT' || normalized.startsWith('COMMIT ')) return 'tx_commit';
  if (normalized === 'ROLLBACK' || normalized.startsWith('ROLLBACK ')) return 'tx_rollback';
  if (normalized.startsWith('INSERT INTO USERS')) return 'insert_user';
  if (
    normalized.startsWith('INSERT INTO STUDENT_PROFILES') ||
    normalized.startsWith('INSERT INTO STAFF_PROFILES')
  ) {
    return 'insert_profile';
  }
  if (normalized.startsWith('INSERT INTO USER_ROLES')) return 'insert_role';
  if (normalized.startsWith('INSERT ')) return 'insert_other';
  if (normalized.startsWith('UPDATE USERS')) return 'update_user';
  if (
    normalized.startsWith('UPDATE STUDENT_PROFILES') ||
    normalized.startsWith('UPDATE STAFF_PROFILES')
  ) {
    return 'update_profile';
  }
  if (normalized.startsWith('DELETE ')) return 'delete_other';
  if (normalized.startsWith('SELECT ')) return 'select';
  return 'other';
}

function isInsertCategory(category: DbQueryCategory): boolean {
  return (
    category === 'insert_user' ||
    category === 'insert_profile' ||
    category === 'insert_role' ||
    category === 'insert_other'
  );
}

function isUpdateCategory(category: DbQueryCategory): boolean {
  return category === 'update_user' || category === 'update_profile';
}

function extractErrorDetails(err: unknown): { code: string; message: string } {
  if (err && typeof err === 'object') {
    const e = err as { code?: unknown; statusCode?: unknown; message?: unknown; name?: unknown };
    const code =
      typeof e.code === 'string' || typeof e.code === 'number'
        ? String(e.code)
        : typeof e.statusCode === 'number'
        ? `HTTP_${e.statusCode}`
        : typeof e.name === 'string'
        ? e.name
        : 'UNKNOWN_ERROR';
    const message = typeof e.message === 'string' ? e.message : String(err);
    return { code, message };
  }
  return { code: 'UNKNOWN_ERROR', message: String(err) };
}

function safeLog(level: 'info' | 'warn' | 'error', payload: Record<string, unknown>, message: string): void {
  try {
    logger[level](payload, message);
  } catch {
    // Observability must never crash the request path.
  }
}

export class BulkImportTracer {
  readonly requestId: string;
  readonly entity: BulkImportEntity;
  schoolId: string | null;
  readonly payloadBytes: number;
  readonly payloadMb: number;
  readonly rowCount: number;
  readonly chunkSize: number;
  readonly slowQueryMs: number;

  private readonly startNs: bigint;
  private readonly memoryStart: MemorySnapshotMb;
  private memoryMid: MemorySnapshotMb | null = null;
  private memoryEnd: MemorySnapshotMb | null = null;
  private poolStatsStart?: PoolStatsSnapshot;
  private poolStatsEnd?: PoolStatsSnapshot;
  private activePool?: Pool;
  private outcomeCounts: { created?: number; updated?: number; skipped?: number } = {};

  private poolAcquireNs: bigint = 0n;
  private bcryptNs: bigint = 0n;
  private bcryptCalls = 0;
  private bcryptCacheHits = 0;

  private dbTotalNs: bigint = 0n;
  private dbTotalCount = 0;
  private dbInsertNs: bigint = 0n;
  private dbInsertCount = 0;
  private dbInsertMaxNs: bigint = 0n;
  private dbUpdateNs: bigint = 0n;
  private dbUpdateCount = 0;
  private dbSelectNs: bigint = 0n;
  private dbSelectCount = 0;
  private dbTxNs: bigint = 0n;
  private dbDeleteNs: bigint = 0n;
  private dbDeleteCount = 0;

  private currentRowIndex: number | null = null;
  private rowsProcessed = 0;
  private chunkIndex = 0;
  private chunkStartRow = 1;
  private chunkStartNs: bigint | null = null;
  private chunkBcryptStartNs: bigint = 0n;
  private chunkDbInsertStartNs: bigint = 0n;
  private chunkDbTotalStartNs: bigint = 0n;
  private readonly chunks: BulkImportChunkStat[] = [];

  private readonly midRowTarget: number;
  private midCheckpointEmitted = false;
  private entryEmitted = false;
  private finished = false;

  private errorCount = 0;
  private readonly errors: TrappedImportError[] = [];

  constructor(options: TracerOptions) {
    this.requestId = options.requestId;
    this.entity = options.entity;
    this.schoolId = options.schoolId ?? null;
    this.payloadBytes = options.payloadBytes;
    this.payloadMb = roundMb(options.payloadBytes);
    this.rowCount = options.rowCount;
    this.chunkSize = Math.max(1, options.chunkSize ?? Number(process.env.BULK_IMPORT_CHUNK_SIZE || 50));
    this.slowQueryMs = Math.max(1, options.slowQueryMs ?? Number(process.env.BULK_IMPORT_SLOW_QUERY_MS || 250));
    this.midRowTarget = Math.max(1, Math.ceil(this.rowCount / 2));
    this.startNs = process.hrtime.bigint();
    this.memoryStart = captureMemory();
  }

  emitEntry(pool?: Pool): void {
    if (this.entryEmitted) return;
    this.entryEmitted = true;
    this.activePool = pool ?? this.activePool;
    this.poolStatsStart = capturePoolStats(this.activePool);
    safeLog(
      'info',
      {
        event: 'bulk_import.entry',
        request_id: this.requestId,
        entity: this.entity,
        school_id: this.schoolId,
        payload_bytes: this.payloadBytes,
        payload_mb: this.payloadMb,
        row_count: this.rowCount,
        chunk_size: this.chunkSize,
        memory: this.memoryStart,
        pool_stats: this.poolStatsStart,
      },
      `Bulk import started (${this.entity}): ${this.rowCount} rows, ${this.payloadMb} MB`
    );
  }

  async acquireClient(pool: Pool): Promise<PoolClient> {
    this.activePool = pool;
    const beforeStats = capturePoolStats(pool);
    if (!this.poolStatsStart) this.poolStatsStart = beforeStats;
    const t0 = process.hrtime.bigint();
    try {
      const client = await pool.connect();
      const dt = process.hrtime.bigint() - t0;
      this.poolAcquireNs += dt;
      safeLog(
        'info',
        {
          event: 'bulk_import.pool_acquire',
          request_id: this.requestId,
          entity: this.entity,
          school_id: this.schoolId,
          acquire_ms: roundMs(dt),
          pool_stats_before: beforeStats,
          pool_stats_after: capturePoolStats(pool),
        },
        `Bulk import DB connection acquired in ${roundMs(dt)} ms`
      );
      return this.wrapClient(client);
    } catch (err) {
      const dt = process.hrtime.bigint() - t0;
      this.poolAcquireNs += dt;
      this.recordError(err, { row_index: null, phase: 'pool_acquire' });
      throw err;
    }
  }

  /**
   * Non-invasive Proxy wrapper around pg.PoolClient.
   * Intercepts query() solely for high-resolution timing and classification.
   * SQL text, values, return values, and thrown errors pass through untouched.
   */
  wrapClient(client: PoolClient): PoolClient {
    const tracer = this;
    return new Proxy(client, {
      get(target, prop, receiver) {
        if (prop !== 'query') {
          const value = Reflect.get(target, prop, receiver);
          return typeof value === 'function' ? value.bind(target) : value;
        }
        return (...args: unknown[]): unknown => {
          const sql = extractQueryText(args[0]);
          const category = classifyQuery(sql);
          const t0 = process.hrtime.bigint();
          const recordTiming = (failed: boolean, err?: unknown) => {
            const dt = process.hrtime.bigint() - t0;
            tracer.dbTotalNs += dt;
            tracer.dbTotalCount += 1;

            if (isInsertCategory(category)) {
              tracer.dbInsertNs += dt;
              tracer.dbInsertCount += 1;
              if (dt > tracer.dbInsertMaxNs) tracer.dbInsertMaxNs = dt;
            } else if (isUpdateCategory(category)) {
              tracer.dbUpdateNs += dt;
              tracer.dbUpdateCount += 1;
            } else if (category === 'select') {
              tracer.dbSelectNs += dt;
              tracer.dbSelectCount += 1;
            } else if (category === 'tx_begin' || category === 'tx_commit' || category === 'tx_rollback') {
              tracer.dbTxNs += dt;
            } else if (category === 'delete_other') {
              tracer.dbDeleteNs += dt;
              tracer.dbDeleteCount += 1;
            }

            const durationMs = roundMs(dt);
            if (durationMs >= tracer.slowQueryMs || category === 'tx_commit' || category === 'tx_rollback') {
              safeLog(
                durationMs >= tracer.slowQueryMs ? 'warn' : 'info',
                {
                  event: 'bulk_import.db_query',
                  request_id: tracer.requestId,
                  entity: tracer.entity,
                  row_index: tracer.currentRowIndex,
                  category,
                  duration_ms: durationMs,
                  failed,
                  ...(failed && err ? { error_code: extractErrorDetails(err).code } : {}),
                },
                `Bulk import DB ${category} ${failed ? 'failed' : 'completed'} in ${durationMs} ms`
              );
            }
          };

          const result = (target.query as (...a: unknown[]) => Promise<QueryResult<QueryResultRow>>)(...args);
          if (result && typeof (result as Promise<unknown>).then === 'function') {
            return (result as Promise<QueryResult<QueryResultRow>>).then(
              (res) => {
                recordTiming(false);
                return res;
              },
              (err) => {
                recordTiming(true, err);
                throw err;
              }
            );
          }
          recordTiming(false);
          return result;
        };
      },
    });
  }

  recordBcryptCacheHit(): void {
    this.bcryptCacheHits += 1;
  }

  async measureBcrypt<T>(fn: () => Promise<T>, label = 'hash'): Promise<T> {
    const t0 = process.hrtime.bigint();
    try {
      return await fn();
    } finally {
      const dt = process.hrtime.bigint() - t0;
      this.bcryptNs += dt;
      this.bcryptCalls += 1;
      const durationMs = roundMs(dt);
      if (durationMs >= 150) {
        safeLog(
          'warn',
          {
            event: 'bulk_import.bcrypt_slow',
            request_id: this.requestId,
            entity: this.entity,
            row_index: this.currentRowIndex,
            label,
            duration_ms: durationMs,
          },
          `Slow bcrypt ${label}: ${durationMs} ms`
        );
      }
    }
  }

  startRow(rowIndex: number): void {
    this.currentRowIndex = rowIndex;
    if (this.chunkStartNs === null) {
      this.chunkStartRow = rowIndex;
      this.chunkStartNs = process.hrtime.bigint();
      this.chunkBcryptStartNs = this.bcryptNs;
      this.chunkDbInsertStartNs = this.dbInsertNs;
      this.chunkDbTotalStartNs = this.dbTotalNs;
    }
  }

  endRow(rowIndex: number): void {
    this.rowsProcessed += 1;
    this.currentRowIndex = null;

    if (!this.midCheckpointEmitted && this.rowsProcessed >= this.midRowTarget && this.rowCount > 1) {
      this.midCheckpointEmitted = true;
      this.memoryMid = captureMemory();
      safeLog(
        'info',
        {
          event: 'bulk_import.memory_checkpoint',
          stage: 'mid-batch',
          request_id: this.requestId,
          entity: this.entity,
          rows_processed: this.rowsProcessed,
          row_count: this.rowCount,
          memory: this.memoryMid,
          heap_delta_from_start_mb: Number((this.memoryMid.heap_used_mb - this.memoryStart.heap_used_mb).toFixed(3)),
          bcrypt_ms_so_far: roundMs(this.bcryptNs),
          db_insert_ms_so_far: roundMs(this.dbInsertNs),
          db_total_ms_so_far: roundMs(this.dbTotalNs),
          pool_stats: capturePoolStats(this.activePool),
        },
        `Bulk import mid-batch checkpoint (${this.rowsProcessed}/${this.rowCount} rows)`
      );
    }

    const isChunkEnd = this.rowsProcessed % this.chunkSize === 0 || this.rowsProcessed >= this.rowCount;
    if (isChunkEnd && this.chunkStartNs !== null) {
      this.chunkIndex += 1;
      const now = process.hrtime.bigint();
      const stat: BulkImportChunkStat = {
        chunk_index: this.chunkIndex,
        start_row: this.chunkStartRow,
        end_row: rowIndex,
        rows: rowIndex - this.chunkStartRow + 1,
        duration_ms: roundMs(now - this.chunkStartNs),
        bcrypt_ms: roundMs(this.bcryptNs - this.chunkBcryptStartNs),
        db_insert_ms: roundMs(this.dbInsertNs - this.chunkDbInsertStartNs),
        db_total_ms: roundMs(this.dbTotalNs - this.chunkDbTotalStartNs),
      };
      this.chunks.push(stat);
      this.chunkStartNs = null;

      safeLog(
        'info',
        {
          event: 'bulk_import.chunk',
          request_id: this.requestId,
          entity: this.entity,
          ...stat,
          memory: captureMemory(),
          pool_stats: capturePoolStats(this.activePool),
        },
        `Bulk import chunk #${stat.chunk_index} (rows ${stat.start_row}-${stat.end_row}): ${stat.duration_ms} ms`
      );
    }
  }

  recordError(err: unknown, context: { row_index: number | null; phase: string; stage?: string }): TrappedImportError {
    const { code, message } = extractErrorDetails(err);
    const entry: TrappedImportError = {
      row_index: context.row_index,
      phase: context.phase,
      stage: context.stage,
      error_code: code,
      error_message: message,
      timestamp: new Date().toISOString(),
    };
    this.errorCount += 1;
    if (this.errors.length < MAX_RECORDED_ERRORS) {
      this.errors.push(entry);
    }
    safeLog(
      'error',
      {
        event: 'bulk_import.error',
        request_id: this.requestId,
        entity: this.entity,
        school_id: this.schoolId,
        ...entry,
      },
      `Bulk import error in ${context.phase}${context.row_index !== null ? ` (row ${context.row_index})` : ''}: [${code}] ${message}`
    );
    return entry;
  }

  /**
   * Reusable non-fatal wrapper for independent row/chunk operations.
   * Note: Do NOT swallow errors that abort an active PostgreSQL transaction
   * unless executing outside a single transaction or using SAVEPOINTs.
   */
  async trapNonFatal<T>(
    context: { row_index: number | null; phase: string; stage?: string },
    fn: () => Promise<T>
  ): Promise<{ ok: true; value: T } | { ok: false; error: TrappedImportError }> {
    try {
      const value = await fn();
      return { ok: true, value };
    } catch (err) {
      return { ok: false, error: this.recordError(err, context) };
    }
  }

  setOutcomeCounts(counts: { created?: number; updated?: number; skipped?: number }): void {
    this.outcomeCounts = { ...this.outcomeCounts, ...counts };
  }

  finish(outcome: BulkImportOutcome): void {
    if (this.finished) return;
    this.finished = true;
    this.memoryEnd = captureMemory();
    this.poolStatsEnd = capturePoolStats(this.activePool);

    const totalNs = process.hrtime.bigint() - this.startNs;
    const totalMs = roundMs(totalNs);
    const bcryptMs = roundMs(this.bcryptNs);
    const dbTotalMs = roundMs(this.dbTotalNs);
    const poolAcquireMs = roundMs(this.poolAcquireNs);
    const otherOverheadMs = Number(Math.max(0, totalMs - bcryptMs - dbTotalMs - poolAcquireMs).toFixed(3));
    const maxChunkMs = this.chunks.reduce((max, c) => Math.max(max, c.duration_ms), 0);
    const avgChunkMs =
      this.chunks.length > 0
        ? Number((this.chunks.reduce((sum, c) => sum + c.duration_ms, 0) / this.chunks.length).toFixed(3))
        : 0;

    if (outcome.status === 'error' && outcome.error && this.errorCount === 0) {
      this.recordError(outcome.error, { row_index: this.currentRowIndex, phase: 'request' });
    }

    safeLog(
      outcome.status === 'error' ? 'error' : 'info',
      {
        event: 'bulk_import.summary',
        request_id: this.requestId,
        entity: this.entity,
        school_id: this.schoolId,
        status: outcome.status,
        http_status: outcome.http_status,
        payload_bytes: this.payloadBytes,
        payload_mb: this.payloadMb,
        row_count: this.rowCount,
        rows_processed: this.rowsProcessed,
        created: outcome.created ?? this.outcomeCounts.created,
        updated: outcome.updated ?? this.outcomeCounts.updated,
        skipped: outcome.skipped ?? this.outcomeCounts.skipped,
        timings_ms: {
          total_ms: totalMs,
          pool_acquire_ms: poolAcquireMs,
          bcrypt_ms: bcryptMs,
          db_insert_ms: roundMs(this.dbInsertNs),
          db_insert_max_ms: roundMs(this.dbInsertMaxNs),
          db_update_ms: roundMs(this.dbUpdateNs),
          db_select_ms: roundMs(this.dbSelectNs),
          db_delete_ms: roundMs(this.dbDeleteNs),
          db_tx_ms: roundMs(this.dbTxNs),
          db_total_ms: dbTotalMs,
          other_overhead_ms: otherOverheadMs,
        },
        counts: {
          bcrypt_calls: this.bcryptCalls,
          bcrypt_cache_hits: this.bcryptCacheHits,
          db_total_queries: this.dbTotalCount,
          db_insert_queries: this.dbInsertCount,
          db_update_queries: this.dbUpdateCount,
          db_select_queries: this.dbSelectCount,
          db_delete_queries: this.dbDeleteCount,
          chunks_completed: this.chunks.length,
          error_count: this.errorCount,
        },
        chunks: {
          chunk_size: this.chunkSize,
          avg_chunk_ms: avgChunkMs,
          max_chunk_ms: maxChunkMs,
        },
        memory: {
          start: this.memoryStart,
          mid: this.memoryMid,
          end: this.memoryEnd,
          heap_delta_mb: Number((this.memoryEnd.heap_used_mb - this.memoryStart.heap_used_mb).toFixed(3)),
          rss_delta_mb: Number((this.memoryEnd.rss_mb - this.memoryStart.rss_mb).toFixed(3)),
        },
        pool_stats: {
          start: this.poolStatsStart,
          end: this.poolStatsEnd,
        },
        errors: this.errors,
        errors_truncated: this.errorCount > this.errors.length,
      },
      `Bulk import ${outcome.status} (${this.entity}): ${this.rowsProcessed}/${this.rowCount} rows in ${totalMs} ms (bcrypt=${bcryptMs} ms, db_insert=${roundMs(this.dbInsertNs)} ms, db_total=${dbTotalMs} ms)`
    );
  }
}

function estimatePayloadBytes(req: Request): number {
  const header = req.headers['content-length'];
  const headerStr = Array.isArray(header) ? header[0] : header;
  if (typeof headerStr === 'string') {
    const parsed = Number.parseInt(headerStr, 10);
    if (Number.isFinite(parsed) && parsed >= 0) return parsed;
  }
  try {
    return req.body !== undefined ? Buffer.byteLength(JSON.stringify(req.body), 'utf8') : 0;
  } catch {
    return 0;
  }
}

function extractRowCount(req: Request, entity: BulkImportEntity): number {
  try {
    const list = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>)[entity] : undefined;
    return Array.isArray(list) ? list.length : 0;
  } catch {
    return 0;
  }
}

/**
 * Drop-in Express middleware for Student/Teacher Bulk Import routes.
 * Initializes a request-scoped BulkImportTracer inside AsyncLocalStorage
 * without altering request validation, service signatures, or responses.
 */
export function bulkImportMetricsMiddleware(entity: BulkImportEntity) {
  return (req: Request, res: Response, next: NextFunction): void => {
    try {
      const reqAny = req as Request & { id?: unknown; user?: { schoolId?: string } };
      const requestId =
        typeof reqAny.id === 'string' && reqAny.id.trim() !== ''
          ? reqAny.id
          : typeof req.headers['x-request-id'] === 'string'
          ? req.headers['x-request-id']
          : 'unknown';

      const tracer = new BulkImportTracer({
        requestId,
        entity,
        schoolId: reqAny.user?.schoolId ?? null,
        payloadBytes: estimatePayloadBytes(req),
        rowCount: extractRowCount(req, entity),
      });

      tracer.emitEntry();

      res.once('finish', () => {
        tracer.finish({
          status: res.statusCode >= 400 ? 'error' : 'ok',
          http_status: res.statusCode,
        });
      });

      bulkImportStorage.run(tracer, () => next());
    } catch {
      next();
    }
  };
}
