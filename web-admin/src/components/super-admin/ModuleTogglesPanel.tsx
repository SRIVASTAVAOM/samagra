'use client';

import React, { useMemo } from 'react';
import { Lock, CheckCircle2, RotateCcw } from 'lucide-react';

export interface SuperAdminModuleDef {
  key: string;
  label: string;
  description: string;
  category: string;
  isCore: boolean;
}

interface ModuleTogglesPanelProps {
  modules: SuperAdminModuleDef[];
  value: Record<string, boolean>;
  onChange: (next: Record<string, boolean>) => void;
  loading?: boolean;
  error?: string | null;
}

export default function ModuleTogglesPanel({
  modules,
  value,
  onChange,
  loading = false,
  error = null,
}: ModuleTogglesPanelProps) {
  const coreModules = useMemo(() => modules.filter((m) => m.isCore), [modules]);
  const toggleableModules = useMemo(() => modules.filter((m) => !m.isCore), [modules]);

  const groupedToggleables = useMemo(() => {
    const groups = new Map<string, SuperAdminModuleDef[]>();
    for (const mod of toggleableModules) {
      const list = groups.get(mod.category) ?? [];
      list.push(mod);
      groups.set(mod.category, list);
    }
    return Array.from(groups.entries());
  }, [toggleableModules]);

  const enabledCount = useMemo(
    () => toggleableModules.filter((m) => value[m.key] !== false).length,
    [toggleableModules, value]
  );

  const handleEnableAll = () => {
    const next = { ...value };
    for (const m of modules) {
      next[m.key] = true;
    }
    onChange(next);
  };

  if (loading) {
    return (
      <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-500">
        Loading module registry...
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-3 rounded-xl border border-amber-200 bg-amber-50 text-xs text-amber-800">
        {error}
      </div>
    );
  }

  if (modules.length === 0) {
    return null;
  }

  return (
    <div className="space-y-4">
      {/* Header & Quick Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-[11px] font-semibold text-slate-600">
          Active Toggleable Modules:{' '}
          <span className="font-bold text-slate-900">
            {enabledCount}/{toggleableModules.length}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleEnableAll}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-700 cursor-pointer transition"
          >
            <CheckCircle2 className="w-3 h-3 text-emerald-600" />
            Enable All
          </button>
          <button
            type="button"
            onClick={handleEnableAll}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-600 cursor-pointer transition"
          >
            <RotateCcw className="w-3 h-3" />
            Reset Defaults
          </button>
        </div>
      </div>

      {/* Core Modules Summary (Always ON) */}
      <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/80 space-y-2">
        <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
          <Lock className="w-3 h-3 text-slate-400" />
          Core Modules (Always ON)
        </div>
        <div className="flex flex-wrap gap-1.5">
          {coreModules.map((mod) => (
            <span
              key={mod.key}
              title={mod.description}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white border border-slate-200 text-[11px] font-semibold text-slate-700"
            >
              <Lock className="w-2.5 h-2.5 text-emerald-600" />
              {mod.label}
            </span>
          ))}
        </div>
      </div>

      {/* Toggleable Modules Grouped by Category */}
      <div className="space-y-3">
        {groupedToggleables.map(([category, items]) => (
          <div key={category} className="space-y-1.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 px-0.5">
              {category}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {items.map((mod) => {
                const isEnabled = value[mod.key] !== false;
                return (
                  <button
                    key={mod.key}
                    type="button"
                    role="switch"
                    aria-checked={isEnabled}
                    onClick={() => onChange({ ...value, [mod.key]: !isEnabled })}
                    className={`p-2.5 rounded-xl border text-left flex items-center justify-between gap-2.5 transition cursor-pointer ${
                      isEnabled
                        ? 'border-slate-200 bg-white hover:bg-slate-50'
                        : 'border-slate-200/80 bg-slate-50/60 opacity-80 hover:opacity-100'
                    }`}
                  >
                    <div className="min-w-0">
                      <span className="text-xs font-semibold text-slate-800 block truncate">
                        {mod.label}
                      </span>
                      <span className="text-[11px] text-slate-400 block line-clamp-1">
                        {mod.description}
                      </span>
                    </div>
                    <div
                      className={`w-10 h-5.5 shrink-0 flex items-center rounded-full p-0.5 transition ${
                        isEnabled ? 'bg-[#10B981] justify-end' : 'bg-slate-200 justify-start'
                      }`}
                    >
                      <div className="bg-white w-4 h-4 rounded-full shadow-xs" />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
