import { IdeaCanvas, IdeaNode, IdeaEdge, IdeaNodeType } from './ideas-types';
import { ideasCopy, ideasLang, STARTER_EN } from './ideas-i18n';

const STORAGE_KEY = 'lifeos_ideas_canvases';

// Column X coordinates for the 5-stage Charlie Munger Inversion Matrix
export const CANVAS_COLUMNS = {
  hero: { x: 80, width: 300, label: '1. IDE UTAMA', sub: 'Konsep & Masalah Inti' },
  failure: { x: 500, width: 290, label: '2. KILL FACTORS', sub: 'Inversi: Titik Kegagalan Fatal' },
  mitigation: { x: 920, width: 290, label: '3. MITIGASI RISIKO', sub: 'Pencegah & Kontrol Risiko' },
  pillar: { x: 1340, width: 290, label: '4. PILAR FONDASI', sub: 'Asumsi Kunci & Kapabilitas' },
  gate: { x: 1760, width: 290, label: '5. GATE VALIDASI', sub: 'Milestone Bukti Bertahap' },
} as const;

export function createBlankCanvas(title = ideasCopy[ideasLang()].untitledIdea, subtitle = ideasCopy[ideasLang()].storageBlankSubtitle): IdeaCanvas {
  const now = new Date().toISOString();
  const heroNode: IdeaNode = {
    id: 'node-hero',
    type: 'hero',
    title,
    subtitle,
    readinessScore: 20,
    x: CANVAS_COLUMNS.hero.x,
    y: 300,
    width: CANVAS_COLUMNS.hero.width,
    color: '#1E293B',
    categoryLabel: ideasCopy[ideasLang()].heroCategory,
  };

  return {
    id: 'idea-' + Date.now(),
    title,
    subtitle,
    step: 1,
    nodes: [heroNode],
    edges: [],
    createdAt: now,
    updatedAt: now,
  };
}

