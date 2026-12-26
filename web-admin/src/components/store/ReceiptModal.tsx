'use client';

/**
 * Receipt View, Authenticated PDF Preview, Print, Download & Reprint Modal.
 * Fetches protected PDF as Blob via authFetch and revokes object URLs on unmount/close.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Download, Printer, RefreshCw, X } from 'lucide-react';
import { fmtDate, inr, rupeesInWords } from '@/lib/feeApi';
import { Btn, Notice, Tag } from '@/components/fees/ui';
import { StoreDomain, StoreSaleDetail, errMsg, fetchStoreBlob, storeApi, storeModeLabel } from './storeApi';

export function ReceiptModal({
  open,
  domain,
  saleId,
  initialSale,
  onClose,
}: {
  open: boolean;
  domain: StoreDomain;
  saleId: number | null;
  initialSale?: StoreSaleDetail | null;
  onClose: () => void;
}) {
  const [sale, setSale] = useState<StoreSaleDetail | null>(initialSale ?? null);
  const [loading, setLoading] = useState(false);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  const revokeUrl = (url: string | null) => {
    if (url) URL.revokeObjectURL(url);
  };

  useEffect(() => {
    if (!open) {
      setPdfUrl((prev) => { revokeUrl(prev); return null; });
      return;
    }
    if (initialSale) {
      setSale(initialSale);
      return;
    }
    if (!saleId) return;

    let active = true;
    setLoading(true);
    setError(null);
    const prefix = domain === 'BOOK' ? 'books' : 'uniforms';
    storeApi<StoreSaleDetail>('GET', `/${prefix}/sales/${saleId}`)
      .then((d) => { if (active) setSale(d); })
      .catch((e: unknown) => { if (active) setError(errMsg(e, 'Could not load receipt')); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [open, domain, saleId, initialSale]);

  useEffect(() => {
    return () => {
      setPdfUrl((prev) => { revokeUrl(prev); return null; });
    };
  }, []);

  if (!open) return null;

  const prefix = domain === 'BOOK' ? 'books' : 'uniforms';

  async function loadPdf(reprint: boolean) {
    if (!sale) return;
    setPdfLoading(true);
    setError(null);
    try {
      const blob = await fetchStoreBlob(`/${prefix}/sales/${sale.id}/receipt.pdf${reprint ? '?reprint=true' : ''}`);
      const nextUrl = URL.createObjectURL(blob);
      setPdfUrl((prev) => { revokeUrl(prev); return nextUrl; });
    } catch (e: unknown) {
      setError(errMsg(e, 'Failed to generate PDF'));
    } finally {
      setPdfLoading(false);
    }
  }

  async function downloadPdf(reprint: boolean) {
    if (!sale) return;
    setPdfLoading(true);
    setError(null);
    try {
      const blob = await fetchStoreBlob(`/${prefix}/sales/${sale.id}/receipt.pdf${reprint ? '?reprint=true' : ''}`);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${sale.receipt_code.replace(/[^A-Za-z0-9_-]/g, '_')}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e: unknown) {
      setError(errMsg(e, 'Download failed'));
    } finally {
      setPdfLoading(false);
    }
  }

  function printPreview() {
    if (iframeRef.current?.contentWindow) {
      iframeRef.current.contentWindow.print();
    } else {
      window.print();
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
      <div className="flex max-h-[92vh] w-full max-w-3xl flex-col rounded-2xl bg-white shadow-2xl overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F0F1FA] px-5 py-3.5">
          <div>
            <h3 className="text-base font-semibold text-[#1F1F1F]">
              {domain === 'BOOK' ? 'Book & Stationery Receipt' : 'School Uniform Receipt'}
            </h3>
            {sale && <p className="text-xs text-slate-500">{sale.receipt_code} • {fmtDate(sale.sale_date)}</p>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {sale && (
              <>
                <Btn size="sm" kind="secondary" disabled={pdfLoading} onClick={() => loadPdf(false)}>
                  <span className="flex items-center gap-1"><Printer className="h-3.5 w-3.5" /> {pdfUrl ? 'Refresh PDF' : 'PDF Preview'}</span>
                </Btn>
                <Btn size="sm" kind="secondary" disabled={pdfLoading} onClick={() => downloadPdf(true)}>
                  <span className="flex items-center gap-1"><RefreshCw className="h-3.5 w-3.5" /> Reprint PDF</span>
                </Btn>
                <Btn size="sm" kind="primary" disabled={pdfLoading} onClick={() => downloadPdf(false)}>
                  <span className="flex items-center gap-1"><Download className="h-3.5 w-3.5" /> Download</span>
                </Btn>
              </>
            )}
            <button type="button" onClick={onClose} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {error && <Notice kind="error">{error}</Notice>}
          {loading && <p className="py-8 text-center text-sm text-slate-500">Loading receipt…</p>}

          {pdfUrl && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>Authenticated PDF preview</span>
                <div className="flex gap-2">
                  <Btn size="sm" kind="secondary" onClick={printPreview}>Print Preview</Btn>
                  <Btn size="sm" kind="secondary" onClick={() => setPdfUrl((p) => { revokeUrl(p); return null; })}>Close Preview</Btn>
                </div>
              </div>
              <iframe ref={iframeRef} src={pdfUrl} title="Receipt PDF" className="h-[460px] w-full rounded-xl border border-slate-200" />
            </div>
          )}

          {!loading && sale && !pdfUrl && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl bg-[#F5F7FF] p-4">
                <div>
                  <div className="text-base font-bold text-[#1F1F1F]">{sale.school_name}</div>
                  {sale.school_address && <div className="text-xs text-slate-600">{sale.school_address}</div>}
                  <div className="mt-2 text-sm">
                    <span className="font-semibold">{sale.student_name}</span>
                    {sale.admission_number && <span className="text-slate-500"> • Adm: {sale.admission_number}</span>}
                  </div>
                  <div className="text-xs text-slate-600">
                    Class: {sale.class_name || '-'}{sale.section_name ? ` - ${sale.section_name}` : ''} • Session: {sale.session_label}
                  </div>
                </div>
                <div className="text-right">
                  <Tag tone={sale.status === 'ACTIVE' ? 'ok' : 'bad'}>{sale.status}</Tag>
                  <div className="mt-1 font-mono text-sm font-semibold text-[#4B49AC]">{sale.receipt_code}</div>
                  {sale.cancel_reason && <div className="mt-1 text-xs text-red-700">Reason: {sale.cancel_reason}</div>}
                </div>
              </div>

              <div className="overflow-x-auto rounded-xl border border-[#E4E6F2]">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="px-3 py-2 text-left">Item</th>
                      <th className="px-3 py-2 text-left">Category</th>
                      <th className="px-3 py-2 text-left">{domain === 'UNIFORM' ? 'Size' : 'Type'}</th>
                      <th className="px-3 py-2 text-right">Qty</th>
                      <th className="px-3 py-2 text-right">Rate</th>
                      <th className="px-3 py-2 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sale.items.map((it) => (
                      <tr key={it.id} className="border-t border-slate-100">
                        <td className="px-3 py-2 font-medium text-slate-900">{it.item_name_snapshot}</td>
                        <td className="px-3 py-2 text-xs text-slate-600">{it.category_snapshot}</td>
                        <td className="px-3 py-2 text-xs text-slate-600">
                          {domain === 'UNIFORM' ? it.size_label_snapshot || '-' : it.is_optional_snapshot ? 'Optional' : 'Mandatory'}
                        </td>
                        <td className="px-3 py-2 text-right">{it.qty}</td>
                        <td className="px-3 py-2 text-right">{inr(it.unit_price_snapshot)}</td>
                        <td className="px-3 py-2 text-right font-medium">{inr(it.line_total)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <div className="rounded-xl bg-slate-50 p-3.5 text-xs text-slate-600">
                  <div className="font-semibold text-slate-800 mb-1">Amount in Words</div>
                  <div>{rupeesInWords(Number(sale.net_payable))}</div>
                  {sale.remarks && <div className="mt-2"><strong>Remarks:</strong> {sale.remarks}</div>}
                </div>
                <div className="space-y-1.5 text-sm">
                  {domain === 'BOOK' && (
                    <>
                      <div className="flex justify-between"><span className="text-slate-500">Mandatory Subtotal</span><span>{inr(sale.subtotal_mandatory)}</span></div>
                      <div className="flex justify-between"><span className="text-slate-500">Optional Subtotal</span><span>{inr(sale.subtotal_optional)}</span></div>
                    </>
                  )}
                  <div className="flex justify-between"><span className="text-slate-500">Gross Total</span><span className="font-medium">{inr(sale.gross_total)}</span></div>
                  {Number(sale.discount_amount) > 0 && (
                    <div className="flex justify-between text-amber-800"><span>Discount</span><span>− {inr(sale.discount_amount)}</span></div>
                  )}
                  <div className="flex justify-between border-t border-slate-200 pt-1.5 font-semibold"><span>Net Payable</span><span>{inr(sale.net_payable)}</span></div>
                  <div className="flex justify-between text-emerald-700 font-semibold"><span>Paid Total</span><span>{inr(sale.paid_total)}</span></div>
                  <div className="flex justify-between font-bold text-red-700"><span>Balance Due</span><span>{inr(sale.balance_due)}</span></div>
                </div>
              </div>

              {sale.payments.length > 0 && (
                <div>
                  <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Payment History</h4>
                  <div className="overflow-x-auto rounded-xl border border-[#E4E6F2]">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 text-slate-500">
                        <tr>
                          <th className="px-3 py-2 text-left">Payment Receipt</th>
                          <th className="px-3 py-2 text-left">Date</th>
                          <th className="px-3 py-2 text-left">Mode</th>
                          <th className="px-3 py-2 text-left">Reference</th>
                          <th className="px-3 py-2 text-right">Amount</th>
                          <th className="px-3 py-2 text-left">Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {sale.payments.map((p) => (
                          <tr key={p.id} className="border-t border-slate-100">
                            <td className="px-3 py-2 font-mono">{p.payment_receipt_code}</td>
                            <td className="px-3 py-2">{fmtDate(p.payment_date)}</td>
                            <td className="px-3 py-2">{storeModeLabel(p.payment_mode)}</td>
                            <td className="px-3 py-2">{p.reference_no || '-'}</td>
                            <td className="px-3 py-2 text-right font-semibold">{inr(p.amount)}</td>
                            <td className="px-3 py-2"><Tag tone={p.status === 'ACTIVE' ? 'ok' : 'bad'}>{p.status}</Tag></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
