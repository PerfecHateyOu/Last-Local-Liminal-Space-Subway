/**
 * Settings, in five groups: Controls · Audio · Accessibility · Display · Data.
 * Opens over the start screen or the pause menu. Every change applies at once and is saved
 * on this device.
 */
import { fullscreenSupported } from '../ui/fullscreen';
import React from 'react';
import { X, Check as CheckIcon } from 'lucide-react';
import {
  settings,
  useSettings,
  savedProgress,
  SENSITIVITY_RANGE,
  UI_TEXT_SCALE_RANGE,
  type ScreenEffects,
  type GraphicsQuality,
  type SubtitleSize,
  type ColorVisionMode,
  type HoldInteractionMode,
} from '../settings';
import {
  REBINDABLE_ACTIONS,
  formatKeyCode,
  type ActionId,
} from '../input/keyBindings';
import { haptics } from '../game/haptics';
import { exportSaveBundle, importSaveBundle, isSaveReadOnly } from '../game/saveManager';
import { useEscape } from '../ui/escape';
import { Overlay } from '../ui/Overlay';

interface SettingsPanelProps {
  onClose: () => void;
  isTouch: boolean;
}

const EFFECTS: Array<{ value: ScreenEffects; label: string }> = [
  { value: 'system', label: 'Match device' },
  { value: 'full', label: 'Full' },
  { value: 'reduced', label: 'Reduced' },
];

const QUALITY_OPTIONS: Array<{ value: GraphicsQuality; label: string }> = [
  { value: 'auto', label: 'Auto' },
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
];

const SUBTITLE_SIZES: Array<{ value: SubtitleSize; label: string }> = [
  { value: 'normal', label: 'Normal' },
  { value: 'large', label: 'Large' },
  { value: 'xlarge', label: 'Extra Large' },
];

const COLOR_VISION_OPTIONS: Array<{ value: ColorVisionMode; label: string }> = [
  { value: 'none', label: 'Default' },
  { value: 'protanopia', label: 'Protanopia' },
  { value: 'deuteranopia', label: 'Deuteranopia' },
  { value: 'tritanopia', label: 'Tritanopia' },
];

const HOLD_MODES: Array<{ value: HoldInteractionMode; label: string }> = [
  { value: 'hold', label: 'Hold' },
  { value: 'toggle', label: 'Toggle' },
];

/** Keyboard Left/Right/Up/Down navigation for ARIA radiogroups. */
function handleRadioGroupKeyDown<T extends string>(
  e: React.KeyboardEvent,
  options: ReadonlyArray<{ value: T }>,
  currentIdx: number,
  onSelect: (v: T) => void
) {
  let nextIdx: number | null = null;
  if (e.key === 'ArrowRight' || e.key === 'ArrowDown') nextIdx = (currentIdx + 1) % options.length;
  else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') nextIdx = (currentIdx - 1 + options.length) % options.length;
  else if (e.key === 'Home') nextIdx = 0;
  else if (e.key === 'End') nextIdx = options.length - 1;
  if (nextIdx !== null) {
    e.preventDefault();
    onSelect(options[nextIdx].value);
    const parent = (e.currentTarget as HTMLElement).parentElement;
    const radios = parent?.querySelectorAll<HTMLElement>('[role="radio"]');
    radios?.[nextIdx]?.focus();
  }
}

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section className="py-3.5 border-t border-white/10 first:border-t-0 first:pt-0">
    <h3 className="text-2xs font-extrabold uppercase tracking-[0.12em] text-dim mb-2.5">{title}</h3>
    <div className="space-y-3">{children}</div>
  </section>
);

const Slider: React.FC<{
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  display: string;
  onChange: (v: number) => void;
}> = ({ id, label, value, min, max, step, display, onChange }) => (
  <div>
    <div className="flex items-baseline justify-between gap-3 text-sm">
      <label htmlFor={id} className="text-cream font-semibold">
        {label}
      </label>
      <output htmlFor={id} className="w-[5ch] text-right font-mono text-xs text-cream/80 tabular-nums">
        {display}
      </output>
    </div>
    <input
      id={id}
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(parseFloat(e.target.value))}
      className="mt-1.5 w-full h-6 accent-g-line cursor-pointer rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cream"
    />
  </div>
);

