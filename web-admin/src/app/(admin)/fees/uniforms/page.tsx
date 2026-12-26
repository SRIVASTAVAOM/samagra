'use client';

/**
 * School Uniform Store Page (/fees/uniforms)
 * Independent permission-gated tabs:
 *  - Student Uniform Sale (store:uniform:sale_create)
 *  - Uniform Master (store:uniform:master_view / store:uniform:master_edit)
 *  - Sales History (store:uniform:sales_view)
 *  - Uniform Reports (store:uniform:reports)
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Copy, Plus, Trash2 } from 'lucide-react';
import { inr, todayISO } from '@/lib/feeApi';
import { useFees } from '@/components/fees/FeeContext';
import { Btn, Empty, Field, Input, Notice, PageHeader, Panel, Select, Tabs, Tag, useToast } from '@/components/fees/ui';
import {
  STORE_PAYMENT_MODES,
  StorePaymentInput,
  StorePaymentMode,
  StoreSaleDetail,
  UNIFORM_GENDERS,
  UNIFORM_SEASONS,
  UniformGender,
  UniformItemRecord,
  UniformSeason,
  UniformVariantRecord,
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

type UniformTab = 'sale' | 'master' | 'history' | 'reports';

export default function UniformsPage() {
  const { setup, yearId } = useFees();
  const canMasterView = hasAnyStorePerm([STORE_PERM.UNIFORM_MASTER_VIEW, STORE_PERM.UNIFORM_MASTER_EDIT]);
  const canSale = hasStorePerm(STORE_PERM.UNIFORM_SALE_CREATE);
  const canHistory = hasStorePerm(STORE_PERM.UNIFORM_SALES_VIEW);
  const canReports = hasStorePerm(STORE_PERM.UNIFORM_REPORTS);

  const tabItems = useMemo<[UniformTab, string][]>(() => {
    const items: [UniformTab, string][] = [];
    if (canSale) items.push(['sale', 'Student Uniform Sale']);
    if (canMasterView) items.push(['master', 'Uniform Master']);
    if (canHistory) items.push(['history', 'Sales History']);
    if (canReports) items.push(['reports', 'Uniform Reports']);
    return items;
  }, [canSale, canMasterView, canHistory, canReports]);

  const [tab, setTab] = useState<UniformTab>(tabItems[0]?.[0] ?? 'sale');

  useEffect(() => {
    if (tabItems.length > 0 && !tabItems.some(([k]) => k === tab)) {
      setTab(tabItems[0][0]);
    }
  }, [tabItems, tab]);

  if (!yearId || !setup) {
    return <Notice kind="info">Loading academic session…</Notice>;
  }

  if (tabItems.length === 0) {
    return <Notice kind="warn">You do not have permission to access School Uniform Store.</Notice>;
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="School Uniform Store"
        sub="Summer/Winter uniform items, sizes & free-size pricing, student sales, receipts, and reports."
      />
      <Tabs value={tab} onChange={setTab} items={tabItems} />

      {tab === 'sale' && canSale && <UniformSaleTab />}
      {tab === 'master' && canMasterView && <UniformMasterTab />}
      {tab === 'history' && canHistory && <SalesHistoryView domain="UNIFORM" />}
      {tab === 'reports' && canReports && <StoreReportView endpoint="uniforms" title="School Uniform Reports" />}
    </div>
  );
}

// ===========================================================================
// TAB 1: UNIFORM MASTER
// ===========================================================================
function UniformMasterTab() {
  const { setup, yearId } = useFees();
  const toast = useToast();
  const canEdit = hasStorePerm(STORE_PERM.UNIFORM_MASTER_EDIT);

  const [seasonFilter, setSeasonFilter] = useState('');
  const [classFilter, setClassFilter] = useState('');
  const [items, setItems] = useState<UniformItemRecord[]>([]);
  const [loading, setLoading] = useState(false);

  // Create Uniform Item
  const [newName, setNewName] = useState('');
  const [newSeason, setNewSeason] = useState<UniformSeason>('SUMMER');
  const [newGender, setNewGender] = useState<UniformGender>('UNISEX');
  const [newClassId, setNewClassId] = useState('');
  const [savingItem, setSavingItem] = useState(false);

  // Add Size Variant
  const [addingToItemId, setAddingToItemId] = useState<number | null>(null);
  const [sizeLabel, setSizeLabel] = useState('');
  const [isFreeSize, setIsFreeSize] = useState(false);
  const [variantPrice, setVariantPrice] = useState('');
  const [variantStock, setVariantStock] = useState('');
  const [savingVariant, setSavingVariant] = useState(false);

  // Copy across sessions
  const [copyOpen, setCopyOpen] = useState(false);
  const [srcSessionId, setSrcSessionId] = useState('');
  const [copying, setCopying] = useState(false);

  const loadItems = useCallback(async () => {
    if (!yearId) return;
    setLoading(true);
    try {
      const q = buildQuery({
        sessionId: yearId,
        season: seasonFilter,
        classId: classFilter,
        includeInactive: true,
      });
      const rows = await storeApi<UniformItemRecord[]>('GET', `/uniforms/items${q}`);
      setItems(rows || []);
    } catch (e: unknown) {
      toast(errMsg(e, 'Failed to load uniform items'), true);
    } finally {
      setLoading(false);
    }
  }, [yearId, seasonFilter, classFilter, toast]);

  useEffect(() => { loadItems(); }, [loadItems]);

  async function handleCreateItem(e: React.FormEvent) {
    e.preventDefault();
    if (!yearId || !newName.trim()) return;
    setSavingItem(true);
    try {
      await storeApi('POST', '/uniforms/items', {
        sessionId: yearId,
        classId: newClassId || null,
        season: newSeason,
        gender: newGender,
        itemName: newName.trim(),
      });
      setNewName('');
      toast('Uniform item created');
      loadItems();
    } catch (err: unknown) {
      toast(errMsg(err, 'Failed to create uniform item'), true);
    } finally {
      setSavingItem(false);
    }
  }

  async function handleAddVariant(e: React.FormEvent) {
    e.preventDefault();
    if (!addingToItemId) return;
    const label = isFreeSize ? 'FREE_SIZE' : sizeLabel.trim();
    if (!label) return;
    setSavingVariant(true);
    try {
      await storeApi('POST', `/uniforms/items/${addingToItemId}/variants`, {
        sizeLabel: label,
        isFreeSize,
        unitPrice: Number(variantPrice || 0),
        trackStock: variantStock.trim() !== '',
        stockQty: variantStock.trim() !== '' ? Number(variantStock) : null,
      });
      setSizeLabel('');
      setIsFreeSize(false);
      setVariantPrice('');
      setVariantStock('');
      setAddingToItemId(null);
      toast('Size variant added');
      loadItems();
    } catch (err: unknown) {
      toast(errMsg(err, 'Failed to add size variant'), true);
    } finally {
      setSavingVariant(false);
    }
  }

  async function toggleItemActive(item: UniformItemRecord) {
    try {
      await storeApi('PUT', `/uniforms/items/${item.id}`, { isActive: !item.is_active });
      toast(item.is_active ? 'Item deactivated' : 'Item activated');
      loadItems();
    } catch (err: unknown) {
      toast(errMsg(err, 'Update failed'), true);
    }
  }

  async function toggleVariantActive(v: UniformVariantRecord) {
    try {
      await storeApi('PUT', `/uniforms/variants/${v.id}`, { isActive: !v.is_active });
      toast(v.is_active ? 'Size deactivated' : 'Size activated');
      loadItems();
    } catch (err: unknown) {
      toast(errMsg(err, 'Update failed'), true);
    }
  }

  async function handleCopySession(e: React.FormEvent) {
    e.preventDefault();
    if (!srcSessionId || !yearId) return;
    setCopying(true);
    try {
      const res = await storeApi<{ copiedItems: number; copiedVariants: number; skippedItems: number }>('POST', '/uniforms/copy-session', {
        sourceSessionId: srcSessionId,
        targetSessionId: yearId,
        classId: classFilter || undefined,
      });
      toast(`Copied ${res.copiedItems} item(s), ${res.copiedVariants} size(s). Skipped ${res.skippedItems}.`);
      setCopyOpen(false);
      loadItems();
    } catch (err: unknown) {
      toast(errMsg(err, 'Copy failed'), true);
    } finally {
      setCopying(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap gap-3">
          <Field label="Season" className="w-40">
            <Select value={seasonFilter} onChange={(e) => setSeasonFilter(e.target.value)}>
              <option value="">All seasons</option>
              {UNIFORM_SEASONS.map(([k, lbl]) => <option key={k} value={k}>{lbl}</option>)}
            </Select>
          </Field>
          <Field label="Class" className="w-48">
            <Select value={classFilter} onChange={(e) => setClassFilter(e.target.value)}>
              <option value="">All classes</option>
              {setup?.classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </Field>
        </div>
        <PermissionGate perm={STORE_PERM.UNIFORM_MASTER_EDIT}>
          <Btn kind="secondary" onClick={() => setCopyOpen((v) => !v)}>
            <span className="flex items-center gap-1.5"><Copy className="h-4 w-4" /> Copy from Previous Session</span>
          </Btn>
        </PermissionGate>
      </div>

      {copyOpen && canEdit && (
        <Panel title="Copy Uniform Master to Current Session">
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
              {copying ? 'Copying…' : 'Copy Items & Sizes'}
            </Btn>
            <Btn kind="secondary" onClick={() => setCopyOpen(false)}>Close</Btn>
          </form>
        </Panel>
      )}

      <PermissionGate perm={STORE_PERM.UNIFORM_MASTER_EDIT}>
        <Panel title="Add Uniform Item">
          <form onSubmit={handleCreateItem} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Field label="Item Name" className="lg:col-span-2">
              <Input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="e.g. White Half-Sleeve Shirt" required />
            </Field>
            <Field label="Season">
              <Select value={newSeason} onChange={(e) => setNewSeason(e.target.value as UniformSeason)}>
                {UNIFORM_SEASONS.map(([k, lbl]) => <option key={k} value={k}>{lbl}</option>)}
              </Select>
            </Field>
            <Field label="Gender">
              <Select value={newGender} onChange={(e) => setNewGender(e.target.value as UniformGender)}>
                {UNIFORM_GENDERS.map(([k, lbl]) => <option key={k} value={k}>{lbl}</option>)}
              </Select>
            </Field>
            <Field label="Class Scope">
              <Select value={newClassId} onChange={(e) => setNewClassId(e.target.value)}>
                <option value="">All Classes</option>
                {setup?.classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
            </Field>
            <div className="sm:col-span-2 lg:col-span-5 flex justify-end">
              <Btn type="submit" kind="primary" disabled={savingItem}>
                <span className="flex items-center gap-1"><Plus className="h-4 w-4" /> {savingItem ? 'Saving…' : 'Add Uniform Item'}</span>
              </Btn>
            </div>
          </form>
        </Panel>
      </PermissionGate>

      {loading && <p className="py-6 text-center text-sm text-slate-500">Loading uniform items…</p>}
      {!loading && items.length === 0 && <Panel><Empty>No uniform items configured for this session yet.</Empty></Panel>}

      {!loading && items.map((it) => (
        <Panel
          key={it.id}
          title={
            <span className="flex flex-wrap items-center gap-2">
              {it.item_name}
              <Tag tone="info">{it.season}</Tag>
              <Tag tone="neutral">{it.class_name || 'All Classes'}</Tag>
              <Tag tone="neutral">{it.gender}</Tag>
              {!it.is_active && <Tag tone="bad">Inactive</Tag>}
            </span>
          }
          actions={
            canEdit && (
              <div className="flex items-center gap-2">
                <Btn size="sm" kind="secondary" onClick={() => toggleItemActive(it)}>
                  {it.is_active ? 'Deactivate' : 'Activate'}
                </Btn>
                <Btn size="sm" kind="primary" onClick={() => setAddingToItemId(addingToItemId === it.id ? null : it.id)}>
                  <span className="flex items-center gap-1"><Plus className="h-3.5 w-3.5" /> Add Size</span>
                </Btn>
              </div>
            )
          }
          bodyClass="p-0"
        >
          {addingToItemId === it.id && canEdit && (
            <form onSubmit={handleAddVariant} className="grid gap-3 border-b border-[#F0F1FA] bg-[#F8F9FE] p-4 sm:grid-cols-2 lg:grid-cols-4">
              <Field label="Size Label">
                <Input
                  value={isFreeSize ? 'FREE_SIZE' : sizeLabel}
                  disabled={isFreeSize}
                  onChange={(e) => setSizeLabel(e.target.value)}
                  placeholder="e.g. 28, 30, M, L"
                  required={!isFreeSize}
                />
              </Field>
              <Field label="Price (₹)">
                <Input type="number" step="0.01" min="0" value={variantPrice} onChange={(e) => setVariantPrice(e.target.value)} required />
              </Field>
              <Field label="Optional Stock Qty">
                <Input type="number" min="0" value={variantStock} onChange={(e) => setVariantStock(e.target.value)} placeholder="Optional" />
              </Field>
              <div className="flex flex-col justify-end gap-2">
                <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                  <input type="checkbox" checked={isFreeSize} onChange={(e) => setIsFreeSize(e.target.checked)} />
                  Free Size
                </label>
                <div className="flex gap-2">
                  <Btn size="sm" kind="primary" type="submit" disabled={savingVariant}>{savingVariant ? 'Saving…' : 'Save Size'}</Btn>
                  <Btn size="sm" kind="secondary" onClick={() => setAddingToItemId(null)}>Cancel</Btn>
                </div>
              </div>
            </form>
          )}

          {it.variants.length === 0 ? (
            <Empty>No sizes added yet.</Empty>
          ) : (
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-2 text-left">Size</th>
                  <th className="px-4 py-2 text-right">Price</th>
                  <th className="px-4 py-2 text-right">Stock</th>
                  <th className="px-4 py-2 text-left">Status</th>
                  {canEdit && <th className="px-4 py-2 text-right">Action</th>}
                </tr>
              </thead>
              <tbody>
                {it.variants.map((v) => (
                  <tr key={v.id} className="border-t border-slate-100">
                    <td className="px-4 py-2 font-medium">{v.is_free_size ? 'Free Size' : v.size_label}</td>
                    <td className="px-4 py-2 text-right font-semibold">{inr(v.unit_price)}</td>
                    <td className="px-4 py-2 text-right text-xs text-slate-500">{v.track_stock ? v.stock_qty ?? 0 : '—'}</td>
                    <td className="px-4 py-2"><Tag tone={v.is_active ? 'ok' : 'bad'}>{v.is_active ? 'Active' : 'Inactive'}</Tag></td>
                    {canEdit && (
                      <td className="px-4 py-2 text-right">
                        <Btn size="sm" kind="link" onClick={() => toggleVariantActive(v)}>
                          {v.is_active ? 'Deactivate' : 'Activate'}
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
// TAB 2: STUDENT UNIFORM SALE
// ===========================================================================
interface CartLine {
  key: string;
  uniformItemId: number;
  itemName: string;
  season: string;
  uniformVariantId: number;
  sizeLabel: string;
  unitPrice: number;
  qty: number;
}

function UniformSaleTab() {
  const { yearId } = useFees();
  const toast = useToast();

  const [student, setStudent] = useState<PickedStudent | null>(null);
  const [catalog, setCatalog] = useState<UniformItemRecord[]>([]);
  const [loadingCat, setLoadingCat] = useState(false);

  const [selectedItemId, setSelectedItemId] = useState('');
  const [selectedVariantId, setSelectedVariantId] = useState('');
  const [qty, setQty] = useState('1');
  const [cart, setCart] = useState<CartLine[]>([]);

  const [saleDate, setSaleDate] = useState(todayISO());
  const [discountAmount, setDiscountAmount] = useState('0');
  const [discountReason, setDiscountReason] = useState('');
  const [collectNow, setCollectNow] = useState(true);
  const [paymentMode, setPaymentMode] = useState<StorePaymentMode>('CASH');
  const [payAmount, setPayAmount] = useState('');
  const [referenceNo, setReferenceNo] = useState('');
  const [bankName, setBankName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [idemKey, setIdemKey] = useState(() => newIdempotencyKey('unsale'));
  const [receiptSale, setReceiptSale] = useState<StoreSaleDetail | null>(null);

  useEffect(() => {
    if (!student || !yearId) {
      setCatalog([]);
      setCart([]);
      return;
    }
    let active = true;
    setLoadingCat(true);
    storeApi<{ items: UniformItemRecord[] }>('GET', `/uniforms/applicable/${student.id}?sessionId=${yearId}`)
      .then((res) => {
        if (!active) return;
        setCatalog(res.items || []);
        setCart([]);
        setSelectedItemId('');
        setSelectedVariantId('');
        setIdemKey(newIdempotencyKey('unsale'));
      })
      .catch((e: unknown) => toast(errMsg(e, 'Could not load uniform items'), true))
      .finally(() => { if (active) setLoadingCat(false); });
    return () => { active = false; };
  }, [student, yearId, toast]);

  const currentItem = catalog.find((i) => String(i.id) === selectedItemId) ?? null;
  const activeVariants = currentItem?.variants.filter((v) => v.is_active) ?? [];

  function addToCart() {
    if (!currentItem) return;
    const v = activeVariants.find((x) => String(x.id) === selectedVariantId);
    if (!v) return toast('Please select a size', true);
    const q = Math.max(1, Number(qty || 1));
    const key = `${currentItem.id}:${v.id}`;
    setCart((prev) => {
      const idx = prev.findIndex((c) => c.key === key);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], qty: next[idx].qty + q };
        return next;
      }
      return [
        ...prev,
        {
          key,
          uniformItemId: currentItem.id,
          itemName: currentItem.item_name,
          season: currentItem.season,
          uniformVariantId: v.id,
          sizeLabel: v.is_free_size ? 'Free Size' : v.size_label,
          unitPrice: Number(v.unit_price),
          qty: q,
        },
      ];
    });
    setQty('1');
  }

  const gross = cart.reduce((acc, c) => acc + c.unitPrice * c.qty, 0);
  const disc = Math.max(0, Number(discountAmount || 0));
  const net = Math.max(0, gross - disc);

  useEffect(() => {
    if (collectNow) setPayAmount(net > 0 ? net.toFixed(2) : '');
  }, [net, collectNow]);

  async function handleSubmit() {
    if (!student || !yearId) return toast('Select a student', true);
    if (cart.length === 0) return toast('Add at least one uniform item', true);
    if (disc > gross) return toast('Discount cannot exceed gross total', true);

    let payment: StorePaymentInput | null = null;
    if (collectNow && Number(payAmount) > 0) {
      const pAmt = Number(payAmount);
      if (pAmt > net + 0.001) return toast(`Payment cannot exceed net payable (${inr(net)})`, true);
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
        '/uniforms/sales',
        {
          sessionId: yearId,
          studentId: student.id,
          saleDate,
          items: cart.map((c) => ({
            uniformItemId: c.uniformItemId,
            uniformVariantId: c.uniformVariantId,
            qty: c.qty,
          })),
          discountAmount: disc,
          discountReason: discountReason.trim() || null,
          idempotencyKey: idemKey,
          payment,
        },
        { idempotencyKey: idemKey }
      );
      toast(`Uniform sale recorded: ${sale.receipt_code}`);
      setReceiptSale(sale);
      setCart([]);
      setIdemKey(newIdempotencyKey('unsale'));
      setDiscountAmount('0');
      setDiscountReason('');
      setReferenceNo('');
      setBankName('');
    } catch (e: unknown) {
      toast(errMsg(e, 'Failed to create uniform sale'), true);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      <Panel title="1. Select Student">
        <StudentPicker sessionId={yearId} value={student} onChange={setStudent} />
      </Panel>

      {student && loadingCat && <Notice kind="info">Loading applicable uniform items…</Notice>}

      {student && !loadingCat && (
        <>
          <Panel title="2. Add Uniform Items">
            {catalog.length === 0 ? (
              <Empty>No active uniform items found for this student&apos;s class.</Empty>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5 items-end">
                <Field label="Uniform Item" className="lg:col-span-2">
                  <Select value={selectedItemId} onChange={(e) => { setSelectedItemId(e.target.value); setSelectedVariantId(''); }}>
                    <option value="">Select item</option>
                    {catalog.map((i) => (
                      <option key={i.id} value={i.id}>{i.item_name} ({i.season})</option>
                    ))}
                  </Select>
                </Field>
                <Field label="Size & Price">
                  <Select value={selectedVariantId} onChange={(e) => setSelectedVariantId(e.target.value)} disabled={!currentItem}>
                    <option value="">Select size</option>
                    {activeVariants.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.is_free_size ? 'Free Size' : v.size_label} — {inr(v.unit_price)}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Qty">
                  <Input type="number" min="1" max="50" value={qty} onChange={(e) => setQty(e.target.value)} />
                </Field>
                <Btn kind="primary" onClick={addToCart} disabled={!selectedItemId || !selectedVariantId}>
                  <span className="flex items-center justify-center gap-1"><Plus className="h-4 w-4" /> Add</span>
                </Btn>
              </div>
            )}
          </Panel>

          {cart.length > 0 && (
            <>
              <Panel title={`Selected Items (${cart.length})`} bodyClass="p-0">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-2 text-left">Item</th>
                      <th className="px-4 py-2 text-left">Season</th>
                      <th className="px-4 py-2 text-left">Size</th>
                      <th className="px-4 py-2 text-right">Qty</th>
                      <th className="px-4 py-2 text-right">Rate</th>
                      <th className="px-4 py-2 text-right">Total</th>
                      <th className="w-12 px-4 py-2" />
                    </tr>
                  </thead>
                  <tbody>
                    {cart.map((c) => (
                      <tr key={c.key} className="border-t border-slate-100">
                        <td className="px-4 py-2 font-medium">{c.itemName}</td>
                        <td className="px-4 py-2 text-xs text-slate-600">{c.season}</td>
                        <td className="px-4 py-2 text-xs font-medium">{c.sizeLabel}</td>
                        <td className="px-4 py-2 text-right">{c.qty}</td>
                        <td className="px-4 py-2 text-right">{inr(c.unitPrice)}</td>
                        <td className="px-4 py-2 text-right font-semibold">{inr(c.unitPrice * c.qty)}</td>
                        <td className="px-4 py-2 text-right">
                          <button type="button" onClick={() => setCart((p) => p.filter((x) => x.key !== c.key))} className="text-red-500 hover:text-red-700 cursor-pointer">
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Panel>

              <Panel title="3. Billing Summary & Payment">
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
                          <Input type="number" step="0.01" min="0" max={net} value={payAmount} onChange={(e) => setPayAmount(e.target.value)} />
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
                      <div className="flex justify-between"><span className="text-slate-600">Gross Total</span><span className="font-semibold">{inr(gross)}</span></div>
                      <div className="flex justify-between text-amber-800"><span>Discount</span><span>− {inr(disc)}</span></div>
                      <div className="flex justify-between border-t border-[#DCDDF5] pt-2 text-base font-bold text-[#1F1F1F]">
                        <span>Net Payable</span><span>{inr(net)}</span>
                      </div>
                      <div className="flex justify-between text-emerald-700 font-semibold">
                        <span>Paying Now</span><span>{inr(collectNow ? Number(payAmount || 0) : 0)}</span>
                      </div>
                      <div className="flex justify-between text-red-700 font-semibold">
                        <span>Balance Due</span><span>{inr(Math.max(0, net - (collectNow ? Number(payAmount || 0) : 0)))}</span>
                      </div>
                    </div>
                    <Btn kind="primary" size="lg" className="w-full" disabled={submitting} onClick={handleSubmit}>
                      {submitting ? 'Generating Receipt…' : 'Complete Sale & Generate Receipt'}
                    </Btn>
                  </div>
                </div>
              </Panel>
            </>
          )}
        </>
      )}

      <ReceiptModal
        open={Boolean(receiptSale)}
        domain="UNIFORM"
        saleId={receiptSale?.id ?? null}
        initialSale={receiptSale}
        onClose={() => setReceiptSale(null)}
      />
    </div>
  );
}
