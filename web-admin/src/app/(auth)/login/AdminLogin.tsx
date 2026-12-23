'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  Eye,
  EyeOff,
  User,
  Lock,
  ShieldCheck,
  School,
  ArrowRight,
} from 'lucide-react';
import { api, apiRequest, setSession } from '@/lib/api';
import type { LoginResponse } from '@/lib/types';
import { TEACHER_HOME } from '@/lib/navConfig';
import ForgotPasswordModal from './ForgotPasswordModal';
import './AdminLogin.css';

// ─── Dynamic Subdomain & Multi-Tenant School Branding ───────────────────────
interface SchoolLoginBranding {
  isSuperAdminPortal: boolean;
  name: string;
  tagline: string;
  abbr: string;
  heroTitle: string;
  heroSubtitle: string;
  logoUrl: string;
}

const SUPER_ADMIN_BRANDING: SchoolLoginBranding = {
  isSuperAdminPortal: true,
  name: 'SAMAGRA Platform HQ',
  tagline: 'Multi-Tenant Institutional SaaS Administration',
  abbr: 'HQ',
  heroTitle: 'SAMAGRA Platform HQ',
  heroSubtitle: 'Centralized institutional management, multi-school tenant governance, and global licensing.',
  logoUrl: '',
};

const DEFAULT_SCHOOL_BRANDING: SchoolLoginBranding = {
  isSuperAdminPortal: false,
  name: 'School Name',
  tagline: 'Learn • Grow • Lead',
  abbr: 'SN',
  heroTitle: 'School Name',
  heroSubtitle: 'Integrated School ERP platform empowering management, faculty, and academic excellence.',
  logoUrl: '',
};
// ─────────────────────────────────────────────────────────────────────────────

const REMEMBER_KEY = 'samagra_admin_remember_id';
const CONTACT_EMAIL = 'samagra0782@gmail.com';
const RESERVED_SUBDOMAINS = new Set(['www', 'admin', 'hq', 'superadmin']);
const CUSTOM_DOMAIN_SCHOOL_CODES: Record<string, string> = {
  'dlsc.dlintschool.info': 'DLSC',
};

interface AdminLoginProps {
  isSuperAdminOnly?: boolean;
}

/** Original graduation-cap + diploma illustration (inline SVG, no external asset). */
function GraduationIllustration() {
  return (
    <svg viewBox="0 0 260 200" xmlns="http://www.w3.org/2000/svg" className="aln-illus-svg" aria-hidden="true">
      <defs>
        <linearGradient id="alnCap" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#2b3f6b" />
          <stop offset="100%" stopColor="#142449" />
        </linearGradient>
        <linearGradient id="alnScroll" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="100%" stopColor="#dfe6f2" />
        </linearGradient>
      </defs>
      {/* soft shadow */}
      <ellipse cx="135" cy="182" rx="95" ry="10" fill="#142449" opacity="0.08" />
      {/* diploma scroll */}
      <g transform="rotate(-28 160 140)">
        <rect x="105" y="122" width="120" height="34" rx="17" fill="url(#alnScroll)" stroke="#c8d2e3" strokeWidth="1.5" />
        <ellipse cx="122" cy="139" rx="9" ry="17" fill="#eef2f8" stroke="#c8d2e3" strokeWidth="1.5" />
        <ellipse cx="122" cy="139" rx="4" ry="8" fill="#dfe6f2" />
        <rect x="160" y="122" width="12" height="34" fill="#e8590c" />
      </g>
      {/* ribbon seal */}
      <circle cx="196" cy="104" r="17" fill="#f59f00" />
      <circle cx="196" cy="104" r="11" fill="#e8590c" />
      <path d="M186 118 L182 140 L191 134 L196 142 L198 120 Z" fill="#e8590c" />
      {/* cap base */}
      <path d="M72 92 L72 122 Q118 142 164 122 L164 92 Z" fill="url(#alnCap)" />
      {/* mortarboard */}
      <polygon points="118,40 210,78 118,116 26,78" fill="#1b2f5c" />
      <polygon points="118,40 210,78 118,96 26,78" fill="#2b3f6b" opacity="0.55" />
      {/* tassel */}
      <circle cx="118" cy="78" r="5" fill="#f59f00" />
      <path d="M118 78 Q86 86 70 100 L70 136" stroke="#f59f00" strokeWidth="3.5" fill="none" strokeLinecap="round" />
      <path d="M64 134 L76 134 L79 158 L61 158 Z" fill="#f59f00" />
      {/* sparkles */}
      <circle cx="228" cy="40" r="4" fill="#40c057" />
      <circle cx="30" cy="40" r="3" fill="#1e6fe0" />
      <circle cx="240" cy="150" r="3" fill="#1e6fe0" />
    </svg>
  );
}

