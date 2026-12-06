'use client';

/** Masters → Document Templates: the school's TC design (School Admin). */
import React from 'react';
import { PageHeader, ToastProvider, DialogProvider } from '@/components/fees/ui';
import { TemplateEditor } from '@/components/documents/TemplateEditor';

export default function DocumentTemplatesPage() {
  return (
    <ToastProvider>
      <DialogProvider>
        <PageHeader title="Document Templates" sub="Design the Transfer Certificate once; every TC is then generated from this template." />
        <TemplateEditor />
      </DialogProvider>
    </ToastProvider>
  );
}
