'use client';

import React from 'react';
import PrintSheets, { PrintHead } from '@/components/common/PrintSheets';
import { useTenant } from '@/context/TenantContext';
import { rupeesInWords } from '@/lib/feeApi';
import { Context, Expense, fmtDate, inr, voucherNo } from './shared';

export default function Voucher({ entry: e, school, onClose }: { entry: Expense; school: Context['school']; onClose: () => void }) {
  const { branding } = useTenant();
  const rows: Array<[string, React.ReactNode]> = [['Expense head', e.head]];
  if (e.bus_no) rows.push(['Bus', e.bus_no]);
  rows.push(['Detail', e.detail]);
  if (e.paid_to) rows.push(['Paid to', e.paid_to]);
  rows.push(['Amount', <b key="a">{inr(e.amount)}</b>], ['In words', rupeesInWords(e.amount)]);
  return (
    <PrintSheets title={`Voucher ${voucherNo(e.voucher_no)}`} onClose={onClose}>
      <section className="print-page">
        <PrintHead school={{ name: school?.name || branding.name, logoUrl: branding.logoUrl, address: [school?.address, school?.phone && `Phone: ${school.phone}`].filter(Boolean).join(' | ') }} title="EXPENSE VOUCHER" />
        <div className="my-3 flex justify-between text-sm"><span>Voucher no. <b>{voucherNo(e.voucher_no)}</b></span><span>Date <b>{fmtDate(e.expense_date)}</b></span></div>
        {e.is_cancelled && <p className="mb-3 border-2 border-black p-2 text-center text-sm font-bold">CANCELLED{e.cancel_reason ? `: ${e.cancel_reason}` : ''}</p>}
        <table className="text-sm"><tbody>{rows.map(([k, v]) => <tr key={k}><td style={{ width: '32%', padding: '7px 9px' }}>{k}</td><td style={{ padding: '7px 9px', overflowWrap: 'anywhere' }}>{v}</td></tr>)}</tbody></table>
        <div className="mt-16 grid grid-cols-3 gap-8 text-center text-xs">
          {['Prepared by', 'Received by', 'Approved by'].map((x) => <div key={x} className="border-t border-black pt-1">{x}{x === 'Prepared by' && e.created_by_name ? <div>{e.created_by_name}</div> : null}</div>)}
        </div>
      </section>
    </PrintSheets>
  );
}
