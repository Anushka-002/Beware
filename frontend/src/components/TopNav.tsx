import React, { useState } from 'react';
import {
  Activity,
  Bell,
  Bot,
  FlaskConical,
  HelpCircle,
  Search,
  ShieldAlert,
  ShieldCheck,
  User,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { AIStatus, TransactionEventMsg, WorkspaceId } from '../types';
import { WsConnectionState, CorruptionAlert } from '../hooks/useWebSocket';

interface TopNavProps {
  workspace: WorkspaceId;
  onSwitchWorkspace: (w: WorkspaceId) => void;
  globalSearch: string;
  onGlobalSearchChange: (q: string) => void;
  wsState: WsConnectionState;
  aiStatus: AIStatus | null;
  onTestAI: () => void;
  events: TransactionEventMsg[];
  corruptionAlerts: CorruptionAlert[];
}

export const TopNav: React.FC<TopNavProps> = ({
  workspace,
  onSwitchWorkspace,
  globalSearch,
  onGlobalSearchChange,
  wsState,
  aiStatus,
  onTestAI,
  events,
  corruptionAlerts,
}) => {
  const [showNotifs, setShowNotifs] = useState(false);
  const [showHelp, setShowHelp] = useState(false);

  const aiLabel =
    aiStatus?.connection_state === 'connected'
      ? 'AI: Connected'
      : aiStatus?.connection_state === 'rate_limited'
        ? 'AI: Rate Limited'
        : aiStatus?.configured
          ? `AI: ${aiStatus.connection_state}`
          : 'AI: Rule Fallback';

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-slate-800 bg-[#070b14]/95 backdrop-blur px-4 py-2.5">
        <div className="mx-auto flex max-w-[1480px] flex-wrap items-center justify-between gap-3">
          {/* Brand */}
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-sky-500/15 border border-sky-500/30 text-sky-400">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-base font-bold tracking-tight text-white">FraudWatch</span>
                <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-mono text-sky-300 border border-slate-700">
                  SANDBOX LAB
                </span>
              </div>
              <p className="text-[11px] text-slate-400">Detect. Validate. Protect. Recover.</p>
            </div>
          </div>

          {/* Demo Workspace Switcher */}
          <nav
            aria-label="Demo Workspace Switcher"
            className="flex items-center rounded-lg bg-slate-900 p-1 border border-slate-800"
          >
            <button
              type="button"
              onClick={() => onSwitchWorkspace('customer')}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
                workspace === 'customer'
                  ? 'bg-sky-600 text-white shadow'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800'
              }`}
            >
              <User className="h-3.5 w-3.5" />
              Customer Portal
            </button>
            <button
              type="button"
              onClick={() => onSwitchWorkspace('operations')}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
                workspace === 'operations'
                  ? 'bg-sky-600 text-white shadow'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800'
              }`}
            >
              <ShieldAlert className="h-3.5 w-3.5" />
              Fraud Operations
            </button>
            <button
              type="button"
              onClick={() => onSwitchWorkspace('lab')}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
                workspace === 'lab'
                  ? 'bg-sky-600 text-white shadow'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800'
              }`}
            >
              <FlaskConical className="h-3.5 w-3.5" />
              Engineering Lab
            </button>
          </nav>

          {/* Search & Status Controls */}
          <div className="flex items-center gap-2.5">
            <div className="relative hidden md:block">
              <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={globalSearch}
                onChange={(e) => onGlobalSearchChange(e.target.value)}
                placeholder="Search TXN ID, account, status..."
                aria-label="Global transaction search"
                className="w-56 rounded-md border border-slate-700 bg-slate-900 pl-8 pr-3 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:border-sky-500 focus:outline-none"
              />
            </div>

            <span
              title="Real-time WebSocket status"
              className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium ${
                wsState === 'connected'
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
                  : 'border-amber-500/30 bg-amber-500/10 text-amber-300'
              }`}
            >
              {wsState === 'connected' ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
              <span className="capitalize">{wsState}</span>
            </span>

            <button
              type="button"
              onClick={onTestAI}
              title="Click to test Hugging Face InferenceClient connectivity"
              className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition ${
                aiStatus?.connection_state === 'connected'
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                  : 'border-amber-500/30 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20'
              }`}
            >
              <Bot className="h-3.5 w-3.5" />
              {aiLabel}
            </button>

            <button
              type="button"
              onClick={() => setShowNotifs((v) => !v)}
              aria-label="Toggle notification panel"
              className="relative rounded-md border border-slate-700 bg-slate-900 p-1.5 text-slate-300 hover:text-white"
            >
              <Bell className="h-4 w-4" />
              {(events.length > 0 || corruptionAlerts.length > 0) && (
                <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-sky-500 px-1 text-[10px] font-bold text-white">
                  {Math.min(99, events.length + corruptionAlerts.length)}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setShowHelp(true)}
              aria-label="Help and demo instructions"
              className="rounded-md border border-slate-700 bg-slate-900 p-1.5 text-slate-300 hover:text-white"
            >
              <HelpCircle className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Notification Drawer */}
      {showNotifs && (
        <div className="fixed right-4 top-14 z-40 w-96 rounded-lg border border-slate-700 bg-slate-900 p-4 shadow-2xl">
          <div className="mb-2 flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Activity className="h-4 w-4 text-sky-400" />
              Live Event Notifications
            </div>
            <button
              type="button"
              onClick={() => setShowNotifs(false)}
              className="text-slate-400 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="max-h-80 space-y-2 overflow-y-auto text-xs">
            {corruptionAlerts.map((a) => (
              <div key={a.id} className="rounded border border-red-500/40 bg-red-500/10 p-2 text-red-200">
                <div className="font-semibold">{a.code}</div>
                <div>{a.detail}</div>
              </div>
            ))}
            {events.slice(0, 12).map((ev) => (
              <div key={ev.event_id} className="rounded border border-slate-800 bg-slate-950/70 p-2">
                <div className="flex items-center justify-between font-mono text-[11px] text-sky-300">
                  <span>#{ev.sequence_num} {ev.event_type}</span>
                  <span className="text-slate-500">{ev.transaction_id || 'SYSTEM'}</span>
                </div>
              </div>
            ))}
            {events.length === 0 && corruptionAlerts.length === 0 && (
              <p className="py-4 text-center text-slate-500">No live events received yet.</p>
            )}
          </div>
        </div>
      )}

      {/* Help & Demo Guide Modal */}
      {showHelp && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="max-w-2xl rounded-xl border border-slate-700 bg-slate-900 p-6 text-slate-200 shadow-2xl">
            <div className="mb-4 flex items-center justify-between border-b border-slate-800 pb-3">
              <h2 className="text-lg font-bold text-white">FraudWatch — Demo & Architecture Guide</h2>
              <button type="button" onClick={() => setShowHelp(false)} className="text-slate-400 hover:text-white">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-3 text-xs leading-relaxed text-slate-300">
              <p>
                <strong className="text-white">Shared Single Source of Truth:</strong> Customer Portal, Fraud Operations,
                and Engineering Lab all read and mutate the same SQLite ledger via FastAPI and live WebSockets.
              </p>
              <ul className="list-disc space-y-1.5 pl-5">
                <li>
                  <strong className="text-sky-300">Demo 1 (Normal Transfer):</strong> Submit a standard transfer in Customer
                  Portal; observe real balance updates and live Canvas pipeline movement.
                </li>
                <li>
                  <strong className="text-amber-300">Demo 2 (Suspicious Transfer):</strong> Choose High Amount + New Device/Location;
                  inspect Risk Score breakdown in Fraud Operations, click <em>Explain with AI</em>, and Approve/Reject.
                </li>
                <li>
                  <strong className="text-emerald-300">Demo 3 (Q1 Canvas Automation):</strong> Run{' '}
                  <code>pytest assignment/Q1_Canvas_Automation/test_canvas.py</code> to verify Playwright WebSocket Fibonacci
                  jitter, pixel color discovery, 30–100ms chained actions, circuit breaker recovery, and corrupted state rejection.
                </li>
                <li>
                  <strong className="text-purple-300">Demo 4 (Q2 Replay Protection):</strong> Run{' '}
                  <code>python assignment/Q2_API_Security/test_replay.py</code> to test dynamic POST→PUT HMAC-SHA512 chaining
                  and 150ms replay rejection (HTTP 409).
                </li>
                <li>
                  <strong className="text-slate-200">Demo 5 (Q3 Shadow DOM):</strong> Open{' '}
                  <code>assignment/Q3_Shadow_DOM/shadow_demo.html</code> and inspect accessibility-tree resilience vs closed shadow limits.
                </li>
              </ul>
              <p className="rounded border border-slate-700 bg-slate-950 p-2.5 text-[11px] text-slate-400">
                Synthetic Sandbox Notice: All accounts, balances (integer minor USD units), and risk rules are synthetic demonstration data.
              </p>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
