'use client';

/**
 * Book & Stationery Store Page (/fees/books)
 * Independent permission-gated tabs:
 *  - Master Setup (store:book:master_view / store:book:master_edit)
 *  - Student Sale (store:book:sale_create)
 *  - Sales History (store:book:sales_view)
 *  - Book Reports (store:book:reports)
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Copy, Plus } from 'lucide-react';
import { inr, todayISO } from '@/lib/feeApi';
import { useFees } from '@/components/fees/FeeContext';
import { Btn, Empty, Field, Input, Notice, PageHeader, Panel, Select, Tabs, Tag, useToast } from '@/components/fees/ui';
import {
  BOOK_CATEGORIES,
  BookCategory,
  BookItemRecord,
  BookSetRecord,
  STORE_PAYMENT_MODES,
  StorePaymentInput,
  StorePaymentMode,
  StoreSaleDetail,
  buildQuery,
  errMsg,
  newIdempotencyKey,
  storeApi,
} from '@/components/store/storeApi';
import { PermissionGate, STORE_PERM, hasAnyStorePerm, hasStorePerm } from '@/components/store/PermissionGate';
import { PickedStudent, StudentPicker } from '@/components/store/StudentPicker';
import { SalesHistoryView } from '@/components/store/SalesHistoryView';
import { StoreReportView } from '@/components/store/StoreReportView';
import { ReceiptModal } from '@/components/store/ReceiptModal';

type BookTab = 'sale' | 'master' | 'history' | 'reports';

export default function BooksPage() {
  const { setup, yearId } = useFees();
  const canMasterView = hasAnyStorePerm([STORE_PERM.BOOK_MASTER_VIEW, STORE_PERM.BOOK_MASTER_EDIT]);
  const canSale = hasStorePerm(STORE_PERM.BOOK_SALE_CREATE);
  const canHistory = hasStorePerm(STORE_PERM.BOOK_SALES_VIEW);
  const canReports = hasStorePerm(STORE_PERM.BOOK_REPORTS);

  const tabItems = useMemo<[BookTab, string][]>(() => {
    const items: [BookTab, string][] = [];
    if (canSale) items.push(['sale', 'Student Sale']);
    if (canMasterView) items.push(['master', 'Master Setup']);
    if (canHistory) items.push(['history', 'Sales History']);
    if (canReports) items.push(['reports', 'Book Reports']);
    return items;
  }, [canSale, canMasterView, canHistory, canReports]);

  const [tab, setTab] = useState<BookTab>(tabItems[0]?.[0] ?? 'sale');

  useEffect(() => {
    if (tabItems.length > 0 && !tabItems.some(([k]) => k === tab)) {
      setTab(tabItems[0][0]);
    }
  }, [tabItems, tab]);

  if (!yearId || !setup) {
    return <Notice kind="info">Loading academic session…</Notice>;
  }

  if (tabItems.length === 0) {
    return <Notice kind="warn">You do not have permission to access Book &amp; Stationery Store.</Notice>;
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Book & Stationery Store"
        sub="Session & class-wise book sets, optional notebooks, student sales, receipts, and reports."
      />
      <Tabs value={tab} onChange={setTab} items={tabItems} />

      {tab === 'sale' && canSale && <BookSaleTab />}
      {tab === 'master' && canMasterView && <BookMasterTab />}
      {tab === 'history' && canHistory && <SalesHistoryView domain="BOOK" />}
      {tab === 'reports' && canReports && <StoreReportView endpoint="books" title="Book & Stationery Reports" />}
    </div>
  );
}

// ===========================================================================
// TAB 1: BOOK MASTER SETUP
// ===========================================================================
function BookMasterTab() {
  const { setup, yearId } = useFees();
  const toast = useToast();
  const canEdit = hasStorePerm(STORE_PERM.BOOK_MASTER_EDIT);

  const [classFilter, setClassFilter] = useState('');
  const [sets, setSets] = useState<BookSetRecord[]>([]);
  const [loading, setLoading] = useState(false);

  // Create Set form
  const [newSetClassId, setNewSetClassId] = useState('');
  const [newSetName, setNewSetName] = useState('');
  const [savingSet, setSavingSet] = useState(false);

  // Add Item form (per set)
  const [addingToSetId, setAddingToSetId] = useState<number | null>(null);
  const [itemCat, setItemCat] = useState<BookCategory>('TEXTBOOK');
  const [itemName, setItemName] = useState('');
  const [itemPrice, setItemPrice] = useState('');
  const [itemQty, setItemQty] = useState('1');
  const [itemOptional, setItemOptional] = useState(false);
  const [itemStock, setItemStock] = useState('');
  const [savingItem, setSavingItem] = useState(false);

  // Copy across sessions
  const [copyOpen, setCopyOpen] = useState(false);
  const [srcSessionId, setSrcSessionId] = useState('');
  const [copying, setCopying] = useState(false);

  const loadSets = useCallback(async () => {
    if (!yearId) return;
    setLoading(true);
    try {
      const q = buildQuery({ sessionId: yearId, classId: classFilter, includeInactive: true });
      const rows = await storeApi<BookSetRecord[]>('GET', `/books/sets${q}`);
      setSets(rows || []);
    } catch (e: unknown) {
      toast(errMsg(e, 'Failed to load book sets'), true);
    } finally {
      setLoading(false);
    }
  }, [yearId, classFilter, toast]);

  useEffect(() => { loadSets(); }, [loadSets]);

  async function handleCreateSet(e: React.FormEvent) {
    e.preventDefault();
    if (!yearId || !newSetClassId || !newSetName.trim()) return;
    setSavingSet(true);
    try {
      await storeApi('POST', '/books/sets', {
        sessionId: yearId,
        classId: newSetClassId,
        name: newSetName.trim(),
      });
      setNewSetName('');
      toast('Book set created');
      loadSets();
    } catch (err: unknown) {
      toast(errMsg(err, 'Failed to create book set'), true);
    } finally {
      setSavingSet(false);
    }
  }

  async function handleAddItem(e: React.FormEvent) {
    e.preventDefault();
    if (!addingToSetId || !itemName.trim()) return;
    setSavingItem(true);
    try {
      await storeApi('POST', `/books/sets/${addingToSetId}/items`, {
        category: itemCat,
        itemName: itemName.trim(),
        unitPrice: Number(itemPrice || 0),
        defaultQty: Number(itemQty || 1),
        isOptional: itemOptional,
        trackStock: itemStock.trim() !== '',
        stockQty: itemStock.trim() !== '' ? Number(itemStock) : null,
      });
      setItemName('');
      setItemPrice('');
      setItemQty('1');
      setItemStock('');
      setAddingToSetId(null);
      toast('Book item added');
      loadSets();
    } catch (err: unknown) {
      toast(errMsg(err, 'Failed to add book item'), true);
    } finally {
      setSavingItem(false);
    }
  }

  async function toggleItemActive(item: BookItemRecord) {
    try {
      await storeApi('PUT', `/books/items/${item.id}`, { isActive: !item.is_active });
      toast(item.is_active ? 'Item deactivated' : 'Item activated');
      loadSets();
    } catch (err: unknown) {
      toast(errMsg(err, 'Update failed'), true);
    }
  }

  async function handleCopySession(e: React.FormEvent) {
    e.preventDefault();
    if (!srcSessionId || !yearId) return;
    setCopying(true);
    try {
      const res = await storeApi<{ copiedSets: number; copiedItems: number; skippedSets: number }>('POST', '/books/copy-session', {
        sourceSessionId: srcSessionId,
        targetSessionId: yearId,
        classId: classFilter || undefined,
      });
      toast(`Copied ${res.copiedSets} set(s), ${res.copiedItems} item(s). Skipped ${res.skippedSets}.`);
      setCopyOpen(false);
      loadSets();
    } catch (err: unknown) {
      toast(errMsg(err, 'Copy failed'), true);
    } finally {
      setCopying(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <Field label="Filter by Class" className="w-56">
          <Select value={classFilter} onChange={(e) => setClassFilter(e.target.value)}>
            <option value="">All classes</option>
            {setup?.classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </Field>
        <PermissionGate perm={STORE_PERM.BOOK_MASTER_EDIT}>
          <Btn kind="secondary" onClick={() => setCopyOpen((v) => !v)}>
            <span className="flex items-center gap-1.5"><Copy className="h-4 w-4" /> Copy from Previous Session</span>
          </Btn>
        </PermissionGate>
      </div>

      {copyOpen && canEdit && (
        <Panel title="Copy Book Master to Current Session">
          <form onSubmit={handleCopySession} className="flex flex-wrap items-end gap-3">
            <Field label="Source Academic Year" className="w-60">
              <Select value={srcSessionId} onChange={(e) => setSrcSessionId(e.target.value)} required>
                <option value="">Select source session</option>
                {setup?.years.filter((y) => y.id !== yearId).map((y) => (
                  <option key={y.id} value={y.id}>{y.label}</option>
                ))}
              </Select>
            </Field>
            <Btn type="submit" kind="primary" disabled={copying || !srcSessionId}>
              {copying ? 'Copying…' : 'Copy Sets & Items'}
            </Btn>
            <Btn kind="secondary" onClick={() => setCopyOpen(false)}>Close</Btn>
          </form>
        </Panel>
      )}

      <PermissionGate perm={STORE_PERM.BOOK_MASTER_EDIT}>
        <Panel title="Create Class Book Set">
          <form onSubmit={handleCreateSet} className="flex flex-wrap items-end gap-3">
            <Field label="Class" className="w-48">
              <Select value={newSetClassId} onChange={(e) => setNewSetClassId(e.target.value)} required>
                <option value="">Select class</option>
                {setup?.classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            </Field>
            <Field label="Set Name" className="flex-1 min-w-[200px]">
              <Input value={newSetName} onChange={(e) => setNewSetName(e.target.value)} placeholder="e.g. Class 5 Complete Book Set" required />
            </Field>
            <Btn type="submit" kind="primary" disabled={savingSet}>
              <span className="flex items-center gap-1"><Plus className="h-4 w-4" /> {savingSet ? 'Saving…' : 'Add Set'}</span>
            </Btn>
          </form>
        </Panel>
      </PermissionGate>

      {loading && <p className="py-6 text-center text-sm text-slate-500">Loading book sets…</p>}
      {!loading && sets.length === 0 && <Panel><Empty>No book sets configured for this session yet.</Empty></Panel>}

      {!loading && sets.map((s) => (
        <Panel
          key={s.id}
          title={
            <span className="flex flex-wrap items-center gap-2">
              {s.name}
              <Tag tone="info">{s.class_name}</Tag>
              {!s.is_active && <Tag tone="bad">Inactive</Tag>}
            </span>
          }
          actions={
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <span>Mandatory: <strong>{inr(s.totals.mandatoryTotal)}</strong></span>
              <span>Optional: <strong>{inr(s.totals.optionalTotal)}</strong></span>
              <span className="text-[#4B49AC]">Total: <strong>{inr(s.totals.grandTotal)}</strong></span>
              {canEdit && (
                <Btn size="sm" kind="primary" onClick={() => setAddingToSetId(addingToSetId === s.id ? null : s.id)}>
                  <span className="flex items-center gap-1"><Plus className="h-3.5 w-3.5" /> Add Item</span>
                </Btn>
              )}
            </div>
          }
          bodyClass="p-0"
        >
          {addingToSetId === s.id && canEdit && (
            <form onSubmit={handleAddItem} className="grid gap-3 border-b border-[#F0F1FA] bg-[#F8F9FE] p-4 sm:grid-cols-2 lg:grid-cols-6">
              <Field label="Category">
                <Select
                  value={itemCat}
                  onChange={(e) => {
                    const cat = e.target.value as BookCategory;
                    setItemCat(cat);
                    setItemOptional(cat === 'NOTEBOOK');
                  }}
                >
                  {BOOK_CATEGORIES.map(([k, lbl]) => <option key={k} value={k}>{lbl}</option>)}
                </Select>
              </Field>
              <Field label="Item Name" className="lg:col-span-2">
                <Input value={itemName} onChange={(e) => setItemName(e.target.value)} placeholder="e.g. NCERT Maths Textbook" required />
              </Field>
              <Field label="Price (₹)">
                <Input type="number" step="0.01" min="0" value={itemPrice} onChange={(e) => setItemPrice(e.target.value)} required />
              </Field>
              <Field label="Default Qty">
                <Input type="number" min="1" value={itemQty} onChange={(e) => setItemQty(e.target.value)} required />
              </Field>
              <Field label="Optional Stock Qty">
                <Input type="number" min="0" value={itemStock} onChange={(e) => setItemStock(e.target.value)} placeholder="Optional" />
              </Field>
              <div className="flex items-center justify-between sm:col-span-2 lg:col-span-6">
                <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                  <input type="checkbox" checked={itemOptional} onChange={(e) => setItemOptional(e.target.checked)} />
                  Mark as Optional (e.g. Notebooks)
                </label>
                <div className="flex gap-2">
                  <Btn size="sm" kind="secondary" onClick={() => setAddingToSetId(null)}>Cancel</Btn>
                  <Btn size="sm" kind="primary" type="submit" disabled={savingItem}>{savingItem ? 'Saving…' : 'Save Item'}</Btn>
                </div>
              </div>
            </form>
          )}

          {s.items.length === 0 ? (
            <Empty>No items in this set yet.</Empty>
          ) : (
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2 text-left">Item Name</th>
                  <th className="px-4 py-2 text-left">Category</th>
                  <th className="px-4 py-2 text-left">Type</th>
                  <th className="px-4 py-2 text-right">Qty</th>
                  <th className="px-4 py-2 text-right">Unit Price</th>
                  <th className="px-4 py-2 text-right">Stock</th>
                  <th className="px-4 py-2 text-left">Status</th>
                  {canEdit && <th className="px-4 py-2 text-right">Action</th>}
                </tr>
              </thead>
              <tbody>
                {s.items.map((it) => (
                  <tr key={it.id} className="border-t border-slate-100">
                    <td className="px-4 py-2 font-medium text-slate-900">{it.item_name}</td>
                    <td className="px-4 py-2 text-xs text-slate-600">{it.category}</td>
                    <td className="px-4 py-2">
                      <Tag tone={it.is_optional ? 'hold' : 'info'}>{it.is_optional ? 'Optional' : 'Mandatory'}</Tag>
                    </td>
                    <td className="px-4 py-2 text-right">{it.default_qty}</td>
                    <td className="px-4 py-2 text-right font-medium">{inr(it.unit_price)}</td>
                    <td className="px-4 py-2 text-right text-xs text-slate-500">{it.track_stock ? it.stock_qty ?? 0 : '—'}</td>
                    <td className="px-4 py-2"><Tag tone={it.is_active ? 'ok' : 'bad'}>{it.is_active ? 'Active' : 'Inactive'}</Tag></td>
                    {canEdit && (
                      <td className="px-4 py-2 text-right">
                        <Btn size="sm" kind="link" onClick={() => toggleItemActive(it)}>
                          {it.is_active ? 'Deactivate' : 'Activate'}
                        </Btn>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
      ))}
    </div>
  );
}

// ===========================================================================
// TAB 2: STUDENT BOOK SALE
// ===========================================================================
function BookSaleTab() {
  const { yearId } = useFees();
  const toast = useToast();

  const [student, setStudent] = useState<PickedStudent | null>(null);
  const [sets, setSets] = useState<BookSetRecord[]>([]);
  const [loadingSets, setLoadingSets] = useState(false);

  // item_id -> { selected, qty }
  const [selection, setSelection] = useState<Record<number, { selected: boolean; qty: number }>>({});
  const [saleDate, setSaleDate] = useState(todayISO());
  const [discountAmount, setDiscountAmount] = useState('0');
  const [discountReason, setDiscountReason] = useState('');
  const [remarks, setRemarks] = useState('');

  // Optional immediate payment
  const [collectNow, setCollectNow] = useState(true);
  const [paymentMode, setPaymentMode] = useState<StorePaymentMode>('CASH');
  const [payAmount, setPayAmount] = useState('');
  const [referenceNo, setReferenceNo] = useState('');
  const [bankName, setBankName] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [idemKey, setIdemKey] = useState(() => newIdempotencyKey('bksale'));
  const [receiptSale, setReceiptSale] = useState<StoreSaleDetail | null>(null);

  useEffect(() => {
    if (!student || !yearId) {
      setSets([]);
      setSelection({});
      return;
    }
    let active = true;
    setLoadingSets(true);
    storeApi<{ sets: BookSetRecord[] }>('GET', `/books/applicable/${student.id}?sessionId=${yearId}`)
      .then((res) => {
        if (!active) return;
        const list = res.sets || [];
        setSets(list);
        const init: Record<number, { selected: boolean; qty: number }> = {};
        for (const s of list) {
          for (const it of s.items) {
            if (!it.is_active) continue;
            init[it.id] = { selected: !it.is_optional, qty: it.default_qty || 1 };
          }
        }
        setSelection(init);
        setIdemKey(newIdempotencyKey('bksale'));
      })
      .catch((e: unknown) => toast(errMsg(e, 'Could not load class book sets'), true))
      .finally(() => { if (active) setLoadingSets(false); });
    return () => { active = false; };
  }, [student, yearId, toast]);

  const allItems = useMemo(() => sets.flatMap((s) => s.items.filter((i) => i.is_active)), [sets]);

  const calc = useMemo(() => {
    let mand = 0;
    let opt = 0;
    const chosen: Array<{ bookItemId: number; qty: number }> = [];
    for (const it of allItems) {
      const sel = selection[it.id];
      if (!sel?.selected || sel.qty <= 0) continue;
      const line = Number(it.unit_price) * sel.qty;
      if (it.is_optional) opt += line;
      else mand += line;
      chosen.push({ bookItemId: it.id, qty: sel.qty });
    }
    const gross = mand + opt;
    const disc = Math.max(0, Number(discountAmount || 0));
    const net = Math.max(0, gross - disc);
    return { mand, opt, gross, disc, net, chosen };
  }, [allItems, selection, discountAmount]);

  useEffect(() => {
    if (collectNow) setPayAmount(calc.net > 0 ? calc.net.toFixed(2) : '');
  }, [calc.net, collectNow]);

  async function handleSubmit() {
    if (!student || !yearId) return toast('Please select a student', true);
    if (calc.chosen.length === 0) return toast('Select at least one book or stationery item', true);
    if (calc.disc > calc.gross) return toast('Discount cannot exceed gross total', true);

    let payment: StorePaymentInput | null = null;
    if (collectNow && Number(payAmount) > 0) {
      const pAmt = Number(payAmount);
      if (pAmt > calc.net + 0.001) return toast(`Payment cannot exceed net payable (${inr(calc.net)})`, true);
      payment = {
        paymentDate: saleDate,
        paymentMode,
        amount: pAmt,
        referenceNo: referenceNo.trim() || null,
        bankName: bankName.trim() || null,
      };
    }

    setSubmitting(true);
    try {
      const sale = await storeApi<StoreSaleDetail>(
        'POST',
        '/books/sales',
        {
          sessionId: yearId,
          studentId: student.id,
          saleDate,
          items: calc.chosen,
          discountAmount: calc.disc,
          discountReason: discountReason.trim() || null,
          remarks: remarks.trim() || null,
          idempotencyKey: idemKey,
          payment,
        },
        { idempotencyKey: idemKey }
      );
      toast(`Sale recorded: ${sale.receipt_code}`);
      setReceiptSale(sale);
      setIdemKey(newIdempotencyKey('bksale'));
      setDiscountAmount('0');
      setDiscountReason('');
      setRemarks('');
      setReferenceNo('');
      setBankName('');
    } catch (e: unknown) {
      toast(errMsg(e, 'Failed to create book sale'), true);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      <Panel title="1. Select Student">
        <StudentPicker sessionId={yearId} value={student} onChange={setStudent} />
      </Panel>

      {student && loadingSets && <Notice kind="info">Fetching book sets for student&apos;s class…</Notice>}

      {student && !loadingSets && sets.length === 0 && (
        <Panel><Empty>No active book set found for this student&apos;s class in the selected session.</Empty></Panel>
      )}

      {student && !loadingSets && sets.length > 0 && (
        <>
          {sets.map((s) => (
            <Panel key={s.id} title={`${s.name} (${s.class_name})`} bodyClass="p-0">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="w-10 px-4 py-2">Pick</th>
                    <th className="px-4 py-2 text-left">Item</th>
                    <th className="px-4 py-2 text-left">Category</th>
                    <th className="px-4 py-2 text-left">Type</th>
                    <th className="w-24 px-4 py-2 text-right">Qty</th>
                    <th className="px-4 py-2 text-right">Rate</th>
                    <th className="px-4 py-2 text-right">Line Total</th>
                  </tr>
                </thead>
                <tbody>
                  {s.items.filter((i) => i.is_active).map((it) => {
                    const sel = selection[it.id] ?? { selected: false, qty: 1 };
                    return (
                      <tr key={it.id} className="border-t border-slate-100">
                        <td className="px-4 py-2 text-center">
                          <input
                            type="checkbox"
                            checked={sel.selected}
                            onChange={(e) => setSelection((prev) => ({
                              ...prev,
                              [it.id]: { ...sel, selected: e.target.checked },
                            }))}
                          />
                        </td>
                        <td className="px-4 py-2 font-medium">{it.item_name}</td>
                        <td className="px-4 py-2 text-xs text-slate-600">{it.category}</td>
                        <td className="px-4 py-2">
                          <Tag tone={it.is_optional ? 'hold' : 'info'}>{it.is_optional ? 'Optional' : 'Mandatory'}</Tag>
                        </td>
                        <td className="px-4 py-2 text-right">
                          <Input
                            type="number"
                            min="1"
                            max="100"
                            className="w-20 text-right py-1"
                            value={sel.qty}
                            onChange={(e) => setSelection((prev) => ({
                              ...prev,
                              [it.id]: { ...sel, qty: Math.max(1, Number(e.target.value || 1)) },
                            }))}
                          />
                        </td>
                        <td className="px-4 py-2 text-right">{inr(it.unit_price)}</td>
                        <td className="px-4 py-2 text-right font-semibold">
                          {sel.selected ? inr(Number(it.unit_price) * sel.qty) : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </Panel>
          ))}

          <Panel title="2. Billing Summary & Payment">
            <div className="grid gap-6 lg:grid-cols-2">
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Sale Date">
                    <Input type="date" value={saleDate} onChange={(e) => setSaleDate(e.target.value)} />
                  </Field>
                  <Field label="Discount (₹)">
                    <Input type="number" step="0.01" min="0" value={discountAmount} onChange={(e) => setDiscountAmount(e.target.value)} />
                  </Field>
                </div>
                <Field label="Discount Reason">
                  <Input value={discountReason} onChange={(e) => setDiscountReason(e.target.value)} placeholder="Optional" />
                </Field>
                <label className="flex items-center gap-2 text-sm font-medium text-slate-700 cursor-pointer pt-1">
                  <input type="checkbox" checked={collectNow} onChange={(e) => setCollectNow(e.target.checked)} />
                  Collect payment now (full or partial)
                </label>
                {collectNow && (
                  <div className="grid gap-3 sm:grid-cols-2 rounded-xl bg-[#F8F9FE] p-3.5 border border-[#E4E6F2]">
                    <Field label="Amount Paying (₹)">
                      <Input type="number" step="0.01" min="0" max={calc.net} value={payAmount} onChange={(e) => setPayAmount(e.target.value)} />
                    </Field>
                    <Field label="Payment Mode">
                      <Select value={paymentMode} onChange={(e) => setPaymentMode(e.target.value as StorePaymentMode)}>
                        {STORE_PAYMENT_MODES.map(([k, lbl]) => <option key={k} value={k}>{lbl}</option>)}
                      </Select>
                    </Field>
                    {paymentMode !== 'CASH' && (
                      <>
                        <Field label="Reference / UTR / Cheque No">
                          <Input value={referenceNo} onChange={(e) => setReferenceNo(e.target.value)} />
                        </Field>
                        <Field label="Bank Name">
                          <Input value={bankName} onChange={(e) => setBankName(e.target.value)} />
                        </Field>
                      </>
                    )}
                  </div>
                )}
              </div>

              <div className="flex flex-col justify-between rounded-xl bg-[#F5F7FF] p-4 space-y-2 text-sm">
                <div className="space-y-1.5">
                  <div className="flex justify-between"><span className="text-slate-600">Mandatory Subtotal</span><span className="font-medium">{inr(calc.mand)}</span></div>
                  <div className="flex justify-between"><span className="text-slate-600">Optional (Notebooks)</span><span className="font-medium">{inr(calc.opt)}</span></div>
                  <div className="flex justify-between"><span className="text-slate-600">Gross Total</span><span className="font-semibold">{inr(calc.gross)}</span></div>
                  <div className="flex justify-between text-amber-800"><span>Discount</span><span>− {inr(calc.disc)}</span></div>
                  <div className="flex justify-between border-t border-[#DCDDF5] pt-2 text-base font-bold text-[#1F1F1F]">
                    <span>Net Payable</span><span>{inr(calc.net)}</span>
                  </div>
                  <div className="flex justify-between text-emerald-700 font-semibold">
                    <span>Paying Now</span><span>{inr(collectNow ? Number(payAmount || 0) : 0)}</span>
                  </div>
                  <div className="flex justify-between text-red-700 font-semibold">
                    <span>Balance Due</span><span>{inr(Math.max(0, calc.net - (collectNow ? Number(payAmount || 0) : 0)))}</span>
                  </div>
                </div>
                <Btn kind="primary" size="lg" className="w-full" disabled={submitting || calc.chosen.length === 0} onClick={handleSubmit}>
                  {submitting ? 'Generating Receipt…' : 'Complete Sale & Generate Receipt'}
                </Btn>
              </div>
            </div>
          </Panel>
        </>
      )}

      <ReceiptModal
        open={Boolean(receiptSale)}
        domain="BOOK"
        saleId={receiptSale?.id ?? null}
        initialSale={receiptSale}
        onClose={() => setReceiptSale(null)}
      />
    </div>
  );
}
