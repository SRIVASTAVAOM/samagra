'use client';

import React, { createContext, useContext, useEffect, useState, useMemo } from 'react';
import { api, clearSession, getCurrentUser } from '@/lib/api';

const RESERVED_SUBDOMAINS = new Set(['www', 'admin', 'hq', 'superadmin']);
const CUSTOM_DOMAIN_SCHOOL_CODES: Record<string, string> = {
  'dlsc.dlintschool.info': 'DLSC',
};

function getSubdomainSchoolCode(): string | null {
  if (typeof window === 'undefined') return null;
  const host = window.location.hostname.toLowerCase();
  if (CUSTOM_DOMAIN_SCHOOL_CODES[host]) {
    return CUSTOM_DOMAIN_SCHOOL_CODES[host];
  }
  const match = host.match(/^([a-z0-9-]+)\.samagraerp\.in$/i);
  if (match) {
    const sub = match[1].toLowerCase();
    return RESERVED_SUBDOMAINS.has(sub) ? null : sub;
  }
  return null;
}

export interface TenantFeatures {
  fees: boolean;
  transport: boolean;
  extra_fees: boolean;
  annual_matrix: boolean;
  cheque_management: boolean;
  sibling_discount: boolean;
  defaulters: boolean;
  [key: string]: boolean;
}

export interface TenantBranding {
  name: string;
  code: string;
  platformBrand: string;
  affiliation: string;
  logoUrl: string;
  campusImageUrl: string;
  heroImageUrl?: string;
  tagline: string;
  address: string;
  phone: string;
  [key: string]: any;
}

export interface TenantData {
  id: string;
  name: string;
  code: string;
  website_url?: string | null;
  websiteUrl?: string | null;
  branding: TenantBranding;
  features: TenantFeatures;
}

interface TenantContextValue {
  tenant: TenantData | null;
  features: TenantFeatures;
  branding: TenantBranding;
  loading: boolean;
  refreshTenant: () => Promise<void>;
}

const defaultFeatures: TenantFeatures = {
  fees: true,
  transport: true,
  extra_fees: true,
  annual_matrix: true,
  cheque_management: true,
  sibling_discount: true,
  defaulters: true,
};

const defaultBranding: TenantBranding = {
  name: 'School Name',
  code: 'SCHOOL',
  platformBrand: 'SAMAGRA',
  affiliation: 'Affiliated to CBSE / State Board',
  logoUrl: '/samagra-mark.png',
  campusImageUrl: '',
  tagline: 'The Complete School Platform',
  address: 'School Campus',
  phone: '+91 00000 00000',
};

const TenantContext = createContext<TenantContextValue>({
  tenant: null,
  features: defaultFeatures,
  branding: defaultBranding,
  loading: true,
  refreshTenant: async () => {},
});

