'use client';

/**
 * Independent RBAC helper & guard component for Book & Stationery
 * and School Uniform Store screens.
 *
 * Enforces BOTH:
 *  - School-level opt-in module flag (`book_store` / `uniform_store`)
 *  - User-level permission key (`store:book:*` / `store:uniform:*`)
 */
import React from 'react';
import { getMenuAccess } from '@/lib/menuAccess';
import { getStoredSchoolEnabledModules, isSchoolModuleEnabled } from '@/lib/schoolModules';

export const STORE_PERM = {
  BOOK_MENU: 'store:book:menu',
  BOOK_MASTER_VIEW: 'store:book:master_view',
  BOOK_MASTER_EDIT: 'store:book:master_edit',
  BOOK_SALE_CREATE: 'store:book:sale_create',
  BOOK_SALES_VIEW: 'store:book:sales_view',
  BOOK_PAYMENT: 'store:book:payment',
  BOOK_REPORTS: 'store:book:reports',
  BOOK_SALE_CANCEL: 'store:book:sale_cancel',

  UNIFORM_MENU: 'store:uniform:menu',
  UNIFORM_MASTER_VIEW: 'store:uniform:master_view',
  UNIFORM_MASTER_EDIT: 'store:uniform:master_edit',
  UNIFORM_SALE_CREATE: 'store:uniform:sale_create',
  UNIFORM_SALES_VIEW: 'store:uniform:sales_view',
  UNIFORM_PAYMENT: 'store:uniform:payment',
  UNIFORM_REPORTS: 'store:uniform:reports',
  UNIFORM_SALE_CANCEL: 'store:uniform:sale_cancel',
} as const;

export type StorePermKey = (typeof STORE_PERM)[keyof typeof STORE_PERM];

export function hasStorePerm(key: StorePermKey): boolean {
  const mod = key.startsWith('store:book:') ? 'book_store' : 'uniform_store';
  const modules = getStoredSchoolEnabledModules();
  if (!isSchoolModuleEnabled(mod, modules)) return false;

  const access = getMenuAccess();
  if (access.fullAccess) return true;
  return access.menuAccess.includes(key);
}

export function hasAnyStorePerm(keys: StorePermKey[]): boolean {
  return keys.some((k) => hasStorePerm(k));
}

export function PermissionGate({
  perm,
  anyOf,
  fallback = null,
  children,
}: {
  perm?: StorePermKey;
  anyOf?: StorePermKey[];
  fallback?: React.ReactNode;
  children: React.ReactNode;
}) {
  const ok = perm ? hasStorePerm(perm) : anyOf ? hasAnyStorePerm(anyOf) : false;
  return ok ? <>{children}</> : <>{fallback}</>;
}
