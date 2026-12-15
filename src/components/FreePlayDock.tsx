/**
 * Collapsible Free Play 2.0 transit & sandbox control dock.
 * Rendered strictly during Free Play (never in Story Mode or Practice Stretch).
 * Uses solid/translucent transit enamel surfaces (zero backdrop-filter over WebGL)
 * and respects mobile safe-area insets and >=36px touch targets.
 */
import React, { useState } from 'react';
import { GameEngine } from '../game/gameState';
import { routeManager } from '../game/routeManager';
import {
  CloudRain,
  Eye,
  EyeOff,
  MapPin,
  Pause,
  Play,
  Route,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type {
  FreePlayAudioMix,
  FreePlayCrowd,
  FreePlayLighting,
  FreePlayPhotoGuide,
  FreePlayWeather,
} from '../game/freePlayController';
import { ObservationDeck } from './ObservationDeck';
import { EAS_VARIANTS, EAS_VARIANT_IDS } from '../game/easManager';

interface FreePlayDockProps {
  engine: GameEngine;
  onOpenRouteSelector: () => void;
  onUpdate: () => void;
}

const LIGHTING_OPTS: Array<{ id: FreePlayLighting; label: string }> = [
  { id: 'midnight', label: 'Midnight' },
  { id: 'dusk', label: 'Dusk' },
  { id: 'dawn', label: 'Dawn' },
  { id: 'emergency', label: 'Emergency' },
];

const WEATHER_OPTS: Array<{ id: FreePlayWeather; label: string }> = [
  { id: 'clear', label: 'Clear' },
  { id: 'rain', label: 'Rain' },
  { id: 'fog', label: 'Fog' },
];

const CROWD_OPTS: Array<{ id: FreePlayCrowd; label: string }> = [
  { id: 'empty', label: 'Empty' },
  { id: 'normal', label: 'Normal' },
  { id: 'busy', label: 'Busy' },
];

const AUDIO_OPTS: Array<{ id: FreePlayAudioMix; label: string }> = [
  { id: 'balanced', label: 'Balanced' },
  { id: 'quiet', label: 'Quiet' },
  { id: 'rail_heavy', label: 'Rail Heavy' },
];

const GUIDE_OPTS: Array<{ id: FreePlayPhotoGuide; label: string }> = [
  { id: 'none', label: 'Off' },
  { id: 'thirds', label: 'Thirds' },
  { id: 'center', label: 'Center' },
];

export const FreePlayDock: React.FC<FreePlayDockProps> = ({
  engine,
  onOpenRouteSelector,
  onUpdate,
}) => {
  const [sandboxOpen, setSandboxOpen] = useState(false);
  const route = routeManager.activeRoute;
  const stops = route.stops.slice(2); // Stops 2..N (valid destination stretches)
  const currentStop = engine.seg?.stop ?? 2;
  const ctrl = engine.freePlayCtrl;

  if (engine.freePlayHudHidden) {
    return (
      <div className="fixed z-20 right-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] pr-[env(safe-area-inset-right)] pointer-events-auto">
        <button
          type="button"
          onClick={() => {
            engine.toggleFreePlayHud();
            onUpdate();
          }}
          aria-label="Show Free Play HUD"
          aria-keyshortcuts="H"
          className="h-9 px-3 rounded-lg bg-[#0d100e]/92 border border-white/20 text-cream text-xs font-mono font-semibold flex items-center gap-1.5 hover:border-white/40 transition-colors"
        >
          <Eye className="w-3.5 h-3.5 text-g-line" />
          <span>HUD</span>
          <kbd className="hidden sm:inline text-3xs bg-white/10 px-1 py-0.5 rounded">H</kbd>
        </button>
      </div>
    );
  }

  return (
    <div className="fixed z-20 left-1/2 -translate-x-1/2 bottom-[max(0.75rem,env(safe-area-inset-bottom))] max-w-[calc(100vw-1.5rem)] flex flex-col items-center gap-2 pointer-events-none">
      {/* Collapsible Free Play 2.0 Sandbox Drawer (zero backdrop-filter over WebGL) */}
      {sandboxOpen && (
        <section
          aria-label="Free Play sandbox settings"
          data-testid="free-play-sandbox"
          className="w-[min(92vw,30rem)] max-h-[calc(100dvh-6.5rem)] overflow-y-auto overscroll-contain p-3 rounded-xl bg-[#0c0f0d]/95 border border-white/15 shadow-[0_12px_32px_rgba(0,0,0,0.72)] pointer-events-auto text-xs text-cream space-y-2.5"
        >
          <div className="flex items-center justify-between border-b border-white/10 pb-1.5">
            <span className="font-mono text-3xs font-bold uppercase tracking-[0.14em] text-dim">
              Free Play Sandbox
            </span>
            <button
              type="button"
              onClick={() => setSandboxOpen(false)}
              aria-label="Close sandbox panel"
              className="w-7 h-7 flex items-center justify-center rounded hover:bg-white/10 text-dim hover:text-cream transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Lighting */}
          <div className="grid grid-cols-[5.5rem_1fr] items-center gap-2">
            <span className="font-mono text-3xs uppercase tracking-wider text-dim">Lighting</span>
            <div className="grid grid-cols-4 gap-1" role="group" aria-label="Lighting preset">
              {LIGHTING_OPTS.map((o) => (
                <button
                  key={o.id}
                  type="button"
                  aria-pressed={ctrl.lighting === o.id}
                  onClick={() => {
                    engine.setFreePlayLighting(o.id);
                    onUpdate();
                  }}
                  className={`h-8 rounded border text-3xs font-semibold transition-colors cursor-pointer ${
                    ctrl.lighting === o.id
                      ? 'bg-g-line/20 border-g-line text-g-line font-bold'
                      : 'bg-white/5 border-white/10 text-cream/85 hover:border-white/30'
                  }`}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>

          {/* Weather */}
          <div className="grid grid-cols-[5.5rem_1fr] items-center gap-2">
            <span className="font-mono text-3xs uppercase tracking-wider text-dim">Weather</span>
            <div className="grid grid-cols-3 gap-1" role="group" aria-label="Weather preset">
              {WEATHER_OPTS.map((o) => (
                <button
                  key={o.id}
                  type="button"
                  aria-pressed={ctrl.weather === o.id}
                  onClick={() => {
                    engine.setFreePlayWeather(o.id);
                    onUpdate();
                  }}
                  className={`h-8 rounded border text-3xs font-semibold transition-colors cursor-pointer ${
                    ctrl.weather === o.id
                      ? 'bg-g-line/20 border-g-line text-g-line font-bold'
                      : 'bg-white/5 border-white/10 text-cream/85 hover:border-white/30'
                  }`}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>

          {/* Crowd Density */}
          <div className="grid grid-cols-[5.5rem_1fr] items-center gap-2">
            <span className="font-mono text-3xs uppercase tracking-wider text-dim">Crowd</span>
            <div className="grid grid-cols-3 gap-1" role="group" aria-label="Crowd density">
              {CROWD_OPTS.map((o) => (
                <button
                  key={o.id}
                  type="button"
                  aria-pressed={ctrl.crowd === o.id}
                  onClick={() => {
                    engine.setFreePlayCrowd(o.id);
                    onUpdate();
                  }}
                  className={`h-8 rounded border text-3xs font-semibold transition-colors cursor-pointer ${
                    ctrl.crowd === o.id
                      ? 'bg-g-line/20 border-g-line text-g-line font-bold'
                      : 'bg-white/5 border-white/10 text-cream/85 hover:border-white/30'
                  }`}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>

          {/* Ambient Audio Mix */}
          <div className="grid grid-cols-[5.5rem_1fr] items-center gap-2">
            <span className="font-mono text-3xs uppercase tracking-wider text-dim">Rail Audio</span>
            <div className="grid grid-cols-3 gap-1" role="group" aria-label="Ambient audio mix">
              {AUDIO_OPTS.map((o) => (
                <button
                  key={o.id}
                  type="button"
                  aria-pressed={ctrl.audioMix === o.id}
                  onClick={() => {
                    engine.setFreePlayAudioMix(o.id);
                    onUpdate();
                  }}
                  className={`h-8 rounded border text-3xs font-semibold transition-colors cursor-pointer ${
                    ctrl.audioMix === o.id
                      ? 'bg-g-line/20 border-g-line text-g-line font-bold'
                      : 'bg-white/5 border-white/10 text-cream/85 hover:border-white/30'
                  }`}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>

          {/* Photo Composition Guides */}
          <div className="grid grid-cols-[5.5rem_1fr] items-center gap-2">
            <span className="font-mono text-3xs uppercase tracking-wider text-dim">Photo Grid</span>
            <div className="grid grid-cols-3 gap-1" role="group" aria-label="Photo composition guides">
              {GUIDE_OPTS.map((o) => (
                <button
                  key={o.id}
                  type="button"
                  aria-pressed={ctrl.photoGuide === o.id}
                  onClick={() => {
                    engine.setFreePlayPhotoGuide(o.id);
                    onUpdate();
                  }}
                  className={`h-8 rounded border text-3xs font-semibold transition-colors cursor-pointer ${
                    ctrl.photoGuide === o.id
                      ? 'bg-g-line/20 border-g-line text-g-line font-bold'
                      : 'bg-white/5 border-white/10 text-cream/85 hover:border-white/30'
                  }`}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>

          {/* Optional Ambient Horror Toggle */}
          <div className="flex items-center justify-between pt-1 border-t border-white/10">
            <div>
              <span className="font-semibold text-cream">Ambient Encounters</span>
              <span className="block text-3xs text-dim">Observational Cars A/C cues · no scoring</span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={ctrl.ambientHorrorEnabled}
              onClick={() => {
                engine.toggleFreePlayAmbientHorror();
                onUpdate();
              }}
              className={`h-8 px-3 rounded border font-mono text-3xs font-bold uppercase tracking-wider transition-colors cursor-pointer ${
                ctrl.ambientHorrorEnabled
                  ? 'bg-warn/20 border-warn text-warn'
                  : 'bg-white/5 border-white/15 text-dim hover:text-cream'
              }`}
            >
              {ctrl.ambientHorrorEnabled ? 'On' : 'Off'}
            </button>
          </div>

          {/* Emergency Alert System (EAS) Sandbox Trigger */}
          <div className="pt-2 border-t border-white/10 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <span className="font-mono text-3xs font-bold uppercase tracking-[0.12em] text-bad-pale">
                  Emergency Alert (EAS)
                </span>
                <span className="block text-3xs text-dim">
                  Trigger Civil Emergency or any regional broadcast variant
                </span>
              </div>
              {engine.easDirector.isActive() && (
                <button
                  type="button"
                  onClick={() => {
                    engine.triggerFreePlayEas(null);
                    onUpdate();
                  }}
                  className="h-7 px-2.5 rounded border border-bad-hi/60 bg-bad/20 text-bad-pale font-mono text-3xs font-bold uppercase tracking-wider hover:bg-bad/30 transition-colors cursor-pointer"
                >
                  Clear Alert
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 gap-1" role="group" aria-label="Emergency Alert variants">
              {EAS_VARIANT_IDS.map((id) => {
                const v = EAS_VARIANTS[id];
                const active = engine.easDirector.isActive() && engine.easDirector.variantId === id;
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      engine.triggerFreePlayEas(active ? null : id);
                      onUpdate();
                    }}
                    className={`h-8 px-2 rounded border text-left text-3xs font-semibold truncate transition-colors cursor-pointer ${
                      active
                        ? 'bg-bad/30 border-bad-hi text-white font-bold'
                        : 'bg-white/5 border-white/10 text-cream/85 hover:border-white/30'
                    }`}
                    title={`${v.title} — ${v.concept}`}
                  >
                    {v.title}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Observation Deck: atmospheric presets, complete scene pin/recall & controls reference */}
          <ObservationDeck engine={engine} onUpdate={onUpdate} />
        </section>
      )}

      {/* Primary Free Play Dock Strip */}
      <aside
        aria-label="Free Play controls"
        data-testid="free-play-dock"
        className="px-2.5 py-1.5 rounded-xl bg-[#0c0f0d]/92 border border-white/15 shadow-[0_8px_24px_rgba(0,0,0,0.6)] pointer-events-auto flex flex-wrap items-center justify-center gap-1.5 text-xs text-cream"
      >
        {/* Station Jump selector derived dynamically from routeManager.activeRoute.stops */}
        <label className="flex items-center gap-1.5 pl-1.5 pr-1 h-9 rounded-lg bg-white/5 border border-white/12">
          <MapPin className="w-3.5 h-3.5 text-g-line shrink-0" aria-hidden="true" />
          <span className="sr-only">Jump to station</span>
          <select
            aria-label="Jump to station"
            value={currentStop}
            onChange={(e) => {
              engine.freePlayJumpToStop(Number(e.target.value));
              onUpdate();
            }}
            className="bg-transparent text-cream text-xs font-semibold pr-1 max-w-[9.5rem] sm:max-w-[12.5rem] truncate focus:outline-none cursor-pointer"
          >
            {stops.map((name, idx) => {
              const stopNum = idx + 2;
              return (
                <option key={stopNum} value={stopNum} className="bg-[#121614] text-cream">
                  {stopNum}. {name}
                </option>
              );
            })}
          </select>
        </label>

        {/* Hold / Resume Cruise toggle */}
        <button
          type="button"
          onClick={() => {
            engine.toggleFreePlayCruiseHold();
            onUpdate();
          }}
          aria-pressed={engine.freePlayCruiseHold}
          title={engine.freePlayCruiseHold ? 'Resume station stops' : 'Hold endless cruise'}
          className={`h-9 px-2.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
            engine.freePlayCruiseHold
              ? 'bg-g-line/20 border-g-line text-g-line'
              : 'bg-white/5 border-white/12 text-cream hover:border-white/30'
          }`}
        >
          {engine.freePlayCruiseHold ? (
            <Play className="w-3.5 h-3.5" aria-hidden="true" />
          ) : (
            <Pause className="w-3.5 h-3.5" aria-hidden="true" />
          )}
          <span>{engine.freePlayCruiseHold ? 'Cruising' : 'Hold Cruise'}</span>
        </button>

        {/* Scenic Trestle Vista toggle */}
        <button
          type="button"
          onClick={() => {
            engine.toggleFreePlayTrestle();
            onUpdate();
          }}
          aria-pressed={engine.freePlayTrestleOverride}
          title="Toggle elevated Newtown Creek trestle vista"
          className={`h-9 px-2.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
            engine.freePlayTrestleOverride
              ? 'bg-warn/20 border-warn text-warn'
              : 'bg-white/5 border-white/12 text-cream hover:border-white/30'
          }`}
        >
          <CloudRain className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Trestle</span>
        </button>

        {/* Sandbox drawer toggle */}
        <button
          type="button"
          onClick={() => setSandboxOpen((v) => !v)}
          aria-expanded={sandboxOpen}
          title="Lighting, weather, crowd, audio & photo guides"
          className={`h-9 px-2.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
            sandboxOpen
              ? 'bg-g-line/20 border-g-line text-g-line'
              : 'bg-white/5 border-white/12 text-cream hover:border-white/30'
          }`}
        >
          <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Sandbox</span>
        </button>

        {/* Route Line switcher shortcut */}
        <button
          type="button"
          onClick={onOpenRouteSelector}
          title="Switch transit line (L)"
          className="h-9 px-2.5 rounded-lg bg-white/5 border border-white/12 hover:border-white/30 text-cream text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
        >
          <Route className="w-3.5 h-3.5 text-dim" aria-hidden="true" />
          <span
            className="w-4 h-4 rounded-full font-extrabold text-[10px] flex items-center justify-center"
            style={{ backgroundColor: route.bulletColor, color: route.bulletTextColor }}
          >
            {route.id}
          </span>
        </button>

        {/* Hide HUD shortcut */}
        <button
          type="button"
          onClick={() => {
            engine.toggleFreePlayHud();
            onUpdate();
          }}
          aria-label="Hide Free Play HUD"
          aria-keyshortcuts="H"
          title="Hide HUD for clean view (H)"
          className="h-9 px-2.5 rounded-lg bg-white/5 border border-white/12 hover:border-white/30 text-dim hover:text-cream text-xs font-mono flex items-center gap-1 transition-colors cursor-pointer"
        >
          <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">H</span>
        </button>
      </aside>
    </div>
  );
};
