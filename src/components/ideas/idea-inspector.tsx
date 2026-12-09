'use client';

import React, { useState } from 'react';
import { PanelRightClose, X, Trash2, Copy, CheckCircle2, Clock, CircleDashed, Plus } from 'lucide-react';
import { IdeaNode, IdeaEdge, IdeaNodeType } from '@/lib/ideas-types';
import { NODE_TYPES, NODE_TYPE_ORDER } from './idea-canvas-board';
import { useIdeasCopy } from '@/lib/ideas-i18n';

interface IdeaInspectorProps {
  selectedNode: IdeaNode | null;
  selectedEdge: IdeaEdge | null;
  onUpdateNode: (updates: Partial<IdeaNode>) => void;
  onDeleteNode: (id: string) => void;
  onDuplicateNode: (node: IdeaNode) => void;
  onUpdateEdge: (updates: Partial<IdeaEdge>) => void;
  onDeleteEdge: (id: string) => void;
  onClose: () => void;
  nodes?: IdeaNode[];
  edges?: IdeaEdge[];
  onAutoLayout?: () => void;
  onAddNode?: (type: IdeaNodeType) => void;
  onCreateEdge?: (fromId: string, toId: string) => void;
}

const SWATCHES = ['#E5484D', '#30A46C', '#8E4EC6', '#E9A23B', '#3E63DD', '#8B8D98'];

const RAIL_KEY = 'lifeos_ideas_rail_width';
const RAIL_MIN = 280, RAIL_MAX = 720;
const clampRail = (w: number) => Math.min(RAIL_MAX, Math.max(RAIL_MIN, Math.round(w)));

function Rail({ title, dot, closeLabel, onClose, children }: { title: string; dot?: string; closeLabel: string; onClose: () => void; children: React.ReactNode }) {
  const t = useIdeasCopy();
  const Close = closeLabel === t.hidePanel ? PanelRightClose : X;
  const [width, setWidth] = useState(() => {
    if (typeof window === 'undefined') return 360;
    const saved = Number(localStorage.getItem(RAIL_KEY));
    return saved ? clampRail(saved) : 360;
  });

  // Drag the left edge; the rail sits on the right, so moving left widens it.
  const startResize = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    const startX = e.clientX, startW = width;
    let last = startW;
    const move = (ev: PointerEvent) => { last = clampRail(startW + (startX - ev.clientX)); setWidth(last); };
    const up = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
      localStorage.setItem(RAIL_KEY, String(last));
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
  };
  const nudge = (e: React.KeyboardEvent) => {
    const d = e.key === 'ArrowLeft' ? 20 : e.key === 'ArrowRight' ? -20 : 0;
    if (!d) return;
    e.preventDefault();
    const w = clampRail(width + d);
    setWidth(w);
    localStorage.setItem(RAIL_KEY, String(w));
  };

  return (
    <aside className="ic-rail right" aria-label={title} style={{ width }}>
      <div
        className="ic-railResize"
        role="separator"
        aria-orientation="vertical"
        aria-label={t.resizePanel}
        aria-valuemin={RAIL_MIN}
        aria-valuemax={RAIL_MAX}
        aria-valuenow={width}
        tabIndex={0}
        title={t.resizeHint}
        onPointerDown={startResize}
        onDoubleClick={() => { setWidth(360); localStorage.setItem(RAIL_KEY, '360'); }}
        onKeyDown={nudge}
      />
      <div className="ic-railHead">
        <h2>
          {dot && <i style={{ width: 8, height: 8, borderRadius: 999, background: dot, flex: 'none' }} />}
          <span>{title}</span>
        </h2>
        <button type="button" className="ic-btn" onClick={onClose} title={closeLabel} aria-label={closeLabel}>
          <Close size={16} />
        </button>
      </div>
      <div className="ic-railBody">{children}</div>
    </aside>
  );
}

