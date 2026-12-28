'use client';

/** Fees > Upload Fees: fees outside the fee structure, and receipts issued before joining Samagra. */
import React, { useState } from 'react';
import { useFees } from '@/components/fees/FeeContext';
import { Notice, PageHeader, Tabs } from '@/components/fees/ui';
import FeeDetailsUpload from './FeeDetailsUpload';
import PaymentUpload from './PaymentUpload';

type Tab = 'details' | 'payments';

export default function FeeUploadPage() {
  const { setup, yearId, year } = useFees();
  const [tab, setTab] = useState<Tab>('details');
  return (
    <>
      <PageHeader title="Upload Fees" sub={year ? `Academic year ${year.label}. Upload Fee Details first, then Payments Received.` : undefined} />
      {setup && !setup.years.length && <Notice kind="warn">No academic year exists yet. Add one in Masters → Session first.</Notice>}
      {yearId && (
        <>
          <Tabs<Tab> value={tab} onChange={setTab} items={[['details', 'Fee Details'], ['payments', 'Payments Received']]} />
          {/* A different academic year starts again with an empty screen */}
          {tab === 'details' ? <FeeDetailsUpload key={yearId} yearId={yearId} /> : <PaymentUpload key={yearId} yearId={yearId} />}
        </>
      )}
    </>
  );
}
