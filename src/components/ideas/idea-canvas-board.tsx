'use client';

import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { IdeaNode, IdeaEdge, IdeaNodeType } from '@/lib/ideas-types';
import { CANVAS_COLUMNS } from '@/lib/ideas-storage';
import { useIdeasCopy } from '@/lib/ideas-i18n';
import {
  Skull,
  ShieldCheck,
  Columns,
  CheckCircle2,
  Clock,
  CircleDashed,
  Lightbulb,
  MousePointer2,
  Hand,
  Spline,
  SquarePlus,
  Eraser,
  ZoomIn,
  ZoomOut,
  Scan,
  BoxSelect,
} from 'lucide-react';

export type CanvasToolMode = 'select' | 'hand' | 'connect' | 'note' | 'eraser';

// Single source for block colors and icons (palette, board and inspector); text lives in ideasCopy.types.
export const NODE_TYPES: Record<IdeaNodeType, { color: string; Icon: React.ElementType }> = {
  hero: { color: 'var(--ic-hero)', Icon: Lightbulb },
  failure: { color: 'var(--ic-failure)', Icon: Skull },
  mitigation: { color: 'var(--ic-mitigation)', Icon: ShieldCheck },
  pillar: { color: 'var(--ic-pillar)', Icon: Columns },
  gate: { color: 'var(--ic-gate)', Icon: CheckCircle2 },
};
export const NODE_TYPE_ORDER: IdeaNodeType[] = ['hero', 'failure', 'mitigation', 'pillar', 'gate'];

interface IdeaCanvasBoardProps {
  nodes: IdeaNode[];
  edges: IdeaEdge[];
  onUpdateNodes: (nodes: IdeaNode[]) => void;
  onUpdateEdges: (edges: IdeaEdge[]) => void;
  selectedNodeId: string | null;
  selectedEdgeId: string | null;
  onSelectNode: (id: string | null) => void;
  onSelectEdge: (id: string | null) => void;
  zoom: number;
  onZoomChange: (zoom: number) => void;
  onAddNode?: (type: IdeaNodeType, customPos?: { x: number; y: number }) => void;
  onDeleteNode?: (id: string) => void;
  onDeleteEdge?: (id: string) => void;
  onDeleteNodes?: (ids: string[]) => void;
}

const clampZoom = (z: number) => Math.min(2, Math.max(0.3, Number(z.toFixed(2))));