export function IdeaInspector({
  selectedNode,
  selectedEdge,
  onUpdateNode,
  onDeleteNode,
  onDuplicateNode,
  onUpdateEdge,
  onDeleteEdge,
  onClose,
  nodes = [],
  edges = [],
  onCreateEdge,
}: IdeaInspectorProps) {
  const t = useIdeasCopy();
  const [connectTargetId, setConnectTargetId] = useState('');

  // Nothing selected: what is left to prove.
  if (!selectedNode && !selectedEdge) {
    const gates = nodes.filter((n) => n.type === 'gate');
    const passed = gates.filter((n) => n.status === 'completed').length;
    const readiness = gates.length ? Math.round((passed / gates.length) * 100) : 0;
    const failures = nodes.filter((n) => n.type === 'failure');
    const typeOf = (id: string) => nodes.find((n) => n.id === id)?.type;
    const unmitigated = failures.filter(
      (f) => !edges.some((e) => (e.fromNodeId === f.id && typeOf(e.toNodeId) === 'mitigation') || (e.toNodeId === f.id && typeOf(e.fromNodeId) === 'mitigation'))
    ).length;

    return (
      <Rail title={t.summary} closeLabel={t.hidePanel} onClose={onClose}>
        <div className="ic-section">
          <div className="ic-sectionTitle"><span>{t.readiness}</span><span>{t.gatesPassed(passed, gates.length)}</span></div>
          <div className="ic-big">{readiness}%</div>
          <div className="ic-meter"><i style={{ width: `${readiness}%` }} /></div>
        </div>

        {gates.length > 0 && (
          <div className="ic-section">
            <div className="ic-sectionTitle"><span>{t.gatesHeading}</span></div>
            {gates.map((g) => {
              const Icon = g.status === 'completed' ? CheckCircle2 : g.status === 'in_progress' ? Clock : CircleDashed;
              const color = g.status === 'completed' ? 'var(--green)' : g.status === 'in_progress' ? 'var(--ic-gate)' : 'var(--text2)';
              return (
                <div key={g.id} className="ic-gateRow"><Icon size={14} style={{ color }} /><span>{g.title}</span></div>
              );
            })}
          </div>
        )}

        <div className="ic-section">
          <div className="ic-sectionTitle"><span>{t.contents}</span></div>
          {NODE_TYPE_ORDER.map((type) => {
            const { color, Icon } = NODE_TYPES[type];
            const { label } = t.types[type];
            return (
              <div key={type} className="ic-row" style={{ cursor: 'default' }}>
                <Icon size={16} style={{ color }} />
                <span className="ic-rowLabel">{label}</span>
                <span className="ic-count">{nodes.filter((n) => n.type === type).length}</span>
              </div>
            );
          })}
          {unmitigated > 0 && (
            <p className="ic-hint" style={{ paddingTop: 6 }}>
              {t.unmitigated(unmitigated)}
            </p>
          )}
        </div>

        <p className="ic-hint">{t.inspectorHint}</p>
      </Rail>
    );
  }

  if (selectedEdge) {
    const from = nodes.find((n) => n.id === selectedEdge.fromNodeId);
    const to = nodes.find((n) => n.id === selectedEdge.toNodeId);
    return (
      <Rail title={t.line} closeLabel={t.deselect} onClose={onClose}>
        <p className="ic-hint"><b style={{ color: 'var(--text)' }}>{from?.title}</b> {t.to} <b style={{ color: 'var(--text)' }}>{to?.title}</b></p>

        <div className="ic-field">
          {t.style}
          <div className="ic-segment">
            <button type="button" className={selectedEdge.style !== 'dashed' ? 'on' : ''} onClick={() => onUpdateEdge({ style: 'solid' })}>{t.solid}</button>
            <button type="button" className={selectedEdge.style === 'dashed' ? 'on' : ''} onClick={() => onUpdateEdge({ style: 'dashed' })}>{t.dashed}</button>
          </div>
        </div>

        <div className="ic-field">
          {t.end}
          <div className="ic-segment">
            <button type="button" className={selectedEdge.hasArrow ? 'on' : ''} onClick={() => onUpdateEdge({ hasArrow: true })}>{t.arrow}</button>
            <button type="button" className={!selectedEdge.hasArrow ? 'on' : ''} onClick={() => onUpdateEdge({ hasArrow: false })}>{t.plain}</button>
          </div>
        </div>

        <div className="ic-field">
          {t.color}
          <div className="ic-swatches">
            {SWATCHES.map((c) => (
              <button key={c} type="button" className={`ic-swatch ${selectedEdge.color === c ? 'on' : ''}`} style={{ background: c }} onClick={() => onUpdateEdge({ color: c })} aria-label={t.colorAria(c)} />
            ))}
          </div>
        </div>

        <div className="ic-actions" style={{ gridTemplateColumns: '1fr' }}>
          <button type="button" className="ic-action danger" onClick={() => onDeleteEdge(selectedEdge.id)}><Trash2 size={14} /> {t.deleteLine}</button>
        </div>
      </Rail>
    );
  }

  const node = selectedNode!;
  const meta = { ...NODE_TYPES[node.type], ...t.types[node.type] };
  const related = edges.filter((e) => e.fromNodeId === node.id || e.toNodeId === node.id);
  const candidates = nodes.filter((n) => n.id !== node.id && !related.some((e) => e.fromNodeId === n.id || e.toNodeId === n.id));
  const num = (v: string, fallback: number) => (Number.isFinite(parseInt(v)) ? parseInt(v) : fallback);

  return (
    <Rail title={meta.label} dot={node.color || meta.color} closeLabel={t.deselect} onClose={onClose}>
      <label className="ic-field">
        {t.title}
        <input className="ic-input" value={node.title || ''} onChange={(e) => onUpdateNode({ title: e.target.value })} />
      </label>

      <label className="ic-field">
        {t.description}
        <textarea className="ic-input" rows={6} value={node.subtitle || ''} onChange={(e) => onUpdateNode({ subtitle: e.target.value })} />
      </label>

      <label className="ic-field">
        {t.label}
        <input className="ic-input" value={node.categoryLabel || ''} placeholder={meta.label} onChange={(e) => onUpdateNode({ categoryLabel: e.target.value })} />
      </label>

      {node.type === 'gate' && (
        <div className="ic-field">
          {t.gateStatusField}
          <div className="ic-segment">
            <button type="button" className={node.status === 'pending' || !node.status ? 'on' : ''} onClick={() => onUpdateNode({ status: 'pending', statusLabel: t.gateStatus.pending })}>{t.gateShort.pending}</button>
            <button type="button" className={node.status === 'in_progress' ? 'on' : ''} onClick={() => onUpdateNode({ status: 'in_progress', statusLabel: t.gateStatus.in_progress })}>{t.gateShort.in_progress}</button>
            <button type="button" className={node.status === 'completed' ? 'on' : ''} onClick={() => onUpdateNode({ status: 'completed', statusLabel: t.gateStatus.completed })}>{t.gateShort.completed}</button>
          </div>
        </div>
      )}

      <div className="ic-field">
        {t.position}
        <div className="ic-grid3">
          <label><span>X</span><input className="ic-input" type="number" value={Math.round(node.x)} onChange={(e) => onUpdateNode({ x: num(e.target.value, node.x) })} /></label>
          <label><span>Y</span><input className="ic-input" type="number" value={Math.round(node.y)} onChange={(e) => onUpdateNode({ y: num(e.target.value, node.y) })} /></label>
          <label><span>{t.width}</span><input className="ic-input" type="number" min={200} max={600} step={10} value={node.width} onChange={(e) => onUpdateNode({ width: Math.max(200, Math.min(600, num(e.target.value, node.width))) })} /></label>
        </div>
      </div>

      <div className="ic-field">
        {t.color}
        <div className="ic-swatches">
          {SWATCHES.map((c) => (
            <button key={c} type="button" className={`ic-swatch ${node.color === c ? 'on' : ''}`} style={{ background: c }} onClick={() => onUpdateNode({ color: c })} aria-label={t.colorAria(c)} />
          ))}
        </div>
      </div>

      <div className="ic-field">
        {t.connectedTo}
        {related.length > 0 && (
          <div className="ic-links">
            {related.map((edge) => {
              const out = edge.fromNodeId === node.id;
              const other = nodes.find((n) => n.id === (out ? edge.toNodeId : edge.fromNodeId));
              if (!other) return null;
              return (
                <div key={edge.id} className="ic-link">
                  <em>{out ? t.to : t.from}</em>
                  <span>{other.title}</span>
                  <button type="button" className="ic-btn" onClick={() => onDeleteEdge(edge.id)} title={t.deleteLine} aria-label={t.deleteLineTo(other.title)}><X size={14} /></button>
                </div>
              );
            })}
          </div>
        )}
        {onCreateEdge && candidates.length > 0 && (
          <div className="ic-inline">
            <select className="ic-input" value={connectTargetId} onChange={(e) => setConnectTargetId(e.target.value)} aria-label={t.targetBlock}>
              <option value="">{t.pickTargetBlock}</option>
              {NODE_TYPE_ORDER.map((type) => {
                const group = candidates.filter((n) => n.type === type);
                return group.length ? (
                  <optgroup key={type} label={t.types[type].label}>
                    {group.map((n) => <option key={n.id} value={n.id}>{n.title}</option>)}
                  </optgroup>
                ) : null;
              })}
            </select>
            <button
              type="button"
              className="ic-action primary"
              disabled={!connectTargetId}
              onClick={() => { onCreateEdge(node.id, connectTargetId); setConnectTargetId(''); }}
              aria-label={t.connect}
              title={t.connect}
            >
              <Plus size={14} />
            </button>
          </div>
        )}
      </div>

      <div className="ic-actions">
        <button type="button" className="ic-action" onClick={() => onDuplicateNode(node)}><Copy size={14} /> {t.duplicate}</button>
        <button type="button" className="ic-action danger" onClick={() => onDeleteNode(node.id)}><Trash2 size={14} /> {t.del}</button>
      </div>
    </Rail>
  );
}
