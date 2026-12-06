export interface Due {
  due_id: number; head_id: number; head_code: string; head_name: string; head_type: string; period_id: number | null; period_code: string | null;
  due_date: string | null; source: string; gross_amount: string; concession: string; net_amount: string; paid: string; balance: string; refunded: string;
  /** This year's due whose balance is collected in the next year */
  is_carried?: boolean;
  /** A previous year's due collected in this year (Last Year Balance) */
  last_year?: boolean;
  due_session_name?: string; collect_session_name?: string;
}
export interface LastYear { total: number; collectHere: number; years: { enrollmentId: number; sessionName: string; balance: number; collectHere: boolean }[] }
export interface Ledger {
  student: any; totals: { gross: number; concession: number; net: number; paid: number; balance: number; lastYearBalance?: number; carriedForward?: number };
  dues: Due[]; concessions: any[]; receipts: any[]; transport: any[];
  lastYear?: LastYear; carriedTo?: { enrollment_id: number; session_name: string } | null;
}
