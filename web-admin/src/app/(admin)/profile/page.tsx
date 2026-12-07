'use client';

import React, { useEffect, useState } from 'react';
import { KeyRound, ShieldCheck, UserRound } from 'lucide-react';
import { api, getCurrentUser } from '@/lib/api';
import type { CurrentUserProfile } from '@/lib/types';

export default function ProfilePage() {
  const [profile, setProfile] = useState<CurrentUserProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(true);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);
  const [savingPassword, setSavingPassword] = useState(false);

  useEffect(() => {
    let active = true;
    const cachedProfile = getCurrentUser();
    if (cachedProfile) setProfile(cachedProfile);

    api.auth.me()
      .then((currentProfile) => {
        if (active) setProfile(currentProfile);
      })
      .catch((error: unknown) => {
        if (!active) return;
        if (!cachedProfile) {
          setProfileError(error instanceof Error ? error.message : 'Unable to load your profile.');
        }
      })
      .finally(() => {
        if (active) setProfileLoading(false);
      });

    return () => { active = false; };
  }, []);

  const isSuperAdmin = profile?.roles?.includes('SUPER_ADMIN') ?? false;
  const fullName = [profile?.firstName, profile?.lastName].filter(Boolean).join(' ');
  const displayName = profile?.displayName?.trim() || fullName || profile?.identifier || 'Account';

  const handlePasswordChange = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPasswordError(null);
    setPasswordSuccess(null);

    if (newPassword.trim().length < 6) {
      setPasswordError('New password must be at least 6 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('New password and confirmation do not match.');
      return;
    }

    setSavingPassword(true);
    try {
      const result = await api.auth.changePassword(currentPassword, newPassword);
      setPasswordSuccess(result.message || 'Password changed successfully.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (error: unknown) {
      setPasswordError(error instanceof Error ? error.message : 'Unable to change your password.');
    } finally {
      setSavingPassword(false);
    }
  };

  const profileDetails = [
    { label: 'Login ID', value: profile?.identifier || '—' },
    { label: 'Email', value: profile?.email || 'Not provided' },
    { label: 'Phone', value: profile?.phone || 'Not provided' },
    { label: 'Organization', value: isSuperAdmin ? 'SAMAGRA Platform HQ' : profile?.school?.name || '—' },
  ];

  return (
    <div className="space-y-6">
      <header>
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-indigo-600">Account</p>
        <h1 className="mt-1 text-2xl font-bold text-slate-900">My Profile</h1>
        <p className="mt-1 text-sm text-slate-500">View your account details and manage your sign-in password.</p>
      </header>

      {profileError && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {profileError}
        </div>
      )}

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex items-center gap-4">
          <div className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl ${isSuperAdmin ? 'bg-amber-100 text-amber-700' : 'bg-indigo-100 text-indigo-700'}`}>
            {isSuperAdmin ? <ShieldCheck className="h-7 w-7" /> : <UserRound className="h-7 w-7" />}
          </div>
          <div className="min-w-0">
            <h2 className="truncate text-lg font-bold text-slate-900">
              {profileLoading && !profile ? 'Loading profile…' : displayName}
            </h2>
            <p className="mt-0.5 text-sm text-slate-500">
              {isSuperAdmin ? 'Platform Super Admin' : profile?.roles?.join(', ') || 'Signed-in user'}
            </p>
          </div>
        </div>

        <dl className="mt-6 grid gap-4 border-t border-slate-100 pt-5 sm:grid-cols-2">
          {profileDetails.map((item) => (
            <div key={item.label}>
              <dt className="text-xs font-semibold uppercase tracking-wide text-slate-400">{item.label}</dt>
              <dd className="mt-1 break-words text-sm font-medium text-slate-800">{item.value}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="mb-5 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-slate-700">
            <KeyRound className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-bold text-slate-900">Change Password</h2>
            <p className="text-sm text-slate-500">Use at least 6 characters for your new password.</p>
          </div>
        </div>

        {passwordError && (
          <div role="alert" className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
            {passwordError}
          </div>
        )}
        {passwordSuccess && (
          <div role="status" className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
            {passwordSuccess}
          </div>
        )}

        <form onSubmit={handlePasswordChange} className="max-w-xl space-y-4">
          <div>
            <label htmlFor="current-password" className="mb-1 block text-sm font-medium text-slate-700">Current password</label>
            <input
              id="current-password"
              type="password"
              autoComplete="current-password"
              required
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
            />
          </div>
          <div>
            <label htmlFor="new-password" className="mb-1 block text-sm font-medium text-slate-700">New password</label>
            <input
              id="new-password"
              type="password"
              autoComplete="new-password"
              required
              minLength={6}
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
            />
          </div>
          <div>
            <label htmlFor="confirm-password" className="mb-1 block text-sm font-medium text-slate-700">Confirm new password</label>
            <input
              id="confirm-password"
              type="password"
              autoComplete="new-password"
              required
              minLength={6}
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
            />
          </div>
          <button
            type="submit"
            disabled={savingPassword}
            className="rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {savingPassword ? 'Updating password…' : 'Update password'}
          </button>
        </form>
      </section>
    </div>
  );
}
