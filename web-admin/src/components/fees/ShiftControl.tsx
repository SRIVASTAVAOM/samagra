'use client';

/** Counter shift: open with opening cash, close with a cash count and see the difference. */
import React from 'react';
import { feeApi, inr, modeLabel } from '@/lib/feeApi';
import { useFees } from './FeeContext';
import { Btn, useDialog, useToast } from './ui';

export function ShiftControl() {
  const { shift, refreshShift } = useFees();
  const ask = useDialog();
  const toast = useToast();

  const open = async () => {
    const v = await ask({ heading: 'Open counter shift', text: 'Count the cash in the drawer before you start collecting.', confirm: 'Open shift',
      fields: [{ name: 'cash', label: 'Opening cash (₹)', type: 'number', value: '0', required: true }] });
    if (!v) return;
    try {
      await feeApi('POST', '/shifts/open', { openingCash: Number(v.cash) || 0 });
      await refreshShift();
      toast('Shift opened');
    } catch (e: any) { toast(e.message, true); }
  };

  const close = async () => {
    if (!shift) return;
    const modes = Object.entries(shift.by_mode || {}).map(([m, a]) => `${modeLabel(m)} ${inr(a)}`).join(', ');
    const v = await ask({
      heading: 'Close counter shift',
      text: (
        <div className="space-y-1">
          <p>Receipts this shift: <b>{shift.receipts}</b>{modes ? ` (${modes})` : ''}</p>
          <p>Cash expected in the drawer: <b>{inr(shift.expected, 2)}</b></p>
        </div>
      ),
      confirm: 'Close shift',
      fields: [{ name: 'cash', label: 'Cash counted (₹)', type: 'number', required: true }, { name: 'remarks', label: 'Remarks', type: 'text' }],
    });
    if (!v) return;
    try {
      const r: any = await feeApi('POST', '/shifts/close', { countedCash: Number(v.cash), remarks: v.remarks || undefined });
      await refreshShift();
      const diff = Number(r.difference);
      toast(diff === 0 ? 'Shift closed. Cash matches.' : `Shift closed. Cash is ${diff > 0 ? 'over' : 'short'} by ${inr(Math.abs(diff), 2)}.`, diff < 0);
    } catch (e: any) { toast(e.message, true); }
  };

  return shift ? (
    <span className="flex items-center gap-2 text-slate-600">
      <span className="inline-block h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />
      Shift open, {shift.receipts} receipt{shift.receipts === 1 ? '' : 's'}
      <Btn size="sm" onClick={close}>Close shift</Btn>
    </span>
  ) : (
    <Btn size="sm" onClick={open}>Open shift</Btn>
  );
}
