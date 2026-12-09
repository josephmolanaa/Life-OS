'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Download, Upload, PanelLeft, PanelRight, Undo2, Redo2 } from 'lucide-react';
import { IdeaCanvas } from '@/lib/ideas-types';
import { ChromeControls } from '@/components/finance/chrome-controls';
import { useIdeasCopy } from '@/lib/ideas-i18n';

interface IdeaTopbarProps {
  canvas: IdeaCanvas;
  onUpdateCanvas: (updates: Partial<IdeaCanvas>) => void;
  onExport: () => void;
  onImport: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onUndo?: () => void;
  onRedo?: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
  isSaved?: boolean;
  showPalette?: boolean;
  onTogglePalette?: () => void;
  showInspector?: boolean;
  onToggleInspector?: () => void;
}

export function IdeaTopbar({
  canvas,
  onUpdateCanvas,
  onExport,
  onImport,
  onUndo,
  onRedo,
  canUndo = false,
  canRedo = false,
  isSaved = true,
  showPalette = true,
  onTogglePalette,
  showInspector = true,
  onToggleInspector,
}: IdeaTopbarProps) {
  const t = useIdeasCopy();
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(canvas.title);

  const gates = canvas.nodes.filter((n) => n.type === 'gate');
  const passed = gates.filter((n) => n.status === 'completed').length;
  const readiness = gates.length ? Math.round((passed / gates.length) * 100) : 0;

  const commit = () => {
    setEditing(false);
    if (title.trim()) onUpdateCanvas({ title: title.trim() });
    else setTitle(canvas.title);
  };

  return (
    <header className="ic-topbar">
      <Link href="/ideas" className="ic-btn" title={t.backToList} aria-label={t.backToList}>
        <ArrowLeft size={17} />
      </Link>
      {onTogglePalette && (
        <button type="button" className={`ic-btn ${showPalette ? 'on' : ''}`} onClick={onTogglePalette} title={t.addPanel} aria-label={t.addPanel} aria-pressed={showPalette}>
          <PanelLeft size={17} />
        </button>
      )}

      <div className="ic-title">
        {editing ? (
          <input
            value={title}
            autoFocus
            onChange={(e) => setTitle(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commit();
              if (e.key === 'Escape') { setTitle(canvas.title); setEditing(false); }
            }}
            aria-label={t.ideaTitle}
          />
        ) : (
          <h1 onClick={() => setEditing(true)} title={t.renameHint}>{canvas.title}</h1>
        )}
      </div>

      <div className="ic-spacer" />

      <div className="ic-meta">
        <span className="ic-optional">{t.readiness} <b>{readiness}%</b></span>
        <span className={isSaved ? 'ic-saved' : ''}>{isSaved ? t.saved : t.saving}</span>
      </div>

      {onUndo && (
        <button type="button" className="ic-btn" onClick={onUndo} disabled={!canUndo} style={{ opacity: canUndo ? 1 : 0.4 }} title="Undo (Ctrl+Z)" aria-label="Undo">
          <Undo2 size={17} />
        </button>
      )}
      {onRedo && (
        <button type="button" className="ic-btn" onClick={onRedo} disabled={!canRedo} style={{ opacity: canRedo ? 1 : 0.4 }} title="Redo (Ctrl+Y)" aria-label="Redo">
          <Redo2 size={17} />
        </button>
      )}
      <div className="ic-divider" />
      <label className="ic-btn" title={t.importFile} aria-label={t.importFile}>
        <Upload size={17} />
        <input type="file" accept=".json,application/json" onChange={onImport} />
      </label>
      <button type="button" className="ic-btn" onClick={onExport} title={t.exportFile} aria-label={t.exportFile}>
        <Download size={17} />
      </button>
      {onToggleInspector && (
        <button type="button" className={`ic-btn ${showInspector ? 'on' : ''}`} onClick={onToggleInspector} title={t.detailPanel} aria-label={t.detailPanel} aria-pressed={showInspector}>
          <PanelRight size={17} />
        </button>
      )}
      <div className="ic-divider" />
      <ChromeControls />
    </header>
  );
}
