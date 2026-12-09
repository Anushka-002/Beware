import {
  Account,
  AIExplanation,
  AIStatus,
  AnalyticsSummary,
  AuditLog,
  SecurityIncident,
  TestReportEntry,
  Transaction,
  TransactionDetailResponse,
  TransactionEventMsg,
} from '../types';

const API_BASE = '/api';

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
    ...init,
  });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { message: text };
  }
  if (!res.ok) {
    const errObj = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
    const detail = (errObj.detail && typeof errObj.detail === 'object' ? errObj.detail : errObj) as Record<string, unknown>;
    const err = new Error(String(detail.customer_message || detail.message || `HTTP ${res.status}`));
    (err as Error & { status?: number; code?: string; customerMessage?: string }).status = res.status;
    (err as Error & { code?: string }).code = String(detail.code || `HTTP_${res.status}`);
    (err as Error & { customerMessage?: string }).customerMessage = String(detail.customer_message || detail.message || '');
    throw err;
  }
  return data as T;
}

export const api = {
  health: () => requestJson<{ status: string; active_ws_clients: number }>('/health'),
  getAccounts: () => requestJson<Account[]>('/accounts'),
  getTransactions: (params?: { search?: string; status?: string; risk_level?: string }) => {
    const qs = new URLSearchParams();
    if (params?.search) qs.set('search', params.search);
    if (params?.status && params.status !== 'ALL') qs.set('status', params.status);
    if (params?.risk_level && params.risk_level !== 'ALL') qs.set('risk_level', params.risk_level);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return requestJson<Transaction[]>(`/transactions${suffix}`);
  },
  getTransactionDetail: (id: string) => requestJson<TransactionDetailResponse>(`/transactions/${id}`),
  createTransaction: (payload: {
    sender_id: string;
    recipient_id: string;
    amount_minor: number;
    category: string;
    device_id?: string;
    location?: string;
    note?: string;
    idempotency_key: string;
    auto_process?: boolean;
  }) => requestJson<Transaction>('/transactions', { method: 'POST', body: JSON.stringify(payload) }),
  reviewTransaction: (id: string, payload: { decision: 'APPROVE' | 'REJECT'; reason: string; analyst_id?: string }) =>
    requestJson<Transaction>(`/transactions/${id}/review`, { method: 'POST', body: JSON.stringify(payload) }),
  getAnalyticsSummary: () => requestJson<AnalyticsSummary>('/analytics/summary'),
  getIncidents: () => requestJson<SecurityIncident[]>('/incidents'),
  getAuditLogs: () => requestJson<AuditLog[]>('/audit-logs'),
  getEvents: (sinceSeq = 0) => requestJson<TransactionEventMsg[]>(`/events?since_seq=${sinceSeq}`),
  getAIStatus: () => requestJson<AIStatus>('/ai/status'),
  testAIConnection: () => requestJson<AIStatus>('/ai/test-connection', { method: 'POST' }),
  explainWithAI: (payload: { transaction_id?: string; incident_id?: string; context_note?: string }) =>
    requestJson<AIExplanation>('/ai/explain', { method: 'POST', body: JSON.stringify(payload) }),
  getLabStatus: () => requestJson<{ running: boolean; rate_per_sec: number; active_ws_clients: number }>('/lab/status'),
  startLab: () => requestJson<{ running: boolean; rate_per_sec: number }>('/lab/start', { method: 'POST' }),
  stopLab: () => requestJson<{ running: boolean; rate_per_sec: number }>('/lab/stop', { method: 'POST' }),
  setLabRate: (rate: number) => requestJson<{ running: boolean; rate_per_sec: number }>(`/lab/rate?rate_per_sec=${rate}`, { method: 'POST' }),
  generateLabTx: (risky = false) => requestJson<{ transaction_id: string; status: string; risk_score: number }>(`/lab/generate?risky=${risky}`, { method: 'POST' }),
  triggerScenario: (scenario: string, sender_id = 'ACC-1001', recipient_id = 'ACC-1002', amount_minor = 25000) =>
    requestJson<Record<string, unknown>>('/lab/scenario', {
      method: 'POST',
      body: JSON.stringify({ scenario, sender_id, recipient_id, amount_minor }),
    }),
  resetLab: () => requestJson<{ reset: boolean; message: string }>('/lab/reset', { method: 'POST', body: JSON.stringify({ confirm: true }) }),
  getTestReports: () => requestJson<{ reports_dir: string; suites: TestReportEntry[] }>('/lab/test-reports'),
};
