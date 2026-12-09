import { TransactionEventMsg } from '../types';

export interface ValidationResult {
  ok: boolean;
  message?: TransactionEventMsg;
  errorCode?: string;
  errorDetail?: string;
  raw?: unknown;
}

function isStrictNonNegativeInt(val: unknown): boolean {
  return typeof val === 'number' && Number.isInteger(val) && Number.isSafeInteger(val) && val >= 0;
}

function isStrictPositiveInt(val: unknown): boolean {
  return typeof val === 'number' && Number.isInteger(val) && Number.isSafeInteger(val) && val > 0;
}

/**
 * Structured boundary validator for incoming WebSocket events.
 * Rejects fractional minor units, scientific notation strings (e.g. "1e+7"),
 * NaN/Infinity, and malformed monetary fields before any React/Canvas state mutation.
 */
export function validateWsEvent(rawData: string): ValidationResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawData);
  } catch {
    return {
      ok: false,
      errorCode: 'MALFORMED_JSON',
      errorDetail: 'Incoming WebSocket payload is not valid JSON.',
      raw: rawData,
    };
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return {
      ok: false,
      errorCode: 'INVALID_ENVELOPE',
      errorDetail: 'WebSocket event envelope must be a JSON object.',
      raw: parsed,
    };
  }

  const obj = parsed as Record<string, unknown>;
  if (typeof obj.event_id !== 'string' || typeof obj.event_type !== 'string' || typeof obj.sequence_num !== 'number') {
    return {
      ok: false,
      errorCode: 'MISSING_ENVELOPE_FIELDS',
      errorDetail: 'WebSocket event requires string event_id, string event_type, and numeric sequence_num.',
      raw: parsed,
    };
  }

  const payload = obj.payload;
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    return {
      ok: false,
      errorCode: 'INVALID_PAYLOAD',
      errorDetail: 'Event payload must be a structured object.',
      raw: parsed,
    };
  }

  const p = payload as Record<string, unknown>;

  if (obj.event_type === 'CORRUPTED_STATE_INJECTION' || p.status === 'CORRUPTED') {
    return {
      ok: false,
      errorCode: 'CORRUPTED_STATE_REJECTED',
      errorDetail: `Corrupted mathematical state rejected at frontend boundary (amount_minor=${JSON.stringify(p.amount_minor)}, balance_minor=${JSON.stringify(p.balance_minor)}). Last valid state preserved.`,
      raw: parsed,
    };
  }

  if (p.amount_minor !== undefined && !isStrictPositiveInt(p.amount_minor)) {
    return {
      ok: false,
      errorCode: 'INVALID_MONETARY_AMOUNT',
      errorDetail: `Rejected non-integer or invalid amount_minor (${JSON.stringify(p.amount_minor)}). Expected strict positive integer minor units.`,
      raw: parsed,
    };
  }

  for (const field of ['balance_minor', 'sender_balance_after', 'recipient_balance_after']) {
    if (p[field] !== undefined && !isStrictNonNegativeInt(p[field])) {
      return {
        ok: false,
        errorCode: 'INVALID_BALANCE_STATE',
        errorDetail: `Rejected invalid monetary balance field '${field}' (${JSON.stringify(p[field])}).`,
        raw: parsed,
      };
    }
  }

  return {
    ok: true,
    message: parsed as TransactionEventMsg,
  };
}
