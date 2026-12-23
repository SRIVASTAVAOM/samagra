import { EventEmitter } from 'events';
import type { Request, Response } from 'express';
import type { Pool, PoolClient } from 'pg';
import {
  BulkImportTracer,
  bulkImportMetricsMiddleware,
  getActiveBulkImportTracer,
} from '../src/utils/bulkImportTracer';
import { logger } from '../src/utils/logger';

describe('BulkImportTracer', () => {
  let infoSpy: jest.SpyInstance;
  let warnSpy: jest.SpyInstance;
  let errorSpy: jest.SpyInstance;

  beforeEach(() => {
    infoSpy = jest.spyOn(logger, 'info').mockImplementation(() => logger);
    warnSpy = jest.spyOn(logger, 'warn').mockImplementation(() => logger);
    errorSpy = jest.spyOn(logger, 'error').mockImplementation(() => logger);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('emits structured entry, mid-batch memory checkpoint, chunk, pool acquire, and summary logs without altering query behavior', async () => {
    const tracer = new BulkImportTracer({
      requestId: 'req-test-1',
      entity: 'students',
      schoolId: 'school-1',
      payloadBytes: 2 * 1024 * 1024,
      rowCount: 4,
      chunkSize: 2,
      slowQueryMs: 5000,
    });

    tracer.emitEntry();

    const fakeClient = {
      query: jest.fn(async (sql: string, values?: unknown[]) => {
        if (sql.includes('FAIL')) {
          const err: any = new Error('duplicate key value');
          err.code = '23505';
          throw err;
        }
        return { rows: [{ id: 'row-id' }], rowCount: 1, sql, values };
      }),
      release: jest.fn(),
    } as unknown as PoolClient;

    const fakePool = {
      totalCount: 5,
      idleCount: 3,
      waitingCount: 1,
      connect: jest.fn(async () => fakeClient),
    } as unknown as Pool;

    const wrappedClient = await tracer.acquireClient(fakePool);
    await wrappedClient.query('BEGIN');

    for (let i = 1; i <= 4; i++) {
      tracer.startRow(i);
      if (i === 1) {
        await tracer.measureBcrypt(async () => 'hashed', 'student_password');
      } else {
        tracer.recordBcryptCacheHit();
      }
      const res = await wrappedClient.query(
        'INSERT INTO users (school_id) VALUES ($1) RETURNING id',
        ['school-1']
      );
      expect(res.rows[0].id).toBe('row-id');
      await wrappedClient.query('SELECT id FROM student_profiles WHERE id = $1', [i]);
      tracer.endRow(i);
    }

    await wrappedClient.query('COMMIT');
    tracer.setOutcomeCounts({ created: 4, updated: 0 });
    tracer.finish({ status: 'ok', http_status: 200 });

    const loggedPayloads = infoSpy.mock.calls.map((c) => c[0] as Record<string, any>);
    const entry = loggedPayloads.find((p) => p.event === 'bulk_import.entry');
    expect(entry).toMatchObject({
      request_id: 'req-test-1',
      entity: 'students',
      payload_mb: 2,
      row_count: 4,
    });
    expect(entry?.memory?.heap_used_mb).toBeGreaterThan(0);

    const poolAcquire = loggedPayloads.find((p) => p.event === 'bulk_import.pool_acquire');
    expect(poolAcquire).toMatchObject({
      event: 'bulk_import.pool_acquire',
      pool_stats_before: { total_count: 5, idle_count: 3, waiting_count: 1 },
    });
    expect(typeof poolAcquire?.acquire_ms).toBe('number');

    const midCheckpoint = loggedPayloads.find(
      (p) => p.event === 'bulk_import.memory_checkpoint' && p.stage === 'mid-batch'
    );
    expect(midCheckpoint).toBeDefined();
    expect(midCheckpoint?.rows_processed).toBe(2);

    const chunks = loggedPayloads.filter((p) => p.event === 'bulk_import.chunk');
    expect(chunks).toHaveLength(2);
    expect(chunks[0]).toMatchObject({ chunk_index: 1, start_row: 1, end_row: 2, rows: 2 });
    expect(chunks[1]).toMatchObject({ chunk_index: 2, start_row: 3, end_row: 4, rows: 2 });

    const summary = loggedPayloads.find((p) => p.event === 'bulk_import.summary');
    expect(summary).toMatchObject({
      status: 'ok',
      http_status: 200,
      row_count: 4,
      rows_processed: 4,
      created: 4,
      updated: 0,
      counts: {
        bcrypt_calls: 1,
        bcrypt_cache_hits: 3,
        db_insert_queries: 4,
        db_select_queries: 4,
        chunks_completed: 2,
        error_count: 0,
      },
    });
    expect(summary?.memory?.start?.heap_used_mb).toBeGreaterThan(0);
    expect(summary?.memory?.mid?.heap_used_mb).toBeGreaterThan(0);
    expect(summary?.memory?.end?.heap_used_mb).toBeGreaterThan(0);
    expect(typeof summary?.timings_ms?.bcrypt_ms).toBe('number');
    expect(typeof summary?.timings_ms?.db_insert_ms).toBe('number');
    expect(typeof summary?.timings_ms?.total_ms).toBe('number');

    // Original query args passed through unchanged
    expect(fakeClient.query).toHaveBeenCalledWith(
      'INSERT INTO users (school_id) VALUES ($1) RETURNING id',
      ['school-1']
    );
    expect(warnSpy).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it('traps non-fatal row errors with code, message, and row_index without crashing', async () => {
    const tracer = new BulkImportTracer({
      requestId: 'req-err-1',
      entity: 'staff',
      payloadBytes: 512,
      rowCount: 2,
    });

    const outcome = await tracer.trapNonFatal(
      { row_index: 2, phase: 'staff_row', stage: 'insert_user' },
      async () => {
        const err: any = new Error('unique violation on email');
        err.code = '23505';
        throw err;
      }
    );

    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      expect(outcome.error.row_index).toBe(2);
      expect(outcome.error.error_code).toBe('23505');
      expect(outcome.error.error_message).toBe('unique violation on email');
    }

    tracer.finish({ status: 'ok', http_status: 200 });
    expect(errorSpy).toHaveBeenCalledTimes(1);
    expect(errorSpy.mock.calls[0][0]).toMatchObject({
      event: 'bulk_import.error',
      row_index: 2,
      phase: 'staff_row',
      stage: 'insert_user',
      error_code: '23505',
      error_message: 'unique violation on email',
    });

    const summary = infoSpy.mock.calls
      .map((c) => c[0] as Record<string, any>)
      .find((p) => p.event === 'bulk_import.summary');
    expect(summary?.counts?.error_count).toBe(1);
    expect(summary?.errors?.[0]?.row_index).toBe(2);
  });

  it('propagates request-scoped tracer via AsyncLocalStorage middleware and finishes on res.finish', () => {
    const middleware = bulkImportMetricsMiddleware('students');
    const req = {
      id: 'mw-req-1',
      headers: { 'content-length': '1048576' },
      body: { students: [{ name: 'A' }, { name: 'B' }, { name: 'C' }] },
      user: { schoolId: 'school-mw' },
    } as unknown as Request;

    const res = Object.assign(new EventEmitter(), { statusCode: 200 }) as unknown as Response;

    let insideTracer: BulkImportTracer | undefined;
    middleware(req, res, () => {
      insideTracer = getActiveBulkImportTracer();
    });

    expect(insideTracer).toBeInstanceOf(BulkImportTracer);
    expect(insideTracer?.rowCount).toBe(3);
    expect(insideTracer?.payloadMb).toBe(1);

    res.emit('finish');

    const summary = infoSpy.mock.calls
      .map((c) => c[0] as Record<string, any>)
      .find((p) => p.event === 'bulk_import.summary');
    expect(summary).toMatchObject({
      request_id: 'mw-req-1',
      entity: 'students',
      school_id: 'school-mw',
      status: 'ok',
      http_status: 200,
      row_count: 3,
      payload_mb: 1,
    });
  });
});
