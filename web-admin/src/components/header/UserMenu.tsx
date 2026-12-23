'use client';

/** Avatar button in the header: who is logged in, profile / password, and logout. */
import React from 'react';
import Link from 'next/link';
import { ChevronDown, KeyRound, LogOut, UserRound } from 'lucide-react';

type Props = {
  user: { displayName?: string | null; identifier?: string; roles?: string[] } | null;
  /** Hide profile links (Super Admin has no profile page). */
  showProfile: boolean;
  onLogout: () => void;
};

const ROLE_LABEL: Record<string, string> = {
  SUPER_ADMIN: 'Super Admin',
  ADMIN: 'Admin',
  PRINCIPAL: 'Principal',
  TEACHER: 'Teacher',
  STAFF: 'Staff',
};

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'U';
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

export function UserMenu({ user, showProfile, onLogout }: Props) {
  const [open, setOpen] = React.useState(false);
  const box = React.useRef<HTMLDivElement>(null);

  const name = (user?.displayName || user?.identifier || 'User').trim();
  const firstName = name.split(/\s+/)[0];
  const roles = user?.roles ?? [];
  const role = ['SUPER_ADMIN', 'ADMIN', 'PRINCIPAL', 'TEACHER', 'STAFF'].find((r) => roles.includes(r as never));
  const roleLabel = role ? ROLE_LABEL[role] : '';

  React.useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const item = 'flex items-center gap-2.5 px-3 py-2 text-[13px] text-slate-700 hover:bg-slate-50 transition-colors';

  return (
    <div ref={box} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        title={name}
        className="flex items-center gap-1.5 h-9 pl-0.5 pr-2 rounded-full border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 transition-colors cursor-pointer"
      >
        <span className="w-8 h-8 rounded-full bg-sky-600 text-white flex items-center justify-center text-xs font-bold">
          {initials(name)}
        </span>
        <span className="hidden min-[1280px]:inline text-[13px] font-semibold max-w-[110px] truncate">{firstName}</span>
        <ChevronDown className={`w-3.5 h-3.5 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div role="menu" className="absolute right-0 top-full mt-2 w-60 rounded-xl bg-white shadow-xl ring-1 ring-slate-200 overflow-hidden z-50">
          <div className="px-3 py-2.5 bg-slate-50 border-b border-slate-100">
            <div className="text-[13px] font-semibold text-slate-900 truncate">{name}</div>
            <div className="text-[11px] text-slate-500 truncate">
              {[roleLabel, user?.identifier].filter(Boolean).join(' · ')}
            </div>
          </div>
          {showProfile && (
            <>
              <Link href="/profile" role="menuitem" onClick={() => setOpen(false)} className={item}>
                <UserRound className="w-4 h-4 text-slate-400" /> My profile
              </Link>
              <Link href="/profile" role="menuitem" onClick={() => setOpen(false)} className={item}>
                <KeyRound className="w-4 h-4 text-slate-400" /> Change password
              </Link>
            </>
          )}
          <button
            type="button"
            role="menuitem"
            onClick={() => { setOpen(false); onLogout(); }}
            className={`${item} w-full text-left text-red-600 hover:bg-red-50 border-t border-slate-100 cursor-pointer`}
          >
            <LogOut className="w-4 h-4" /> Logout
          </button>
        </div>
      )}
    </div>
  );
}
