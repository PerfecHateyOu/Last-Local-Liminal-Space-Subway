/**
 * Zero-allocation Web Gamepad API controller for Last Local.
 *
 * Supports standard-mapping controllers (Xbox / DualSense / Switch Pro / Steam Deck):
 * - Left Stick (axes 0, 1): Walk movement (with radial deadzone)
 * - Right Stick (axes 2, 3): Smooth look (radial deadzone + exponential curve)
 * - RT / R2 (btn 7) or A / Cross (btn 0): Hold to Flag / Hold steady during Restraint
 * - X / Square (btn 2): Interact / Sit / Examine Echo / Open gangway door
 * - Y / Triangle (btn 3): Toggle Polaroid 600 viewfinder (RB/R1 snaps while open)
 * - LB / L1 (btn 4): Toggle EVP microcassette recorder (D-pad Left/Right tunes)
 * - Start / Options (btn 9): Pause / Resume
 * - D-Pad Up / Right / Down (btns 12, 15, 13): Select dialogue option 1, 2, or 3
 */

export interface GamepadFrameInput {
  connected: boolean;
  /** Movement forward/back (-1..1, +1 = forward). */
  moveFwd: number;
  /** Movement right/left (-1..1, +1 = right). */
  moveRight: number;
  /** Yaw delta in radians for this frame (scaled by dt). */
  lookYaw: number;
  /** Pitch delta in radians for this frame (scaled by dt). */
  lookPitch: number;
  /** Continuous hold state for Flag / Restraint (RT or A). */
  flagHeld: boolean;
  /** True on the frame Flag transitions from up -> down. */
  flagJustPressed: boolean;
  /** True on the frame Flag transitions from down -> up. */
  flagJustReleased: boolean;
  /** Edge-triggered discrete actions. */
  interactPressed: boolean;
  cameraTogglePressed: boolean;
  shutterPressed: boolean;
  evpTogglePressed: boolean;
  pausePressed: boolean;
  /** EVP tuner delta (-0.5, 0, +0.5) on D-pad Left/Right press. */
  tuneDelta: number;
  /** Dialogue choice index (0, 1, 2) or -1 if none pressed this frame. */
  choicePick: number;
}

const DEADZONE = 0.16;
const LOOK_SPEED_YAW = 2.15; // rad/s at full stick deflection
const LOOK_SPEED_PITCH = 1.65; // rad/s at full stick deflection
const LOOK_EXPONENT = 1.85;

function applyRadialDeadzone(x: number, y: number, deadzone: number, out: { x: number; y: number }): void {
  const mag = Math.hypot(x, y);
  if (mag <= deadzone || !Number.isFinite(mag)) {
    out.x = 0;
    out.y = 0;
    return;
  }
  const norm = Math.min(1, (mag - deadzone) / (1 - deadzone));
  const scale = norm / mag;
  out.x = x * scale;
  out.y = y * scale;
}

function btnPressed(pad: Gamepad, index: number): boolean {
  const b = pad.buttons[index];
  if (!b) return false;
  return b.pressed || b.value > 0.45;
}

export class GamepadController {
  private prevButtons = new Uint8Array(20);
  private prevFlag = false;
  private stickTmp = { x: 0, y: 0 };
  private out: GamepadFrameInput = {
    connected: false,
    moveFwd: 0,
    moveRight: 0,
    lookYaw: 0,
    lookPitch: 0,
    flagHeld: false,
    flagJustPressed: false,
    flagJustReleased: false,
    interactPressed: false,
    cameraTogglePressed: false,
    shutterPressed: false,
    evpTogglePressed: false,
    pausePressed: false,
    tuneDelta: 0,
    choicePick: -1,
  };

  /** Reset edge-trigger state (e.g., on window blur or menu transition). */
  public reset(): void {
    this.prevButtons.fill(0);
    this.prevFlag = false;
    this.out.connected = false;
    this.out.moveFwd = 0;
    this.out.moveRight = 0;
    this.out.lookYaw = 0;
    this.out.lookPitch = 0;
    this.out.flagHeld = false;
    this.out.flagJustPressed = false;
    this.out.flagJustReleased = false;
    this.out.interactPressed = false;
    this.out.cameraTogglePressed = false;
    this.out.shutterPressed = false;
    this.out.evpTogglePressed = false;
    this.out.pausePressed = false;
    this.out.tuneDelta = 0;
    this.out.choicePick = -1;
  }

