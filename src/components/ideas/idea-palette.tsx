'use client';

import React from 'react';
import { LayoutGrid, PanelLeftClose } from 'lucide-react';
import { IdeaNodeType } from '@/lib/ideas-types';
import { NODE_TYPES, NODE_TYPE_ORDER } from './idea-canvas-board';
import { useIdeasCopy } from '@/lib/ideas-i18n';

interface IdeaPaletteProps {
  onAddNode: (type: IdeaNodeType) => void;
  nodeCounts: Record<IdeaNodeType, number>;
  onAutoLayout?: () => void;
  onClose?: () => void;
}

export function IdeaPalette({ onAddNode, nodeCounts, onAutoLayout, onClose }: IdeaPaletteProps) {
  const t = useIdeasCopy();
  return (
    <aside className="ic-rail left" aria-label={t.addBlock}>
      <div className="ic-railHead">
        <h2><span>{t.addBlock}</span></h2>
        {onClose && (
          <button type="button" className="ic-btn" onClick={onClose} title={t.hidePanel} aria-label={t.hidePanel}>
            <PanelLeftClose size={16} />
          </button>
        )}
      </div>

      <div className="ic-railBody">
        <div className="ic-section">
          {NODE_TYPE_ORDER.map((type) => {
            const { color, Icon } = NODE_TYPES[type];
            const { label, hint } = t.types[type];
            return (
              <button key={type} type="button" className="ic-row" onClick={() => onAddNode(type)} title={t.addType(label.toLowerCase())}>
                <Icon size={16} style={{ color }} />
                <span>
                  <span className="ic-rowLabel">{label}</span>
                  <small>{hint}</small>
                </span>
                <span className="ic-count">{nodeCounts[type] || ''}</span>
              </button>
            );
          })}
        </div>

        {onAutoLayout && (
          <div className="ic-section">
            <button type="button" className="ic-row" onClick={onAutoLayout}>
              <LayoutGrid size={16} style={{ color: 'var(--text2)' }} />
              <span>
                <span className="ic-rowLabel">{t.tidy}</span>
                <small>{t.tidyHint}</small>
              </span>
              <span />
            </button>
          </div>
        )}

        <p className="ic-hint">
          {t.paletteHint}
        </p>
      </div>
    </aside>
  );
}
