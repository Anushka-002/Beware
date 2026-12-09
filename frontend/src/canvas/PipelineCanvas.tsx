import React, { useEffect, useRef, useState } from 'react';
import { Transaction, TransactionEventMsg } from '../types';

export interface CanvasPacketState {
  id: string;
  label: string;
  stageIndex: number; // 0..5
  targetStageIndex: number;
  xOffsetPx: number;
  yLaneOffset: number;
  color: string;
  rgbLabel: string;
  status: string;
  amountMinor: number;
  isQ1Target?: boolean;
  lastUpdatedMs: number;
}

interface PipelineCanvasProps {
  transactions: Transaction[];
  latestEvent: TransactionEventMsg | null;
  selectedTxId: string | null;
  q1TargetArmed: boolean;
  q1TargetActivated: boolean;
  q1JitterDriftPx: number;
  circuitState: 'CLOSED' | 'OPEN' | 'HALF_OPEN';
  onSelectTransaction: (txId: string) => void;
  onPacketInteraction?: (info: {
    packetId: string;
    action: 'hover' | 'drag' | 'click';
    dragDeltaX: number;
  }) => void;
}

const STATIONS = [
  'Intake',
  'Validation',
  'Authentication',
  'Replay Guard',
  'Risk Engine',
  'Ledger Commit',
];

function colorForStatus(status: string): { hex: string; name: string } {
  switch (status) {
    case 'COMMITTED':
    case 'APPROVED':
      return { hex: '#10b981', name: 'GREEN' };
    case 'PROCESSING':
    case 'VALIDATING':
      return { hex: '#3b82f6', name: 'BLUE' };
    case 'UNDER_REVIEW':
      return { hex: '#f59e0b', name: 'AMBER' };
    case 'REJECTED':
    case 'FAILED':
      return { hex: '#ef4444', name: 'RED' };
    case 'RECOVERY':
      return { hex: '#a855f7', name: 'PURPLE' };
    default:
      return { hex: '#64748b', name: 'GRAY' };
  }
}

function stageForTransaction(tx: Transaction): number {
  if (tx.status === 'CREATED') return 0;
  if (tx.status === 'VALIDATING') return 1;
  if (tx.security_status === 'INVALID_SIGNATURE') return 2;
  if (tx.security_status === 'REPLAY_BLOCKED') return 3;
  if (tx.status === 'UNDER_REVIEW') return 4;
  if (tx.status === 'REJECTED' && tx.failure_stage === 'VALIDATION') return 1;
  if (tx.status === 'REJECTED' && tx.failure_stage === 'SECURITY_VERIFICATION') return 2;
  if (tx.status === 'REJECTED') return 4;
  if (tx.status === 'COMMITTED' || tx.status === 'APPROVED') return 5;
  return 0;
}

