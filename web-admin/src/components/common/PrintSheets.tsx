'use client';

import React from 'react';
import { createPortal } from 'react-dom';
import { Printer, X } from 'lucide-react';

/**
 * Print preview for sheets of one or more pages. The sheets are put straight under <body>, and while
 * printing everything else on the page is hidden, so long lists run over as many pages as they need.
 * Wrap each page in <section className="print-page">.
 */
export default function PrintSheets({ title, landscape, onClose, children }: { title: string; landscape?: boolean; onClose: () => void; children: React.ReactNode }) {
  React.useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);
  if (typeof document === 'undefined') return null;
  return createPortal(
    <div className="print-sheets fixed inset-0 z-[60] overflow-auto bg-slate-200">
      <style>{`
        .print-sheets .print-page { background: #fff; color: #000; margin: 16px auto; padding: 10mm; width: ${landscape ? '297mm' : '210mm'}; max-width: calc(100% - 32px); }
        .print-sheets table { border-collapse: collapse; width: 100%; }
        .print-sheets th, .print-sheets td { border: 1px solid #555; padding: 3px 5px; }
        .print-sheets thead { display: table-header-group; }
        .print-sheets tr { break-inside: avoid; }
        @media print {
          @page { size: A4 ${landscape ? 'landscape' : 'portrait'}; margin: 9mm; }
          html, body { height: auto !important; overflow: visible !important; background: #fff !important; }
          body > *:not(.print-sheets) { display: none !important; }
          .print-sheets { position: static !important; overflow: visible !important; background: #fff !important; }
          .print-sheets .print-bar { display: none !important; }
          .print-sheets .print-page { margin: 0; padding: 0; width: auto; max-width: none; break-after: page; }
          .print-sheets .print-page:last-child { break-after: auto; }
        }
      `}</style>
      <div className="print-bar sticky top-0 z-10 flex items-center gap-3 border-b border-slate-300 bg-white px-4 py-2.5">
        <span className="mr-auto text-sm font-bold text-[#0f1d3a]">{title}</span>
        <button type="button" onClick={() => window.print()} className="inline-flex h-9 items-center gap-2 rounded-lg bg-[#0060e0] px-4 text-sm font-semibold text-white hover:bg-[#004fba] cursor-pointer"><Printer className="h-4 w-4" /> Print</button>
        <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-2 hover:bg-slate-100 cursor-pointer"><X className="h-4 w-4" /></button>
      </div>
      {children}
    </div>,
    document.body
  );
}

export function PrintHead({ school, title, sub }: { school: { name: string; logoUrl?: string; address?: string }; title: string; sub?: React.ReactNode }) {
  return (
    <div className="mb-2 flex items-center gap-3 border-b-2 border-black pb-2">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {school.logoUrl ? <img src={school.logoUrl} alt="" className="h-12 w-12 object-contain" /> : null}
      <div className="flex-1 text-center">
        <div className="text-lg font-bold leading-tight">{school.name}</div>
        {school.address ? <div className="text-[11px]">{school.address}</div> : null}
        <div className="mt-0.5 text-sm font-bold">{title}</div>
        {sub ? <div className="text-xs">{sub}</div> : null}
      </div>
      {school.logoUrl ? <div className="w-12" /> : null}
    </div>
  );
}