  /**
   * Poll the first connected gamepad (or a test-supplied gamepad array).
   * Returns a reused frame object to keep per-frame heap allocation at zero.
   */
  public poll(
    dt: number,
    opts?: {
      sensitivity?: number;
      invertY?: boolean;
      choiceActive?: boolean;
      evpRaised?: boolean;
      pads?: ArrayLike<Gamepad | null> | null;
    }
  ): GamepadFrameInput {
    const out = this.out;
    out.connected = false;
    out.moveFwd = 0;
    out.moveRight = 0;
    out.lookYaw = 0;
    out.lookPitch = 0;
    out.flagHeld = false;
    out.flagJustPressed = false;
    out.flagJustReleased = false;
    out.interactPressed = false;
    out.cameraTogglePressed = false;
    out.shutterPressed = false;
    out.evpTogglePressed = false;
    out.pausePressed = false;
    out.tuneDelta = 0;
    out.choicePick = -1;

    const pads =
      opts?.pads !== undefined
        ? opts.pads
        : typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function'
        ? navigator.getGamepads()
        : null;

    if (!pads) {
      if (this.prevFlag) {
        out.flagJustReleased = true;
        this.prevFlag = false;
      }
      return out;
    }

    let pad: Gamepad | null = null;
    for (let i = 0; i < pads.length; i++) {
      const candidate = pads[i];
      if (candidate && candidate.connected) {
        pad = candidate;
        break;
      }
    }

    if (!pad) {
      if (this.prevFlag) {
        out.flagJustReleased = true;
        this.prevFlag = false;
      }
      return out;
    }

    out.connected = true;
    const sens = opts?.sensitivity ?? 1;
    const inv = opts?.invertY ? -1 : 1;

    // Left stick -> movement
    const lx = pad.axes[0] ?? 0;
    const ly = pad.axes[1] ?? 0;
    applyRadialDeadzone(lx, ly, DEADZONE, this.stickTmp);
    out.moveRight = this.stickTmp.x || 0;
    out.moveFwd = -this.stickTmp.y || 0; // stick up is negative Y

    // Right stick -> exponential camera look
    const rx = pad.axes[2] ?? 0;
    const ry = pad.axes[3] ?? 0;
    applyRadialDeadzone(rx, ry, DEADZONE, this.stickTmp);
    const rMag = Math.hypot(this.stickTmp.x, this.stickTmp.y);
    if (rMag > 0) {
      const curved = Math.pow(rMag, LOOK_EXPONENT) / rMag;
      const sx = this.stickTmp.x * curved;
      const sy = this.stickTmp.y * curved;
      out.lookYaw = -sx * LOOK_SPEED_YAW * sens * dt;
      out.lookPitch = -sy * LOOK_SPEED_PITCH * sens * inv * dt;
    }

    const edge = (idx: number): boolean => {
      const now = btnPressed(pad!, idx) ? 1 : 0;
      const prev = this.prevButtons[idx];
      this.prevButtons[idx] = now;
      return now === 1 && prev === 0;
    };

    const flagNow = btnPressed(pad, 7) || (!opts?.choiceActive && btnPressed(pad, 0));
    out.flagHeld = flagNow;
    out.flagJustPressed = flagNow && !this.prevFlag;
    out.flagJustReleased = !flagNow && this.prevFlag;
    this.prevFlag = flagNow;

    out.interactPressed = edge(2); // X / Square
    out.cameraTogglePressed = edge(3); // Y / Triangle
    out.shutterPressed = edge(5); // RB / R1
    out.evpTogglePressed = edge(4); // LB / L1
    out.pausePressed = edge(9); // Start / Options

    const dUp = edge(12);
    const dDown = edge(13);
    const dLeft = edge(14);
    const dRight = edge(15);

    if (opts?.choiceActive) {
      if (dUp || edge(0)) out.choicePick = 0;
      else if (dRight || edge(1)) out.choicePick = 1;
      else if (dDown) out.choicePick = 2;
    } else if (opts?.evpRaised) {
      if (dLeft) out.tuneDelta = -0.5;
      else if (dRight) out.tuneDelta = 0.5;
    } else {
      // Keep button 0 & 1 edge tracking synced when not in choice mode
      edge(0);
      edge(1);
    }

    return out;
  }
}

export const gamepadController = new GamepadController();