export const PipelineCanvas: React.FC<PipelineCanvasProps> = ({
  transactions,
  latestEvent,
  selectedTxId,
  q1TargetArmed,
  q1TargetActivated,
  q1JitterDriftPx,
  circuitState,
  onSelectTransaction,
  onPacketInteraction,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [dragInfo, setDragInfo] = useState<{ packetId: string; deltaX: number } | null>(null);

  const packetsRef = useRef<Map<string, CanvasPacketState>>(new Map());
  const dragStateRef = useRef<{
    active: boolean;
    packetId: string | null;
    startX: number;
    baseOffset: number;
    moved: boolean;
  }>({ active: false, packetId: null, startX: 0, baseOffset: 0, moved: false });

  // Sync transactions into packet map (preserving user drag offsets)
  useEffect(() => {
    const map = packetsRef.current;
    const recent = transactions.slice(0, 7);
    const activeIds = new Set<string>();

    recent.forEach((tx, idx) => {
      activeIds.add(tx.id);
      const existing = map.get(tx.id);
      const targetStage = stageForTransaction(tx);
      const c = colorForStatus(tx.status);
      if (existing) {
        existing.targetStageIndex = targetStage;
        existing.color = c.hex;
        existing.rgbLabel = c.name;
        existing.status = tx.status;
        existing.amountMinor = tx.amount_minor;
        existing.yLaneOffset = (idx % 4) * 34 - 50;
      } else {
        map.set(tx.id, {
          id: tx.id,
          label: tx.id.slice(-4),
          stageIndex: Math.max(0, targetStage - 1),
          targetStageIndex: targetStage,
          xOffsetPx: 0,
          yLaneOffset: (idx % 4) * 34 - 50,
          color: c.hex,
          rgbLabel: c.name,
          status: tx.status,
          amountMinor: tx.amount_minor,
          lastUpdatedMs: performance.now(),
        });
      }
    });

    // Dedicated Q1 automation target packet (purely pixel-rendered; never exposed in DOM)
    if (q1TargetArmed) {
      activeIds.add('Q1-TARGET');
      const existingQ1 = map.get('Q1-TARGET');
      const activeColor = q1TargetActivated ? '#10b981' : '#64748b';
      const targetStage = q1TargetActivated ? 2 : 1;
      if (existingQ1) {
        existingQ1.color = activeColor;
        existingQ1.rgbLabel = q1TargetActivated ? 'GREEN' : 'GRAY';
        existingQ1.status = q1TargetActivated ? 'ACTIVE_TARGET' : 'LOADING_GRAY';
        existingQ1.targetStageIndex = targetStage;
        existingQ1.stageIndex = targetStage;
        if (!dragStateRef.current.active && q1JitterDriftPx !== 0 && existingQ1.xOffsetPx === 0) {
          existingQ1.xOffsetPx = q1JitterDriftPx;
        }
      } else {
        map.set('Q1-TARGET', {
          id: 'Q1-TARGET',
          label: 'TGT',
          stageIndex: targetStage,
          targetStageIndex: targetStage,
          xOffsetPx: q1JitterDriftPx,
          yLaneOffset: 78,
          color: activeColor,
          rgbLabel: q1TargetActivated ? 'GREEN' : 'GRAY',
          status: q1TargetActivated ? 'ACTIVE_TARGET' : 'LOADING_GRAY',
          amountMinor: 50000,
          isQ1Target: true,
          lastUpdatedMs: performance.now(),
        });
      }
    } else {
      map.delete('Q1-TARGET');
    }

    for (const key of Array.from(map.keys())) {
      if (!activeIds.has(key)) map.delete(key);
    }
  }, [transactions, q1TargetArmed, q1TargetActivated, q1JitterDriftPx]);

  // Pulse update on latest WebSocket event
  useEffect(() => {
    if (!latestEvent?.transaction_id) return;
    const pkt = packetsRef.current.get(latestEvent.transaction_id);
    if (pkt) {
      pkt.lastUpdatedMs = performance.now();
    }
  }, [latestEvent]);

  // Compute screen coordinates for a packet inside canvas CSS space
  const getPacketRect = (pkt: CanvasPacketState, width: number, height: number) => {
    const padX = 64;
    const usableW = Math.max(200, width - padX * 2);
    const stationStep = usableW / (STATIONS.length - 1);
    const baseCenterX = padX + pkt.stageIndex * stationStep + pkt.xOffsetPx;
    const baseCenterY = height * 0.52 + pkt.yLaneOffset;
    const size = pkt.isQ1Target ? 28 : 22;
    return {
      x: baseCenterX - size / 2,
      y: baseCenterY - size / 2,
      cx: baseCenterX,
      cy: baseCenterY,
      size,
    };
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let rafId = 0;

    const resizeCanvas = () => {
      const rect = container.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      const w = Math.max(320, Math.floor(rect.width));
      const h = 340;
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
    };

    resizeCanvas();
    const ro = new ResizeObserver(resizeCanvas);
    ro.observe(container);

    const renderFrame = (now: number) => {
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;

      const dpr = window.devicePixelRatio || 1;
      const width = canvas.width / dpr;
      const height = canvas.height / dpr;

      ctx.save();
      ctx.scale(dpr, dpr);

      // Background dark navy surface
      ctx.fillStyle = '#070d1a';
      ctx.fillRect(0, 0, width, height);

      // Subtle engineering pixel grid
      ctx.strokeStyle = 'rgba(30, 58, 95, 0.28)';
      ctx.lineWidth = 1;
      for (let gx = 0; gx < width; gx += 28) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, height);
        ctx.stroke();
      }
      for (let gy = 0; gy < height; gy += 28) {
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(width, gy);
        ctx.stroke();
      }

      // Pipeline rail & 6 stations
      const padX = 64;
      const usableW = Math.max(200, width - padX * 2);
      const stationStep = usableW / (STATIONS.length - 1);
      const railY = height * 0.52;

      ctx.strokeStyle = '#1e3a5f';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(padX, railY);
      ctx.lineTo(padX + usableW, railY);
      ctx.stroke();

      STATIONS.forEach((label, idx) => {
        const sx = padX + idx * stationStep;
        ctx.fillStyle = '#0f1c33';
        ctx.strokeStyle = '#334e7b';
        ctx.lineWidth = 2;
        ctx.fillRect(sx - 14, railY - 14, 28, 28);
        ctx.strokeRect(sx - 14, railY - 14, 28, 28);

        ctx.fillStyle = '#94a3b8';
        ctx.font = '600 11px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(label, sx, railY - 26);

        ctx.fillStyle = '#475569';
        ctx.font = '10px monospace';
        ctx.fillText(`S${idx + 1}`, sx, railY + 4);
      });

      // Animate and draw packets
      packetsRef.current.forEach((pkt) => {
        if (prefersReducedMotion) {
          pkt.stageIndex = pkt.targetStageIndex;
        } else {
          const diff = pkt.targetStageIndex - pkt.stageIndex;
          if (Math.abs(diff) < 0.02) {
            pkt.stageIndex = pkt.targetStageIndex;
          } else {
            pkt.stageIndex += diff * 0.14;
          }
        }

        const r = getPacketRect(pkt, width, height);
        const isSelected = selectedTxId === pkt.id;
        const isHovered = hoveredId === pkt.id;

        if (isSelected || isHovered) {
          ctx.strokeStyle = isSelected ? '#38bdf8' : '#e2e8f0';
          ctx.lineWidth = 2;
          ctx.strokeRect(r.x - 4, r.y - 4, r.size + 8, r.size + 8);
        }

        // Solid crisp packet block (pixel-inspired, ideal for getImageData clustering)
        ctx.fillStyle = pkt.color;
        ctx.fillRect(Math.round(r.x), Math.round(r.y), r.size, r.size);

        // Subtle pixel border (does not obscure interior cluster color)
        ctx.strokeStyle = pkt.isQ1Target ? '#0f172a' : 'rgba(255,255,255,0.22)';
        ctx.lineWidth = 1;
        ctx.strokeRect(Math.round(r.x), Math.round(r.y), r.size, r.size);

        if (!pkt.isQ1Target) {
          ctx.fillStyle = '#f8fafc';
          ctx.font = '700 9px monospace';
          ctx.textAlign = 'center';
          ctx.fillText(pkt.label, r.cx, r.cy + 3);
        } else {
          // Label underneath Q1 target without polluting the solid 28x28 color block
          ctx.fillStyle = q1TargetActivated ? '#34d399' : '#94a3b8';
          ctx.font = '600 10px monospace';
          ctx.textAlign = 'center';
          ctx.fillText(q1TargetActivated ? 'Q1 TARGET [ACTIVE]' : 'Q1 TARGET [GRAY]', r.cx, r.y + r.size + 14);
        }

        // Hover tooltip drawn inside canvas
        if (isHovered && !pkt.isQ1Target) {
          const tip = `${pkt.id} | ${pkt.status} | $${(pkt.amountMinor / 100).toFixed(2)}`;
          const tipW = ctx.measureText(tip).width + 16;
          const tipX = Math.min(Math.max(8, r.cx - tipW / 2), width - tipW - 8);
          const tipY = Math.max(8, r.y - 30);
          ctx.fillStyle = 'rgba(15, 23, 42, 0.94)';
          ctx.fillRect(tipX, tipY, tipW, 22);
          ctx.strokeStyle = '#38bdf8';
          ctx.strokeRect(tipX, tipY, tipW, 22);
          ctx.fillStyle = '#f1f5f9';
          ctx.font = '11px monospace';
          ctx.textAlign = 'left';
          ctx.fillText(tip, tipX + 8, tipY + 15);
        }
      });

      // Top status HUD inside canvas
      ctx.fillStyle = '#94a3b8';
      ctx.font = '11px monospace';
      ctx.textAlign = 'left';
      ctx.fillText(`PIPELINE RENDER: RAF ACTIVE | CB: ${circuitState} | DPR: ${dpr.toFixed(1)}`, 14, 20);
      ctx.fillStyle = '#64748b';
      ctx.fillText(`t=${Math.floor(now)}ms`, width - 95, 20);

      ctx.restore();
      rafId = requestAnimationFrame(renderFrame);
    };

    rafId = requestAnimationFrame(renderFrame);
    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [hoveredId, selectedTxId, q1TargetActivated, circuitState]);

  const hitTest = (clientX: number, clientY: number): CanvasPacketState | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const width = rect.width;
    const height = rect.height;

    const packets = Array.from(packetsRef.current.values()).reverse();
    for (const pkt of packets) {
      const r = getPacketRect(pkt, width, height);
      if (x >= r.x - 6 && x <= r.x + r.size + 6 && y >= r.y - 6 && y <= r.y + r.size + 6) {
        return pkt;
      }
    }
    return null;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const hit = hitTest(e.clientX, e.clientY);
    if (!hit) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      active: true,
      packetId: hit.id,
      startX: e.clientX,
      baseOffset: hit.xOffsetPx,
      moved: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragStateRef.current.active && dragStateRef.current.packetId) {
      const deltaX = e.clientX - dragStateRef.current.startX;
      const pkt = packetsRef.current.get(dragStateRef.current.packetId);
      if (pkt) {
        pkt.xOffsetPx = Math.max(-120, Math.min(120, dragStateRef.current.baseOffset + deltaX));
        if (Math.abs(deltaX) >= 2) {
          dragStateRef.current.moved = true;
        }
      }
      return;
    }

    const hit = hitTest(e.clientX, e.clientY);
    const nextHover = hit ? hit.id : null;
    if (nextHover !== hoveredId) {
      setHoveredId(nextHover);
      if (nextHover) {
        onPacketInteraction?.({ packetId: nextHover, action: 'hover', dragDeltaX: 0 });
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragStateRef.current.active) return;
    const { packetId, startX, moved } = dragStateRef.current;
    const deltaX = Math.round(e.clientX - startX);
    dragStateRef.current.active = false;

    if (packetId) {
      if (!moved || Math.abs(deltaX) < 3) {
        onSelectTransaction(packetId);
        onPacketInteraction?.({ packetId, action: 'click', dragDeltaX: deltaX });
      } else {
        setDragInfo({ packetId, deltaX });
        onSelectTransaction(packetId);
        onPacketInteraction?.({ packetId, action: 'click', dragDeltaX: deltaX });
      }
    }
    dragStateRef.current.packetId = null;
  };

  return (
    <div ref={containerRef} className="relative w-full rounded-lg border border-slate-700/80 bg-[#070d1a] overflow-hidden">
      <canvas
        ref={canvasRef}
        data-testid="pipeline-canvas"
        aria-label="FraudWatch real-time HTML5 Canvas transaction pipeline"
        className="block w-full cursor-crosshair select-none touch-none"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={() => {
          setHoveredId(null);
        }}
      />
      {dragInfo && (
        <div
          data-testid="canvas-drag-readout"
          className="border-t border-slate-800 bg-slate-900/90 px-3 py-1.5 text-xs font-mono text-slate-300 flex items-center justify-between"
        >
          <span>
            Last Canvas inspection: <strong className="text-sky-400">{dragInfo.packetId}</strong> | Horizontal offset ΔX ={' '}
            <strong className="text-emerald-400">{dragInfo.deltaX}px</strong>
          </span>
          <span className="text-slate-500">Ledger balances remain authoritative</span>
        </div>
      )}
    </div>
  );
};
