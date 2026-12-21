import React from 'react';
import ManagementShell from './_components/ManagementShell';

export default function ManagementLayout({ children }: { children: React.ReactNode }) {
  return <ManagementShell>{children}</ManagementShell>;
}
