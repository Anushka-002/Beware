export type WorkspaceId = 'customer' | 'operations' | 'lab';

export interface Account {
  id: string;
  owner_name: string;
  account_type: string;
  home_location: string;
  trusted_device: string;
  balance_minor: number;
  currency: string;
}

export interface RiskFactor {
  rule: string;
  weight: number;
  description: string;
}

export interface Transaction {
  id: string;
  idempotency_key: string | null;
  sender_id: string;
  recipient_id: string;
  amount_minor: number;
  currency: string;
  category: string;
  device_id: string;
  location: string;
  note: string | null;
  status: string;
  security_status: string;
  risk_score: number;
  risk_level: string;
  risk_factors: RiskFactor[];
  failure_stage: string | null;
  failure_reason: string | null;
  customer_message: string | null;
  review_reason: string | null;
  reviewed_by: string | null;
  created_at: string;
  updated_at: string;
  challenge_nonce?: string | null;
  server_timestamp_us?: number | null;
  salt_sequence?: string | null;
}

export interface TransactionEventMsg {
  event_id: string;
  sequence_num: number;
  transaction_id: string | null;
  timestamp: string;
  event_type: string;
  payload: Record<string, unknown>;
}

export interface SecurityIncident {
  id: string;
  transaction_id: string | null;
  incident_type: string;
  severity: string;
  summary: string;
  evidence: Record<string, unknown>;
  created_at: string;
}

export interface AuditLog {
  id: string;
  actor: string;
  action: string;
  transaction_id: string | null;
  details: Record<string, unknown>;
  created_at: string;
}

export interface AnalyticsSummary {
  total_transactions: number;
  approved_transactions: number;
  under_review_transactions: number;
  rejected_transactions: number;
  blocked_replay_attempts: number;
  security_incidents: number;
  committed_volume_minor: number;
  total_system_funds_minor: number;
  funds_conserved: boolean;
}

export interface AIStatus {
  enabled: boolean;
  configured: boolean;
  model_id: string;
  provider: string;
  connection_state: string;
  last_error: string | null;
}

export interface AIExplanation {
  mode: string;
  connection_state: string;
  model_id: string;
  summary: string;
  observed_evidence: string[];
  possible_cause: string;
  risk_implications: string;
  recommended_investigation_steps: string[];
  uncertainty: string;
  cached: boolean;
}

export interface TransactionDetailResponse {
  transaction: Transaction;
  ledger_entries: Array<{
    id: number;
    account_id: string;
    entry_type: string;
    amount_minor: number;
    balance_after_minor: number;
    created_at: string;
  }>;
  events: Array<{
    id: string;
    sequence_num: number;
    event_type: string;
    payload: Record<string, unknown>;
    created_at: string;
  }>;
  incidents: SecurityIncident[];
  audit_logs: AuditLog[];
}

export interface TestReportEntry {
  file: string;
  report?: Record<string, unknown>;
  error?: string;
}
