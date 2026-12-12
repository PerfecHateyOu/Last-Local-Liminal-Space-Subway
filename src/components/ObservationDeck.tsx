/**
 * Observation Deck section inside Free Play Sandbox for LAST LOCAL.
 *
 * Maps three atmospheric presets onto existing Free Play controls (zero duplicate
 * atmosphere systems) and supports complete scene bookmarking/recall including
 * validated player position, seated state, car index, camera angles, cross-route
 * recall, and Free Play station/transit scene timing (phase, segment progress, doors).
 * Strictly off-record (never writes to Story archives or ride reports).
 */
import React from 'react';
import { Bookmark, ChevronDown, RotateCcw } from 'lucide-react';
import type { GameEngine } from '../game/gameState';
import { routeManager } from '../game/routeManager';
import {
  OBSERVATION_PRESETS,
  matchObservationPreset,
  type ObservationPreset,
} from '../game/observationDeck';
import { how } from '../ui/controls';

interface ObservationDeckProps {
  engine: GameEngine;
  onUpdate: () => void;
}

const CAR_LETTERS = ['A', 'B', 'C'] as const;

export const ObservationDeck: React.FC<ObservationDeckProps> = ({ engine, onUpdate }) => {
  const route = routeManager.activeRoute;
  const currentStop = engine.seg?.stop ?? 2;
  const ctrl = engine.freePlayCtrl;
  const pin = ctrl.observationPin;
  const activePreset = matchObservationPreset(ctrl.lighting, ctrl.weather, ctrl.crowd);
  const inputKind = engine.isTouch ? 'touch' : 'keyboard';
  const currentCar = CAR_LETTERS[engine.currentCarIndex] ?? 'B';

  const applyPreset = (preset: ObservationPreset) => {
    engine.setFreePlayLighting(preset.lighting);
    engine.setFreePlayWeather(preset.weather);
    engine.setFreePlayCrowd(preset.crowd);
    onUpdate();
  };

  return (
    <details
      data-testid="observation-deck"
      className="group border-t border-white/15 pt-1 text-xs text-cream"
    >
      <summary className="list-none [&::-webkit-details-marker]:hidden min-h-[44px] min-w-[44px] flex items-center justify-between gap-2 cursor-pointer py-2 font-mono text-2xs font-bold uppercase tracking-[0.12em] text-cream hover:text-g-line select-none">
        <span>Observation Deck</span>
        <ChevronDown className="w-4 h-4 text-dim transition-transform group-open:rotate-180 shrink-0" aria-hidden="true" />
      </summary>

      <div className="space-y-2.5 pt-1 pb-0.5">
        <p className="text-3xs font-mono text-dim">
          {route.id} Line · {engine.phase === 'stop' ? 'at' : 'toward'} {routeManager.getStopName(currentStop)} · Car {currentCar} · Off record
        </p>

        {/* Atmospheric Presets mapped onto existing Free Play controls */}
        <div>
          <span className="block font-mono text-3xs uppercase tracking-wider text-dim mb-1">
            Scene Presets
          </span>
          <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Observation scene presets">
            {OBSERVATION_PRESETS.map((preset) => {
              const pressed = activePreset === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  aria-pressed={pressed}
                  onClick={() => applyPreset(preset)}
                  className={`tap min-h-[44px] min-w-[44px] px-2 py-1.5 rounded border text-3xs font-semibold transition-colors cursor-pointer ${
                    pressed
                      ? 'bg-g-line/20 border-g-line text-g-line font-bold'
                      : 'bg-white/5 border-white/15 text-cream hover:border-white/35'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Complete Scene Pin & Recall (route, stop, timing/doors, validated position, seated state, angles, sandbox state) */}
        <div className="space-y-1.5">
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => {
                engine.pinObservationScene();
                onUpdate();
              }}
              className="tap min-h-[44px] min-w-[44px] px-2.5 py-1.5 rounded border border-white/20 bg-white/5 hover:border-g-line text-cream font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <Bookmark className="w-3.5 h-3.5 text-g-line shrink-0" aria-hidden="true" />
              <span>Pin Scene</span>
            </button>
            <button
              type="button"
              disabled={!pin}
              onClick={() => {
                engine.recallObservationScene();
                onUpdate();
              }}
              className="tap min-h-[44px] min-w-[44px] px-2.5 py-1.5 rounded border border-white/20 bg-white/5 hover:border-g-line disabled:opacity-45 disabled:hover:border-white/20 text-cream font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5 text-g-line shrink-0" aria-hidden="true" />
              <span>Recall Scene</span>
            </button>
          </div>
          <div
            role="status"
            aria-live="polite"
            data-testid="observation-deck-status"
            className="p-2 rounded bg-white/5 border border-white/10 font-mono text-3xs text-cream/90 leading-snug space-y-1"
          >
            <div>
              {pin ? (
                <>
                  Pinned: <strong>{pin.route} Line</strong> · {pin.name}
                  {pin.timing ? (pin.timing.phase === 'stop' ? ' (at station)' : ' (in transit)') : ''} · Car{' '}
                  {CAR_LETTERS[pin.carIndex] ?? 'B'} ({pin.seated ? 'seated' : 'standing'})
                </>
              ) : (
                'No scene pinned.'
              )}
            </div>
            {ctrl.lastRecallNotice && (
              <div data-testid="observation-recall-notice" className="text-warn-hi">
                {ctrl.lastRecallNotice}
              </div>
            )}
          </div>
        </div>

        {/* Input-aware Controls Reference */}
        <dl className="grid grid-cols-[auto_1fr] gap-x-2.5 gap-y-1 pt-1 border-t border-white/10 text-3xs text-dim">
          <dt className="font-mono font-bold text-cream/90">Look</dt>
          <dd>{how('look', inputKind)}</dd>
          <dt className="font-mono font-bold text-cream/90">Walk</dt>
          <dd>{how('walk', inputKind)}</dd>
          <dt className="font-mono font-bold text-cream/90">Seat</dt>
          <dd>{how('seat', inputKind)}</dd>
          <dt className="font-mono font-bold text-cream/90">Photo</dt>
          <dd>{how('camera', inputKind)} — Free Play prints stay off record.</dd>
        </dl>
      </div>
    </details>
  );
};
