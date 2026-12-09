'use client';

import type { ReactNode } from 'react';
import { appConfirm } from '@/lib/app-dialog';

export function ConfirmSubmit({ children, message, className = 'btn danger', ariaLabel }: { children: ReactNode; message: string; className?: string; ariaLabel?: string }) {
  return <button className={className} type="submit" aria-label={ariaLabel} onClick={(event) => {
    event.preventDefault();
    const button = event.currentTarget;
    // requestSubmit fires the submit event only (no click), so this handler does not loop.
    void appConfirm(message).then(ok => { if (ok) button.form?.requestSubmit(button); });
  }}>{children}</button>;
}
