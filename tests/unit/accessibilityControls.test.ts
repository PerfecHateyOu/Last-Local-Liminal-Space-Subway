import { describe, expect, test } from 'bun:test';
import {
  DEFAULT_KEY_BINDINGS,
  formatKeyCode,
  formatWalkKeys,
  isBindableCode,
  matchesAction,
  rebindAction,
  sanitizeKeyBindings,
} from '../../src/input/keyBindings';
import { DEFAULT_SETTINGS, settings } from '../../src/settings';
import { hintStrip, how } from '../../src/ui/controls';

describe('Checkpoint D2 — Accessibility & Remappable Controls', () => {
  test('default key bindings preserve established Last Local controls 1:1', () => {
    expect(DEFAULT_KEY_BINDINGS.forward).toBe('KeyW');
    expect(DEFAULT_KEY_BINDINGS.backward).toBe('KeyS');
    expect(DEFAULT_KEY_BINDINGS.left).toBe('KeyA');
    expect(DEFAULT_KEY_BINDINGS.right).toBe('KeyD');
    expect(DEFAULT_KEY_BINDINGS.interact).toBe('KeyE');
    expect(DEFAULT_KEY_BINDINGS.flag).toBe('KeyF');
    expect(DEFAULT_KEY_BINDINGS.camera).toBe('KeyC');
    expect(DEFAULT_KEY_BINDINGS.evp).toBe('KeyR');
    expect(DEFAULT_KEY_BINDINGS.evidence).toBe('Tab');
    expect(DEFAULT_KEY_BINDINGS.paBoard).toBe('KeyB');
    expect(DEFAULT_KEY_BINDINGS.routes).toBe('KeyL');
    expect(DEFAULT_KEY_BINDINGS.freePlayHud).toBe('KeyH');
    expect(DEFAULT_KEY_BINDINGS.mute).toBe('KeyM');
  });

  test('rebindAction swaps conflicting keys cleanly and rejects reserved system keys', () => {
    const reserved = rebindAction(DEFAULT_KEY_BINDINGS, 'flag', 'Escape');
    expect(reserved.rejected).toBeDefined();
    expect(reserved.bindings.flag).toBe('KeyF');
    expect(isBindableCode('ArrowUp')).toBe(false);
    expect(isBindableCode('Digit1')).toBe(false);
    expect(isBindableCode('KeyP')).toBe(false);
    expect(isBindableCode('KeyQ')).toBe(true);

    // Non-conflicting rebind
    const fresh = rebindAction(DEFAULT_KEY_BINDINGS, 'flag', 'KeyQ');
    expect(fresh.rejected).toBeUndefined();
    expect(fresh.swappedWith).toBeUndefined();
    expect(fresh.bindings.flag).toBe('KeyQ');
    expect(matchesAction('KeyQ', 'flag', fresh.bindings)).toBe(true);
    expect(matchesAction('KeyF', 'flag', fresh.bindings)).toBe(false);

    // Conflicting rebind swaps atomically so no action is unbound
    const swapped = rebindAction(fresh.bindings, 'camera', 'KeyQ');
    expect(swapped.swappedWith).toBe('flag');
    expect(swapped.bindings.camera).toBe('KeyQ');
    expect(swapped.bindings.flag).toBe('KeyC');
    expect(new Set(Object.values(swapped.bindings)).size).toBe(Object.keys(DEFAULT_KEY_BINDINGS).length);
  });

  test('sanitizeKeyBindings heals corrupt, reserved, and duplicate bindings deterministically', () => {
    const healed = sanitizeKeyBindings({
      forward: 'Escape',
      backward: 'KeyZ',
      left: 'KeyZ', // duplicate
      camera: 42,
    });
    expect(healed.forward).not.toBe('Escape');
    expect(healed.backward).toBe('KeyZ');
    expect(healed.left).not.toBe('KeyZ');
    expect(new Set(Object.values(healed)).size).toBe(Object.keys(DEFAULT_KEY_BINDINGS).length);
  });

  test('controls helpers reflect live remapped bindings dynamically', () => {
    const custom = { ...DEFAULT_KEY_BINDINGS, flag: 'KeyQ', forward: 'KeyI', left: 'KeyJ', backward: 'KeyK', right: 'KeyO' };
    expect(formatKeyCode('KeyQ')).toBe('Q');
    expect(formatWalkKeys(custom)).toBe('IJKO');
    expect(how('flag', 'keyboard', custom)).toBe('Hold Q');
    const strip = hintStrip(true, custom);
    expect(strip.find((h) => h.id === 'flag')?.key).toBe('Q');
    expect(strip.find((h) => h.id === 'walk')?.key).toBe('IJKO');
  });

  test('independent cameraShake & headBob scales obey Reduced Screen Effects override', () => {
    const prev = settings.get();
    try {
      settings.set({
        screenEffects: 'full',
        cameraShake: 0.4,
        headBob: 0.75,
        subtitleSize: 'large',
        subtitleBackdrop: false,
        visualAudioCues: true,
      });
      expect(settings.effectiveShakeScale()).toBeCloseTo(0.4, 5);
      expect(settings.effectiveBobScale()).toBeCloseTo(0.75, 5);
      expect(settings.get().subtitleSize).toBe('large');
      expect(settings.get().subtitleBackdrop).toBe(false);
      expect(settings.get().visualAudioCues).toBe(true);

      // Reduced screen effects forces both effective scales to 0 without erasing user slider values
      settings.set({ screenEffects: 'reduced' });
      expect(settings.effectiveShakeScale()).toBe(0);
      expect(settings.effectiveBobScale()).toBe(0);
      expect(settings.get().cameraShake).toBeCloseTo(0.4, 5);
      expect(settings.get().headBob).toBeCloseTo(0.75, 5);
    } finally {
      settings.set({ ...DEFAULT_SETTINGS, ...prev });
    }
  });

  test('expanded accessibility settings sanitize, persist, and reset independently without touching other settings', () => {
    const prev = settings.get();
    try {
      // Customize non-accessibility settings AND accessibility settings
      settings.set({
        lookSensitivity: 1.65,
        invertY: true,
        gameVolume: 0.45,
        musicVolume: 0.3,
        graphicsQuality: 'low',
        colorVisionMode: 'deuteranopia',
        uiTextScale: 1.25,
        highContrast: true,
        aimAssist: true,
        holdInteractionMode: 'toggle',
        subtitleSize: 'xlarge',
        visualAudioCues: true,
        screenEffects: 'reduced',
        cameraShake: 0.2,
        headBob: 0.3,
      });

      expect(settings.get().colorVisionMode).toBe('deuteranopia');
      expect(settings.get().uiTextScale).toBeCloseTo(1.25, 5);
      expect(settings.get().highContrast).toBe(true);
      expect(settings.get().aimAssist).toBe(true);
      expect(settings.get().holdInteractionMode).toBe('toggle');
      expect(settings.get().subtitleSize).toBe('xlarge');

      // Out-of-range & invalid values sanitize safely (including legacy settings missing new keys)
      localStorage.setItem(
        'gtrain-settings',
        JSON.stringify({
          lookSensitivity: 1.65,
          invertY: true,
          gameVolume: 0.45,
          musicVolume: 0.3,
          graphicsQuality: 'low',
          colorVisionMode: 'invalid_mode',
          uiTextScale: 99,
          holdInteractionMode: 'invalid',
        })
      );
      settings.reloadFromStorage();
      expect(settings.get().colorVisionMode).toBe('none');
      expect(settings.get().uiTextScale).toBeCloseTo(1.35, 5);
      expect(settings.get().holdInteractionMode).toBe('hold');
      expect(settings.get().highContrast).toBe(false);
      expect(settings.get().aimAssist).toBe(false);

      // Re-apply accessibility overrides then reset ONLY accessibility
      settings.set({
        colorVisionMode: 'tritanopia',
        uiTextScale: 1.2,
        highContrast: true,
        aimAssist: true,
        holdInteractionMode: 'toggle',
        subtitleSize: 'xlarge',
        visualAudioCues: true,
        screenEffects: 'reduced',
      });
      settings.resetAccessibility();

      // Accessibility fields are restored to defaults
      expect(settings.get().colorVisionMode).toBe('none');
      expect(settings.get().uiTextScale).toBe(1);
      expect(settings.get().highContrast).toBe(false);
      expect(settings.get().aimAssist).toBe(false);
      expect(settings.get().holdInteractionMode).toBe('hold');
      expect(settings.get().subtitleSize).toBe('normal');
      expect(settings.get().visualAudioCues).toBe(false);
      expect(settings.get().screenEffects).toBe('system');

      // Non-accessibility fields remain untouched
      expect(settings.get().lookSensitivity).toBeCloseTo(1.65, 5);
      expect(settings.get().invertY).toBe(true);
      expect(settings.get().gameVolume).toBeCloseTo(0.45, 5);
      expect(settings.get().musicVolume).toBeCloseTo(0.3, 5);
      expect(settings.get().graphicsQuality).toBe('low');
    } finally {
      settings.set({ ...DEFAULT_SETTINGS, ...prev });
    }
  });
});
