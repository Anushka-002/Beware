import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Send,
  ShieldCheck,
  Wallet,
  XCircle,
} from 'lucide-react';
import { Account, Transaction } from '../types';
import { formatUsdFromMinor, lightStatusBadgeClasses, parseUsdInputToMinor } from '../utils/format';
import { api } from '../services/api';

interface CustomerPortalProps {
  accounts: Account[];
  transactions: Transaction[];
  globalSearch: string;
  onTransactionCreated: () => Promise<void>;
}

const JOURNEY_STAGES = [
  'Created',
  'Validating',
  'Security Verification',
  'Risk Assessment',
  'Decision',
  'Committed',
];

function journeyStepIndex(tx: Transaction | null): { activeIdx: number; failed: boolean } {
  if (!tx) return { activeIdx: -1, failed: false };
  if (tx.status === 'CREATED') return { activeIdx: 0, failed: false };
  if (tx.status === 'VALIDATING') return { activeIdx: 1, failed: false };
  if (tx.status === 'UNDER_REVIEW') return { activeIdx: 4, failed: false };
  if (tx.status === 'APPROVED') return { activeIdx: 4, failed: false };
  if (tx.status === 'COMMITTED') return { activeIdx: 5, failed: false };
  if (tx.status === 'REJECTED' || tx.status === 'FAILED') {
    if (tx.failure_stage === 'VALIDATION') return { activeIdx: 1, failed: true };
    if (tx.failure_stage === 'SECURITY_VERIFICATION') return { activeIdx: 2, failed: true };
    if (tx.failure_stage === 'ANALYST_REVIEW' || tx.failure_stage === 'LEDGER_COMMIT') return { activeIdx: 4, failed: true };
    return { activeIdx: 3, failed: true };
  }
  return { activeIdx: 0, failed: false };
}

