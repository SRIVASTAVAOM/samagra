export interface Due {
  due_id: number; head_id: number; head_code: string; head_name: string; head_type: string; period_id: number | null; period_code: string | null;
  due_date: string | null; source: string; gross_amount: string; concession: string; net_amount: string; paid: string; balance: string; refunded: string;
}
export interface Ledger {
  student: any; totals: { gross: number; concession: number; net: number; paid: number; balance: number };
  dues: Due[]; concessions: any[]; receipts: any[]; transport: any[];
}
