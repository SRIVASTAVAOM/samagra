'use client';

/**
 * Header search (Ctrl+K): finds any menu page the user can open, and any student
 * by name, admission no. or father's name. Opening a student shows them in Student List.
 */
import React from 'react';
import { useRouter } from 'next/navigation';
import { CornerDownLeft, GraduationCap, Loader2, Search, X } from 'lucide-react';
import { apiRequest } from '@/lib/api';
import type { NavGroup } from '@/lib/navConfig';

/** Student List listens for this to apply a search while it is already open. */
export const STUDENT_SEARCH_EVENT = 'samagra:student-search';

type MenuHit = { kind: 'menu'; key: string; name: string; group: string; section?: string; href: string; icon: NavGroup['icon'] };
type StudentHit = {
  kind: 'student';
  key: string;
  name: string;
  admNo: string;
  className: string;
  father: string;
};
type Hit = MenuHit | StudentHit;

const norm = (v: unknown) => String(v ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

type Props = {
  groups: NavGroup[];
  /** Search students too (only when the user can open Student List). */
  students: boolean;
};

export function HeaderSearch({ groups, students }: Props) {
  const router = useRouter();
  const [query, setQuery] = React.useState('');
  const [open, setOpen] = React.useState(false);
  const [active, setActive] = React.useState(0);
  const [studentHits, setStudentHits] = React.useState<StudentHit[]>([]);
  const [loading, setLoading] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const boxRef = React.useRef<HTMLDivElement>(null);

  const q = query.trim();
  const tokens = React.useMemo(() => q.split(/\s+/).map(norm).filter(Boolean), [q]);

  // Every menu page, flattened once
  const allMenus = React.useMemo<MenuHit[]>(() => {
    const seen = new Set<string>();
    const out: MenuHit[] = [];
    for (const g of groups) for (const i of g.items) {
      if (!i.href || seen.has(i.href)) continue;
      seen.add(i.href);
      out.push({ kind: 'menu', key: `m-${i.href}`, name: i.name, group: g.title, section: i.section, href: i.href, icon: i.icon });
    }
    return out;
  }, [groups]);

  const menuHits = React.useMemo(() => {
    if (!tokens.length) return [];
    return allMenus
      .filter((m) => {
        const text = norm(`${m.name} ${m.group} ${m.section ?? ''}`);
        return tokens.every((t) => text.includes(t));
      })
      // Name matches first
      .sort((a, b) => Number(!norm(a.name).includes(tokens[0])) - Number(!norm(b.name).includes(tokens[0])))
      .slice(0, 6);
  }, [allMenus, tokens]);

  // Students: server search on the first word, then every word must match
  React.useEffect(() => {
    if (!students || q.length < 2) {
      const t = setTimeout(() => { setStudentHits([]); setLoading(false); }, 0);
      return () => clearTimeout(t);
    }
    let live = true;
    const t = setTimeout(async () => {
      setLoading(true);
      try {
        const first = q.split(/\s+/)[0];
        const rows = await apiRequest<Array<Record<string, string | null>>>(`/admin/students?search=${encodeURIComponent(first)}`);
        if (!live) return;
        const hits = (rows || [])
          .filter((r) => {
            const text = norm(`${r.full_name} ${r.admission_number} ${r.father_name} ${r.class_name} ${r.section_name}`);
            return tokens.every((tk) => text.includes(tk));
          })
          .slice(0, 8)
          .map<StudentHit>((r) => ({
            kind: 'student',
            key: `s-${r.id}`,
            name: String(r.full_name ?? '').trim() || '—',
            admNo: String(r.admission_number ?? ''),
            className: [r.class_name, r.section_name].filter(Boolean).join(' - '),
            father: String(r.father_name ?? ''),
          }));
        setStudentHits(hits);
      } catch {
        if (live) setStudentHits([]);
      } finally {
        if (live) setLoading(false);
      }
    }, 300);
    return () => { live = false; clearTimeout(t); };
  }, [q, tokens, students]);

  const hits: Hit[] = React.useMemo(() => [...menuHits, ...studentHits], [menuHits, studentHits]);
  const activeIndex = Math.min(active, Math.max(hits.length - 1, 0));

  // Ctrl+K / Cmd+K focuses the search
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        inputRef.current?.focus();
        setOpen(true);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  // Close on outside click
  React.useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const close = () => {
    setOpen(false);
    setQuery('');
    inputRef.current?.blur();
  };

  const choose = (h: Hit) => {
    if (h.kind === 'menu') {
      router.push(h.href);
    } else {
      const term = h.admNo || h.name;
      router.push(`/students?search=${encodeURIComponent(term)}`);
      // Student List may already be open: tell it directly
      window.dispatchEvent(new CustomEvent(STUDENT_SEARCH_EVENT, { detail: term }));
    }
    close();
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') { close(); return; }
    if (!hits.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((activeIndex + 1) % hits.length); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((activeIndex - 1 + hits.length) % hits.length); }
    else if (e.key === 'Enter') { e.preventDefault(); choose(hits[activeIndex]); }
  };

  const showPanel = open && q.length > 0;
  const placeholder = students ? 'Menu ya student dhoondo (naam / adm no.)' : 'Menu dhoondo';

  return (
    <div ref={boxRef} className="relative w-full max-w-[340px]">
      <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
      <input
        ref={inputRef}
        value={query}
        onChange={(e) => { setQuery(e.target.value); setActive(0); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        aria-label="Search menus and students"
        className="w-full h-9 pl-8 pr-14 rounded-lg bg-slate-50 border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400
          focus:outline-none focus:bg-white focus:border-sky-500 transition-colors"
      />
      {query ? (
        <button type="button" onClick={close} aria-label="Clear search"
          className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded text-slate-400 hover:text-slate-700 cursor-pointer">
          <X className="w-3.5 h-3.5" />
        </button>
      ) : (
        <kbd className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] font-semibold text-slate-400 border border-slate-200 bg-white rounded px-1.5 py-px pointer-events-none">
          Ctrl K
        </kbd>
      )}

      {showPanel && (
        <div role="listbox" className="absolute left-0 right-0 top-full mt-1.5 max-h-[70vh] overflow-y-auto rounded-xl bg-white shadow-xl ring-1 ring-slate-200 py-1.5 z-50 min-w-[320px]">
          {menuHits.length > 0 && (
            <div className="px-3 pt-1 pb-1 text-[10.5px] font-bold uppercase tracking-wider text-[#0060e0]">Menu</div>
          )}
          {menuHits.map((h, i) => {
            const Icon = h.icon;
            const on = i === activeIndex;
            return (
              <button key={h.key} type="button" role="option" aria-selected={on}
                onMouseEnter={() => setActive(i)} onClick={() => choose(h)}
                className={`w-full flex items-center gap-2.5 px-3 py-2 text-left text-[13px] cursor-pointer ${on ? 'bg-sky-50' : ''}`}>
                <Icon className="w-4 h-4 text-slate-400 shrink-0" />
                <span className="flex-1 min-w-0 truncate text-slate-800 font-medium">{h.name}</span>
                <span className="text-[11px] text-slate-400 shrink-0">{h.group}</span>
                {on && <CornerDownLeft className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
              </button>
            );
          })}

          {students && (studentHits.length > 0 || loading) && (
            <div className={`px-3 pt-2 pb-1 text-[10.5px] font-bold uppercase tracking-wider text-[#0060e0] flex items-center gap-2 ${menuHits.length ? 'mt-1 border-t border-slate-100' : ''}`}>
              Students {loading && <Loader2 className="w-3 h-3 animate-spin" />}
            </div>
          )}
          {studentHits.map((h, j) => {
            const i = menuHits.length + j;
            const on = i === activeIndex;
            return (
              <button key={h.key} type="button" role="option" aria-selected={on}
                onMouseEnter={() => setActive(i)} onClick={() => choose(h)}
                className={`w-full flex items-center gap-2.5 px-3 py-2 text-left text-[13px] cursor-pointer ${on ? 'bg-sky-50' : ''}`}>
                <GraduationCap className="w-4 h-4 text-slate-400 shrink-0" />
                <span className="flex-1 min-w-0">
                  <span className="block truncate text-slate-800 font-medium">{h.name}</span>
                  <span className="block truncate text-[11px] text-slate-500">
                    {[h.admNo && `Adm ${h.admNo}`, h.className, h.father && `F: ${h.father}`].filter(Boolean).join(' · ')}
                  </span>
                </span>
                {on && <CornerDownLeft className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
              </button>
            );
          })}

          {!hits.length && !loading && (
            <div className="px-3 py-4 text-center text-[13px] text-slate-500">
              {students && q.length < 2 ? 'Kam se kam 2 akshar likhiye' : `"${q}" se kuch nahi mila`}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
