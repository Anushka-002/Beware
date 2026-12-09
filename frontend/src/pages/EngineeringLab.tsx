import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertOctagon,
  Download,
  FileCode2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Trash2,
  Zap,
} from 'lucide-react';
import { PipelineCanvas } from '../canvas/PipelineCanvas';
import { CorruptionAlert } from '../hooks/useWebSocket';
import { api } from '../services/api';
import { TestReportEntry, Transaction, TransactionEventMsg } from '../types';
import { formatUsdFromMinor, statusColorClasses } from '../utils/format';

interface EngineeringLabProps {
  transactions: Transaction[];
  events: TransactionEventMsg[];
  corruptionAlerts: CorruptionAlert[];
  onClearAlerts: () => void;
  onClearEventsView: () => void;
  onRefreshAll: () => Promise<void>;
}

const SCENARIOS = [
  { id: 'normal', label: '1. Normal Transaction' },
  { id: 'ws_jitter', label: '2. WebSocket Network Jitter' },
  { id: 'stale_frame', label: '3. Stale Canvas Frame' },
  { id: 'corrupted_state', label: '4. Corrupted Monetary State (1e+7)' },
  { id: 'duplicate_replay', label: '5. Duplicate Request Replay' },
  { id: 'invalid_hmac', label: '6. Invalid HMAC Signature' },
  { id: 'concurrent_conflict', label: '7. Concurrent Balance Conflict' },
];

