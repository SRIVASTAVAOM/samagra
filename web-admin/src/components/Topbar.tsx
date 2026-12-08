'use client';

import React, { useState } from 'react';
import { AlertCircle, Menu, PanelLeft, PanelTop } from 'lucide-react';
import type { NavLayout } from '@/lib/navConfig';
import { SessionSwitcher } from '@/components/SessionSwitcher';
import RaiseComplainModal from '@/components/support/RaiseComplainModal';

type ActionProps = {
  layout: NavLayout;
  onToggleLayout: () => void;
  /** 'dark' sits on the navy top header, 'light' on the white bar of the sidebar layout. */
  tone: 'dark' | 'light';
};

/** Session switch, Raise Complain and the header/sidebar switch. Labels show on wide screens, icons only below. */
export function HeaderActions({ layout, onToggleLayout, tone }: ActionProps) {
  const [supportOpen, setSupportOpen] = useState(false);
  const [originPath, setOriginPath] = useState('/');
  const toSidebar = layout === 'header';
  const switchCls = tone === 'dark'
    ? 'border-white/15 bg-white/5 text-white/80 hover:bg-white/10 hover:text-white'
    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50';

  return (
    <div className="flex items-center gap-2 shrink-0">
      <SessionSwitcher />
      <button
        type="button"
        onClick={() => {
          setOriginPath(window.location.pathname);
          setSupportOpen(true);
        }}
        title="Raise Complain"
        aria-label="Raise Complain"
        className="flex items-center gap-1.5 h-8 px-2.5 rounded-full bg-[#f7920c] hover:bg-[#e08200] text-white font-semibold text-xs transition cursor-pointer"
      >
        <AlertCircle className="w-4 h-4" />
        <span className="hidden min-[1440px]:inline">Raise Complain</span>
      </button>
      {supportOpen && (
        <RaiseComplainModal
          originPath={originPath}
          onClose={() => setSupportOpen(false)}
        />
      )}

      <button
        type="button"
        onClick={onToggleLayout}
        title={toSidebar ? 'Move menu to sidebar' : 'Move menu to header'}
        aria-label={toSidebar ? 'Switch menu to sidebar' : 'Switch menu to header'}
        className={`hidden md:flex items-center gap-1.5 h-8 px-2.5 rounded-full border text-xs font-semibold transition cursor-pointer ${switchCls}`}
      >
        {toSidebar ? <PanelLeft className="w-4 h-4" /> : <PanelTop className="w-4 h-4" />}
        <span className="hidden min-[1440px]:inline">{toSidebar ? 'Sidebar' : 'Header menu'}</span>
      </button>
    </div>
  );
}

type TopbarProps = {
  /** Opens the sidebar drawer on screens below md. */
  onMenuClick?: () => void;
  layout: NavLayout;
  onToggleLayout: () => void;
};

/** Slim bar used only in the sidebar layout: menu button on phones, actions on the right. */
export function Topbar({ onMenuClick, layout, onToggleLayout }: TopbarProps) {
  return (
    <header className="no-print h-14 bg-white border-b border-slate-200 px-4 md:px-6 flex items-center gap-3 shrink-0">
      {onMenuClick && (
        <button
          type="button"
          onClick={onMenuClick}
          aria-label="Open navigation menu"
          className="md:hidden p-2 -ml-1 rounded-md text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer shrink-0"
        >
          <Menu className="w-5 h-5" />
        </button>
      )}
      <div className="flex-1" />
      <HeaderActions layout={layout} onToggleLayout={onToggleLayout} tone="light" />
    </header>
  );
}
