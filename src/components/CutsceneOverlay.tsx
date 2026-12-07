/**
 * Cutscene Overlay for LAST LOCAL
 * Displays scene title, beat dots, progress bar, and a Skip button (44px touch target).
 * Timed subtitles and PA banners reuse HUD.tsx. The family conversation owns its input controls.
 */
import React, { useLayoutEffect, useRef } from 'react';
import { FastForward } from 'lucide-react';
import { CutscenePlayer } from '../game/cutscenes';
import { useFocusTrap } from '../ui/focus';
import { useSettings } from '../settings';

interface CutsceneOverlayProps {
  cutscene: CutscenePlayer;
  isTouch: boolean;
  onSkip: () => void;
  onAdvance: () => void;
  onChoose: (index: number) => void;
}

function DialoguePanel({ cutscene, isTouch, onSkip, onAdvance, onChoose }: CutsceneOverlayProps) {
  const panelRef = useRef<HTMLElement>(null);
  const lineRef = useRef<HTMLDivElement>(null);
  const continueRef = useRef<HTMLButtonElement>(null);
  const { subtitleSize } = useSettings();
  useFocusTrap(panelRef);
  const dialogue = cutscene.dialogue;
  useLayoutEffect(() => {
    // When a prompt opens, read it before choosing. Enter and Space can advance on the reply.
    (continueRef.current ?? lineRef.current)?.focus();
  }, [dialogue]);
  if (!dialogue) return null;

  return (
    <div className="absolute inset-0 flex items-end justify-center safe-pad">
      <section
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label="Family conversation"
        data-testid="cutscene-dialogue"
        className="pointer-events-auto w-full max-w-xl max-h-full overflow-y-auto overscroll-contain rounded-xl border border-white/20 bg-panel text-cream shadow-2xl"
      >
        <div
          ref={lineRef}
          tabIndex={0}
          className="px-4 pt-4 pb-3 focus-visible:-outline-offset-2 sm:px-5"
          aria-live="polite"
          aria-atomic="true"
        >
          <p data-testid="cutscene-speaker" className="text-sm font-bold text-g-line">
            {dialogue.speaker}
          </p>
          <p
            data-testid="cutscene-line"
            className={`mt-1 leading-relaxed ${
              subtitleSize === 'xlarge'
                ? 'text-xl sm:text-2xl'
                : subtitleSize === 'large'
                ? 'text-lg sm:text-xl'
                : 'text-base sm:text-lg'
            }`}
          >
            {dialogue.line}
          </p>
        </div>

        {dialogue.choices && (
          <div className="grid gap-2 px-4 pb-3 sm:px-5" role="group" aria-label="Choose your reply">
            {dialogue.choices.map((choice, index) => (
              <button
                key={choice.line}
                type="button"
                data-cutscene-control
                aria-keyshortcuts={String(index + 1)}
                onClick={() => onChoose(index)}
                className="flex min-h-12 items-center gap-3 rounded-lg border border-white/20 bg-white/5 px-3 py-2 text-left text-base leading-snug hover:border-g-line hover:bg-white/10"
              >
                {!isTouch && (
                  <kbd aria-hidden="true" className="shrink-0 rounded border border-white/25 px-1.5 font-mono text-sm text-cream/80">
                    {index + 1}
                  </kbd>
                )}
                {choice.line}
              </button>
            ))}
          </div>
        )}

        <div className="flex items-center justify-between gap-2 border-t border-white/15 px-4 py-2 sm:px-5">
          <button
            type="button"
            data-cutscene-control
            data-testid="cutscene-skip"
            aria-label="Skip cutscene"
            aria-keyshortcuts="Escape"
            onClick={onSkip}
            className="flex min-h-11 min-w-11 items-center gap-2 rounded-lg px-2 text-sm font-semibold text-cream/80 hover:text-cream"
          >
            <FastForward aria-hidden="true" className="size-4" />
            Skip
            {!isTouch && <kbd aria-hidden="true" className="text-xs">Esc</kbd>}
          </button>
          {!dialogue.choices && (
            <button
              type="button"
              ref={continueRef}
              data-cutscene-control
              aria-keyshortcuts="Enter Space"
              onClick={onAdvance}
              className="min-h-11 rounded-lg bg-g-line px-4 text-sm font-bold text-g-line-ink hover:bg-g-line-hi"
            >
              Continue
            </button>
          )}
        </div>
      </section>
    </div>
  );
}

export const CutsceneOverlay: React.FC<CutsceneOverlayProps> = (props) => {
  const { cutscene, isTouch, onSkip } = props;
  if (cutscene.dialogue) {
    return (
      <div data-testid="cutscene-overlay" className="fixed inset-0 z-20 pointer-events-none select-none">
        <DialoguePanel {...props} />
      </div>
    );
  }

  const pct = Math.round(cutscene.progress * 100);

  return (
    <div
      data-testid="cutscene-overlay"
      className="fixed inset-0 pointer-events-none select-none z-20"
      style={{
        paddingBottom: 'env(safe-area-inset-bottom, 0px)',
        paddingLeft: 'env(safe-area-inset-left, 0px)',
        paddingRight: 'env(safe-area-inset-right, 0px)',
      }}
    >
      {/* Title, beat dots, and progress bar */}
      <div className="absolute left-4 bottom-[max(1.25rem,env(safe-area-inset-bottom))] max-w-[calc(100vw-8.5rem)] sm:max-w-xs px-3.5 py-2 rounded-xl bg-black/70 border border-white/15 shadow-lg">
        <div className="flex items-center justify-between gap-3 mb-1.5">
          <span className="font-mono text-2xs font-bold uppercase tracking-[0.16em] text-cream/90 truncate">
            {cutscene.title}
          </span>
          <div className="flex items-center gap-1 shrink-0" aria-label={`Beat ${cutscene.index + 1} of ${cutscene.beats.length}`}>
            {cutscene.beats.map((_, i) => (
              <span
                key={i}
                className={`rounded-full transition-colors calm:transition-none ${
                  i === cutscene.index
                    ? 'w-2 h-2 bg-g-line'
                    : i < cutscene.index
                    ? 'w-1.5 h-1.5 bg-cream/60'
                    : 'w-1.5 h-1.5 bg-white/20'
                }`}
              />
            ))}
          </div>
        </div>
        <div className="w-full h-1 rounded-full bg-white/15 overflow-hidden">
          <div
            data-testid="cutscene-progress"
            className="h-full bg-g-line transition-[width] duration-75 ease-linear calm:transition-none"
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>

      {/* Skip button (44px+ touch target, bottom-right) */}
      <button
        type="button"
        data-cutscene-control
        data-testid="cutscene-skip"
        onClick={onSkip}
        aria-label="Skip cutscene"
        aria-keyshortcuts={cutscene.interactive ? 'Escape' : 'Space Enter'}
        className="pointer-events-auto absolute right-4 bottom-[max(1.25rem,env(safe-area-inset-bottom))] min-h-11 min-w-11 px-4 rounded-full bg-black/75 hover:bg-black/90 border border-white/25 hover:border-g-line text-cream text-xs sm:text-sm font-bold tracking-wide flex items-center justify-center gap-2 shadow-xl transition-colors active:translate-y-px focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cream"
      >
        <span>Skip</span>
        {!isTouch && (
          <kbd className="hidden sm:inline text-3xs font-mono text-cream/75 bg-white/10 px-1.5 py-0.5 rounded">
            {cutscene.interactive ? 'Esc' : 'Space'}
          </kbd>
        )}
        <FastForward className="w-3.5 h-3.5 text-g-line" />
      </button>
    </div>
  );
};