export function IdeaCanvasBoard({
  nodes,
  edges,
  onUpdateNodes,
  onUpdateEdges,
  selectedNodeId,
  selectedEdgeId,
  onSelectNode,
  onSelectEdge,
  zoom,
  onZoomChange,
  onAddNode,
  onDeleteNode,
  onDeleteEdge,
  onDeleteNodes,
}: IdeaCanvasBoardProps) {
  const t = useIdeasCopy();
  const containerRef = useRef<HTMLDivElement>(null);
  const [activeTool, setActiveTool] = useState<CanvasToolMode>('select');
  const [isSpaceHeld, setIsSpaceHeld] = useState(false);
  const [noteType, setNoteType] = useState<IdeaNodeType>('failure');
  const [connectSourceNodeId, setConnectSourceNodeId] = useState<string | null>(null);
  const [pan, setPan] = useState({ x: 40, y: 24 });
  const [isPanning, setIsPanning] = useState(false);
  const [panStart, setPanStart] = useState({ x: 0, y: 0 });
  // Drag moves every card in `origins` by the same delta (single card or the whole selection).
  const [drag, setDrag] = useState<{ start: { x: number; y: number }; origins: Map<string, { x: number; y: number }> } | null>(null);
  // Multi-selection lives here; the parent's selectedNodeId (inspector) wins when set.
  const [multi, setMulti] = useState<Set<string>>(new Set());
  const [marquee, setMarquee] = useState<{ x0: number; y0: number; x1: number; y1: number; base: Set<string> } | null>(null);
  const selectedSet = useMemo(() => (selectedNodeId ? new Set([selectedNodeId]) : multi), [selectedNodeId, multi]);
  const select = useCallback(
    (ids: Iterable<string>) => {
      const s = new Set(ids);
      if (s.size === 1) { setMulti(new Set()); onSelectNode([...s][0]); }
      else { setMulti(s); onSelectNode(null); }
      if (s.size) onSelectEdge(null);
    },
    [onSelectNode, onSelectEdge]
  );
  const [connectingFrom, setConnectingFrom] = useState<{ nodeId: string; side: 'left' | 'right' } | null>(null);
  const [mousePos, setMousePos] = useState({ x: 0, y: 0 });
  // Measured card heights so edges attach to the real vertical center.
  const [heights, setHeights] = useState<Record<string, number>>({});
  const nodeRefs = useRef<Record<string, HTMLDivElement | null>>({});

  useEffect(() => {
    const next: Record<string, number> = {};
    for (const n of nodes) next[n.id] = nodeRefs.current[n.id]?.offsetHeight || 120;
    setHeights((prev) => (nodes.every((n) => prev[n.id] === next[n.id]) ? prev : next));
  }, [nodes]);

  const removeNode = useCallback(
    (id: string) => {
      if (onDeleteNode) return onDeleteNode(id);
      onUpdateNodes(nodes.filter((n) => n.id !== id));
      onUpdateEdges(edges.filter((ed) => ed.fromNodeId !== id && ed.toNodeId !== id));
    },
    [nodes, edges, onDeleteNode, onUpdateNodes, onUpdateEdges]
  );
  const removeEdge = useCallback(
    (id: string) => (onDeleteEdge ? onDeleteEdge(id) : onUpdateEdges(edges.filter((ed) => ed.id !== id))),
    [edges, onDeleteEdge, onUpdateEdges]
  );
  const removeSelected = useCallback(() => {
    if (selectedSet.size > 1 && onDeleteNodes) onDeleteNodes([...selectedSet]);
    else if (selectedSet.size === 1) removeNode([...selectedSet][0]);
    else if (selectedEdgeId) { removeEdge(selectedEdgeId); onSelectEdge(null); return; }
    else return;
    select([]);
  }, [selectedSet, onDeleteNodes, removeNode, selectedEdgeId, removeEdge, onSelectEdge, select]);
  const addEdge = (fromNodeId: string, toNodeId: string) => {
    if (fromNodeId === toNodeId) return;
    if (edges.some((e) => e.fromNodeId === fromNodeId && e.toNodeId === toNodeId)) return;
    const from = nodes.find((n) => n.id === fromNodeId);
    const edge: IdeaEdge = { id: `e-${Date.now()}`, fromNodeId, toNodeId, color: from?.color, style: 'solid', hasArrow: true };
    onUpdateEdges([...edges, edge]);
    onSelectEdge(edge.id);
  };

  const pickTool = (tool: CanvasToolMode) => {
    setActiveTool(tool);
    setConnectSourceNodeId(null);
  };

  const laneBottom = useMemo(() => (nodes.length ? Math.max(...nodes.map((n) => n.y)) + 400 : 900), [nodes]);

  const screenToCanvas = useCallback(
    (clientX: number, clientY: number) => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return { x: 0, y: 0 };
      return { x: (clientX - rect.left - pan.x) / zoom, y: (clientY - rect.top - pan.y) / zoom };
    },
    [pan, zoom]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement || t?.isContentEditable) return;
      if (e.code === 'Space') {
        if (!e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) {
          e.preventDefault();
          setIsSpaceHeld(true);
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        select(nodes.map((n) => n.id));
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === '1') pickTool('select');
      else if (key === '2') pickTool('hand');
      else if (key === 'c') pickTool('connect');
      else if (key === 'n') pickTool('note');
      else if (key === 'e') pickTool('eraser');
      else if (e.key === 'Delete' || e.key === 'Backspace') {
        removeSelected();
      } else if (e.key === 'Escape') {
        select([]);
        onSelectEdge(null);
        pickTool('select');
      }
    };
    const onKeyUp = (e: KeyboardEvent) => { if (e.code === 'Space') setIsSpaceHeld(false); };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [nodes, select, onSelectEdge, removeSelected]);

  // Native non-passive wheel listener so preventDefault works; ctrl/pinch or plain wheel zooms around the cursor.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.shiftKey) { setPan((p) => ({ x: p.x - e.deltaY, y: p.y })); return; }
      const rect = el.getBoundingClientRect();
      const next = clampZoom(zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1));
      const cx = e.clientX - rect.left;
      const cy = e.clientY - rect.top;
      setPan((p) => ({ x: cx - ((cx - p.x) / zoom) * next, y: cy - ((cy - p.y) / zoom) * next }));
      onZoomChange(next);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoom, onZoomChange]);

  const handOn = activeTool === 'hand' || isSpaceHeld;

  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button === 1 || handOn) {
      setIsPanning(true);
      setPanStart({ x: e.clientX - pan.x, y: e.clientY - pan.y });
      return;
    }
    if (activeTool === 'note' && onAddNode) {
      onAddNode(noteType, screenToCanvas(e.clientX, e.clientY));
      pickTool('select');
      return;
    }
    // Background drag: block-area (marquee) selection. Shift/Ctrl keeps the current selection.
    setConnectSourceNodeId(null);
    if (e.button !== 0) return;
    const additive = e.shiftKey || e.ctrlKey || e.metaKey;
    const p = screenToCanvas(e.clientX, e.clientY);
    if (!additive) { select([]); onSelectEdge(null); }
    setMarquee({ x0: p.x, y0: p.y, x1: p.x, y1: p.y, base: additive ? new Set(selectedSet) : new Set() });
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    const p = screenToCanvas(e.clientX, e.clientY);
    if (connectingFrom || connectSourceNodeId) setMousePos(p);
    if (isPanning) setPan({ x: e.clientX - panStart.x, y: e.clientY - panStart.y });
    else if (marquee) {
      const m = { ...marquee, x1: p.x, y1: p.y };
      setMarquee(m);
      const [l, r, t, b] = [Math.min(m.x0, m.x1), Math.max(m.x0, m.x1), Math.min(m.y0, m.y1), Math.max(m.y0, m.y1)];
      const hit = nodes.filter((n) => n.x < r && n.x + n.width > l && n.y < b && n.y + (heights[n.id] || 120) > t).map((n) => n.id);
      setMulti(new Set([...m.base, ...hit]));
      onSelectNode(null);
    } else if (drag) {
      const dx = Math.round(p.x - drag.start.x), dy = Math.round(p.y - drag.start.y);
      onUpdateNodes(nodes.map((n) => { const o = drag.origins.get(n.id); return o ? { ...n, x: o.x + dx, y: o.y + dy } : n; }));
    }
  };

  const handleMouseUp = () => {
    setIsPanning(false);
    setDrag(null);
    setConnectingFrom(null);
    if (marquee) {
      setMarquee(null);
      if (multi.size === 1) select(multi); // single hit → open it in the inspector
    }
  };

  const handleNodeMouseDown = (e: React.MouseEvent, node: IdeaNode) => {
    if (handOn || e.button !== 0) return; // let it bubble to pan
    e.stopPropagation();
    if (activeTool === 'eraser') return removeNode(node.id);
    if (activeTool === 'connect') {
      if (!connectSourceNodeId) {
        setConnectSourceNodeId(node.id);
        setMousePos(screenToCanvas(e.clientX, e.clientY));
      } else if (connectSourceNodeId !== node.id) {
        addEdge(connectSourceNodeId, node.id);
        pickTool('select');
      }
      return;
    }
    if (activeTool === 'note') return;
    let group: Set<string>;
    if (e.shiftKey || e.ctrlKey || e.metaKey) {
      group = new Set(selectedSet);
      if (group.has(node.id)) group.delete(node.id); else group.add(node.id);
      select(group);
      if (!group.has(node.id)) return;
    } else {
      group = selectedSet.has(node.id) ? selectedSet : new Set([node.id]);
      if (!selectedSet.has(node.id)) select(group);
    }
    const origins = new Map(nodes.filter((n) => group.has(n.id)).map((n) => [n.id, { x: n.x, y: n.y }]));
    setDrag({ start: screenToCanvas(e.clientX, e.clientY), origins });
  };

  const handleEdgeMouseDown = (e: React.MouseEvent, edge: IdeaEdge) => {
    if (handOn) return;
    e.stopPropagation();
    if (activeTool === 'eraser') return removeEdge(edge.id);
    setMulti(new Set());
    onSelectEdge(edge.id);
    onSelectNode(null);
  };

  const handlePortMouseDown = (e: React.MouseEvent, nodeId: string, side: 'left' | 'right') => {
    if (handOn) return;
    e.stopPropagation();
    setConnectingFrom({ nodeId, side });
    setMousePos(screenToCanvas(e.clientX, e.clientY));
  };
  const handlePortMouseUp = (e: React.MouseEvent, toNodeId: string) => {
    e.stopPropagation();
    if (connectingFrom) addEdge(connectingFrom.nodeId, toNodeId);
    setConnectingFrom(null);
  };
  const handleNodeMouseUp = (node: IdeaNode) => {
    // Dropping a wire anywhere on a card connects it.
    if (connectingFrom) addEdge(connectingFrom.nodeId, node.id);
  };

  const nodeById = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const port = (node: IdeaNode, side: 'left' | 'right') => ({
    x: side === 'left' ? node.x : node.x + node.width,
    y: node.y + (heights[node.id] || 120) / 2,
  });
  const curve = (a: { x: number; y: number }, aSide: 'left' | 'right', b: { x: number; y: number }, bSide: 'left' | 'right') => {
    const dx = Math.max(48, Math.abs(b.x - a.x) * 0.5);
    const c1 = aSide === 'right' ? a.x + dx : a.x - dx;
    const c2 = bSide === 'left' ? b.x - dx : b.x + dx;
    return `M ${a.x} ${a.y} C ${c1} ${a.y}, ${c2} ${b.y}, ${b.x} ${b.y}`;
  };

  // Edge routes. Each card side gets its own attachment slot per edge, ordered by where the
  // other end sits vertically, so wires fan out instead of piling onto one point and crossing.
  const routes = useMemo(() => {
    const hOf = (n: IdeaNode) => heights[n.id] || 120;
    const cy = (n: IdeaNode) => n.y + hOf(n) / 2;
    type End = { edgeId: string; end: 'a' | 'b'; other: IdeaNode };
    const slots = new Map<string, End[]>(); // key: nodeId|side
    const sides = new Map<string, { a: 'left' | 'right'; b: 'left' | 'right'; from: IdeaNode; to: IdeaNode }>();
    for (const e of edges) {
      const from = nodeById.get(e.fromNodeId), to = nodeById.get(e.toNodeId);
      if (!from || !to || from === to) continue;
      const sameLane = Math.abs(from.x - to.x) < 40;
      const forward = from.x + from.width / 2 <= to.x + to.width / 2;
      const a = sameLane ? 'right' : forward ? 'right' : 'left';
      const b = sameLane ? 'right' : forward ? 'left' : 'right';
      sides.set(e.id, { a, b, from, to });
      for (const [node, side, end, other] of [[from, a, 'a', to], [to, b, 'b', from]] as const) {
        const k = `${node.id}|${side}`;
        if (!slots.has(k)) slots.set(k, []);
        slots.get(k)!.push({ edgeId: e.id, end, other });
      }
    }
    const pos = new Map<string, number>(); // `${edgeId}|a|b` → y
    for (const [k, list] of slots) {
      const node = nodeById.get(k.split('|')[0])!;
      const h = hOf(node), pad = Math.min(24, h / 4), span = h - pad * 2;
      list.sort((p, q) => cy(p.other) - cy(q.other));
      list.forEach((s, i) => pos.set(`${s.edgeId}|${s.end}`, node.y + pad + (span * (i + 1)) / (list.length + 1)));
    }
    const out = new Map<string, { d: string }>();
    for (const [id, { a, b, from, to }] of sides) {
      const p = { x: a === 'left' ? from.x : from.x + from.width, y: pos.get(`${id}|a`)! };
      const q = { x: b === 'left' ? to.x : to.x + to.width, y: pos.get(`${id}|b`)! };
      if (a === b) {
        // Same lane: loop out to the side, bulge scales with vertical distance.
        const bulge = Math.min(140, 40 + Math.abs(q.y - p.y) * 0.25);
        const x = Math.max(p.x, q.x) + bulge;
        out.set(id, { d: `M ${p.x} ${p.y} C ${x} ${p.y}, ${x} ${q.y}, ${q.x} ${q.y}` });
      } else out.set(id, { d: curve(p, a, q, b) });
    }
    return out;
  }, [edges, nodeById, heights]);

  const fitView = () => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect || nodes.length === 0) { setPan({ x: 40, y: 24 }); onZoomChange(1); return; }
    const minX = Math.min(...nodes.map((n) => n.x));
    const maxX = Math.max(...nodes.map((n) => n.x + n.width));
    const minY = Math.min(...nodes.map((n) => n.y), 24);
    const maxY = Math.max(...nodes.map((n) => n.y + (heights[n.id] || 120)));
    const pad = 48;
    const next = clampZoom(Math.min(1, (rect.width - pad * 2) / (maxX - minX), (rect.height - pad * 2 - 64) / (maxY - minY)));
    setPan({ x: pad - minX * next, y: pad - minY * next });
    onZoomChange(next);
  };

  const wiring = connectingFrom || connectSourceNodeId;
  const boardClass = [
    'ic-board',
    handOn ? 'tool-hand' : `tool-${activeTool}`,
    isPanning ? 'panning' : '',
    wiring ? 'wiring' : '',
  ].join(' ');

  const tools: { id: CanvasToolMode; label: string; key: string; Icon: React.ElementType }[] = [
    { id: 'select', label: t.tools.select, key: '1', Icon: MousePointer2 },
    { id: 'hand', label: t.tools.hand, key: '2', Icon: Hand },
    { id: 'connect', label: t.tools.connect, key: 'C', Icon: Spline },
    { id: 'note', label: t.tools.note, key: 'N', Icon: SquarePlus },
    { id: 'eraser', label: t.tools.eraser, key: 'E', Icon: Eraser },
  ];

  return (
    <div
      ref={containerRef}
      className={boardClass}
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseUp}
      style={{ backgroundSize: `${24 * zoom}px ${24 * zoom}px`, backgroundPosition: `${pan.x}px ${pan.y}px` }}
    >
      <div className="ic-stage" style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}>
        {NODE_TYPE_ORDER.map((type) => {
          const col = CANVAS_COLUMNS[type];
          const meta = NODE_TYPES[type];
          return (
            <div key={type} className="ic-lane" style={{ left: col.x, width: col.width, '--lane': meta.color } as React.CSSProperties}>
              <div className="ic-laneHead">
                <b>{t.types[type].lane}</b>
                <em>{nodes.filter((n) => n.type === type).length}</em>
              </div>
              <div style={{ height: laneBottom, borderLeft: '1px dashed var(--border2)', marginLeft: -1 }} />
            </div>
          );
        })}

        <svg>
          <defs>
            <marker id="ic-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M 0 1 L 9 5 L 0 9 z" fill="context-stroke" />
            </marker>
          </defs>
          {edges.map((edge) => {
            const r = routes.get(edge.id);
            if (!r) return null;
            const d = r.d;
            const selected = selectedEdgeId === edge.id;
            const related = selectedSet.size ? selectedSet.has(edge.fromNodeId) || selectedSet.has(edge.toNodeId) : null;
            const color = selected || related ? 'var(--accent)' : edge.color || 'var(--text2)';
            return (
              <g key={edge.id}>
                <path className="ic-edgeHit" d={d} fill="none" stroke="transparent" strokeWidth={16} onMouseDown={(e) => handleEdgeMouseDown(e, edge)} />
                <path
                  className="ic-edge"
                  d={d}
                  fill="none"
                  stroke={color}
                  strokeOpacity={selected || related ? 1 : related === false ? 0.15 : 0.6}
                  strokeWidth={selected || related ? 2.25 : 1.5}
                  strokeDasharray={edge.style === 'dashed' ? '6 5' : undefined}
                  markerEnd={edge.hasArrow ? 'url(#ic-arrow)' : undefined}
                  onMouseDown={(e) => handleEdgeMouseDown(e, edge)}
                />
              </g>
            );
          })}
          {(() => {
            const sourceId = connectingFrom?.nodeId || connectSourceNodeId;
            const source = sourceId ? nodeById.get(sourceId) : undefined;
            if (!source) return null;
            const side = connectingFrom?.side || (mousePos.x >= source.x + source.width / 2 ? 'right' : 'left');
            return <path d={curve(port(source, side), side, mousePos, side === 'right' ? 'left' : 'right')} fill="none" stroke="var(--accent)" strokeWidth={2} strokeDasharray="6 5" />;
          })()}
        </svg>

        {nodes.map((node) => {
          const meta = NODE_TYPES[node.type];
          const Icon = meta.Icon;
          const cls = ['ic-node', selectedSet.has(node.id) ? 'selected' : '', connectSourceNodeId === node.id ? 'source' : ''].join(' ');
          const StatusIcon = node.status === 'completed' ? CheckCircle2 : node.status === 'in_progress' ? Clock : CircleDashed;
          return (
            <div
              key={node.id}
              ref={(el) => { nodeRefs.current[node.id] = el; }}
              data-node-id={node.id}
              className={cls}
              onMouseDown={(e) => handleNodeMouseDown(e, node)}
              onMouseUp={() => handleNodeMouseUp(node)}
              style={{ transform: `translate(${node.x}px, ${node.y}px)`, width: node.width, '--node': node.type === 'hero' ? meta.color : node.color || meta.color } as React.CSSProperties}
            >
              <div className="ic-nodeType">
                <Icon size={14} />
                <span>{node.categoryLabel ? node.categoryLabel.toLowerCase().replace(/^\w/, (c) => c.toUpperCase()) : t.types[node.type].label}</span>
                {node.readinessScore !== undefined && <em>{node.readinessScore}%</em>}
              </div>
              <h3>{node.title}</h3>
              {node.subtitle && <p>{node.subtitle}</p>}
              {node.type === 'gate' && node.statusLabel && (
                <span className={`ic-status ${node.status || ''}`}>
                  <StatusIcon size={12} />
                  {t.gateStatus[node.status || 'pending']}
                </span>
              )}
              <div className="ic-port left" onMouseDown={(e) => handlePortMouseDown(e, node.id, 'left')} onMouseUp={(e) => handlePortMouseUp(e, node.id)} />
              <div className="ic-port right" onMouseDown={(e) => handlePortMouseDown(e, node.id, 'right')} onMouseUp={(e) => handlePortMouseUp(e, node.id)} />
            </div>
          );
        })}

        {marquee && (
          <div
            className="ic-marquee"
            style={{
              left: Math.min(marquee.x0, marquee.x1),
              top: Math.min(marquee.y0, marquee.y1),
              width: Math.abs(marquee.x1 - marquee.x0),
              height: Math.abs(marquee.y1 - marquee.y0),
            }}
          />
        )}
      </div>

      <div className="ic-toolbar" onMouseDown={(e) => e.stopPropagation()}>
        {tools.map(({ id, label, key, Icon }) => (
          <button
            key={id}
            type="button"
            className={`ic-btn ${activeTool === id && !isSpaceHeld ? 'on' : ''} ${id === 'eraser' ? 'danger' : ''}`}
            onClick={() => pickTool(id)}
            title={`${label} (${key})`}
            aria-label={label}
            aria-pressed={activeTool === id}
          >
            <Icon size={17} />
          </button>
        ))}
        {activeTool === 'note' && (
          <select value={noteType} onChange={(e) => setNoteType(e.target.value as IdeaNodeType)} aria-label={t.blockType}>
            {NODE_TYPE_ORDER.map((nt) => <option key={nt} value={nt}>{t.types[nt].label}</option>)}
          </select>
        )}
        <button type="button" className="ic-btn" onClick={() => select(nodes.map((n) => n.id))} title={`${t.selectAll} (Ctrl+A)`} aria-label={t.selectAll}>
          <BoxSelect size={17} />
        </button>
        <div className="ic-divider" />
        <button type="button" className="ic-btn" onClick={() => onZoomChange(clampZoom(zoom / 1.2))} title={t.zoomOut} aria-label={t.zoomOut}><ZoomOut size={17} /></button>
        <button type="button" className="ic-zoom" onClick={() => onZoomChange(1)} title={t.zoomReset}>{Math.round(zoom * 100)}%</button>
        <button type="button" className="ic-btn" onClick={() => onZoomChange(clampZoom(zoom * 1.2))} title={t.zoomIn} aria-label={t.zoomIn}><ZoomIn size={17} /></button>
        <button type="button" className="ic-btn" onClick={fitView} title={t.fitView} aria-label={t.fitView}><Scan size={17} /></button>
      </div>

      {activeTool === 'connect' && (
        <div className="ic-modeHint" onMouseDown={(e) => e.stopPropagation()}>
          {connectSourceNodeId ? t.pickTarget : t.pickSource}
          <button type="button" onClick={() => pickTool('select')}>{t.done}</button>
        </div>
      )}
      {activeTool === 'note' && (
        <div className="ic-modeHint" onMouseDown={(e) => e.stopPropagation()}>
          {t.placeHint(t.types[noteType].label.toLowerCase())}
          <button type="button" onClick={() => pickTool('select')}>{t.cancel}</button>
        </div>
      )}
      {activeTool === 'select' && multi.size > 1 && !selectedNodeId && !marquee && (
        <div className="ic-modeHint" onMouseDown={(e) => e.stopPropagation()}>
          {t.multiSelected(multi.size)}
          <button type="button" onClick={removeSelected}>{t.del}</button>
          <button type="button" onClick={() => select([])}>{t.cancel}</button>
        </div>
      )}
      {activeTool === 'eraser' && (
        <div className="ic-modeHint danger" onMouseDown={(e) => e.stopPropagation()}>
          {t.eraserHint}
          <button type="button" onClick={() => pickTool('select')}>{t.done}</button>
        </div>
      )}
    </div>
  );
}
