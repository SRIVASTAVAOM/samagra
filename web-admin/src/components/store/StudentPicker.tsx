'use client';

/**
 * Reusable Student Search & Picker for Book & Uniform Store.
 * Reuses the existing endpoint: GET /api/v1/fees/students?q=...&sessionId=...&limit=12
 * (zero changes to existing Fee pages).
 */
import React, { useEffect, useState } from 'react';
import { Search, UserCheck, X } from 'lucide-react';
import { feeApi } from '@/lib/feeApi';
import { Input, Btn } from '@/components/fees/ui';

export interface PickedStudent {
  id: string;
  student_id?: string;
  first_name?: string;
  last_name?: string;
  full_name?: string;
  name?: string;
  admission_number?: string;
  class_name?: string;
  section_name?: string;
  current_class_id?: string;
  class_id?: string;
  section_id?: string;
}

function displayName(s: PickedStudent): string {
  return s.full_name || s.name || [s.first_name, s.last_name].filter(Boolean).join(' ').trim() || 'Student';
}

function resolveStudentId(s: PickedStudent): string {
  return s.student_id || s.id;
}

export function StudentPicker({
  sessionId,
  value,
  onChange,
  placeholder = 'Search student by name or admission no…',
}: {
  sessionId: string | null;
  value: PickedStudent | null;
  onChange: (student: PickedStudent | null) => void;
  placeholder?: string;
}) {
  const [term, setTerm] = useState('');
  const [results, setResults] = useState<PickedStudent[]>([]);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!sessionId || term.trim().length < 2) {
      setResults([]);
      return;
    }
    let active = true;
    const t = setTimeout(async () => {
      setLoading(true);
      try {
        const rows = await feeApi<PickedStudent[]>(
          'GET',
          `/students?q=${encodeURIComponent(term.trim())}&sessionId=${sessionId}&limit=12`
        );
        if (active) {
          setResults(Array.isArray(rows) ? rows : []);
          setOpen(true);
        }
      } catch {
        if (active) setResults([]);
      } finally {
        if (active) setLoading(false);
      }
    }, 250);
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [term, sessionId]);

  if (value) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-xl border border-[#DCDDF5] bg-[#F5F7FF] px-4 py-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#4B49AC] text-white">
            <UserCheck className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold text-[#1F1F1F]">{displayName(value)}</div>
            <div className="text-xs text-slate-600">
              {value.admission_number ? `Adm: ${value.admission_number}` : ''}
              {value.class_name ? ` • ${value.class_name}${value.section_name ? ' - ' + value.section_name : ''}` : ''}
            </div>
          </div>
        </div>
        <Btn size="sm" kind="secondary" onClick={() => { onChange(null); setTerm(''); }}>
          <span className="flex items-center gap-1"><X className="h-3.5 w-3.5" /> Change</span>
        </Btn>
      </div>
    );
  }

  return (
    <div className="relative">
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <Input
          className="pl-9"
          value={term}
          onChange={(e) => setTerm(e.target.value)}
          onFocus={() => results.length > 0 && setOpen(true)}
          placeholder={placeholder}
          disabled={!sessionId}
        />
      </div>
      {open && term.trim().length >= 2 && (
        <div className="absolute z-30 mt-1.5 max-h-72 w-full overflow-y-auto rounded-xl border border-[#E4E6F2] bg-white shadow-xl">
          {loading && <p className="px-4 py-3 text-xs text-slate-500">Searching students…</p>}
          {!loading && results.length === 0 && (
            <p className="px-4 py-3 text-xs text-slate-500">No students found matching &ldquo;{term}&rdquo;.</p>
          )}
          {!loading && results.map((s) => {
            const sid = resolveStudentId(s);
            return (
              <button
                key={sid}
                type="button"
                onClick={() => {
                  onChange({ ...s, id: sid, student_id: sid });
                  setOpen(false);
                }}
                className="flex w-full items-center justify-between gap-2 border-b border-slate-100 px-4 py-2.5 text-left text-sm hover:bg-[#F5F7FF] last:border-b-0 cursor-pointer"
              >
                <div className="min-w-0">
                  <div className="font-medium text-slate-900 truncate">{displayName(s)}</div>
                  <div className="text-xs text-slate-500">
                    Adm: {s.admission_number || '-'}
                  </div>
                </div>
                <span className="shrink-0 rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                  {s.class_name || '-'}{s.section_name ? ` - ${s.section_name}` : ''}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
