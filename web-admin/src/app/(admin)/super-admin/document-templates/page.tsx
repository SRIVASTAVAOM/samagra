'use client';

/** Super Admin → Document Templates: design the TC template of any school. */
import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { API_BASE_URL } from '@/lib/api';
import { Field, Notice, PageHeader, Panel, Select, ToastProvider, DialogProvider } from '@/components/fees/ui';
import { TemplateEditor } from '@/components/documents/TemplateEditor';

interface School { id: string; name: string; code: string }

export default function SuperAdminTemplatesPage() {
  const [schools, setSchools] = useState<School[] | null>(null);
  const [schoolId, setSchoolId] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    const token = (() => { try { return localStorage.getItem('school_erp_token'); } catch { return null; } })();
    fetch(`${API_BASE_URL}/super-admin/schools`, { headers: { Authorization: `Bearer ${token ?? ''}` } })
      .then((r) => r.json())
      .then((j) => { if (live) { if (j.success) setSchools(j.data); else setError(j.error || 'Could not load schools'); } })
      .catch(() => { if (live) setError('Could not load schools'); });
    return () => { live = false; };
  }, []);

  return (
    <ToastProvider>
      <DialogProvider>
        <PageHeader title="Document Templates" sub="Choose a school and design its Transfer Certificate. The school admin can also change it later.">
          <Link href="/super-admin" className="text-sm text-sky-700 underline">Back to schools</Link>
        </PageHeader>
        {error && <Notice kind="error">{error}</Notice>}
        <Panel className="mb-4">
          <Field label="School" className="max-w-md">
            <Select value={schoolId} onChange={(e) => setSchoolId(e.target.value)} disabled={!schools}>
              <option value="">{schools ? 'Select a school' : 'Loading…'}</option>
              {(schools ?? []).map((s) => <option key={s.id} value={s.id}>{s.name} ({s.code})</option>)}
            </Select>
          </Field>
        </Panel>
        {schoolId && <TemplateEditor key={schoolId} schoolId={schoolId} canPreviewStudent={false} />}
      </DialogProvider>
    </ToastProvider>
  );
}
