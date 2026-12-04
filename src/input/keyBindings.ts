/**
 * Remappable keyboard bindings for LAST LOCAL.
 * Uses KeyboardEvent.code values so bindings stay layout-independent.
 * Defaults match the established game controls 1:1.
 */
export type ActionId =
  | 'forward'
  | 'backward'
  | 'left'
  | 'right'
  | 'interact'
  | 'flag'
  | 'camera'
  | 'evp'
  | 'evidence'
  | 'paBoard'
  | 'routes'
  | 'freePlayHud'
  | 'mute';

export type KeyBindings = Record<ActionId, string>;

export const DEFAULT_KEY_BINDINGS: KeyBindings = {
  forward: 'KeyW',
  backward: 'KeyS',
  left: 'KeyA',
  right: 'KeyD',
  interact: 'KeyE',
  flag: 'KeyF',
  camera: 'KeyC',
  evp: 'KeyR',
  evidence: 'Tab',
  paBoard: 'KeyB',
  routes: 'KeyL',
  freePlayHud: 'KeyH',
  mute: 'KeyM',
};

export const REBINDABLE_ACTIONS: ReadonlyArray<{ id: ActionId; label: string }> = [
  { id: 'forward', label: 'Walk forward' },
  { id: 'backward', label: 'Walk back' },
  { id: 'left', label: 'Walk left' },
  { id: 'right', label: 'Walk right' },
  { id: 'flag', label: 'Flag anomaly' },
  { id: 'interact', label: 'Sit / Gangway door' },
  { id: 'camera', label: 'Polaroid camera' },
  { id: 'evp', label: 'Tape recorder' },
  { id: 'evidence', label: 'Evidence log' },
  { id: 'paBoard', label: 'PA board' },
  { id: 'routes', label: 'Route lines' },
  { id: 'freePlayHud', label: 'Free Play HUD' },
  { id: 'mute', label: 'Mute sound' },
];

const ACTION_IDS = Object.keys(DEFAULT_KEY_BINDINGS) as ActionId[];

/** Keys reserved by system navigation, dialogue replies, arrow-look, pause, or debug. */
const RESERVED_CODES = new Set<string>([
  'Escape',
  'Enter',
  'NumpadEnter',
  'Backquote',
  'KeyP',
  'Space',
  'Digit1',
  'Digit2',
  'Digit3',
  'Numpad1',
  'Numpad2',
  'Numpad3',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'ShiftLeft',
  'ShiftRight',
  'ControlLeft',
  'ControlRight',
  'AltLeft',
  'AltRight',
  'MetaLeft',
  'MetaRight',
  'CapsLock',
  'ContextMenu',
  'BracketLeft',
  'BracketRight',
]);

export function isBindableCode(code: unknown): code is string {
  if (typeof code !== 'string' || code.length === 0 || code.length > 24) return false;
  if (RESERVED_CODES.has(code)) return false;
  return /^[A-Za-z0-9]+$/.test(code);
}

/**
 * Sanitizes a raw persisted bindings object:
 * - Unknown/reserved/invalid codes fall back to defaults.
 * - Duplicate codes across two actions resolve deterministically so every action stays unique.
 */
export function sanitizeKeyBindings(raw: unknown): KeyBindings {
  const input = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const result: KeyBindings = { ...DEFAULT_KEY_BINDINGS };
  const used = new Set<string>();

  // First pass: accept valid non-conflicting user overrides
  const assigned = new Set<ActionId>();
  for (const id of ACTION_IDS) {
    const candidate = input[id];
    if (isBindableCode(candidate) && !used.has(candidate)) {
      result[id] = candidate;
      used.add(candidate);
      assigned.add(id);
    }
  }

  // Second pass: fill unassigned actions with their default if free, otherwise any unused default
  for (const id of ACTION_IDS) {
    if (assigned.has(id)) continue;
    const def = DEFAULT_KEY_BINDINGS[id];
    if (!used.has(def)) {
      result[id] = def;
      used.add(def);
    } else {
      const fallback = ACTION_IDS.map((k) => DEFAULT_KEY_BINDINGS[k]).find((c) => !used.has(c)) ?? def;
      result[id] = fallback;
      used.add(fallback);
    }
  }

  return result;
}

export interface RebindResult {
  bindings: KeyBindings;
  swappedWith?: ActionId;
  rejected?: string;
}

/**
 * Rebinds `action` to `newCode`.
 * - Rejects reserved keys (Escape, Enter, Space, arrows, modifiers, 1–3, P, `).
 * - If another action already uses `newCode`, atomically swaps their bindings.
 */
export function rebindAction(bindings: KeyBindings, action: ActionId, newCode: string): RebindResult {
  if (!isBindableCode(newCode)) {
    return { bindings, rejected: 'That key is reserved for navigation or system controls.' };
  }
  const current = bindings[action];
  if (current === newCode) {
    return { bindings };
  }
  const next: KeyBindings = { ...bindings };
  const conflict = ACTION_IDS.find((id) => id !== action && next[id] === newCode);
  next[action] = newCode;
  if (conflict) {
    next[conflict] = current;
    return { bindings: next, swappedWith: conflict };
  }
  return { bindings: next };
}

export function matchesAction(code: string, action: ActionId, bindings: KeyBindings): boolean {
  return bindings[action] === code;
}

const CODE_LABELS: Record<string, string> = {
  Tab: 'Tab',
  Space: 'Space',
  Minus: '-',
  Equal: '=',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/',
  Backslash: '\\',
  Backspace: 'Bksp',
};

export function formatKeyCode(code: string): string {
  if (CODE_LABELS[code]) return CODE_LABELS[code];
  if (code.startsWith('Key') && code.length === 4) return code.slice(3);
  if (code.startsWith('Digit') && code.length === 6) return code.slice(5);
  if (code.startsWith('Numpad')) return `Num${code.slice(6)}`;
  return code;
}

export function formatWalkKeys(bindings: KeyBindings): string {
  return `${formatKeyCode(bindings.forward)}${formatKeyCode(bindings.left)}${formatKeyCode(bindings.backward)}${formatKeyCode(bindings.right)}`;
}
