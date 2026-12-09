import { pool } from '../../config/db.config';

export type PlatformTicketStatus = 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED';
export type PlatformTicketPriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export interface PlatformTicketFilters {
  schoolId?: string;
  status?: PlatformTicketStatus;
  priority?: PlatformTicketPriority;
  module?: string;
  search?: string;
}

export interface UpdatePlatformTicketInput {
  status?: PlatformTicketStatus;
  super_admin_reply?: string | null;
}

export class SuperAdminRepository {
  static async getPlatformTickets(filters: PlatformTicketFilters) {
    const values: unknown[] = [];
    const where: string[] = [];
    const addFilter = (sql: string, value: unknown) => {
      values.push(value);
      where.push(sql.replace('?', `$${values.length}`));
    };

    if (filters.schoolId) addFilter('t.school_id = ?::uuid', filters.schoolId);
    if (filters.status) addFilter('t.status = ?', filters.status);
    if (filters.priority) addFilter('t.priority = ?', filters.priority);
    if (filters.module) addFilter('t.module_name ILIKE ?', `%${filters.module.trim()}%`);
    if (filters.search) {
      values.push(`%${filters.search.trim()}%`);
      const parameter = `$${values.length}`;
      where.push(`(
        t.ticket_no ILIKE ${parameter}
        OR t.subject ILIKE ${parameter}
        OR t.description ILIKE ${parameter}
        OR t.raised_by_name ILIKE ${parameter}
        OR COALESCE(t.raised_by_email, '') ILIKE ${parameter}
        OR s.name ILIKE ${parameter}
        OR s.code ILIKE ${parameter}
      )`);
    }

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const [ticketsResult, summaryResult] = await Promise.all([
      pool.query(
        `SELECT t.*, s.name AS school_name, s.code AS school_code
         FROM platform_support_tickets t
         JOIN schools s ON s.id = t.school_id
         ${whereSql}
         ORDER BY t.created_at DESC;`,
        values
      ),
      pool.query(
        `SELECT COUNT(*)::int AS total_count,
                COUNT(*) FILTER (WHERE status = 'OPEN')::int AS open_count,
                COUNT(*) FILTER (WHERE status = 'IN_PROGRESS')::int AS in_progress_count,
                COUNT(*) FILTER (WHERE status = 'RESOLVED')::int AS resolved_count,
                COUNT(*) FILTER (WHERE status = 'CLOSED')::int AS closed_count,
                COUNT(*) FILTER (WHERE priority = 'HIGH')::int AS high_priority_count,
                COUNT(*) FILTER (WHERE priority = 'CRITICAL')::int AS critical_priority_count
         FROM platform_support_tickets;`
      ),
    ]);

    return {
      tickets: ticketsResult.rows,
      summary: summaryResult.rows[0],
    };
  }

  static async updatePlatformTicket(
    ticketId: string,
    resolvedByUserId: string,
    updates: UpdatePlatformTicketInput
  ) {
    const values: unknown[] = [];
    const assignments = ['updated_at = CURRENT_TIMESTAMP'];
    const addValue = (column: string, value: unknown) => {
      values.push(value);
      assignments.push(`${column} = $${values.length}`);
    };

    if (updates.status !== undefined) {
      addValue('status', updates.status);
      if (updates.status === 'RESOLVED' || updates.status === 'CLOSED') {
        addValue('resolved_by_user_id', resolvedByUserId);
        assignments.push('resolved_at = CURRENT_TIMESTAMP');
      } else {
        assignments.push('resolved_by_user_id = NULL', 'resolved_at = NULL');
      }
    }
    if (updates.super_admin_reply !== undefined) {
      addValue('super_admin_reply', updates.super_admin_reply);
    }

    values.push(ticketId);
    const { rows } = await pool.query(
      `UPDATE platform_support_tickets t
       SET ${assignments.join(', ')}
       FROM schools s
       WHERE t.id = $${values.length}::uuid
         AND s.id = t.school_id
         AND t.status NOT IN ('RESOLVED', 'CLOSED')
       RETURNING t.*, s.name AS school_name, s.code AS school_code;`,
      values
    );
    if (rows[0]) {
      return rows[0];
    }

    const { rows: existingRows } = await pool.query(
      'SELECT status FROM platform_support_tickets WHERE id = $1::uuid;',
      [ticketId]
    );
    if (existingRows[0]?.status === 'RESOLVED' || existingRows[0]?.status === 'CLOSED') {
      throw new Error('PLATFORM_TICKET_TERMINAL');
    }
    return null;
  }
}
