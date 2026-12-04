import { formatKeyCode, formatWalkKeys, type KeyBindings } from '../input/keyBindings';
import { settings } from '../settings';

/**
 * The game's controls, written once. The title's Controls block, the practice coach and the HUD's
 * key-hint strip all read from here, each showing only the current input method (keyboard and
 * mouse, or touch). Change a binding in App.tsx's key handler, then change it here.
 */
export type InputKind = 'keyboard' | 'touch';

interface Binding {
  /** What it does, as a short label ("Flag", "Walk between cars"). */
  action: string;
  /** A one-word label for the hint strip, when `action` is longer. */
  short?: string;
  /** How to do it with a keyboard and mouse ("Hold F"). */
  keyboard: string;
  /** The key cap(s) for the HUD hint strip, if it has one ("F", "WASD"). */
  key?: string;
  /** How to do it on a touch screen ("Hold the FLAG button"). */
  touch: string;
}

export const CONTROLS = {
  look: { action: 'Look', keyboard: 'Click in the train, then move the mouse (or use the arrow keys)', touch: 'Drag the screen' },
  flag: { action: 'Flag', keyboard: 'Hold F', key: 'F', touch: 'Hold the FLAG button' },
  answer: { action: 'Answer', keyboard: '1, 2 or 3', touch: 'Tap a choice' },
  steady: { action: 'Hold steady', keyboard: 'Hold Space when told to', touch: 'Hold the button when told to' },
  camera: { action: 'Camera', keyboard: 'C', key: 'C', touch: 'Camera button' },
  recorder: { action: 'Recorder', keyboard: 'R', key: 'R', touch: 'Recorder button' },
  evidence: { action: 'Evidence log', short: 'Evidence', keyboard: 'Tab', key: 'TAB', touch: 'Evidence button' },
  board: { action: 'PA board', short: 'PA Board', keyboard: 'B', key: 'B', touch: 'PA Board button' },
  walk: { action: 'Walk between cars', short: 'Walk', keyboard: 'WASD', key: 'WASD', touch: 'WALK stick, bottom left' },
  seat: { action: 'Sit or stand', keyboard: 'Look at an open seat and press E', touch: 'Look at an open seat and tap Sit down' },
  pause: { action: 'Pause', keyboard: 'Esc or P', touch: 'Pause button' },
  mute: { action: 'Mute', keyboard: 'M', touch: 'Sound button' },
} satisfies Record<string, Binding>;

export type ControlId = keyof typeof CONTROLS;

function resolvedKey(id: ControlId, bindings: KeyBindings): { key?: string; keyboard: string } | null {
  switch (id) {
    case 'flag': {
      const k = formatKeyCode(bindings.flag);
      return { key: k, keyboard: `Hold ${k}` };
    }
    case 'camera': {
      const k = formatKeyCode(bindings.camera);
      return { key: k, keyboard: k };
    }
    case 'recorder': {
      const k = formatKeyCode(bindings.evp);
      return { key: k, keyboard: k };
    }
    case 'evidence': {
      const k = formatKeyCode(bindings.evidence);
      return { key: k.toUpperCase(), keyboard: k };
    }
    case 'board': {
      const k = formatKeyCode(bindings.paBoard);
      return { key: k, keyboard: k };
    }
    case 'walk': {
      const k = formatWalkKeys(bindings);
      return { key: k, keyboard: k };
    }
    case 'seat': {
      const k = formatKeyCode(bindings.interact);
      return { key: k, keyboard: `Look at an open seat and press ${k}` };
    }
    case 'mute': {
      const k = formatKeyCode(bindings.mute);
      return { key: k, keyboard: k };
    }
    default:
      return null;
  }
}

/** How to do `id` with this input ("Hold F" / "Hold the FLAG button"). */
export const how = (id: ControlId, input: InputKind, bindings?: KeyBindings): string => {
  if (input === 'keyboard') {
    const dyn = resolvedKey(id, bindings ?? settings.get().keyBindings);
    if (dyn) return dyn.keyboard;
  }
  return CONTROLS[id][input];
};

/** The title's Controls block, in reading order. */
export const BRIEFING_CONTROLS: ControlId[] = ['look', 'flag', 'answer', 'steady', 'camera', 'evidence', 'board', 'walk', 'seat', 'pause', 'mute'];

/** The HUD's key-hint strip (keyboard only; touch has labelled buttons). The recorder joins it
 * once Dad has given it to you. */
export const HINT_STRIP: ControlId[] = ['flag', 'camera', 'recorder', 'evidence', 'board', 'walk'];

/** "[F] FLAG" style entries for the hint strip. */
export const hintStrip = (hasRecorder: boolean, bindings?: KeyBindings) => {
  const kb = bindings ?? settings.get().keyBindings;
  return HINT_STRIP.filter((id) => id !== 'recorder' || hasRecorder).map((id) => {
    const c: Binding = CONTROLS[id];
    const dyn = resolvedKey(id, kb);
    return { id, key: dyn?.key ?? c.key ?? c.keyboard, label: (c.short ?? c.action).toUpperCase() };
  });
};
