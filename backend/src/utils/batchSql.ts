/**
 * Small helpers for safe, chunked set-based SQL writes in PostgreSQL.
 * Keeps bind parameter counts well below PostgreSQL's 65,535 parameter limit.
 */

export const DEFAULT_BATCH_CHUNK_SIZE = 250;

export function chunkArray<T>(items: readonly T[], chunkSize = DEFAULT_BATCH_CHUNK_SIZE): T[][] {
  if (items.length === 0) return [];
  const size = Math.max(1, Math.floor(chunkSize));
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

/**
 * Generates a parameterized multi-row VALUES clause:
 *   ($1, $2::jsonb), ($3, $4::jsonb), ...
 *
 * @param rowCount Number of rows in the chunk
 * @param colCount Number of parameters per row
 * @param casts Optional per-column SQL type casts (e.g. `['', '::uuid', '::jsonb']`)
 * @param startIndex 1-based starting parameter index (default 1)
 */
export function buildMultiRowValues(
  rowCount: number,
  colCount: number,
  casts: readonly string[] = [],
  startIndex = 1
): string {
  const rows: string[] = [];
  let idx = startIndex;
  for (let r = 0; r < rowCount; r++) {
    const cols: string[] = [];
    for (let c = 0; c < colCount; c++) {
      const cast = casts[c] ?? '';
      cols.push(`$${idx++}${cast}`);
    }
    rows.push(`(${cols.join(', ')})`);
  }
  return rows.join(', ');
}
