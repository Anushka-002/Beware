import React, { useCallback, useEffect, useState } from 'react';
import { TopNav } from './components/TopNav';
import { CustomerPortal } from './pages/CustomerPortal';
import { FraudOperations } from './pages/FraudOperations';
import { EngineeringLab } from './pages/EngineeringLab';
import { useTransactionWebSocket } from './hooks/useWebSocket';
import { api } from './services/api';
import {
  Account,
  AIStatus,
  AnalyticsSummary,
  SecurityIncident,
  Transaction,
  TransactionEventMsg,
  WorkspaceId,
} from './types';

export function App() {
  const [workspace, setWorkspace] = useState<WorkspaceId>('lab');
  const [globalSearch, setGlobalSearch] = useState('');
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [summary, setSummary] = useState<AnalyticsSummary | null>(null);
  const [incidents, setIncidents] = useState<SecurityIncident[]>([]);
  const [aiStatus, setAiStatus] = useState<AIStatus | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const refreshAll = useCallback(async () => {
    try {
      const [accts, txs, sum, incs, ai] = await Promise.all([
        api.getAccounts(),
        api.getTransactions(),
        api.getAnalyticsSummary(),
        api.getIncidents(),
        api.getAIStatus(),
      ]);
      setAccounts(accts);
      setTransactions(txs);
      setSummary(sum);
      setIncidents(incs);
      setAiStatus(ai);
      setLoadError(null);
    } catch (err: unknown) {
      setLoadError(err instanceof Error ? err.message : 'Unable to connect to FraudWatch backend.');
    }
  }, []);

  const handleWsEvent = useCallback(
    (_ev: TransactionEventMsg) => {
      void refreshAll();
    },
    [refreshAll]
  );

  const { connectionState, events, corruptionAlerts, clearAlerts, clearEventsView } =
    useTransactionWebSocket(handleWsEvent);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  const handleTestAI = async () => {
    try {
      const st = await api.testAIConnection();
      setAiStatus(st);
    } catch {
      // ignore
    }
  };

  return (
    <div className="min-h-screen bg-[#070b14] text-slate-100">
      <TopNav
        workspace={workspace}
        onSwitchWorkspace={setWorkspace}
        globalSearch={globalSearch}
        onGlobalSearchChange={setGlobalSearch}
        wsState={connectionState}
        aiStatus={aiStatus}
        onTestAI={() => void handleTestAI()}
        events={events}
        corruptionAlerts={corruptionAlerts}
      />

      {loadError && (
        <div className="bg-red-950/90 border-b border-red-700 px-4 py-2 text-xs text-red-200 text-center">
          Backend Connection Warning: {loadError} — Ensure FastAPI is running on port 8000.
        </div>
      )}

      {workspace === 'customer' && (
        <CustomerPortal
          accounts={accounts}
          transactions={transactions}
          globalSearch={globalSearch}
          onTransactionCreated={refreshAll}
        />
      )}

      {workspace === 'operations' && (
        <FraudOperations
          transactions={transactions}
          summary={summary}
          incidents={incidents}
          globalSearch={globalSearch}
          onRefreshAll={refreshAll}
        />
      )}

      {workspace === 'lab' && (
        <EngineeringLab
          transactions={transactions}
          events={events}
          corruptionAlerts={corruptionAlerts}
          onClearAlerts={clearAlerts}
          onClearEventsView={clearEventsView}
          onRefreshAll={refreshAll}
        />
      )}
    </div>
  );
}

export default App;