export const CustomerPortal: React.FC<CustomerPortalProps> = ({
  accounts,
  transactions,
  globalSearch,
  onTransactionCreated,
}) => {
  const [selectedAccountId, setSelectedAccountId] = useState<string>('ACC-1001');
  const [recipientId, setRecipientId] = useState<string>('ACC-1002');
  const [amountInput, setAmountInput] = useState<string>('150.00');
  const [category, setCategory] = useState<string>('general_transfer');
  const [profileMode, setProfileMode] = useState<'normal' | 'suspicious'>('normal');
  const [note, setNote] = useState<string>('');

  const [step, setStep] = useState<'form' | 'review'>('form');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => `ui-${crypto.randomUUID()}`);
  const [activeTx, setActiveTx] = useState<Transaction | null>(null);
  const [localSearch, setLocalSearch] = useState('');

  const activeAccount = useMemo(
    () => accounts.find((a) => a.id === selectedAccountId) || accounts[0],
    [accounts, selectedAccountId]
  );

  // Sync activeTx with live backend updates from WebSocket/polling
  const syncedActiveTx = useMemo(() => {
    if (!activeTx) return null;
    return transactions.find((t) => t.id === activeTx.id) || activeTx;
  }, [activeTx, transactions]);

  const accountTransactions = useMemo(() => {
    const q = (localSearch || globalSearch).trim().toLowerCase();
    return transactions.filter((tx) => {
      const involvesAccount =
        tx.sender_id === selectedAccountId || tx.recipient_id === selectedAccountId;
      if (!involvesAccount) return false;
      if (!q) return true;
      return `${tx.id} ${tx.sender_id} ${tx.recipient_id} ${tx.category} ${tx.status}`.toLowerCase().includes(q);
    });
  }, [transactions, selectedAccountId, localSearch, globalSearch]);

  const pendingCount = accountTransactions.filter((t) =>
    ['CREATED', 'VALIDATING', 'PROCESSING', 'UNDER_REVIEW'].includes(t.status)
  ).length;
  const flaggedCount = accountTransactions.filter((t) =>
    ['UNDER_REVIEW', 'REJECTED', 'FAILED'].includes(t.status)
  ).length;

  const handleReviewSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!activeAccount) {
      setFormError('No synthetic sender account is available.');
      return;
    }
    if (!recipientId || recipientId === selectedAccountId) {
      setFormError('Please select a valid recipient distinct from the sender account.');
      return;
    }
    const parsed = parseUsdInputToMinor(amountInput);
    if (!parsed.valid || !parsed.minor) {
      setFormError(parsed.error || 'Invalid transfer amount.');
      return;
    }
    if (parsed.minor > activeAccount.balance_minor) {
      setFormError(
        `Insufficient funds: available balance is ${formatUsdFromMinor(activeAccount.balance_minor)}.`
      );
      return;
    }
    setIdempotencyKey(`ui-${crypto.randomUUID()}`);
    setStep('review');
  };

  const handleConfirmTransfer = async () => {
    if (submitting) return;
    const parsed = parseUsdInputToMinor(amountInput);
    if (!parsed.valid || !parsed.minor) {
      setFormError(parsed.error || 'Invalid amount.');
      setStep('form');
      return;
    }

    setSubmitting(true);
    setFormError(null);
    try {
      const created = await api.createTransaction({
        sender_id: selectedAccountId,
        recipient_id: recipientId,
        amount_minor: parsed.minor,
        category,
        device_id: profileMode === 'suspicious' ? 'dev-unrecognized-mobile' : activeAccount?.trusted_device,
        location: profileMode === 'suspicious' ? 'SG-SIN' : activeAccount?.home_location,
        note: note.trim() || undefined,
        idempotency_key: idempotencyKey,
        auto_process: true,
      });
      setActiveTx(created);
      setStep('form');
      setNote('');
      await onTransactionCreated();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to reach transaction gateway.';
      setFormError(msg);
      setStep('form');
    } finally {
      setSubmitting(false);
    }
  };

  const journey = journeyStepIndex(syncedActiveTx);

  return (
    <div className="min-h-[calc(100vh-58px)] bg-slate-100 text-slate-900 py-6 px-4">
      <div className="mx-auto max-w-[1380px] space-y-6">
        {/* Top Greeting & Account Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl bg-white p-5 shadow-sm border border-slate-200">
          <div>
            <span className="text-xs font-semibold uppercase tracking-wider text-sky-700">
              Customer Portal (Synthetic Sandbox)
            </span>
            <h1 className="text-xl font-bold text-slate-900">
              {activeAccount ? `${activeAccount.owner_name} — ${activeAccount.id}` : 'Loading account...'}
            </h1>
            <p className="text-xs text-slate-500">
              Home Region: {activeAccount?.home_location || '—'} · Registered Device: {activeAccount?.trusted_device || '—'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="customer-acct-select" className="text-xs font-medium text-slate-600">
              Active Account:
            </label>
            <select
              id="customer-acct-select"
              value={selectedAccountId}
              onChange={(e) => {
                setSelectedAccountId(e.target.value);
                if (e.target.value === recipientId) {
                  const other = accounts.find((a) => a.id !== e.target.value);
                  if (other) setRecipientId(other.id);
                }
              }}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800"
            >
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.id} — {a.owner_name} ({formatUsdFromMinor(a.balance_minor)})
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Summary Cards */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl bg-white p-4 shadow-sm border border-slate-200">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              Available Balance <Wallet className="h-4 w-4 text-sky-600" />
            </div>
            <div className="mt-2 text-2xl font-bold text-slate-900" data-testid="customer-balance">
              {activeAccount ? formatUsdFromMinor(activeAccount.balance_minor) : '$0.00'}
            </div>
            <div className="mt-1 text-[11px] text-slate-500">Integer minor units ledger</div>
          </div>

          <div className="rounded-xl bg-white p-4 shadow-sm border border-slate-200">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              Account Transactions <Send className="h-4 w-4 text-emerald-600" />
            </div>
            <div className="mt-2 text-2xl font-bold text-slate-900">{accountTransactions.length}</div>
            <div className="mt-1 text-[11px] text-slate-500">Synchronized with Fraud Operations</div>
          </div>

          <div className="rounded-xl bg-white p-4 shadow-sm border border-slate-200">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              Pending / Under Review <Clock className="h-4 w-4 text-amber-600" />
            </div>
            <div className="mt-2 text-2xl font-bold text-amber-700">{pendingCount}</div>
            <div className="mt-1 text-[11px] text-slate-500">Awaiting analyst or pipeline completion</div>
          </div>

          <div className="rounded-xl bg-white p-4 shadow-sm border border-slate-200">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500">
              Flagged / Rejected <AlertTriangle className="h-4 w-4 text-red-600" />
            </div>
            <div className="mt-2 text-2xl font-bold text-red-700">{flaggedCount}</div>
            <div className="mt-1 text-[11px] text-slate-500">Click a record below for details</div>
          </div>
        </div>

        {/* Send Money + Transaction Journey */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Send Money Form */}
          <div className="lg:col-span-5 rounded-xl bg-white p-5 shadow-sm border border-slate-200">
            <h2 className="text-base font-bold text-slate-900 mb-3">Send Money (Simulated Transfer)</h2>

            {formError && (
              <div className="mb-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                <XCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-600" />
                <span>{formError}</span>
              </div>
            )}

            {step === 'form' ? (
              <form onSubmit={handleReviewSubmit} className="space-y-3.5 text-sm">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Recipient</label>
                  <select
                    value={recipientId}
                    onChange={(e) => setRecipientId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    {accounts
                      .filter((a) => a.id !== selectedAccountId)
                      .map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.id} — {a.owner_name} ({a.account_type})
                        </option>
                      ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Amount (USD)</label>
                    <input
                      type="text"
                      value={amountInput}
                      onChange={(e) => setAmountInput(e.target.value)}
                      placeholder="150.00"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1">Category</label>
                    <select
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    >
                      <option value="general_transfer">General Transfer</option>
                      <option value="vendor_payout">Vendor Payout</option>
                      <option value="payroll">Payroll</option>
                      <option value="wire_international">International Wire</option>
                      <option value="crypto_exchange">Crypto Exchange</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Session Context Simulation</label>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => setProfileMode('normal')}
                      className={`rounded-lg border px-3 py-2 font-medium ${
                        profileMode === 'normal'
                          ? 'border-sky-600 bg-sky-50 text-sky-800'
                          : 'border-slate-300 text-slate-600'
                      }`}
                    >
                      Trusted Device & Home
                    </button>
                    <button
                      type="button"
                      onClick={() => setProfileMode('suspicious')}
                      className={`rounded-lg border px-3 py-2 font-medium ${
                        profileMode === 'suspicious'
                          ? 'border-amber-600 bg-amber-50 text-amber-800'
                          : 'border-slate-300 text-slate-600'
                      }`}
                    >
                      New Device + SG-SIN
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Reference Note (Optional)</label>
                  <input
                    type="text"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Invoice #402"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>

                <button
                  type="submit"
                  className="w-full rounded-lg bg-sky-600 py-2.5 text-sm font-semibold text-white hover:bg-sky-700 transition"
                >
                  Review Transfer Details
                </button>
              </form>
            ) : (
              <div className="space-y-4 text-sm">
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 space-y-2 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-500">From:</span>
                    <span className="font-semibold">{selectedAccountId}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">To:</span>
                    <span className="font-semibold">{recipientId}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Amount:</span>
                    <span className="font-bold text-slate-900">${amountInput} USD</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Category:</span>
                    <span>{category}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Idempotency Key:</span>
                    <span className="font-mono text-[11px]">{idempotencyKey.slice(0, 18)}...</span>
                  </div>
                </div>

                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => setStep('form')}
                    className="w-1/3 rounded-lg border border-slate-300 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleConfirmTransfer}
                    className="w-2/3 rounded-lg bg-emerald-600 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    {submitting ? 'Submitting to Gateway...' : 'Confirm & Authorize Transfer'}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Live Transaction Journey */}
          <div className="lg:col-span-7 rounded-xl bg-white p-5 shadow-sm border border-slate-200 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="text-base font-bold text-slate-900">Live Transaction Journey</h2>
                  <p className="text-xs text-slate-500">
                    Real-time backend validation, security check, risk scoring, and atomic ledger commit.
                  </p>
                </div>
                {syncedActiveTx && (
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${lightStatusBadgeClasses(
                      syncedActiveTx.status
                    )}`}
                  >
                    {syncedActiveTx.status}
                  </span>
                )}
              </div>

              {syncedActiveTx ? (
                <div className="space-y-5">
                  <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
                    {JOURNEY_STAGES.map((label, idx) => {
                      const isDone = idx < journey.activeIdx || (idx === 5 && syncedActiveTx.status === 'COMMITTED');
                      const isCurrent = idx === journey.activeIdx;
                      const isFailedStage = isCurrent && journey.failed;

                      return (
                        <div
                          key={label}
                          className={`rounded-lg border p-2.5 text-center text-[11px] font-medium ${
                            isFailedStage
                              ? 'border-red-300 bg-red-50 text-red-800'
                              : isDone
                                ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                                : isCurrent
                                  ? 'border-sky-300 bg-sky-50 text-sky-800'
                                  : 'border-slate-200 bg-slate-50 text-slate-400'
                          }`}
                        >
                          <div className="mb-1 flex justify-center">
                            {isFailedStage ? (
                              <XCircle className="h-4 w-4 text-red-600" />
                            ) : isDone ? (
                              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                            ) : (
                              <ArrowRight className="h-4 w-4" />
                            )}
                          </div>
                          {label}
                        </div>
                      );
                    })}
                  </div>

                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-slate-700">
                        Reference ID: {syncedActiveTx.id}
                      </span>
                      <span className="font-semibold text-slate-800">
                        {formatUsdFromMinor(syncedActiveTx.amount_minor)} ({syncedActiveTx.sender_id} → {syncedActiveTx.recipient_id})
                      </span>
                    </div>
                    <p className="text-slate-700 leading-relaxed">
                      {syncedActiveTx.customer_message || 'Processing transaction through integrity pipeline...'}
                    </p>
                    {syncedActiveTx.failure_stage && (
                      <p className="text-red-700 font-medium">
                        Stopped at stage: {syncedActiveTx.failure_stage} — {syncedActiveTx.failure_reason}
                      </p>
                    )}
                  </div>
                </div>
              ) : (
                <div className="flex h-44 flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 text-center text-xs text-slate-500">
                  <ShieldCheck className="mb-2 h-8 w-8 text-slate-400" />
                  Submit a transfer on the left or click any transaction below to inspect its live journey.
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Transaction History */}
        <div className="rounded-xl bg-white p-5 shadow-sm border border-slate-200">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-bold text-slate-900">Account Transaction History</h2>
            <input
              type="text"
              value={localSearch}
              onChange={(e) => setLocalSearch(e.target.value)}
              placeholder="Filter history by ID, category, or status..."
              className="w-72 rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
            />
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 pr-3">Reference</th>
                  <th className="py-2 pr-3">Direction</th>
                  <th className="py-2 pr-3">Category</th>
                  <th className="py-2 pr-3">Amount</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 pr-3">Explanation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {accountTransactions.map((tx) => {
                  const isOutgoing = tx.sender_id === selectedAccountId;
                  return (
                    <tr
                      key={tx.id}
                      onClick={() => setActiveTx(tx)}
                      className="cursor-pointer hover:bg-slate-50"
                    >
                      <td className="py-2.5 pr-3 font-mono font-medium text-sky-700">{tx.id}</td>
                      <td className="py-2.5 pr-3">
                        {isOutgoing ? `To ${tx.recipient_id}` : `From ${tx.sender_id}`}
                      </td>
                      <td className="py-2.5 pr-3">{tx.category}</td>
                      <td className={`py-2.5 pr-3 font-semibold ${isOutgoing ? 'text-slate-900' : 'text-emerald-700'}`}>
                        {isOutgoing ? '-' : '+'}{formatUsdFromMinor(tx.amount_minor)}
                      </td>
                      <td className="py-2.5 pr-3">
                        <span className={`inline-block rounded-full border px-2 py-0.5 text-[11px] font-medium ${lightStatusBadgeClasses(tx.status)}`}>
                          {tx.status}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 text-slate-600 max-w-md truncate">
                        {tx.customer_message || '—'}
                      </td>
                    </tr>
                  );
                })}
                {accountTransactions.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-6 text-center text-slate-400">
                      No matching transactions for this account.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