export function createStarterCanvas(title = 'Midnight Diner Tycoon', subtitle = ideasCopy[ideasLang()].storageStarterSubtitle): IdeaCanvas {
  const idNodes: IdeaNode[] = [
    // Column 1: Ide Utama (Hero)
    {
      id: 'node-hero',
      type: 'hero',
      title,
      subtitle,
      readinessScore: 85,
      x: CANVAS_COLUMNS.hero.x,
      y: 360,
      width: CANVAS_COLUMNS.hero.width,
      color: '#1E293B',
      categoryLabel: 'IDE UTAMA',
    },

    // Column 2: Kill Factors (Inversi) - Gap 120px from Col 1, 240px vertical pitch
    {
      id: 'node-fail-main',
      type: 'failure',
      title: 'Total Churn dalam 14 Hari',
      subtitle: 'Rating drop < 3.5 di app store karena pemain merasa bosan cepat.',
      categoryLabel: 'SKENARIO GAGAL UTAMA',
      x: CANVAS_COLUMNS.failure.x,
      y: 140,
      width: CANVAS_COLUMNS.failure.width,
      color: '#EF4444',
    },
    {
      id: 'node-kill-01',
      type: 'failure',
      title: 'Core loop repetitif',
      subtitle: 'Pemain merasa sudah melihat seluruh variasi permainan setelah 10 menit.',
      statusLabel: 'Kill factor 01',
      categoryLabel: 'KILL FACTOR 01',
      x: CANVAS_COLUMNS.failure.x,
      y: 380,
      width: CANVAS_COLUMNS.failure.width,
      color: '#EF4444',
    },
    {
      id: 'node-kill-02',
      type: 'failure',
      title: 'Mobile terasa sulit',
      subtitle: 'Kontrol dan UI tidak nyaman digunakan di layar berukuran kecil.',
      statusLabel: 'Kill factor 02',
      categoryLabel: 'KILL FACTOR 02',
      x: CANVAS_COLUMNS.failure.x,
      y: 620,
      width: CANVAS_COLUMNS.failure.width,
      color: '#EF4444',
    },

    // Column 3: Mitigasi Risiko - Gap 130px from Col 2, aligning with failures
    {
      id: 'node-mit-01',
      type: 'mitigation',
      title: 'Variasikan sesi pertama',
      subtitle: 'Uji 3 variasi order & random event. Target completion rate > 60%.',
      statusLabel: 'Mitigasi Terencana',
      categoryLabel: 'MITIGASI 01',
      x: CANVAS_COLUMNS.mitigation.x,
      y: 380,
      width: CANVAS_COLUMNS.mitigation.width,
      color: '#10B981',
    },
    {
      id: 'node-mit-02',
      type: 'mitigation',
      title: 'Prototype satu jempol',
      subtitle: 'Tes ergonomi kontrol pada 3 ukuran layar sebelum produksi massal.',
      statusLabel: 'Mitigasi Terencana',
      categoryLabel: 'MITIGASI 02',
      x: CANVAS_COLUMNS.mitigation.x,
      y: 620,
      width: CANVAS_COLUMNS.mitigation.width,
      color: '#10B981',
    },

    // Column 4: Pilar Fondasi - Gap 130px from Col 3, 220px vertical pitch
    {
      id: 'node-pil-01',
      type: 'pillar',
      title: 'Core 30s Loop',
      subtitle: 'Siklus masak & saji cepat tanpa jeda mikir berat bagi pemain.',
      categoryLabel: 'PILAR FONDASI',
      x: CANVAS_COLUMNS.pillar.x,
      y: 120,
      width: CANVAS_COLUMNS.pillar.width,
      color: '#8B5CF6',
    },
    {
      id: 'node-pil-02',
      type: 'pillar',
      title: 'Atmospheric Lo-Fi',
      subtitle: 'Palet visual hangat + ambient sound hujan malam yang menenangkan.',
      categoryLabel: 'PILAR FONDASI',
      x: CANVAS_COLUMNS.pillar.x,
      y: 340,
      width: CANVAS_COLUMNS.pillar.width,
      color: '#8B5CF6',
    },
    {
      id: 'node-pil-03',
      type: 'pillar',
      title: 'Customer Retention',
      subtitle: 'Sistem relasi pelanggan & unlock buku resep rahasia bertahap.',
      categoryLabel: 'PILAR FONDASI',
      x: CANVAS_COLUMNS.pillar.x,
      y: 560,
      width: CANVAS_COLUMNS.pillar.width,
      color: '#8B5CF6',
    },
    {
      id: 'node-pil-04',
      type: 'pillar',
      title: 'Single Thumb Ergonomics',
      subtitle: 'Seluruh interaksi tombol dapat dijangkau satu tangan di mobile.',
      categoryLabel: 'PILAR FONDASI',
      x: CANVAS_COLUMNS.pillar.x,
      y: 780,
      width: CANVAS_COLUMNS.pillar.width,
      color: '#8B5CF6',
    },

    // Column 5: Gate Validasi - Gap 130px from Col 4, 220px vertical pitch
    {
      id: 'node-gate-01',
      type: 'gate',
      title: 'Paper / Greybox Loop',
      subtitle: 'Uji gameplay 10 menit dengan tester internal tanpa aset jadi.',
      categoryLabel: 'GATE 01',
      status: 'completed',
      statusLabel: 'SELESAI (Validasi 10 menit)',
      x: CANVAS_COLUMNS.gate.x,
      y: 120,
      width: CANVAS_COLUMNS.gate.width,
      color: '#10B981',
    },
    {
      id: 'node-gate-02',
      type: 'gate',
      title: 'Mobile Usability Test',
      subtitle: 'Uji kenyamanan navigasi satu tangan pada 5 tester eksternal.',
      categoryLabel: 'GATE 02',
      status: 'in_progress',
      statusLabel: 'SEDANG BERJALAN (5 Tester)',
      x: CANVAS_COLUMNS.gate.x,
      y: 340,
      width: CANVAS_COLUMNS.gate.width,
      color: '#F59E0B',
    },
    {
      id: 'node-gate-03',
      type: 'gate',
      title: 'Vertical Slice (3 Malam)',
      subtitle: 'Kunci kualitas art, audio, dan narasi untuk 3 level pertama.',
      categoryLabel: 'GATE 03',
      status: 'pending',
      statusLabel: 'PENDING (Art & Audio lock)',
      x: CANVAS_COLUMNS.gate.x,
      y: 560,
      width: CANVAS_COLUMNS.gate.width,
      color: '#94A3B8',
    },
    {
      id: 'node-gate-04',
      type: 'gate',
      title: 'Soft Launch Gate',
      subtitle: 'Buka uji coba publik terbatas dengan target retention D1 > 40%.',
      categoryLabel: 'GATE 04',
      status: 'pending',
      statusLabel: 'PENDING (Retention D1 > 40%)',
      x: CANVAS_COLUMNS.gate.x,
      y: 780,
      width: CANVAS_COLUMNS.gate.width,
      color: '#94A3B8',
    },
  ];
  // Template text is Indonesian inline; English overrides come from STARTER_EN.
  const nodes = ideasLang() === 'en' ? idNodes.map((n) => ({ ...n, ...STARTER_EN[n.id] })) : idNodes;

  const edges: IdeaEdge[] = [
    { id: 'e1', fromNodeId: 'node-hero', toNodeId: 'node-fail-main', style: 'dashed', color: '#94A3B8' },
    { id: 'e2', fromNodeId: 'node-hero', toNodeId: 'node-kill-01', style: 'solid', color: '#F87171' },
    { id: 'e3', fromNodeId: 'node-hero', toNodeId: 'node-kill-02', style: 'solid', color: '#F87171' },
    { id: 'e4', fromNodeId: 'node-kill-01', toNodeId: 'node-mit-01', style: 'solid', color: '#10B981', hasArrow: true },
    { id: 'e5', fromNodeId: 'node-kill-02', toNodeId: 'node-mit-02', style: 'solid', color: '#10B981', hasArrow: true },
    { id: 'e6', fromNodeId: 'node-mit-01', toNodeId: 'node-pil-01', style: 'solid', color: '#A78BFA' },
    { id: 'e7', fromNodeId: 'node-mit-01', toNodeId: 'node-pil-02', style: 'solid', color: '#A78BFA' },
    { id: 'e8', fromNodeId: 'node-mit-02', toNodeId: 'node-pil-04', style: 'solid', color: '#A78BFA' },
    { id: 'e9', fromNodeId: 'node-pil-01', toNodeId: 'node-gate-01', style: 'solid', color: '#10B981' },
    { id: 'e10', fromNodeId: 'node-pil-02', toNodeId: 'node-gate-02', style: 'solid', color: '#F59E0B' },
    { id: 'e11', fromNodeId: 'node-pil-03', toNodeId: 'node-gate-03', style: 'dashed', color: '#CBD5E1' },
    { id: 'e12', fromNodeId: 'node-pil-04', toNodeId: 'node-gate-04', style: 'dashed', color: '#CBD5E1' },
  ];

  const now = new Date().toISOString();
  return {
    id: 'idea-' + Date.now(),
    title,
    subtitle,
    step: 1,
    nodes,
    edges,
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Auto-layout: nodes stay in their type lane; order inside each lane minimizes edge
 * crossings (barycenter sweeps), and each card is pulled level with the cards it connects to.
 * `heights` = measured card heights (falls back to an estimate).
 */
export function autoLayoutNodes(nodes: IdeaNode[], edges: IdeaEdge[] = [], heights: Record<string, number> = {}): IdeaNode[] {
  const GAP = 40, TOP = 110;
  const types = Object.keys(CANVAS_COLUMNS) as IdeaNodeType[];
  const h = (n: IdeaNode) => heights[n.id] || 150;
  const laneOf = (n: IdeaNode) => (types.includes(n.type) ? n.type : 'hero');
  const cols = types.map((t) => nodes.filter((n) => laneOf(n) === t).sort((a, b) => a.y - b.y));

  const nbrs = new Map<string, string[]>(nodes.map((n) => [n.id, []]));
  for (const e of edges) {
    if (!nbrs.has(e.fromNodeId) || !nbrs.has(e.toNodeId) || e.fromNodeId === e.toNodeId) continue;
    nbrs.get(e.fromNodeId)!.push(e.toNodeId);
    nbrs.get(e.toNodeId)!.push(e.fromNodeId);
  }

  // 1. Ordering: alternate left→right / right→left sweeps, sorting each lane by neighbors' mean rank.
  const rank = new Map<string, number>();
  const setRank = (c: IdeaNode[]) => c.forEach((n, i) => rank.set(n.id, c.length > 1 ? i / (c.length - 1) : 0.5));
  cols.forEach(setRank);
  for (let sweep = 0; sweep < 8; sweep++) {
    const order = sweep % 2 ? [...cols.keys()].reverse() : [...cols.keys()];
    for (const ci of order) {
      const key = (n: IdeaNode) => {
        const r = nbrs.get(n.id)!.map((id) => rank.get(id)!);
        return r.length ? r.reduce((a, b) => a + b, 0) / r.length : rank.get(n.id)!;
      };
      const keyed = cols[ci].map((n) => ({ n, k: key(n) }));
      cols[ci] = keyed.sort((a, b) => a.k - b.k).map((x) => x.n);
      setRank(cols[ci]);
    }
  }

  // 2. Placement: each card aims for the mean center of already-placed neighbors, then overlaps are resolved.
  const center = new Map<string, number>();
  const place = (col: IdeaNode[]) => {
    const want = col.map((n) => {
      const c = nbrs.get(n.id)!.filter((id) => center.has(id)).map((id) => center.get(id)!);
      return c.length ? c.reduce((a, b) => a + b, 0) / c.length : undefined;
    });
    const tops: number[] = [];
    let bottom = -Infinity;
    col.forEach((n, i) => {
      const ideal = want[i] !== undefined ? want[i]! - h(n) / 2 : bottom === -Infinity ? TOP : bottom + GAP;
      tops[i] = Math.max(ideal, bottom + GAP);
      bottom = tops[i] + h(n);
    });
    // Pushing down only drifts the lane; shift it back up by the average overshoot.
    const over = col.map((n, i) => (want[i] !== undefined ? tops[i] - (want[i]! - h(n) / 2) : 0)).filter((d) => d > 0);
    const shift = over.length ? over.reduce((a, b) => a + b, 0) / col.length : 0;
    col.forEach((n, i) => center.set(n.id, tops[i] - shift + h(n) / 2));
  };
  cols.forEach(place);
  // Re-center the first lane (idea) on its children now that they exist.
  for (const n of cols[0]) center.delete(n.id);
  place(cols[0]);

  const minTop = Math.min(...nodes.map((n) => (center.get(n.id) ?? 0) - h(n) / 2));
  return cols.flatMap((col, ci) =>
    col.map((n) => {
      const lane = CANVAS_COLUMNS[types[ci]];
      return { ...n, x: lane.x, width: lane.width, y: Math.round(center.get(n.id)! - h(n) / 2 - minTop + TOP) };
    })
  );
}

const NODE_COLORS: Record<IdeaNodeType, string> = { hero: '#1E293B', failure: '#EF4444', mitigation: '#10B981', pillar: '#8B5CF6', gate: '#94A3B8' };
const str = (v: unknown) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : undefined);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

/** Normalize external/exported JSON into a valid IdeaCanvas. Throws with a readable message. */
export function normalizeImportedCanvas(raw: unknown): IdeaCanvas {
  let src = raw as Record<string, unknown> | unknown[] | null;
  if (Array.isArray(src)) src = src[0] as Record<string, unknown>; // array of canvases → first
  if (src && typeof src === 'object' && !Array.isArray(src) && src.canvas && typeof src.canvas === 'object') src = src.canvas as Record<string, unknown>;
  if (!src || typeof src !== 'object' || Array.isArray(src) || !Array.isArray(src.nodes)) throw new Error(ideasCopy[ideasLang()].nodesRequired);

  const now = new Date().toISOString();
  let needsLayout = false;
  const nodes: IdeaNode[] = (src.nodes as Record<string, unknown>[]).filter((n) => n && typeof n === 'object').map((n, i) => {
    const type = (str(n.type) && str(n.type)! in CANVAS_COLUMNS ? n.type : 'hero') as IdeaNodeType;
    const col = CANVAS_COLUMNS[type];
    const x = num(n.x), y = num(n.y);
    if (x === undefined || y === undefined) needsLayout = true;
    const status = n.status === 'completed' || n.status === 'in_progress' || n.status === 'pending' ? n.status : undefined;
    return {
      ...(n as object),
      id: str(n.id) || `node-import-${i}`,
      type,
      title: str(n.title) || str(n.name) || str(n.label) || ideasCopy[ideasLang()].untitledNode,
      subtitle: str(n.subtitle) ?? str(n.description),
      status,
      x: x ?? col.x,
      y: y ?? 120 + i * 220,
      width: Math.max(num(n.width) ?? col.width, 290), // <290 triggers the legacy "cramped" migration in loadAllCanvases
      color: str(n.color) || NODE_COLORS[type],
    } as IdeaNode;
  });
  if (!nodes.length) throw new Error(ideasCopy[ideasLang()].nodesEmpty);

  const ids = new Set(nodes.map((n) => n.id));
  const edges: IdeaEdge[] = (Array.isArray(src.edges) ? (src.edges as Record<string, unknown>[]) : [])
    .filter((e) => e && typeof e === 'object')
    .map((e, i) => ({
      ...(e as object),
      id: str(e.id) || `edge-import-${i}`,
      fromNodeId: str(e.fromNodeId) || str(e.from) || str(e.source) || '',
      toNodeId: str(e.toNodeId) || str(e.to) || str(e.target) || '',
    }) as IdeaEdge)
    .filter((e) => ids.has(e.fromNodeId) && ids.has(e.toNodeId));

  const hero = nodes.find((n) => n.type === 'hero');
  return {
    id: str(src.id) || 'idea-' + Date.now(),
    title: str(src.title) || hero?.title || ideasCopy[ideasLang()].importedIdea,
    subtitle: str(src.subtitle) || hero?.subtitle || '',
    step: src.step === 2 || src.step === 3 ? src.step : 1,
    nodes: needsLayout ? autoLayoutNodes(nodes, edges) : nodes,
    edges,
    createdAt: str(src.createdAt) || now,
    updatedAt: now,
  };
}

export function readCanvasFile(file: File): Promise<IdeaCanvas> {
  return file.text().then((text) => normalizeImportedCanvas(JSON.parse(text.replace(/^﻿/, ''))));
}

export function loadAllCanvases(): IdeaCanvas[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const initial = [createStarterCanvas()];
      localStorage.setItem(STORAGE_KEY, JSON.stringify(initial));
      return initial;
    }
    const stored: unknown = JSON.parse(raw);
    let modified = false;
    // Repair canvases saved by the old raw importer (missing title/nodes/coords crashed the pages).
    const parsed: IdeaCanvas[] = (Array.isArray(stored) ? stored : []).flatMap((c) => {
      try {
        const fixed = normalizeImportedCanvas(c);
        if (JSON.stringify(fixed.nodes) !== JSON.stringify(c.nodes) || fixed.title !== c.title) modified = true;
        return [{ ...fixed, updatedAt: typeof c?.updatedAt === 'string' ? c.updatedAt : fixed.updatedAt }];
      } catch {
        modified = true;
        return [];
      }
    });
    if (!Array.isArray(stored)) modified = true;
    const upgraded = parsed.map((c) => {
      // Auto-migrate legacy cramped canvases where x coordinates are too close
      // (e.g. node-kill-01 x <= 440 or x === 310 or width <= 280)
      const isCramped = c.nodes && c.nodes.some(
        (n) => (n.id === 'node-kill-01' && n.x <= 450) || (n.id === 'node-mit-01' && n.x <= 800) || (n.width && n.width < 290)
      );

      if (isCramped) {
        // Upgrade starter canvas coordinates while preserving custom titles
        const fresh = createStarterCanvas(c.title, c.subtitle);
        fresh.id = c.id;
        fresh.createdAt = c.createdAt;
        modified = true;
        return fresh;
      }
      return c;
    });
    if (modified) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(upgraded));
    }
    return upgraded;
  } catch (err) {
    console.error('Failed to load canvases:', err);
    return [];
  }
}

export function loadCanvasById(id: string): IdeaCanvas | null {
  const all = loadAllCanvases();
  return all.find(c => c.id === id) || null;
}

export function saveCanvas(canvas: IdeaCanvas): void {
  if (typeof window === 'undefined') return;
  try {
    const all = loadAllCanvases();
    const index = all.findIndex(c => c.id === canvas.id);
    if (index >= 0) {
      all[index] = { ...canvas, updatedAt: new Date().toISOString() };
    } else {
      all.unshift({ ...canvas, updatedAt: new Date().toISOString() });
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
  } catch (err) {
    console.error('Failed to save canvas:', err);
  }
}

export function deleteCanvas(id: string): void {
  if (typeof window === 'undefined') return;
  try {
    const all = loadAllCanvases().filter(c => c.id !== id);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
  } catch (err) {
    console.error('Failed to delete canvas:', err);
  }
}