const Check: React.FC<{ label: string; checked: boolean; onChange: (v: boolean) => void; hint?: string }> = ({
  label,
  checked,
  onChange,
  hint,
}) => (
  <label className="flex items-start gap-2.5 cursor-pointer text-sm text-cream font-semibold">
    <input
      type="checkbox"
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
      className="mt-0.5 w-4 h-4 rounded accent-g-line shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cream"
    />
    <span>
      {label}
      {hint && <span className="block text-xs font-normal text-dim mt-0.5">{hint}</span>}
    </span>
  </label>
);

export const SettingsPanel: React.FC<SettingsPanelProps> = ({ onClose, isTouch }) => {
  const s = useSettings();
  const [vibrate, setVibrate] = React.useState(haptics.enabled);
  const [confirmErase, setConfirmErase] = React.useState(false);
  const [erased, setErased] = React.useState(false);
  const [backupNote, setBackupNote] = React.useState<{ ok: boolean; text: string } | null>(null);
  const [dataTick, setDataTick] = React.useState(0);
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const [showKeybinds, setShowKeybinds] = React.useState(false);
  const [rebinding, setRebinding] = React.useState<ActionId | null>(null);
  const [rebindNote, setRebindNote] = React.useState<string | null>(null);
  const [a11yNote, setA11yNote] = React.useState<string | null>(null);
  // Counted when the confirmation opens, so it names exactly what will go.
  const saved = React.useMemo(() => savedProgress(), [confirmErase, erased, dataTick]);
  const saveReadOnly = isSaveReadOnly();
  const canVibrate = isTouch && haptics.supported;
  // Esc closes the panel (Overlay), or first cancels rebinding or the erase confirmation.
  useEscape(() => setRebinding(null), rebinding !== null);
  useEscape(() => setConfirmErase(false), confirmErase && rebinding === null);
  const pct = (v: number) => `${Math.round(v * 100)}%`;

  React.useEffect(() => {
    if (!rebinding) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.code === 'Escape') {
        setRebinding(null);
        setRebindNote('Cancelled.');
        return;
      }
      const res = settings.rebindKey(rebinding, e.code);
      if (res.rejected) {
        setRebindNote(res.rejected);
        return;
      }
      if (res.swappedWith) {
        const swappedLabel = REBINDABLE_ACTIONS.find((a) => a.id === res.swappedWith)?.label ?? res.swappedWith;
        setRebindNote(`Bound to ${formatKeyCode(e.code)} (swapped with ${swappedLabel}).`);
      } else {
        setRebindNote(`Bound to ${formatKeyCode(e.code)}.`);
      }
      setRebinding(null);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [rebinding]);

  // One line: what these are, then what they're doing right now.
  const effectsOn = !settings.effectsReduced();
  const effectsNote =
    s.screenEffects === 'system'
      ? `Following your device: ${effectsOn ? 'On' : 'Off'}.`
      : s.screenEffects === 'reduced'
      ? 'Off.'
      : 'Always on.';

  return (
    <Overlay
      onClose={onClose}
      labelledBy="settings-title"
      width="md"
      layer={40}
      backdropClassName="bg-black/85"
      testId="settings-panel"
      header={
        <div className="flex items-center justify-between px-5 pt-4 pb-3 border-b border-white/10">
          <h2 id="settings-title" className="text-fluid-xl font-black text-cream uppercase tracking-wide">
            Settings
          </h2>
          <button
            onClick={onClose}
            aria-label="Close settings"
            className="w-9 h-9 -mr-1.5 flex items-center justify-center rounded-full text-dim hover:text-cream hover:bg-white/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      }
      footer={
        <div className="px-5 pt-3 pb-4 border-t border-white/10">
          <button
            autoFocus
            onClick={onClose}
            className="w-full py-3 px-6 rounded bg-g-line hover:bg-g-line-hi text-g-line-ink font-extrabold text-base tracking-wide transition-all active:scale-[0.98]"
          >
            Done
          </button>
        </div>
      }
    >
      <div data-testid="settings-body">
          <Section title="Controls">
            <Slider
              id="set-sens"
              label="Look speed"
              value={s.lookSensitivity}
              min={SENSITIVITY_RANGE[0]}
              max={SENSITIVITY_RANGE[1]}
              step={0.05}
              display={`${s.lookSensitivity.toFixed(2)}×`}
              onChange={(v) => settings.set({ lookSensitivity: v })}
            />
            <Check label="Invert vertical look" checked={s.invertY} onChange={(v) => settings.set({ invertY: v })} />
            {!isTouch && (
              <Check
                label="Raw mouse input"
                hint="Uses your mouse's movement without the system's pointer acceleration, where the browser supports it. Applies the next time the mouse is captured."
                checked={s.rawMouse}
                onChange={(v) => settings.set({ rawMouse: v })}
              />
            )}
            <Check
              label="Smooth walking"
              hint="Walking speeds up and slows down gradually instead of starting and stopping at once. Same top speed."
              checked={s.smoothWalking}
              onChange={(v) => settings.set({ smoothWalking: v })}
            />
            {!isTouch && (
              <Check
                label="Show control hints"
                hint="The key strip along the bottom: all through your first ride, then for the first minute of each ride after."
                checked={s.showHints}
                onChange={(v) => settings.set({ showHints: v })}
              />
            )}
            {!isTouch && (
              <div className="pt-1">
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setShowKeybinds((v) => !v);
                      setRebinding(null);
                    }}
                    aria-expanded={showKeybinds}
                    className="text-xs font-bold uppercase tracking-[0.1em] text-g-line hover:text-g-line-hi transition-colors"
                  >
                    {showKeybinds ? 'Hide keyboard bindings' : 'Remap keyboard controls'}
                  </button>
                  {showKeybinds && (
                    <button
                      type="button"
                      onClick={() => {
                        settings.resetKeyBindings();
                        setRebinding(null);
                        setRebindNote('Restored default keys.');
                      }}
                      className="text-xs font-semibold text-dim hover:text-cream transition-colors"
                    >
                      Reset defaults
                    </button>
                  )}
                </div>
                {showKeybinds && (
                  <div
                    data-testid="keybindings-editor"
                    data-rebinding={rebinding ? 'true' : undefined}
                    className="mt-2 space-y-1.5 rounded bg-black/40 border border-white/10 p-2.5"
                  >
                    {rebindNote && (
                      <p role="status" className="text-xs text-warn-hi pb-1">
                        {rebindNote}
                      </p>
                    )}
                    {REBINDABLE_ACTIONS.map((act) => {
                      const listening = rebinding === act.id;
                      return (
                        <div key={act.id} className="flex items-center justify-between gap-2 text-xs">
                          <span className="text-cream/90">{act.label}</span>
                          <button
                            type="button"
                            onClick={() => {
                              setRebinding(listening ? null : act.id);
                              setRebindNote(listening ? null : `Press any key for "${act.label}" (Esc cancels).`);
                            }}
                            className={`min-w-[5.25rem] px-2.5 py-1 rounded font-mono text-xs font-bold border transition-colors ${
                              listening
                                ? 'bg-warn text-[#141007] border-warn-hi'
                                : 'bg-white/5 text-cream border-white/20 hover:border-g-line'
                            }`}
                          >
                            {listening ? 'Press key…' : formatKeyCode(s.keyBindings[act.id])}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </Section>

          <Section title="Audio">
            <Slider
              id="set-game-vol"
              label="Game sounds"
              value={s.gameVolume}
              min={0}
              max={1}
              step={0.05}
              display={pct(s.gameVolume)}
              onChange={(v) => settings.set({ gameVolume: v })}
            />
            <Slider
              id="set-music-vol"
              label="Music"
              value={s.musicVolume}
              min={0}
              max={1}
              step={0.05}
              display={pct(s.musicVolume)}
              onChange={(v) => settings.set({ musicVolume: v })}
            />
            <Slider
              id="set-eas-vol"
              label="Emergency warning tone"
              value={s.easWarningVolume}
              min={0}
              max={1}
              step={0.05}
              display={pct(s.easWarningVolume)}
              onChange={(v) => settings.set({ easWarningVolume: v })}
            />
            <Check
              label="Start rides muted"
              hint={isTouch ? 'Tap the sound button to turn it on.' : 'M turns sound on and off at any time.'}
              checked={s.startMuted}
              onChange={(v) => settings.set({ startMuted: v })}
            />
          </Section>

          <Section title="Accessibility">
            <div>
              <div id="set-colormode-label" className="text-sm text-cream font-semibold mb-1.5">
                Color vision support
              </div>
              <div
                role="radiogroup"
                aria-labelledby="set-colormode-label"
                aria-describedby="set-colormode-note"
                className="grid grid-cols-2 gap-1 p-1 rounded bg-black/40 border border-white/10"
              >
                {COLOR_VISION_OPTIONS.map((o, idx) => {
                  const on = s.colorVisionMode === o.value;
                  return (
                    <button
                      key={o.value}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      onClick={() => settings.set({ colorVisionMode: o.value })}
                      onKeyDown={(e) => handleRadioGroupKeyDown(e, COLOR_VISION_OPTIONS, idx, (v) => settings.set({ colorVisionMode: v }))}
                      className={`py-2 px-2 rounded text-xs sm:text-sm inline-flex items-center justify-center gap-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cream ${
                        on
                          ? 'bg-g-line text-g-line-ink font-black ring-2 ring-inset ring-g-line-ink/40'
                          : 'text-cream font-semibold hover:bg-white/10 active:translate-y-px'
                      }`}
                    >
                      {on && <CheckIcon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
                      {o.label}
                    </button>
                  );
                })}
              </div>
              <p id="set-colormode-note" className="mt-1.5 text-xs text-dim leading-snug">
                Adapts UI status palettes and 3D color separation for Protanopia, Deuteranopia, or Tritanopia.
              </p>
            </div>
            <Slider
              id="set-ui-scale"
              label="UI text size"
              value={s.uiTextScale}
              min={UI_TEXT_SCALE_RANGE[0]}
              max={UI_TEXT_SCALE_RANGE[1]}
              step={0.05}
              display={pct(s.uiTextScale)}
              onChange={(v) => settings.set({ uiTextScale: v })}
            />
            <Check
              label="High contrast interface"
              hint="Darker opaque panels, brighter labels, heavier borders, and high-visibility keyboard focus rings."
              checked={s.highContrast}
              onChange={(v) => settings.set({ highContrast: v })}
            />
            <div>
              <div id="set-effects-label" className="text-sm text-cream font-semibold mb-1.5">
                Screen effects
              </div>
              <div
                role="radiogroup"
                aria-labelledby="set-effects-label"
                aria-describedby="set-effects-note"
                className="grid grid-cols-3 gap-1 p-1 rounded bg-black/40 border border-white/10"
              >
                {EFFECTS.map((o, idx) => {
                  const on = s.screenEffects === o.value;
                  return (
                    <button
                      key={o.value}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      onClick={() => settings.set({ screenEffects: o.value })}
                      onKeyDown={(e) => handleRadioGroupKeyDown(e, EFFECTS, idx, (v) => settings.set({ screenEffects: v }))}
                      // Selected reads by shape as well as color: a check, a ring and heavier type.
                      className={`py-2 px-1 rounded text-xs sm:text-sm inline-flex items-center justify-center gap-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cream ${
                        on
                          ? 'bg-g-line text-g-line-ink font-black ring-2 ring-inset ring-g-line-ink/40'
                          : 'text-cream font-semibold hover:bg-white/10 active:translate-y-px'
                      }`}
                    >
                      {on && <CheckIcon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
                      {o.label}
                    </button>
                  );
                })}
              </div>
              <p id="set-effects-note" className="mt-1.5 text-xs text-dim leading-snug">
                Screen tearing, flashing, breathing and heartbeat line. {effectsNote}
              </p>
            </div>
            <Slider
              id="set-camera-shake"
              label="Train camera shake"
              value={s.cameraShake}
              min={0}
              max={1}
              step={0.05}
              display={effectsOn ? pct(s.cameraShake) : 'Off'}
              onChange={(v) => settings.set({ cameraShake: v })}
            />
            <Slider
              id="set-head-bob"
              label="Head-bob & ride sway"
              value={s.headBob}
              min={0}
              max={1}
              step={0.05}
              display={effectsOn ? pct(s.headBob) : 'Off'}
              onChange={(v) => settings.set({ headBob: v })}
            />
            <Check
              label="Interaction aim assistance"
              hint="Gently widens reticle targeting around nearby Echoes, gangway doors, and small car details."
              checked={s.aimAssist}
              onChange={(v) => settings.set({ aimAssist: v })}
            />
            <div>
              <div id="set-hold-mode-label" className="text-sm text-cream font-semibold mb-1.5">
                Flag &amp; restraint input
              </div>
              <div
                role="radiogroup"
                aria-labelledby="set-hold-mode-label"
                aria-describedby="set-hold-mode-note"
                className="grid grid-cols-2 gap-1 p-1 rounded bg-black/40 border border-white/10"
              >
                {HOLD_MODES.map((o, idx) => {
                  const on = s.holdInteractionMode === o.value;
                  return (
                    <button
                      key={o.value}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      onClick={() => settings.set({ holdInteractionMode: o.value })}
                      onKeyDown={(e) => handleRadioGroupKeyDown(e, HOLD_MODES, idx, (v) => settings.set({ holdInteractionMode: v }))}
                      className={`py-2 px-2 rounded text-xs sm:text-sm inline-flex items-center justify-center gap-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cream ${
                        on
                          ? 'bg-g-line text-g-line-ink font-black ring-2 ring-inset ring-g-line-ink/40'
                          : 'text-cream font-semibold hover:bg-white/10 active:translate-y-px'
                      }`}
                    >
                      {on && <CheckIcon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
                      {o.label}
                    </button>
                  );
                })}
              </div>
              <p id="set-hold-mode-note" className="mt-1.5 text-xs text-dim leading-snug">
                Toggle lets a single press or tap latch Flag, Restraint hold, and EVP recording without holding the button down.
              </p>
            </div>
            <div>
              <div id="set-sub-size-label" className="text-sm text-cream font-semibold mb-1.5">
                Subtitle size
              </div>
              <div
                role="radiogroup"
                aria-labelledby="set-sub-size-label"
                className="grid grid-cols-3 gap-1 p-1 rounded bg-black/40 border border-white/10"
              >
                {SUBTITLE_SIZES.map((o, idx) => {
                  const on = s.subtitleSize === o.value;
                  return (
                    <button
                      key={o.value}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      onClick={() => settings.set({ subtitleSize: o.value })}
                      onKeyDown={(e) => handleRadioGroupKeyDown(e, SUBTITLE_SIZES, idx, (v) => settings.set({ subtitleSize: v }))}
                      className={`py-2 px-2 rounded text-xs sm:text-sm inline-flex items-center justify-center gap-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cream ${
                        on
                          ? 'bg-g-line text-g-line-ink font-black ring-2 ring-inset ring-g-line-ink/40'
                          : 'text-cream font-semibold hover:bg-white/10 active:translate-y-px'
                      }`}
                    >
                      {on && <CheckIcon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
                      {o.label}
                    </button>
                  );
                })}
              </div>
            </div>
            <Check
              label="Subtitle backdrop"
              hint="Dark box behind HUD captions for stronger contrast over bright tunnel or station tiles."
              checked={s.subtitleBackdrop}
              onChange={(v) => settings.set({ subtitleBackdrop: v })}
            />
            <Check
              label="Visual audio cues"
              hint="Show compact text cues for door chimes, brake squeal, passing trains, whispers, and distant knocks."
              checked={s.visualAudioCues}
              onChange={(v) => settings.set({ visualAudioCues: v })}
            />
            <Check
              label="Emergency light flickers"
              hint={
                effectsOn
                  ? 'Allow interior ad flickering and sudden breaker blackouts during Emergency Alert broadcasts. Turn off for smooth fades.'
                  : 'Automatically softened while Screen effects is set to Reduced.'
              }
              checked={s.easFlashingLights}
              onChange={(v) => settings.set({ easFlashingLights: v })}
            />
            <Check
              label="Complete emergency captions"
              hint="Display full readable text headers, timestamps, broadcast lines, and sound descriptions during Emergency Alert encounters."
              checked={s.easCompleteCaptions}
              onChange={(v) => settings.set({ easCompleteCaptions: v })}
            />
            {canVibrate && (
              <Check
                label="Vibrate for catches"
                hint="At each stop, a soft pulse for every anomaly you caught on the way in."
                checked={vibrate}
                onChange={(v) => {
                  setVibrate(v);
                  haptics.setEnabled(v);
                }}
              />
            )}
            <div className="pt-1 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                data-testid="reset-accessibility"
                onClick={() => {
                  settings.resetAccessibility();
                  setA11yNote('Accessibility settings restored to defaults.');
                }}
                className="tap px-3 py-1.5 rounded border border-white/20 hover:border-g-line text-xs font-bold text-cream transition-colors"
              >
                Reset accessibility defaults
              </button>
              {a11yNote && (
                <p role="status" className="text-xs text-g-line font-semibold">
                  {a11yNote}
                </p>
              )}
            </div>
          </Section>

          <Section title="Display">
            <div>
              <div id="set-quality-label" className="text-sm text-cream font-semibold mb-1.5">
                Graphics quality
              </div>
              <div
                role="radiogroup"
                aria-labelledby="set-quality-label"
                aria-describedby="set-quality-note"
                className="grid grid-cols-4 gap-1 p-1 rounded bg-black/40 border border-white/10"
              >
                {QUALITY_OPTIONS.map((o) => {
                  const on = s.graphicsQuality === o.value;
                  return (
                    <button
                      key={o.value}
                      role="radio"
                      aria-checked={on}
                      onClick={() => settings.set({ graphicsQuality: o.value })}
                      className={`py-2 px-1 rounded text-xs sm:text-sm inline-flex items-center justify-center gap-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cream ${
                        on
                          ? 'bg-g-line text-g-line-ink font-black ring-2 ring-inset ring-g-line-ink/40'
                          : 'text-cream font-semibold hover:bg-white/10 active:translate-y-px'
                      }`}
                    >
                      {on && <CheckIcon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
                      {o.label}
                    </button>
                  );
                })}
              </div>
              <p id="set-quality-note" className="mt-1.5 text-xs text-dim leading-snug">
                Auto scales resolution and decorative props to keep frame times steady; Low, Medium, and High stay locked. Anomalies and cues never change.
              </p>
            </div>
            {fullscreenSupported() && (
              <Check
                label="Full screen when boarding"
                hint="Hides the browser's bars during the ride. Press Esc (or use the pause menu) to leave."
                checked={s.fullscreenOnBoard}
                onChange={(v) => settings.set({ fullscreenOnBoard: v })}
              />
            )}
          </Section>

          <Section title="Spoilers">
            <Check
              label="Debug overlay (spoilers)"
              hint="Spoiler warning: shows hidden anomalies, sanity and suspicion. It shows during rides while this is on (` hides or shows it on a keyboard). Rides where it's shown are debug runs and save nothing."
              checked={s.debugOverlay}
              onChange={(v) => settings.set({ debugOverlay: v })}
            />
          </Section>

          <Section title="3D Models & Modding">
            <div className="text-xs text-cream leading-relaxed space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-cream">Blender .glb Pipeline</span>
                <span className="font-mono text-2xs text-g-line font-bold uppercase tracking-wider">Active</span>
              </div>
              <p className="text-dim">
                Custom 3D characters in <code className="text-cream/90 bg-white/5 px-1 py-0.5 rounded font-mono">public/models/characters/</code> automatically import into the train with responsive gaze tracking and procedural fallbacks.
              </p>
            </div>
          </Section>

          <Section title="Data">
            {saveReadOnly && (
              <p role="status" className="text-xs text-warn-hi leading-snug rounded bg-warn/10 border border-warn/40 p-2.5">
                Save storage is in read-only safe mode because it contains data from a newer schema version. Existing progress is protected.
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  try {
                    const bundle = exportSaveBundle();
                    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    const stamp = new Date().toISOString().slice(0, 10);
                    a.href = url;
                    a.download = `last-local-backup-${stamp}.json`;
                    document.body.appendChild(a);
                    a.click();
                    a.remove();
                    URL.revokeObjectURL(url);
                    setBackupNote({ ok: true, text: 'Exported JSON backup file.' });
                  } catch {
                    setBackupNote({ ok: false, text: 'Could not export backup on this browser.' });
                  }
                }}
                className="flex-1 min-w-[8rem] py-2 px-3 rounded border border-white/20 hover:border-g-line text-cream text-xs font-bold transition-colors"
              >
                Export backup
              </button>
              <button
                type="button"
                disabled={saveReadOnly}
                onClick={() => fileInputRef.current?.click()}
                className="flex-1 min-w-[8rem] py-2 px-3 rounded border border-white/20 hover:border-g-line disabled:opacity-40 disabled:cursor-not-allowed text-cream text-xs font-bold transition-colors"
              >
                Import backup
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                tabIndex={-1}
                aria-hidden="true"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  try {
                    const text = await file.text();
                    const res = importSaveBundle(text);
                    if (res.ok || res.rollbackVerified === false) {
                      settings.reloadFromStorage();
                      if (res.ok) setErased(false);
                      setDataTick((n) => n + 1);
                    }
                    setBackupNote({ ok: res.ok, text: res.message });
                  } catch {
                    setBackupNote({ ok: false, text: 'Could not read that file.' });
                  }
                }}
              />
            </div>
            {backupNote && (
              <p
                role="status"
                className={`text-xs font-semibold ${backupNote.ok ? 'text-g-line' : 'text-bad-hi'}`}
              >
                {backupNote.text}
              </p>
            )}
            {erased ? (
              <p role="status" className="text-sm text-g-line font-semibold">
                Saved progress erased.
              </p>
            ) : !saved.length ? (
              <p className="text-sm text-dim">Nothing saved on this device yet.</p>
            ) : !confirmErase ? (
              <>
                <p className="text-xs text-dim leading-snug mb-2">
                  Your Case Files, endings, tapes, prints, badges and finished rides on this device. Settings are kept.
                </p>
                <button
                  disabled={saveReadOnly}
                  onClick={() => setConfirmErase(true)}
                  className="w-full py-2.5 px-4 rounded border border-bad/70 text-bad-hi hover:bg-bad/10 hover:border-bad-hi disabled:opacity-40 disabled:cursor-not-allowed active:translate-y-px font-bold text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-bad-hi"
                >
                  Erase saved progress
                </button>
              </>
            ) : (
              <div
                role="alertdialog"
                aria-labelledby="erase-confirm-text"
                className="p-3 rounded border border-bad/50 bg-bad/10"
              >
                <div id="erase-confirm-text" className="text-sm text-cream leading-snug">
                  <p>Erase everything saved on this device? This can’t be undone.</p>
                  <ul className="mt-1.5 list-disc pl-5 text-cream/85" data-testid="erase-list">
                    {saved.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                  {saved.some((l) => l.includes('finished ride')) && (
                    <p className="mt-1.5 text-xs text-dim">
                      Nightmare mode and chapter select lock again until you finish a ride.
                    </p>
                  )}
                  <p className="mt-1.5 text-xs text-dim">Your settings are kept.</p>
                </div>
                <div className="mt-3 flex gap-2">
                  <button
                    autoFocus
                    onClick={() => {
                      settings.eraseProgress();
                      setConfirmErase(false);
                      setErased(true);
                    }}
                    className="flex-1 py-2.5 px-4 rounded bg-bad hover:bg-bad-hi active:translate-y-px text-white font-extrabold text-sm transition-colors"
                  >
                    Erase
                  </button>
                  <button
                    onClick={() => setConfirmErase(false)}
                    className="flex-1 py-2.5 px-4 rounded border border-white/20 hover:border-white/40 active:translate-y-px text-cream font-bold text-sm transition-colors"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </Section>
      </div>
    </Overlay>
  );
};