export default function AdminLogin({ isSuperAdminOnly = false }: AdminLoginProps) {
  const router = useRouter();
  const [identifier,    setIdentifier]    = useState('');
  const [password,      setPassword]      = useState('');
  const [showPassword,  setShowPassword]  = useState(false);
  const [rememberMe,    setRememberMe]    = useState(false);
  const [loading,       setLoading]       = useState(false);
  const [error,         setError]         = useState<string | null>(null);
  const [info,          setInfo]          = useState<string | null>(null);
  const [isForgotOpen,  setIsForgotOpen]  = useState(false);
  const [failedLogoUrl, setFailedLogoUrl] = useState('');
  const [portalStatus,  setPortalStatus]  = useState<'idle' | 'resolving' | 'found' | 'not_found'>('idle');
  const [portalSlug,    setPortalSlug]    = useState<string | null>(null);
  const [resolvedSchoolCode, setResolvedSchoolCode] = useState<string | null>(null);
  const [branding,      setBranding]      = useState<SchoolLoginBranding>(
    isSuperAdminOnly ? SUPER_ADMIN_BRANDING : DEFAULT_SCHOOL_BRANDING
  );

  // Restore remembered Login ID (per portal)
  React.useEffect(() => {
    try {
      const saved = window.localStorage.getItem(`${REMEMBER_KEY}_${isSuperAdminOnly ? 'hq' : 'school'}`);
      if (saved) {
        setIdentifier(saved);
        setRememberMe(true);
      }
    } catch {
      /* storage unavailable — ignore */
    }
  }, [isSuperAdminOnly]);

  React.useEffect(() => {
    let isCurrent = true;
    if (typeof window === 'undefined') return () => { isCurrent = false; };

    const hostname = window.location.hostname.toLowerCase();
    const customDomainCode = CUSTOM_DOMAIN_SCHOOL_CODES[hostname];

    if (isSuperAdminOnly) {
      if (customDomainCode) {
        router.replace('/login');
        return () => { isCurrent = false; };
      }
      setPortalStatus('idle');
      setPortalSlug(null);
      setResolvedSchoolCode(null);
      setBranding(SUPER_ADMIN_BRANDING);
      return () => { isCurrent = false; };
    }

    const searchParams = new URLSearchParams(window.location.search);
    const querySchool = searchParams.get('school') || searchParams.get('portal');

    // Ignore platform domains like vercel.app, render, localhost so cloud URLs don't become school names
    const isCloudHost = hostname.includes('vercel.app') ||
                        hostname.includes('onrender.com') ||
                        hostname.includes('netlify.app') ||
                        hostname.includes('localhost') ||
                        hostname === '127.0.0.1';

    let subdomain = '';
    if (customDomainCode) {
      subdomain = customDomainCode;
    } else {
      const samagraSubMatch = hostname.match(/^([a-z0-9-]+)\.samagraerp\.in$/i);
      if (samagraSubMatch) {
        const sub = samagraSubMatch[1].toLowerCase();
        if (!RESERVED_SUBDOMAINS.has(sub)) {
          subdomain = sub;
        }
      } else if (!isCloudHost) {
        const hostParts = hostname.split('.');
        if (hostParts.length > 2 && !RESERVED_SUBDOMAINS.has(hostParts[0])) {
          subdomain = hostParts[0];
        }
      }
    }

    const targetKey = subdomain || querySchool?.trim().toLowerCase();

    if (targetKey && !RESERVED_SUBDOMAINS.has(targetKey)) {
      setPortalSlug(targetKey);
      setPortalStatus('resolving');
      setResolvedSchoolCode(null);
      setBranding(DEFAULT_SCHOOL_BRANDING);

      void api.auth.getSchoolBranding(targetKey).then((school) => {
        if (!isCurrent) return;
        if (!school) {
          setPortalStatus('not_found');
          setResolvedSchoolCode(null);
          return;
        }
        setPortalStatus('found');
        setResolvedSchoolCode(school.code);
        setBranding({
          isSuperAdminPortal: false,
          name: school.name,
          tagline: 'Learn • Grow • Lead',
          abbr: school.code.slice(0, 2).toUpperCase(),
          heroTitle: school.name,
          heroSubtitle: 'Integrated School ERP platform powered by SAMAGRA SaaS Engine.',
          logoUrl: school.logoUrl?.trim() || '',
        });
      }).catch(() => {
        if (!isCurrent) return;
        setPortalStatus('not_found');
        setResolvedSchoolCode(null);
      });
    } else {
      setPortalSlug(null);
      setPortalStatus('idle');
      setResolvedSchoolCode(null);
      setBranding(DEFAULT_SCHOOL_BRANDING);
    }

    return () => { isCurrent = false; };
  }, [isSuperAdminOnly, router]);

  const persistRememberMe = (id: string) => {
    try {
      const key = `${REMEMBER_KEY}_${isSuperAdminOnly ? 'hq' : 'school'}`;
      if (rememberMe) window.localStorage.setItem(key, id);
      else window.localStorage.removeItem(key);
    } catch {
      /* storage unavailable — ignore */
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setLoading(true);

    if (portalSlug && portalStatus !== 'found') {
      setError('School portal could not be verified. Please refresh and try again.');
      setLoading(false);
      return;
    }

    try {
      const data = resolvedSchoolCode
        ? await apiRequest<LoginResponse['data']>('/auth/login', {
            method: 'POST',
            headers: { 'X-Client-Platform': 'web' },
            body: JSON.stringify({
              identifier: identifier.trim(),
              password,
              school_code: resolvedSchoolCode,
              clientType: 'web',
            }),
          })
        : await api.auth.login(identifier.trim(), password);

      const returnedSchoolCode = (
        data.user as { school?: { code?: string | null } } | undefined
      )?.school?.code;
      if (
        resolvedSchoolCode &&
        (!returnedSchoolCode || returnedSchoolCode.toUpperCase() !== resolvedSchoolCode.toUpperCase())
      ) {
        setError('Invalid credentials. Please verify your identifier and password.');
        setLoading(false);
        return;
      }

      const userRoles    = data.user.roles || [];
      const isSuperAdmin = userRoles.includes('SUPER_ADMIN');
      const isAdmin      = userRoles.includes('ADMIN');
      const isTeacher    = userRoles.includes('TEACHER');
      const isStudent    = userRoles.includes('STUDENT');

      // Strict role-to-portal enforcement
      if (isSuperAdminOnly) {
        if (!isSuperAdmin) {
          setError('Access Restricted: This portal is strictly for Platform Super-Administrators. School staff must log in at /login.');
          setLoading(false);
          return;
        }
      } else {
        if (isSuperAdmin) {
          setError('Access Restricted: Platform Super-Administrators must log in via /super-admin/login.');
          setLoading(false);
          return;
        }

        if ((userRoles as string[]).includes('MANAGEMENT') && !isAdmin) {
          persistRememberMe(identifier.trim());
          setSession(data.user);
          router.push('/management');
          return;
        }

        if (!isAdmin && isTeacher) {
          // Teachers use the web panel for Marks Entry only
          persistRememberMe(identifier.trim());
          setSession(data.user);
          router.push(TEACHER_HOME);
          return;
        }
        if (!isAdmin) {
          if (isStudent) {
            setError('Access Restricted: Student & Parent accounts must log in via the SAMAGRA School Mobile App.');
          } else {
            setError('Access Restricted: Administrative credentials required to access the Web Portal.');
          }
          setLoading(false);
          return;
        }
      }

      persistRememberMe(identifier.trim());
      setSession(data.user);
      router.push(isSuperAdminOnly ? '/super-admin' : '/dashboard');
    } catch (err) {
      setError((err instanceof Error && err.message) || 'Login failed. Please check your credentials.');
      setLoading(false);
    }
  };

  const isHQ = branding.isSuperAdminPortal;
  const showSchoolName = !isHQ && branding.name !== DEFAULT_SCHOOL_BRANDING.name;

  return (
    <div className="aln-root">
      <div className="aln-blob aln-blob-1" aria-hidden="true" />
      <div className="aln-blob aln-blob-2" aria-hidden="true" />

      <main className="aln-main">
        {/* ── LEFT: brand, quote, illustration ───────────────────────────── */}
        <section className="aln-left" aria-label="SAMAGRA">
          <a href="https://samagraerp.in" className="aln-logo-link" aria-label="SAMAGRA home">
            <img src="/logo-horizontal.png" alt="SAMAGRA — The Complete School Platform" className="aln-logo" />
          </a>

          <div className="aln-hero">
            <blockquote className="aln-quote">
              <p>
                <span className="aln-quote-mark" aria-hidden="true">&ldquo;</span>
                {isHQ
                  ? 'Every school, one platform — managed with clarity.'
                  : 'Where every school runs smarter, and every student grows brighter.'}
              </p>
            </blockquote>
            <p className="aln-hero-sub">
              {isHQ
                ? branding.heroSubtitle
                : 'Fees, admissions, attendance, exams and more — your whole school in one place.'}
            </p>
            <div className="aln-illus">
              <GraduationIllustration />
            </div>
          </div>
        </section>

        {/* ── RIGHT: login card ──────────────────────────────────────────── */}
        <section className="aln-right" aria-label="Sign in">
          <div className="aln-card">
            <div className="aln-card-top" aria-hidden="true" />

            {portalStatus === 'not_found' ? (
              <>
                <div className="aln-avatar" aria-hidden="true">
                  <School size={34} />
                </div>
                <h1 className="aln-role">School portal not found</h1>
                <p className="aln-role-sub">
                  No active school portal matches <strong>{portalSlug}</strong>. Please check the URL or contact your school administrator.
                </p>
                <a
                  href="https://samagraerp.in"
                  className="aln-submit"
                  style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', textDecoration: 'none', marginTop: '12px' }}
                >
                  Go to SAMAGRA Home
                </a>
              </>
            ) : (
              <>
                <div className="aln-avatar" aria-hidden="true">
                  {isHQ
                    ? <ShieldCheck size={34} />
                    : branding.logoUrl && failedLogoUrl !== branding.logoUrl
                      ? <img
                        src={branding.logoUrl}
                        alt=""
                        className="aln-avatar-logo"
                        onError={() => setFailedLogoUrl(branding.logoUrl)}
                      />
                      : <School size={34} />}
                </div>
                <h1 className="aln-role">
                  {isHQ ? 'Platform HQ Login' : showSchoolName ? `${branding.name} Admin` : 'School Admin Login'}
                </h1>
                <p className="aln-role-sub">
                  {portalStatus === 'resolving'
                    ? 'Verifying school portal…'
                    : showSchoolName
                      ? branding.tagline
                      : isHQ
                        ? 'SAMAGRA SaaS Management'
                        : 'Sign in to your school dashboard'}
                </p>

                {error && (
                  <div className="aln-alert" role="alert">
                    <AlertCircle size={15} className="aln-alert-icon" aria-hidden="true" />
                    <span>{error}</span>
                  </div>
                )}
                {info && <div className="aln-info" role="status">{info}</div>}

                <form onSubmit={handleSubmit} className="aln-form" noValidate>
                  <div className="aln-field">
                    <label htmlFor="aln-identifier" className="aln-sr-only">Login ID</label>
                    <User size={18} className="aln-field-icon" aria-hidden="true" />
                    <input
                      id="aln-identifier"
                      type="text"
                      required
                      autoComplete="username"
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder="Enter your Login ID"
                      className="aln-input"
                    />
                  </div>

                  <div className="aln-field">
                    <label htmlFor="aln-password" className="aln-sr-only">Password</label>
                    <Lock size={18} className="aln-field-icon" aria-hidden="true" />
                    <input
                      id="aln-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Password"
                      className="aln-input aln-input-pw"
                    />
                    <button
                      type="button"
                      className="aln-eye-btn"
                      onClick={() => setShowPassword(p => !p)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      aria-pressed={showPassword}
                    >
                      {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                    </button>
                  </div>

                  <div className="aln-row">
                    <label className="aln-remember">
                      <input
                        type="checkbox"
                        checked={rememberMe}
                        onChange={(e) => setRememberMe(e.target.checked)}
                      />
                      <span>Remember me</span>
                    </label>
                    <button
                      type="button"
                      className="aln-link"
                      onClick={() => { setError(null); setInfo(null); setIsForgotOpen(true); }}
                    >
                      Forgot Password?
                    </button>
                  </div>

                  <button type="submit" disabled={loading || portalStatus === 'resolving'} className="aln-submit">
                    {loading && <span className="aln-spinner" aria-hidden="true" />}
                    {loading ? 'Signing in…' : portalStatus === 'resolving' ? 'Loading portal…' : 'Sign in'}
                  </button>
                </form>

                {!isHQ && (
                  <p className="aln-help">
                    New school?{' '}
                    <a href={`mailto:${CONTACT_EMAIL}?subject=SAMAGRA%20Demo%20Request`} className="aln-link">
                      Request a free demo
                    </a>
                  </p>
                )}
              </>
            )}
          </div>

          <a href={isSuperAdminOnly ? '/login' : '/super-admin/login'} className="aln-switch">
            {isSuperAdminOnly ? 'Login as School Admin' : 'Login as Super Admin'}
            <ArrowRight size={15} aria-hidden="true" />
          </a>
        </section>
      </main>

      <footer className="aln-footer">
        <nav className="aln-footer-links" aria-label="Footer">
          <a href="/privacy">Privacy Policy</a>
          <a href="https://samagraerp.in" target="_blank" rel="noopener noreferrer">Website</a>
          <a href={`mailto:${CONTACT_EMAIL}`}>Contact Us</a>
          <a href={`mailto:${CONTACT_EMAIL}?subject=SAMAGRA%20Help`}>Help</a>
        </nav>
        <span className="aln-footer-copy">© {new Date().getFullYear()} SAMAGRA · The Complete School Platform</span>
      </footer>

      <ForgotPasswordModal
        isOpen={isForgotOpen}
        onClose={() => setIsForgotOpen(false)}
        initialIdentifier={identifier}
        onSuccess={(resetId, newPass) => {
          setIdentifier(resetId);
          setPassword(newPass);
          setError(null);
          setInfo(`Password updated for ${resetId}! Click Sign in to proceed.`);
        }}
      />
    </div>
  );
}
