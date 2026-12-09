import React, { useMemo, useState } from 'react';
import {
  AlertOctagon,
  Bot,
  CheckCircle2,
  FileWarning,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import {
  AIExplanation,
  AnalyticsSummary,
  SecurityIncident,
  Transaction,
  TransactionDetailResponse,
} from '../types';
import { formatUsdFromMinor, statusColorClasses } from '../utils/format';
import { api } from '../services/api';

interface FraudOperationsProps {
  transactions: Transaction[];
  summary: AnalyticsSummary | null;
  incidents: SecurityIncident[];
  globalSearch: string;
  onRefreshAll: () => Promise<void>;
}

export const FraudOperations: React.FC<FraudOperationsProps> = ({
  transactions,
  summary,
  incidents,
  globalSearch,
  onRefreshAll,
}) => {
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [riskFilter, setRiskFilter] = useState<string>('ALL');
  const [sortBy, setSortBy] = useState<'date' | 'risk' | 'amount'>('date');
  const [selectedId, setSelectedId] = useState<string | null>(transactions[0]?.id || null);
  const [detail, setDetail] = useState<TransactionDetailResponse | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const [aiLoading, setAiLoading] = useState(false);
  const [aiResult, setAiResult] = useState<AIExplanation | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

  const [reviewDecision, setReviewDecision] = useState<'APPROVE' | 'REJECT' | null>(null);
  const [reviewReason, setReviewReason] = useState('');
  const [reviewSubmitting, setReviewSubmitting] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'explorer' | 'incidents'>('explorer');

  const filteredTx = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    const list = transactions.filter((tx) => {
      if (statusFilter !== 'ALL' && tx.status !== statusFilter) return false;
      if (riskFilter !== 'ALL' && tx.risk_level !== riskFilter) return false;
      if (q) {
        const hay = `${tx.id} ${tx.sender_id} ${tx.recipient_id} ${tx.status} ${tx.security_status}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'risk') return b.risk_score - a.risk_score;
      if (sortBy === 'amount') return b.amount_minor - a.amount_minor;
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });
  }, [transactions, statusFilter, riskFilter, sortBy, globalSearch]);

  const handleSelectTx = async (txId: string) => {
    setSelectedId(txId);
    setAiResult(null);
    setAiError(null);
    setReviewDecision(null);
    setReviewError(null);
    setLoadingDetail(true);
    try {
      const res = await api.getTransactionDetail(txId);
      setDetail(res);
    } catch {
      setDetail(null);
    } finally {
      setLoadingDetail(false);
    }
  };

  const handleExplainWithAI = async (txId?: string, incidentId?: string) => {
    setAiLoading(true);
    setAiError(null);
    try {
      const explanation = await api.explainWithAI({
        transaction_id: txId,
        incident_id: incidentId,
      });
      setAiResult(explanation);
    } catch (err: unknown) {
      setAiError(err instanceof Error ? err.message : 'Failed to reach AI service.');
    } finally {
      setAiLoading(false);
    }
  };

  const handleSubmitReview = async () => {
    if (!detail || !reviewDecision) return;
    if (reviewReason.trim().length < 3) {
      setReviewError('Please enter a review reason (at least 3 characters).');
      return;
    }
    setReviewSubmitting(true);
    setReviewError(null);
    try {
      await api.reviewTransaction(detail.transaction.id, {
        decision: reviewDecision,
        reason: reviewReason.trim(),
        analyst_id: 'analyst-soc-01',
      });
      setReviewDecision(null);
      setReviewReason('');
      await onRefreshAll();
      await handleSelectTx(detail.transaction.id);
    } catch (err: unknown) {
      setReviewError(err instanceof Error ? err.message : 'Review submission failed.');
    } finally {
      setReviewSubmitting(false);
    }
  };

  const selectedTx = detail?.transaction || transactions.find((t) => t.id === selectedId) || null;
  const securityBlocked =
    selectedTx &&
    ['INVALID_SIGNATURE', 'REPLAY_BLOCKED', 'EXPIRED_NONCE', 'CORRUPTED_STATE'].includes(
      selectedTx.security_status
    );

  return (
    <div className="min-h-[calc(100vh-58px)] bg-[#070b14] text-slate-100 p-4 md:p-6">
      <div className="mx-auto max-w-[1480px] space-y-5">
        {/* KPI Strip */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
          <div className="rounded-lg border border-slate-800 bg-navy-900 p-3">
            <div className="text-[11px] text-slate-400">Total Transactions</div>
            <div className="mt-1 text-xl font-bold text-white">{summary?.total_transactions ?? 0}</div>
          </div>
          <div className="rounded-lg border border-slate-800 bg-navy-900 p-3">
            <div className="text-[11px] text-slate-400">Approved / Committed</div>
            <div className="mt-1 text-xl font-bold text-emerald-400">{summary?.approved_transactions ?? 0}</div>
          </div>
          <div className="rounded-lg border border-slate-800 bg-navy-900 p-3">
            <div className="text-[11px] text-slate-400">Under Review</div>
            <div className="mt-1 text-xl font-bold text-amber-400">{summary?.under_review_transactions ?? 0}</div>
          </div>
          <div className="rounded-lg border border-slate-800 bg-navy-900 p-3">
            <div className="text-[11px] text-slate-400">Rejected</div>
            <div className="mt-1 text-xl font-bold text-red-400">{summary?.rejected_transactions ?? 0}</div>
          </div>
          <div className="rounded-lg border border-slate-800 bg-navy-900 p-3">
            <div className="text-[11px] text-slate-400">Blocked Replays</div>
            <div className="mt-1 text-xl font-bold text-purple-400">{summary?.blocked_replay_attempts ?? 0}</div>
          </div>
          <div className="rounded-lg border border-slate-800 bg-navy-900 p-3">
            <div className="text-[11px] text-slate-400">Security Incidents</div>
            <div className="mt-1 text-xl font-bold text-orange-400">{summary?.security_incidents ?? 0}</div>
          </div>
          <div className="rounded-lg border border-slate-800 bg-navy-900 p-3">
            <div className="text-[11px] text-slate-400">Committed Volume</div>
            <div className="mt-1 text-lg font-bold text-sky-400">
              {formatUsdFromMinor(summary?.committed_volume_minor ?? 0)}
            </div>
            <div className="text-[10px] text-slate-500">
              Funds Conserved: {summary?.funds_conserved ? 'YES' : 'CHECK'}
            </div>
          </div>
        </div>

        {/* Sub-navigation */}
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div className="flex rounded-lg border border-slate-800 bg-navy-900 p-1 text-xs">
            <button
              type="button"
              onClick={() => setActiveTab('explorer')}
              className={`rounded-md px-3 py-1.5 font-medium ${
                activeTab === 'explorer' ? 'bg-sky-600 text-white' : 'text-slate-300 hover:text-white'
              }`}
            >
              Transaction Explorer ({filteredTx.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('incidents')}
              className={`rounded-md px-3 py-1.5 font-medium ${
                activeTab === 'incidents' ? 'bg-sky-600 text-white' : 'text-slate-300 hover:text-white'
              }`}
            >
              Security Incidents ({incidents.length})
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Left 7 Cols: Explorer or Incidents */}
          <div className="lg:col-span-7 rounded-xl border border-slate-800 bg-navy-900 p-4">
            {activeTab === 'explorer' ? (
              <>
                <div className="mb-3 flex flex-wrap items-center gap-2 text-xs">
                  <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    aria-label="Filter by status"
                    className="rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-200"
                  >
                    <option value="ALL">All Statuses</option>
                    <option value="COMMITTED">COMMITTED</option>
                    <option value="UNDER_REVIEW">UNDER_REVIEW</option>
                    <option value="REJECTED">REJECTED</option>
                    <option value="CREATED">CREATED</option>
                  </select>
                  <select
                    value={riskFilter}
                    onChange={(e) => setRiskFilter(e.target.value)}
                    aria-label="Filter by risk level"
                    className="rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-200"
                  >
                    <option value="ALL">All Risk Levels</option>
                    <option value="LOW">LOW (0–29)</option>
                    <option value="MEDIUM">MEDIUM (30–59)</option>
                    <option value="HIGH">HIGH (60–79)</option>
                    <option value="CRITICAL">CRITICAL (80–100)</option>
                  </select>
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as 'date' | 'risk' | 'amount')}
                    aria-label="Sort transactions"
                    className="rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-200"
                  >
                    <option value="date">Sort: Newest</option>
                    <option value="risk">Sort: Risk Score</option>
                    <option value="amount">Sort: Amount</option>
                  </select>
                </div>

                <div className="overflow-x-auto max-h-[540px] overflow-y-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 bg-navy-900 border-b border-slate-800 text-slate-400">
                      <tr>
                        <th className="py-2 pr-2">TXN ID</th>
                        <th className="py-2 pr-2">Route</th>
                        <th className="py-2 pr-2">Amount</th>
                        <th className="py-2 pr-2">Risk</th>
                        <th className="py-2 pr-2">Status</th>
                        <th className="py-2 pr-2">Security</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70">
                      {filteredTx.map((tx) => (
                        <tr
                          key={tx.id}
                          onClick={() => handleSelectTx(tx.id)}
                          className={`cursor-pointer transition ${
                            selectedId === tx.id ? 'bg-sky-500/10' : 'hover:bg-slate-800/40'
                          }`}
                        >
                          <td className="py-2.5 pr-2 font-mono text-sky-400">{tx.id}</td>
                          <td className="py-2.5 pr-2 text-slate-300">
                            {tx.sender_id} → {tx.recipient_id}
                          </td>
                          <td className="py-2.5 pr-2 font-semibold">{formatUsdFromMinor(tx.amount_minor)}</td>
                          <td className="py-2.5 pr-2 font-mono">
                            <span
                              className={
                                tx.risk_score >= 60
                                  ? 'text-amber-400 font-bold'
                                  : 'text-slate-300'
                              }
                            >
                              {tx.risk_score} ({tx.risk_level})
                            </span>
                          </td>
                          <td className="py-2.5 pr-2">
                            <span className={`rounded border px-1.5 py-0.5 text-[10px] ${statusColorClasses(tx.status)}`}>
                              {tx.status}
                            </span>
                          </td>
                          <td className="py-2.5 pr-2">
                            <span
                              className={`rounded border px-1.5 py-0.5 text-[10px] ${statusColorClasses(
                                tx.security_status
                              )}`}
                            >
                              {tx.security_status}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            ) : (
              <div className="space-y-3 max-h-[580px] overflow-y-auto">
                {incidents.map((inc) => (
                  <div key={inc.id} className="rounded-lg border border-slate-800 bg-slate-950/70 p-3 text-xs">
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="font-mono font-semibold text-amber-300">
                        {inc.incident_type} · {inc.id}
                      </span>
                      <span className="rounded border border-red-500/30 bg-red-500/10 px-1.5 py-0.5 text-[10px] text-red-300">
                        {inc.severity}
                      </span>
                    </div>
                    <p className="text-slate-300 mb-2">{inc.summary}</p>
                    <pre className="rounded bg-slate-900 p-2 text-[11px] text-slate-400 overflow-x-auto">
                      {JSON.stringify(inc.evidence, null, 2)}
                    </pre>
                    <div className="mt-2 flex gap-2">
                      {inc.transaction_id && (
                        <button
                          type="button"
                          onClick={() => {
                            setActiveTab('explorer');
                            void handleSelectTx(inc.transaction_id!);
                          }}
                          className="rounded bg-slate-800 px-2 py-1 text-[11px] text-sky-300 hover:bg-slate-700"
                        >
                          Inspect {inc.transaction_id}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleExplainWithAI(inc.transaction_id || undefined, inc.id)}
                        className="rounded bg-sky-600/20 border border-sky-500/30 px-2 py-1 text-[11px] text-sky-300 hover:bg-sky-600/30"
                      >
                        Explain Incident with AI
                      </button>
                    </div>
                  </div>
                ))}
                {incidents.length === 0 && (
                  <p className="py-8 text-center text-xs text-slate-500">No security incidents recorded.</p>
                )}
              </div>
            )}
          </div>

          {/* Right 5 Cols: Investigation Panel + AI + Manual Review */}
          <div className="lg:col-span-5 rounded-xl border border-slate-800 bg-navy-900 p-4 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div>
                <h2 className="text-sm font-bold text-white flex items-center gap-2">
                  <ShieldAlert className="h-4 w-4 text-sky-400" />
                  Investigation Panel
                </h2>
                <p className="text-[11px] text-slate-400">
                  {selectedTx ? `Inspecting ${selectedTx.id}` : 'Select a transaction to inspect'}
                </p>
              </div>
              {selectedTx && (
                <button
                  type="button"
                  disabled={aiLoading}
                  onClick={() => void handleExplainWithAI(selectedTx.id)}
                  className="flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-60"
                >
                  {aiLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Bot className="h-3.5 w-3.5" />}
                  Explain with AI
                </button>
              )}
            </div>

            {loadingDetail && (
              <div className="py-6 text-center text-xs text-slate-400">Loading investigation records...</div>
            )}

            {selectedTx && !loadingDetail && (
              <div className="space-y-4 text-xs max-h-[540px] overflow-y-auto pr-1">
                {/* Core Metadata */}
                <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-800 bg-slate-950/70 p-3">
                  <div>
                    <span className="text-slate-500">Amount:</span>{' '}
                    <strong className="text-white">{formatUsdFromMinor(selectedTx.amount_minor)}</strong>
                  </div>
                  <div>
                    <span className="text-slate-500">Status:</span>{' '}
                    <strong className="text-sky-300">{selectedTx.status}</strong>
                  </div>
                  <div>
                    <span className="text-slate-500">Security:</span>{' '}
                    <strong className="text-slate-200">{selectedTx.security_status}</strong>
                  </div>
                  <div>
                    <span className="text-slate-500">Device / Loc:</span>{' '}
                    <span className="text-slate-300">{selectedTx.device_id} · {selectedTx.location}</span>
                  </div>
                </div>

                {/* Risk Breakdown */}
                <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-200">
                      Explainable Risk Score: {selectedTx.risk_score}/100 ({selectedTx.risk_level})
                    </span>
                    <span className="text-[10px] text-slate-500">Demonstration Heuristics</span>
                  </div>
                  <div className="h-2 w-full rounded bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full ${
                        selectedTx.risk_score >= 60 ? 'bg-amber-500' : 'bg-emerald-500'
                      }`}
                      style={{ width: `${selectedTx.risk_score}%` }}
                    />
                  </div>
                  {selectedTx.risk_factors.length > 0 ? (
                    <ul className="space-y-1 pt-1">
                      {selectedTx.risk_factors.map((rf, i) => (
                        <li key={i} className="flex justify-between text-[11px] text-slate-300">
                          <span>• {rf.rule}: {rf.description}</span>
                          <span className="font-mono text-amber-300">+{rf.weight}</span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-[11px] text-slate-500">No elevated heuristic risk rules triggered.</p>
                  )}
                </div>

                {/* Manual Review Controls */}
                {selectedTx.status === 'UNDER_REVIEW' && !securityBlocked && (
                  <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 space-y-2.5">
                    <div className="font-semibold text-amber-300 flex items-center gap-1.5">
                      <FileWarning className="h-4 w-4" /> Manual Analyst Review Required
                    </div>
                    {reviewError && <p className="text-red-400">{reviewError}</p>}
                    <textarea
                      value={reviewReason}
                      onChange={(e) => setReviewReason(e.target.value)}
                      placeholder="Enter mandatory review rationale..."
                      rows={2}
                      className="w-full rounded border border-slate-700 bg-slate-950 p-2 text-xs text-slate-100"
                    />
                    {reviewDecision ? (
                      <div className="rounded border border-slate-700 bg-slate-900 p-2.5 space-y-2">
                        <p className="text-slate-200">
                          Confirm <strong>{reviewDecision}</strong> for {selectedTx.id}? This records a permanent audit entry.
                        </p>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            disabled={reviewSubmitting}
                            onClick={handleSubmitReview}
                            className="rounded bg-sky-600 px-3 py-1 text-white font-semibold hover:bg-sky-500"
                          >
                            {reviewSubmitting ? 'Saving...' : 'Confirm Decision'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setReviewDecision(null)}
                            className="rounded border border-slate-600 px-3 py-1 text-slate-300"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => setReviewDecision('APPROVE')}
                          className="flex items-center gap-1 rounded bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-500"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" /> Approve & Commit
                        </button>
                        <button
                          type="button"
                          onClick={() => setReviewDecision('REJECT')}
                          className="flex items-center gap-1 rounded bg-red-600 px-3 py-1.5 font-semibold text-white hover:bg-red-500"
                        >
                          <XCircle className="h-3.5 w-3.5" /> Reject Transfer
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {securityBlocked && (
                  <div className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-red-200 flex items-start gap-2">
                    <AlertOctagon className="h-4 w-4 shrink-0 mt-0.5 text-red-400" />
                    <span>
                      Cryptographic / Integrity Block ({selectedTx.security_status}): Manual analyst override is disabled by security policy.
                    </span>
                  </div>
                )}

                {/* AI Explanation Box */}
                {aiError && (
                  <div className="rounded border border-red-500/40 bg-red-500/10 p-2.5 text-red-300">{aiError}</div>
                )}
                {aiResult && (
                  <div className="rounded-lg border border-sky-500/30 bg-sky-950/30 p-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-sky-300 flex items-center gap-1.5">
                        <ShieldCheck className="h-4 w-4" /> Security Explanation
                      </span>
                      <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] font-mono text-amber-300">
                        {aiResult.mode === 'huggingface' ? `HF: ${aiResult.model_id}` : 'Rule-Based Fallback'}
                      </span>
                    </div>
                    <p className="text-slate-100 font-medium">{aiResult.summary}</p>
                    <div>
                      <span className="font-semibold text-slate-400">Observed Evidence:</span>
                      <ul className="list-disc pl-4 text-slate-300 mt-0.5 space-y-0.5">
                        {aiResult.observed_evidence.map((item, idx) => (
                          <li key={idx}>{item}</li>
                        ))}
                      </ul>
                    </div>
                    <p>
                      <span className="font-semibold text-slate-400">Possible Cause:</span> {aiResult.possible_cause}
                    </p>
                    <p>
                      <span className="font-semibold text-slate-400">Risk Implications:</span> {aiResult.risk_implications}
                    </p>
                    <div>
                      <span className="font-semibold text-slate-400">Recommended Steps:</span>
                      <ul className="list-disc pl-4 text-slate-300 mt-0.5 space-y-0.5">
                        {aiResult.recommended_investigation_steps.map((s, idx) => (
                          <li key={idx}>{s}</li>
                        ))}
                      </ul>
                    </div>
                    <p className="text-[11px] italic text-slate-400">Uncertainty: {aiResult.uncertainty}</p>
                  </div>
                )}

                {/* Audit Trail */}
                {detail && (
                  <div className="rounded-lg border border-slate-800 bg-slate-950/70 p-3 space-y-1.5">
                    <div className="font-semibold text-slate-300">Audit & Ledger Trail</div>
                    {detail.audit_logs.map((a) => (
                      <div key={a.id} className="text-[11px] text-slate-400 font-mono">
                        [{a.actor}] {a.action}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
