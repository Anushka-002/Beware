export function formatUsdFromMinor(minor: number): string {
  if (!Number.isInteger(minor)) {
    return '$0.00';
  }
  const dollars = minor / 100;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(dollars);
}

export function parseUsdInputToMinor(raw: string): { valid: boolean; minor?: number; error?: string } {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: false, error: 'Please enter a transfer amount.' };
  }
  if (/[eE+]/.test(trimmed)) {
    return { valid: false, error: 'Scientific notation and exponent characters are not permitted.' };
  }
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) {
    return { valid: false, error: 'Enter a positive USD amount with at most two decimal places (e.g. 125.50).' };
  }
  const [wholePart, fracPart = ''] = trimmed.split('.');
  const minor = Number(wholePart) * 100 + Number(fracPart.padEnd(2, '0'));
  if (!Number.isSafeInteger(minor) || minor <= 0) {
    return { valid: false, error: 'Amount must be greater than $0.00.' };
  }
  return { valid: true, minor };
}

export function statusColorClasses(status: string): string {
  switch (status) {
    case 'COMMITTED':
    case 'APPROVED':
    case 'VERIFIED':
    case 'CLOSED':
      return 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30';
    case 'PROCESSING':
    case 'VALIDATING':
      return 'bg-blue-500/15 text-blue-400 border-blue-500/30';
    case 'UNDER_REVIEW':
    case 'HALF_OPEN':
      return 'bg-amber-500/15 text-amber-400 border-amber-500/30';
    case 'REJECTED':
    case 'FAILED':
    case 'INVALID_SIGNATURE':
    case 'REPLAY_BLOCKED':
    case 'EXPIRED_NONCE':
    case 'CORRUPTED_STATE':
    case 'OPEN':
      return 'bg-red-500/15 text-red-400 border-red-500/30';
    case 'RECOVERY':
      return 'bg-purple-500/15 text-purple-400 border-purple-500/30';
    default:
      return 'bg-slate-500/15 text-slate-300 border-slate-500/30';
  }
}

export function lightStatusBadgeClasses(status: string): string {
  switch (status) {
    case 'COMMITTED':
    case 'APPROVED':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    case 'PROCESSING':
    case 'VALIDATING':
      return 'bg-blue-50 text-blue-700 border-blue-200';
    case 'UNDER_REVIEW':
      return 'bg-amber-50 text-amber-700 border-amber-200';
    case 'REJECTED':
    case 'FAILED':
      return 'bg-red-50 text-red-700 border-red-200';
    default:
      return 'bg-slate-100 text-slate-700 border-slate-300';
  }
}
