import type { PaymentItem, PaymentStatus } from './api';

export interface PaymentSummary {
  totalPaidInr: number;
  refundedInr: number;
  succeededCount: number;
  pendingCount: number;
  failedCount: number;
  refundedCount: number;
  totalCount: number;
}

export function formatPaymentAmount(p: PaymentItem): number {
  if (typeof p.amountInr === 'number' && !Number.isNaN(p.amountInr)) {
    return p.amountInr;
  }
  return typeof p.amountPaise === 'number'
    ? Math.round(p.amountPaise / 100)
    : 0;
}

export function formatInr(amount: number): string {
  return `₹${amount.toLocaleString('en-IN')}`;
}

export function isSucceededStatus(status: PaymentStatus): boolean {
  return status === 'SUCCEEDED' || status === 'SUCCESSFUL';
}

export function computePaymentSummary(items: PaymentItem[]): PaymentSummary {
  let totalPaidInr = 0;
  let refundedInr = 0;
  let succeededCount = 0;
  let pendingCount = 0;
  let failedCount = 0;
  let refundedCount = 0;

  for (const item of items) {
    const amount = formatPaymentAmount(item);
    if (isSucceededStatus(item.status)) {
      totalPaidInr += amount;
      succeededCount += 1;
    } else if (item.status === 'PENDING') {
      pendingCount += 1;
    } else if (item.status === 'FAILED') {
      failedCount += 1;
    } else if (item.status === 'REFUNDED') {
      refundedInr += amount;
      refundedCount += 1;
    }
  }

  return {
    totalPaidInr,
    refundedInr,
    succeededCount,
    pendingCount,
    failedCount,
    refundedCount,
    totalCount: items.length,
  };
}

export function getCompanyInitials(companyName?: string): string {
  const cleaned = (companyName ?? '').trim();
  if (!cleaned) return 'CP';
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length === 1) {
    return words[0]!.slice(0, 2).toUpperCase();
  }
  return `${words[0]![0] ?? ''}${words[1]![0] ?? ''}`.toUpperCase();
}

export function shortenReference(id?: string): string {
  if (!id) return 'Not available';
  const trimmed = id.trim();
  if (trimmed.length <= 16) return trimmed;
  return `${trimmed.slice(0, 8)}…${trimmed.slice(-6)}`;
}

export function getStatusBadgeMeta(status: PaymentStatus | 'UNPAID'): {
  label: string;
  badgeClass: string;
  dotClass: string;
} {
  switch (status) {
    case 'SUCCEEDED':
    case 'SUCCESSFUL':
      return {
        label: 'Succeeded',
        badgeClass: 'border-emerald-200 bg-emerald-50 text-emerald-700',
        dotClass: 'bg-emerald-500',
      };
    case 'PENDING':
      return {
        label: 'Pending',
        badgeClass: 'border-amber-200 bg-amber-50 text-amber-800',
        dotClass: 'bg-amber-500',
      };
    case 'FAILED':
      return {
        label: 'Failed',
        badgeClass: 'border-rose-200 bg-rose-50 text-rose-700',
        dotClass: 'bg-rose-500',
      };
    case 'REFUNDED':
      return {
        label: 'Refunded',
        badgeClass: 'border-slate-200 bg-slate-100 text-slate-700',
        dotClass: 'bg-slate-500',
      };
    case 'UNPAID':
    default:
      return {
        label: 'Unpaid',
        badgeClass: 'border-slate-200 bg-white text-slate-600',
        dotClass: 'bg-slate-400',
      };
  }
}

export function formatShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString('en-IN', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
  });
}

export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('en-IN', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}