export function TenantProvider({ children }: { children: React.ReactNode }) {
  const [tenant, setTenant] = useState<TenantData | null>(() => {
    if (typeof window === 'undefined') return null;
    const user = getCurrentUser();
    const expectedSubdomainCode = getSubdomainSchoolCode();
    if (
      user?.school &&
      (!expectedSubdomainCode ||
        (!user?.roles?.includes('SUPER_ADMIN') &&
          user.school.code?.toUpperCase() === expectedSubdomainCode.toUpperCase()))
    ) {
      return {
        id: user.school.id,
        name: user.school.name || '',
        code: user.school.code || '',
        website_url: user.school.website_url || user.school.websiteUrl || user.school.branding?.websiteUrl || null,
        websiteUrl: user.school.websiteUrl || user.school.website_url || user.school.branding?.websiteUrl || null,
        branding: { ...defaultBranding, ...(user.school.branding || {}), name: user.school.branding?.name || user.school.name || '' },
        features: { ...defaultFeatures, ...(user.school.features || {}) },
      };
    }
    return null;
  });
  const [loading, setLoading] = useState(true);

  const refreshTenant = async () => {
    try {
      const user = getCurrentUser();
      if (!user) {
        setTenant(null);
        setLoading(false);
        return;
      }

      const expectedSubdomainCode = getSubdomainSchoolCode();
      if (expectedSubdomainCode) {
        const userSchoolCode = user.school?.code?.toUpperCase();
        if (
          user?.roles?.includes('SUPER_ADMIN') ||
          (userSchoolCode && userSchoolCode !== expectedSubdomainCode.toUpperCase())
        ) {
          clearSession();
          setTenant(null);
          setLoading(false);
          if (typeof window !== 'undefined' && !window.location.pathname.includes('/login')) {
            window.location.href = '/login';
          }
          return;
        }
      }
      
      // If logged in user is Super-Admin, configure dedicated Platform HQ tenant
      if (user?.roles?.includes('SUPER_ADMIN')) {
        setTenant({
          id: 'platform-hq',
          name: 'SAMAGRA Platform HQ',
          code: 'HQ',
          branding: {
            name: 'SAMAGRA Platform HQ',
            code: 'HQ',
            platformBrand: 'SAMAGRA',
            affiliation: 'Central Platform Administration',
            logoUrl: '/samagra-mark.png',
            campusImageUrl: '',
            tagline: 'Multi-Tenant Institutional SaaS',
            address: 'Command Center',
            phone: '',
          },
          features: defaultFeatures,
        });
        setLoading(false);
        return;
      }

      const res = await api.admin.getTenantConfig();
      const tenantPayload = (res as { data?: typeof res })?.data ?? res;
      if (tenantPayload && typeof tenantPayload === 'object' && tenantPayload.id) {
        if (
          expectedSubdomainCode &&
          tenantPayload.code &&
          tenantPayload.code.toUpperCase() !== expectedSubdomainCode.toUpperCase()
        ) {
          clearSession();
          setTenant(null);
          setLoading(false);
          if (typeof window !== 'undefined' && !window.location.pathname.includes('/login')) {
            window.location.href = '/login';
          }
          return;
        }
        const nextBranding = { ...defaultBranding, ...(tenantPayload.branding || {}) };
        const nextWebsiteUrl =
          tenantPayload.websiteUrl || tenantPayload.website_url || nextBranding.websiteUrl || null;
        setTenant({
          id: tenantPayload.id,
          name: tenantPayload.name || defaultBranding.name,
          code: tenantPayload.code || defaultBranding.code,
          website_url: nextWebsiteUrl,
          websiteUrl: nextWebsiteUrl,
          branding: nextBranding,
          features: { ...defaultFeatures, ...(tenantPayload.features || {}) },
        });
        if (typeof window !== 'undefined') {
          try {
            const raw = localStorage.getItem('school_erp_user');
            if (raw) {
              const parsedUser = JSON.parse(raw);
              if (parsedUser && typeof parsedUser === 'object') {
                localStorage.setItem(
                  'school_erp_user',
                  JSON.stringify({
                    ...parsedUser,
                    school: {
                      ...(parsedUser.school || {}),
                      branding: nextBranding,
                    },
                  })
                );
              }
            }
          } catch {
            // Preserve existing storage on parse/write failure
          }
        }
      }
    } catch (_err) {
      // Fallback to local stored user's school if network error
      const user = getCurrentUser();
      if (user?.school) {
        setTenant({
          id: user.school.id,
          name: user.school.name || defaultBranding.name,
          code: user.school.code || defaultBranding.code,
          website_url: user.school.website_url || user.school.websiteUrl || user.school.branding?.websiteUrl || null,
          websiteUrl: user.school.websiteUrl || user.school.website_url || user.school.branding?.websiteUrl || null,
          branding: { ...defaultBranding, ...(user.school.branding || {}) },
          features: { ...defaultFeatures, ...(user.school.features || {}) },
        });
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    refreshTenant();
  }, []);

  const features = useMemo(() => tenant?.features || defaultFeatures, [tenant]);
  const branding = useMemo(
    () =>
      tenant?.branding ||
      (loading ? { ...defaultBranding, name: '', code: '' } : defaultBranding),
    [tenant, loading]
  );

  return (
    <TenantContext.Provider value={{ tenant, features, branding, loading, refreshTenant }}>
      {children}
    </TenantContext.Provider>
  );
}

export function useTenant() {
  return useContext(TenantContext);
}
