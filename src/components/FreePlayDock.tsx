/**
 * Collapsible Free Play transit control dock.
 * Rendered strictly during Free Play (never in Story Mode or Practice Stretch).
 * Uses solid/translucent transit enamel surfaces (zero backdrop-filter over WebGL)
 * and respects mobile safe-area insets and >=36px touch targets.
 */
import React from 'react';
import { GameEngine } from '../game/gameState';
import { routeManager } from '../game/routeManager';
import { CloudRain, Eye, EyeOff, MapPin, Pause, Play, Route } from 'lucide-react';

interface FreePlayDockProps {
  engine: GameEngine;
  onOpenRouteSelector: () => void;
  onUpdate: () => void;
}

export const FreePlayDock: React.FC<FreePlayDockProps> = ({
  engine,
  onOpenRouteSelector,
  onUpdate,
}) => {
  const route = routeManager.activeRoute;
  const stops = route.stops.slice(2); // Stops 2..N (valid destination stretches)
  const currentStop = engine.seg?.stop ?? 2;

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
          className="h-9 px-3 rounded-lg bg-[#0d100e]/90 border border-white/20 text-cream text-xs font-mono font-semibold flex items-center gap-1.5 hover:border-white/40 transition-colors"
        >
          <Eye className="w-3.5 h-3.5 text-g-line" />
          <span>HUD</span>
          <kbd className="hidden sm:inline text-3xs bg-white/10 px-1 py-0.5 rounded">H</kbd>
        </button>
      </div>
    );
  }

  return (
    <aside
      aria-label="Free Play controls"
      data-testid="free-play-dock"
      className="fixed z-20 left-1/2 -translate-x-1/2 bottom-[max(0.75rem,env(safe-area-inset-bottom))] max-w-[calc(100vw-1.5rem)] px-2.5 py-1.5 rounded-xl bg-[#0c0f0d]/92 border border-white/15 shadow-[0_8px_24px_rgba(0,0,0,0.6)] pointer-events-auto flex flex-wrap items-center justify-center gap-1.5 text-xs text-cream"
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
  );
};