export const EngineeringLab: React.FC<EngineeringLabProps> = ({
  transactions,
  events,
  corruptionAlerts,
  onClearAlerts,
  onClearEventsView,
  onRefreshAll,
}) => {
  const [simRunning, setSimRunning] = useState(false);
  const [rate, setRate] = useState(0.5);
  const [selectedScenario, setSelectedScenario] = useState('normal');
  const [scenarioResult, setScenarioResult] = useState<string | null>(null);

  const [selectedTxId, setSelectedTxId] = useState<string | null>(transactions[0]?.id || null);
  const [lastInteraction, setLastInteraction] = useState<string>('Hover, drag, or click a packet on the Canvas.');

  // Controlled Q1 testing target state (coordinates are never exposed to DOM/JS globals)
  const [q1TargetArmed, setQ1TargetArmed] = useState(true);
  const [q1TargetActivated, setQ1TargetActivated] = useState(false);
  const [q1JitterDriftPx, setQ1JitterDriftPx] = useState(0);
  const [circuitState, setCircuitState] = useState<'CLOSED' | 'OPEN' | 'HALF_OPEN'>('CLOSED');

  const [reports, setReports] = useState<TestReportEntry[]>([]);
  const [selectedReport, setSelectedReport] = useState<TestReportEntry | null>(null);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);

  const loadLabMeta = async () => {
    try {
      const [status, rep] = await Promise.all([api.getLabStatus(), api.getTestReports()]);
      setSimRunning(status.running);
      setRate(status.rate_per_sec);
      setReports(rep.suites);
      if (!selectedReport && rep.suites.length > 0) {
        setSelectedReport(rep.suites[0]);
      }
    } catch {
      // ignore transient error
    }
  };

  useEffect(() => {
    void loadLabMeta();
  }, []);

  // Automatically flip Q1 target active when WebSocket receives a transaction/validation event while armed
  useEffect(() => {
    const latest = events[0];
    if (!latest) return;
    if (
      q1TargetArmed &&
      ['VALIDATION_PASSED', 'LEDGER_COMMITTED', 'TRANSACTION_CREATED', 'TRANSACTION_FLAGGED'].includes(
        latest.event_type
      )
    ) {
      setQ1TargetActivated(true);
    }
    if (latest.event_type === 'STALE_FRAME_DETECTED') {
      setCircuitState('OPEN');
    }
  }, [events, q1TargetArmed]);

  const handleToggleStream = async () => {
    if (simRunning) {
      const st = await api.stopLab();
      setSimRunning(st.running);
    } else {
      const st = await api.startLab();
      setSimRunning(st.running);
    }
  };

  const handleRateChange = async (newRate: number) => {
    setRate(newRate);
    await api.setLabRate(newRate);
  };

  const handleGenerateOne = async (risky: boolean) => {
    const res = await api.generateLabTx(risky);
    setSelectedTxId(res.transaction_id);
    setScenarioResult(`Generated ${res.transaction_id} (${res.status}, risk=${res.risk_score})`);
    await onRefreshAll();
  };

  const handleTriggerScenario = async () => {
    const res = await api.triggerScenario(selectedScenario);
    setScenarioResult(
      `Manual simulation '${selectedScenario}' executed: ${JSON.stringify(res)}`
    );
    if (selectedScenario === 'stale_frame') {
      setCircuitState('OPEN');
    }
    await onRefreshAll();
  };

  const handleResetSandbox = async () => {
    await api.resetLab();
    setResetConfirmOpen(false);
    setQ1TargetActivated(false);
    setQ1JitterDriftPx(0);
    setCircuitState('CLOSED');
    onClearAlerts();
    setScenarioResult('Sandbox database reset to reproducible initial seed state.');
    await onRefreshAll();
  };

  const handleCircuitRecoveryProbe = () => {
    if (circuitState === 'OPEN') {
      setCircuitState('HALF_OPEN');
      setQ1JitterDriftPx((prev) => (prev === 0 ? 18 : 0));
      setScenarioResult('Circuit breaker entered HALF_OPEN: grid offset recalculated, executing recovery probe...');
      window.setTimeout(() => {
        setCircuitState('CLOSED');
        setScenarioResult('Circuit breaker probe succeeded: state transitioned HALF_OPEN -> CLOSED.');
      }, 250);
    } else {
      setCircuitState('OPEN');
      setScenarioResult('Circuit breaker manually tripped to OPEN for testing.');
    }
  };

  const inspectedTx = transactions.find((t) => t.id === selectedTxId) || transactions[0] || null;

  return (
    <div className="min-h-[calc(100vh-58px)] bg-[#070b14] text-slate-100 p-4 md:p-5">
      <div className="mx-auto max-w-[1480px] space-y-5">
        {/* Structured Frontend Error Boundary Banner for Corrupted WS State */}
        {corruptionAlerts.length > 0 && (
          <div
            role="alert"
            data-testid="ws-corruption-boundary-alert"
            className="rounded-lg border border-red-500/60 bg-red-950/60 p-3.5 text-xs text-red-200 flex items-start justify-between gap-3"
          >
            <div className="flex items-start gap-2.5">
              <AlertOctagon className="h-5 w-5 shrink-0 text-red-400 mt-0.5" />
              <div>
                <div className="font-bold text-red-300">
                  Frontend Schema Boundary Blocked Malformed State ({corruptionAlerts[0].code})
                </div>
                <p className="mt-0.5">{corruptionAlerts[0].detail}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClearAlerts}
              className="rounded border border-red-400/40 px-2 py-1 text-[11px] hover:bg-red-900/50"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Three-Part Engineering Lab Workspace */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* LEFT: Simulation & Fault Controls */}
          <aside className="lg:col-span-3 rounded-xl border border-slate-800 bg-navy-900 p-4 space-y-4">
            <div>
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                <Zap className="h-4 w-4 text-sky-400" />
                Simulation Controls
              </h2>
              <p className="text-[11px] text-slate-400">
                Manual sandbox controls (distinct from automated test suites below).
              </p>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={handleToggleStream}
                className={`flex-1 flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition ${
                  simRunning
                    ? 'bg-amber-600 text-white hover:bg-amber-500'
                    : 'bg-emerald-600 text-white hover:bg-emerald-500'
                }`}
              >
                {simRunning ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                {simRunning ? 'Pause Stream' : 'Start Stream'}
              </button>
              <button
                type="button"
                onClick={() => void handleGenerateOne(false)}
                className="flex-1 rounded-lg border border-slate-700 bg-slate-800 py-2 text-xs font-semibold hover:bg-slate-700"
              >
                +1 Normal Tx
              </button>
            </div>

            <button
              type="button"
              onClick={() => void handleGenerateOne(true)}
              className="w-full rounded-lg border border-amber-500/40 bg-amber-500/10 py-1.5 text-xs font-medium text-amber-300 hover:bg-amber-500/20"
            >
              +1 High-Risk Tx (Flagged)
            </button>

            <div>
              <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                <span>Stream Rate</span>
                <span className="font-mono text-sky-300">{rate.toFixed(1)} tx/sec</span>
              </div>
              <input
                type="range"
                min={0.2}
                max={2.0}
                step={0.2}
                value={rate}
                onChange={(e) => void handleRateChange(Number(e.target.value))}
                aria-label="Transaction generation rate"
                className="w-full accent-sky-500"
              />
            </div>

            <div className="border-t border-slate-800 pt-3 space-y-2">
              <label htmlFor="fault-scenario-select" className="block text-xs font-semibold text-slate-300">
                Controlled Fault Scenario
              </label>
              <select
                id="fault-scenario-select"
                value={selectedScenario}
                onChange={(e) => setSelectedScenario(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-slate-100"
              >
                {SCENARIOS.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                data-testid="trigger-scenario-btn"
                onClick={() => void handleTriggerScenario()}
                className="w-full rounded-lg bg-sky-600 py-2 text-xs font-semibold text-white hover:bg-sky-500"
              >
                Trigger Fault Scenario
              </button>
            </div>

            {/* Controlled Q1 Target Controls */}
            <div className="border-t border-slate-800 pt-3 space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-300">
                <span>Q1 Pixel Target Mode</span>
                <span className="font-mono text-[10px] text-slate-400">
                  {q1TargetActivated ? 'ACTIVE' : 'GRAY'}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <button
                  type="button"
                  data-testid="q1-arm-gray-btn"
                  onClick={() => {
                    setQ1TargetArmed(true);
                    setQ1TargetActivated(false);
                  }}
                  className="rounded border border-slate-700 bg-slate-800 py-1.5 hover:bg-slate-700"
                >
                  Arm Gray State
                </button>
                <button
                  type="button"
                  data-testid="q1-trigger-active-btn"
                  onClick={() => {
                    setQ1TargetArmed(true);
                    void handleGenerateOne(false);
                  }}
                  className="rounded border border-emerald-500/40 bg-emerald-500/15 py-1.5 text-emerald-300 hover:bg-emerald-500/25"
                >
                  WS Activate
                </button>
              </div>
              <button
                type="button"
                onClick={handleCircuitRecoveryProbe}
                className="w-full flex items-center justify-center gap-1.5 rounded border border-purple-500/40 bg-purple-500/10 py-1.5 text-[11px] text-purple-300 hover:bg-purple-500/20"
              >
                <RefreshCw className="h-3 w-3" />
                {circuitState === 'OPEN' ? 'Run Recovery Probe (HALF_OPEN → CLOSED)' : 'Simulate Stale Frame (Trip CB)'}
              </button>
            </div>

            <div className="border-t border-slate-800 pt-3 flex gap-2 text-xs">
              <button
                type="button"
                onClick={onClearEventsView}
                className="flex-1 flex items-center justify-center gap-1 rounded-lg border border-slate-700 bg-slate-900 py-1.5 text-slate-300 hover:bg-slate-800"
              >
                <Trash2 className="h-3.5 w-3.5" /> Clear Log View
              </button>
              <button
                type="button"
                onClick={() => setResetConfirmOpen(true)}
                className="flex-1 flex items-center justify-center gap-1 rounded-lg border border-red-500/40 bg-red-500/10 py-1.5 text-red-300 hover:bg-red-500/20"
              >
                <RotateCcw className="h-3.5 w-3.5" /> Reset Sandbox
              </button>
            </div>

            {resetConfirmOpen && (
              <div className="rounded-lg border border-red-500/40 bg-slate-950 p-2.5 text-[11px] space-y-2">
                <p className="text-red-200">Reset all balances, incidents, and transactions to initial seed?</p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => void handleResetSandbox()}
                    className="rounded bg-red-600 px-2.5 py-1 text-white font-semibold"
                  >
                    Confirm Reset
                  </button>
                  <button
                    type="button"
                    onClick={() => setResetConfirmOpen(false)}
                    className="rounded border border-slate-700 px-2.5 py-1 text-slate-300"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </aside>

          {/* CENTER: Real HTML5 Canvas Pipeline */}
          <section className="lg:col-span-6 rounded-xl border border-slate-800 bg-navy-900 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-white flex items-center gap-2">
                  <Activity className="h-4 w-4 text-sky-400" />
                  HTML5 Canvas Transaction Pipeline
                </h2>
                <p className="text-[11px] text-slate-400">
                  Real requestAnimationFrame rendering · Click to inspect · Drag horizontally (15px+)
                </p>
              </div>
              <span
                data-testid="circuit-breaker-badge"
                className={`rounded border px-2 py-0.5 text-[11px] font-mono ${statusColorClasses(circuitState)}`}
              >
                Circuit Breaker: {circuitState}
              </span>
            </div>

            <PipelineCanvas
              transactions={transactions}
              latestEvent={events[0] || null}
              selectedTxId={selectedTxId}
              q1TargetArmed={q1TargetArmed}
              q1TargetActivated={q1TargetActivated}
              q1JitterDriftPx={q1JitterDriftPx}
              circuitState={circuitState}
              onSelectTransaction={(id) => setSelectedTxId(id)}
              onPacketInteraction={(info) => {
                setLastInteraction(`${info.action.toUpperCase()} on ${info.packetId} (ΔX=${info.dragDeltaX}px)`);
              }}
            />

            {/* Status Color Semantics Legend (Colour + Text) */}
            <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-300 pt-1">
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-[#64748b]" /> Gray: Pending / Loading
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-[#3b82f6]" /> Blue: Processing
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-[#10b981]" /> Green: Committed / Healthy
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-[#f59e0b]" /> Amber: Under Review
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-[#ef4444]" /> Red: Rejected / Blocked
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-[#a855f7]" /> Purple: Recovery
              </span>
            </div>

            {scenarioResult && (
              <div className="rounded-lg border border-slate-800 bg-slate-950 p-2.5 text-[11px] font-mono text-sky-300 break-all">
                {scenarioResult}
              </div>
            )}
          </section>

          {/* RIGHT: Inspector & Live Event Log */}
          <aside className="lg:col-span-3 rounded-xl border border-slate-800 bg-navy-900 p-4 flex flex-col gap-3">
            <div>
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-sky-400" />
                Packet Inspector & Log
              </h2>
              <p className="text-[11px] text-slate-400">{lastInteraction}</p>
            </div>

            {inspectedTx ? (
              <div className="rounded-lg border border-slate-800 bg-slate-950 p-3 text-xs space-y-1.5">
                <div className="flex justify-between">
                  <span className="font-mono text-sky-400">{inspectedTx.id}</span>
                  <span className={`rounded border px-1.5 py-0.5 text-[10px] ${statusColorClasses(inspectedTx.status)}`}>
                    {inspectedTx.status}
                  </span>
                </div>
                <div className="text-slate-300">
                  {inspectedTx.sender_id} → {inspectedTx.recipient_id} ·{' '}
                  <strong>{formatUsdFromMinor(inspectedTx.amount_minor)}</strong>
                </div>
                <div className="text-[11px] text-slate-400">
                  Security: {inspectedTx.security_status} | Risk: {inspectedTx.risk_score}/100 ({inspectedTx.risk_level})
                </div>
              </div>
            ) : (
              <div className="rounded-lg border border-slate-800 bg-slate-950 p-3 text-xs text-slate-500">
                Select a packet on the Canvas.
              </div>
            )}

            <div className="flex-1 flex flex-col min-h-0">
              <div className="mb-1.5 flex items-center justify-between text-xs font-semibold text-slate-300">
                <span>Live WebSocket Stream</span>
                <span className="font-mono text-[10px] text-slate-500">{events.length} visible</span>
              </div>
              <div className="flex-1 max-h-[255px] overflow-y-auto space-y-1.5 rounded-lg border border-slate-800 bg-slate-950 p-2 font-mono text-[11px]">
                {events.map((ev) => (
                  <div key={ev.event_id} className="border-b border-slate-900 pb-1 last:border-0">
                    <div className="flex justify-between text-sky-300">
                      <span>#{ev.sequence_num} {ev.event_type}</span>
                      <span className="text-slate-500">{ev.transaction_id || 'SYS'}</span>
                    </div>
                  </div>
                ))}
                {events.length === 0 && (
                  <div className="py-8 text-center text-slate-600">Waiting for WebSocket events...</div>
                )}
              </div>
            </div>
          </aside>
        </div>

        {/* BOTTOM: Automated Test Evidence & Execution Reports */}
        <section className="rounded-xl border border-slate-800 bg-navy-900 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
            <div>
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                <FileCode2 className="h-4 w-4 text-emerald-400" />
                Automated Test Evidence & Execution Reports
              </h2>
              <p className="text-[11px] text-slate-400">
                Loaded directly from generated files in <code>reports/</code>. Independent from manual sandbox simulations above.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadLabMeta()}
              className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs hover:bg-slate-700"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Refresh Reports
            </button>
          </div>

          {reports.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-700 p-6 text-center text-xs text-slate-400">
              No automated test reports generated yet. Run <code>scripts/run_tests.ps1</code> or the individual Q1/Q2/Q3 suites to populate real execution evidence.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              <div className="lg:col-span-4 space-y-2">
                {reports.map((r) => {
                  const rep = r.report as Record<string, unknown> | undefined;
                  const passed = rep?.status === 'PASS' || rep?.passed === true;
                  return (
                    <div
                      key={r.file}
                      onClick={() => setSelectedReport(r)}
                      className={`cursor-pointer rounded-lg border p-3 text-xs transition ${
                        selectedReport?.file === r.file
                          ? 'border-sky-500 bg-sky-500/10'
                          : 'border-slate-800 bg-slate-950/70 hover:bg-slate-800/50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-semibold text-white">{String(rep?.suite || r.file)}</span>
                        <span
                          className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${
                            passed
                              ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                              : 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                          }`}
                        >
                          {String(rep?.status || 'REPORTED')}
                        </span>
                      </div>
                      <div className="mt-1 text-[11px] text-slate-400">
                        File: {r.file} {rep?.duration_ms ? `· ${rep.duration_ms}ms` : ''}
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="lg:col-span-8 rounded-lg border border-slate-800 bg-slate-950 p-3">
                {selectedReport ? (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono text-sky-300">{selectedReport.file}</span>
                      <a
                        href={`/api/lab/test-reports/download?file=${encodeURIComponent(selectedReport.file)}`}
                        className="flex items-center gap-1 rounded bg-slate-800 px-2.5 py-1 text-[11px] text-slate-200 hover:bg-slate-700"
                      >
                        <Download className="h-3 w-3" /> Download JSON
                      </a>
                    </div>
                    <pre className="max-h-72 overflow-auto rounded bg-slate-900 p-3 text-[11px] text-slate-300">
                      {JSON.stringify(selectedReport.report || selectedReport.error, null, 2)}
                    </pre>
                  </div>
                ) : (
                  <div className="py-12 text-center text-xs text-slate-500 flex flex-col items-center gap-2">
                    <ShieldAlert className="h-5 w-5" /> Select a report on the left to inspect evidence.
                  </div>
                )}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
