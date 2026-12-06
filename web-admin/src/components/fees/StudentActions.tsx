'use client';

/** Per-student fee actions on the counter: extra charge, concession, transport, fee category, withdrawal. */
import React from 'react';
import { feeApi, inr, title, todayISO } from '@/lib/feeApi';
import { useFees } from './FeeContext';
import { Btn, useDialog, useToast } from './ui';
import type { Ledger } from './types';

export function StudentActions({ ledger, onChanged }: { ledger: Ledger; onChanged: () => void }) {
  const { setup, periods, yearId } = useFees();
  const ask = useDialog();
  const toast = useToast();
  const st = ledger.student;
  const en = st.enrollment_id as number;
  const exited = Boolean(st.exit_status);
  const monthOpts = periods.map((p) => [String(p.id), p.name] as [string, string]);
  const run = async (fn: () => Promise<unknown>, msg: string) => {
    try { await fn(); toast(msg); onChanged(); } catch (e: any) { toast(e.message, true); }
  };

  const addCharge = async () => {
    const heads = (setup?.heads ?? []).filter((h) => !['TRANSPORT', 'FINE'].includes(h.head_type) && h.is_active && h.code !== 'CHQ_BOUNCE');
    if (!heads.length) { toast('Add a fee head in Fee Setup first.', true); return; }
    const v = await ask({ heading: 'Add a charge', text: 'For one-off fees such as exam fee, ID card, excursion or damages.', confirm: 'Add charge',
      fields: [
        { name: 'head', label: 'Fee head', type: 'select', value: String(heads[0].id), options: heads.map((h) => [String(h.id), h.name]) },
        { name: 'amount', label: 'Amount (₹)', type: 'number', required: true },
        { name: 'period', label: 'Month', type: 'select', value: monthOpts[0]?.[0] ?? '', options: monthOpts },
        { name: 'remarks', label: 'Description', required: true, placeholder: 'e.g. Half-yearly exam fee' },
      ] });
    if (!v) return;
    run(() => feeApi('POST', '/dues/manual', { enrollmentId: en, headId: Number(v.head), amount: Number(v.amount), periodId: v.period ? Number(v.period) : undefined, dueDate: v.period ? undefined : todayISO(), remarks: v.remarks }), 'Charge added');
  };

  const concession = async () => {
    const heads = (setup?.heads ?? []).filter((h) => h.head_type !== 'FINE' && ledger.dues.some((d) => d.head_id === h.id && Number(d.balance) > 0));
    if (!heads.length) { toast('Nothing is outstanding to give a concession on.', true); return; }
    const v = await ask({ heading: 'Give a concession', text: 'Applied to each selected month of the fee head, never more than what is outstanding.', confirm: 'Give concession',
      fields: [
        { name: 'head', label: 'Fee head', type: 'select', value: String(heads[0].id), options: heads.map((h) => [String(h.id), h.name]) },
        { name: 'from', label: 'From month', type: 'select', value: monthOpts[0]?.[0] ?? '', options: monthOpts },
        { name: 'to', label: 'To month', type: 'select', value: monthOpts[monthOpts.length - 1]?.[0] ?? '', options: monthOpts },
        { name: 'type', label: 'Type', type: 'select', value: 'PERCENT', options: [['PERCENT', 'Percentage of the fee'], ['FLAT', 'Fixed amount per month']] },
        { name: 'value', label: 'Percent or amount', type: 'number', required: true },
        { name: 'reason', label: 'Reason', required: true, placeholder: 'e.g. Sibling, Principal approval' },
      ] });
    if (!v) return;
    const from = periods.find((p) => String(p.id) === v.from)?.sort_order ?? 0;
    const to = periods.find((p) => String(p.id) === v.to)?.sort_order ?? 99;
    const periodIds = periods.filter((p) => p.sort_order >= Math.min(from, to) && p.sort_order <= Math.max(from, to)).map((p) => p.id);
    try {
      const r: any = await feeApi('POST', '/concessions', { enrollmentId: en, headIds: [Number(v.head)], periodIds, concType: v.type, value: Number(v.value), reason: v.reason });
      toast(`Concession of ${inr(r.total)} given on ${r.applied.length} item${r.applied.length === 1 ? '' : 's'}`);
      onChanged();
    } catch (e: any) { toast(e.message, true); }
  };

  const removeConcession = async () => {
    const manual = ledger.concessions.filter((c) => c.source === 'MANUAL');
    if (!manual.length) { toast('There is no manual concession to remove.', true); return; }
    const v = await ask({ heading: 'Remove a concession', confirm: 'Remove', danger: true,
      fields: [{ name: 'id', label: 'Concession', type: 'select', value: String(manual[0].id),
        options: manual.map((c) => [String(c.id), `${c.head_name}${c.period_code ? ' ' + title(c.period_code) : ''}: ${inr(c.amount)} (${c.reason})`]) }] });
    if (!v) return;
    run(() => feeApi('DELETE', `/concessions/${v.id}`), 'Concession removed');
  };

  const transport = async () => {
    const t: any = await feeApi('GET', `/transport?sessionId=${yearId}`).catch(() => null);
    const stops: [string, string][] = (t?.stops ?? []).map((s: any) => [String(s.id), `${title(s.route)} – ${title(s.name)} (${inr(s.monthly_fare)}/month)`]);
    if (!stops.length) { toast('Add transport routes and stops in Fee Setup first.', true); return; }
    const current = ledger.transport.length ? ledger.transport[ledger.transport.length - 1] : null;
    const v = await ask({ heading: 'Transport', text: current ? `Currently: ${title(current.route)} – ${title(current.stop)} from ${title(current.from_period)}${current.to_period ? ' to ' + title(current.to_period) : ''}.` : 'Not using school transport.',
      confirm: 'Save',
      fields: [
        { name: 'stop', label: 'Stop', type: 'select', value: stops[0][0], options: [...stops, ['', 'Stop using transport']] },
        { name: 'from', label: 'From month', type: 'select', value: monthOpts[0]?.[0] ?? '', options: monthOpts },
      ] });
    if (!v) return;
    run(() => feeApi('POST', '/transport/assign', { enrollmentId: en, stopId: v.stop ? Number(v.stop) : null, fromPeriodId: Number(v.from) }), 'Transport updated');
  };

  const category = async () => {
    const cats = setup?.categories ?? [];
    const v = await ask({ heading: 'Fee category', text: 'Category concessions are applied automatically. Fees that already have payments keep their earlier concession.', confirm: 'Save',
      fields: [
        { name: 'cat', label: 'Category', type: 'select', value: String(st.fee_category_id ?? cats[0]?.id ?? ''), options: cats.map((c) => [String(c.id), title(c.name)]) },
        { name: 'nw', label: 'Admission', type: 'select', value: st.is_new_admission ? 'NEW' : 'OLD', options: [['OLD', 'Continuing student'], ['NEW', 'New admission this year']] },
      ] });
    if (!v) return;
    run(() => feeApi('PUT', `/students/${st.student_id}/enrollment`, { sessionId: st.session_id, classId: st.class_id, sectionId: st.section_id ?? null, feeCategoryId: Number(v.cat), isNewAdmission: v.nw === 'NEW' }), 'Fee category saved');
  };

  const withdraw = async () => {
    const v = await ask({ heading: 'Withdraw student', text: 'Unpaid fees from the selected month onward are removed. Fees already paid stay as they are.', danger: true, confirm: 'Withdraw',
      fields: [
        { name: 'status', label: 'Reason', type: 'select', value: 'TC', options: [['TC', 'Transfer certificate (TC)'], ['LEFT', 'Left school'], ['PASSED_OUT', 'Passed out']] },
        { name: 'date', label: 'Date of leaving', type: 'date', value: todayISO(), required: true },
        { name: 'from', label: 'No fees from month', type: 'select', value: monthOpts[0]?.[0] ?? '', options: monthOpts },
      ] });
    if (!v) return;
    run(() => feeApi('POST', `/enrollments/${en}/exit`, { status: v.status, leftDate: v.date, fromPeriodId: Number(v.from) }), 'Student withdrawn from fees');
  };

  return (
    <div className="flex flex-wrap gap-2 mb-4">
      <Btn size="sm" onClick={addCharge} disabled={exited}>Add charge</Btn>
      <Btn size="sm" onClick={concession}>Give concession</Btn>
      {ledger.concessions.some((c) => c.source === 'MANUAL') && <Btn size="sm" onClick={removeConcession}>Remove concession</Btn>}
      <Btn size="sm" onClick={transport} disabled={exited}>Transport</Btn>
      <Btn size="sm" onClick={category}>Fee category</Btn>
      {!exited && <Btn size="sm" kind="danger" onClick={withdraw}>Withdraw (TC)</Btn>}
    </div>
  );
}
