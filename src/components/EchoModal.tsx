/**
 * Echo Inspection Modal for LAST LOCAL.
 * Displays an optional environmental discovery in the grounded dossier paper palette,
 * with accessible keyboard focus trapping and clear off-record vs archived status.
 */
import React from 'react';
import { X, BookmarkCheck, Sparkles } from 'lucide-react';
import { Overlay } from '../ui/Overlay';
import { ECHO_CATEGORY_LABELS, type EchoDef } from '../game/echoes';

export interface ActiveEchoView {
  echo: EchoDef;
  isNew: boolean;
  saved: boolean;
  offRecord?: boolean;
  discoveredCount: number;
  totalCount: number;
}

interface EchoModalProps {
  active: ActiveEchoView;
  onClose: () => void;
}

export const EchoModal: React.FC<EchoModalProps> = ({ active, onClose }) => {
  const { echo, isNew, saved, discoveredCount, totalCount } = active;
  const closeRef = React.useRef<HTMLButtonElement>(null);

  return (
    <Overlay
      onClose={onClose}
      labelledBy="echo-modal-title"
      width="md"
      layer={50}
      initialFocus={() => closeRef.current}
      backdropClassName="bg-black/75"
      panelClassName="bg-paper text-paper-ink rounded-sm border border-paper-faint shadow-2xl"
      bodyClassName="p-5 sm:p-6"
      bodyTabIndex={0}
      bodyAriaLabel={`${echo.title} details`}
      testId="echo-modal"
      header={
        <div className="flex items-start justify-between gap-3 border-b-2 border-paper-ink px-5 pt-4 pb-3 bg-paper">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 mb-1">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-paper-ink text-cream text-3xs font-mono font-bold tracking-wider uppercase">
                ECHO // {echo.carLabel}
              </span>
              <span className="px-2 py-0.5 rounded bg-paper-2 border border-paper-line text-paper-dim text-3xs font-mono font-bold uppercase tracking-wider">
                {ECHO_CATEGORY_LABELS[echo.category]}
              </span>
              {isNew && saved && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-g-deep text-paper text-3xs font-mono font-black uppercase tracking-wider">
                  <Sparkles className="w-3 h-3" aria-hidden="true" />
                  NEW
                </span>
              )}
            </div>
            <h2 id="echo-modal-title" className="text-fluid-xl font-black tracking-tight text-paper-ink leading-tight">
              {echo.title}
            </h2>
            <p className="text-xs font-mono text-paper-dim mt-0.5">{echo.where}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Put it back"
            className="tap shrink-0 -mr-1 inline-flex items-center justify-center rounded hover:bg-black/10 text-paper-ink transition-colors"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>
      }
      footer={
        <div className="px-5 py-3 border-t border-paper-line bg-paper-2 flex items-center justify-between gap-3">
          <span className="inline-flex items-center gap-1.5 font-mono text-2xs text-paper-dim">
            <BookmarkCheck className="w-3.5 h-3.5 text-g-deep shrink-0" aria-hidden="true" />
            {saved
              ? `Filed in Case Files (${discoveredCount}/${totalCount})`
              : active.offRecord === false
              ? 'Could not save to Case Files'
              : 'Off-record ride (not filed in Case Files)'}
          </span>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            className="tap px-4 py-2 rounded bg-paper-ink hover:bg-[#2e312b] text-cream text-xs font-extrabold uppercase tracking-wider transition-colors"
          >
            Put it back
          </button>
        </div>
      }
    >
      <p className="text-sm sm:text-base leading-relaxed text-paper-ink font-medium">{echo.body}</p>
      <p className="mt-4 pt-3 border-t border-paper-line text-2xs font-mono text-paper-dim">
        Optional transit discovery — does not affect sanity, suspicion, anomaly score, or endings.
      </p>
    </Overlay>
  );
};
