import { useCallback, useEffect, useRef, useState } from 'react';
import { TransactionEventMsg } from '../types';
import { validateWsEvent } from '../services/wsValidator';
import { api } from '../services/api';

export type WsConnectionState = 'connecting' | 'connected' | 'reconnecting' | 'disconnected';

export interface CorruptionAlert {
  id: string;
  code: string;
  detail: string;
  timestamp: string;
}

export function useTransactionWebSocket(onValidEvent: (ev: TransactionEventMsg) => void) {
  const [connectionState, setConnectionState] = useState<WsConnectionState>('connecting');
  const [events, setEvents] = useState<TransactionEventMsg[]>([]);
  const [corruptionAlerts, setCorruptionAlerts] = useState<CorruptionAlert[]>([]);
  const lastSeqRef = useRef<number>(0);
  const seenIdsRef = useRef<Set<string>>(new Set());
  const retryCountRef = useRef<number>(0);
  const onValidEventRef = useRef(onValidEvent);
  onValidEventRef.current = onValidEvent;

  const clearAlerts = useCallback(() => setCorruptionAlerts([]), []);

  useEffect(() => {
    let active = true;
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;

    const resyncMissedEvents = async () => {
      try {
        const missed = await api.getEvents(lastSeqRef.current);
        if (!active || !missed.length) return;
        for (const ev of missed) {
          if (seenIdsRef.current.has(ev.event_id)) continue;
          seenIdsRef.current.add(ev.event_id);
          if (ev.sequence_num > lastSeqRef.current) {
            lastSeqRef.current = ev.sequence_num;
          }
          setEvents((prev) => [ev, ...prev].slice(0, 120));
          onValidEventRef.current(ev);
        }
      } catch {
        // Ignore transient resync failure; next reconnect will retry
      }
    };

    const connect = () => {
      if (!active) return;
      setConnectionState(retryCountRef.current > 0 ? 'reconnecting' : 'connecting');
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${proto}//${window.location.host}/ws/transactions`;
      ws = new WebSocket(wsUrl);

      ws.onopen = () => {
        if (!active) return;
        retryCountRef.current = 0;
        setConnectionState('connected');
        void resyncMissedEvents();
      };

      ws.onmessage = (msgEvent) => {
        if (!active) return;
        const result = validateWsEvent(String(msgEvent.data));
        if (!result.ok || !result.message) {
          setCorruptionAlerts((prev) => [
            {
              id: `CORR-${Date.now()}`,
              code: result.errorCode || 'CORRUPTION_REJECTED',
              detail: result.errorDetail || 'Corrupted WebSocket state blocked at frontend boundary.',
              timestamp: new Date().toISOString(),
            },
            ...prev,
          ].slice(0, 10));
          return;
        }

        const ev = result.message;
        // Duplicate suppression & stale event rejection (except explicit SANDBOX_RESET)
        if (ev.event_type === 'SANDBOX_RESET') {
          seenIdsRef.current.clear();
          lastSeqRef.current = 0;
          setEvents([ev]);
          onValidEventRef.current(ev);
          return;
        }

        if (seenIdsRef.current.has(ev.event_id)) {
          return;
        }
        if (ev.sequence_num <= lastSeqRef.current) {
          return;
        }

        seenIdsRef.current.add(ev.event_id);
        lastSeqRef.current = ev.sequence_num;
        setEvents((prev) => [ev, ...prev].slice(0, 120));
        onValidEventRef.current(ev);
      };

      ws.onclose = () => {
        if (!active) return;
        setConnectionState('reconnecting');
        const backoffMs = Math.min(8000, 500 * Math.pow(2, retryCountRef.current));
        retryCountRef.current += 1;
        reconnectTimer = window.setTimeout(connect, backoffMs);
      };

      ws.onerror = () => {
        ws?.close();
      };
    };

    connect();

    return () => {
      active = false;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      ws?.close();
    };
  }, []);

  return {
    connectionState,
    events,
    corruptionAlerts,
    clearAlerts,
    clearEventsView: () => setEvents([]),
  };
}
