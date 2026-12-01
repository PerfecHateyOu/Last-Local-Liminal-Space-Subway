/**
 * Pure cutscene definitions and clock-isolated player for LAST LOCAL.
 * No React or Three.js dependencies so definitions and playback can be unit-tested directly.
 */
import { fillRoute } from './routeText';

export type CutsceneId = 'intro' | 'haven' | 'trial' | 'arrival';

export interface CutsceneShot {
  yaw: number;
  pitch: number;
  eye?: [number, number, number];
}

export type CutsceneAction =
  | { type: 'chime' }
  | { type: 'closeDoors' }
  | { type: 'openDoors' }
  | { type: 'giveRecorder'; where: 'haven' };

interface DialogueLine {
  speaker: 'Mom' | 'Dad' | 'You';
  line: string;
}

interface DialogueChoice {
  line: string;
  suspicion?: number;
  sanity?: number;
  reaction?: DialogueLine;
}

export interface CutsceneDialogue extends DialogueLine {
  /** Choice zero is the calm reply used when the player skips the scene. */
  choices?: readonly DialogueChoice[];
}

export interface CutsceneBeat {
  /** Duration of this beat in seconds (must be > 0). */
  dur: number;
  shot: CutsceneShot;
  sub?: string;
  subDur?: number;
  pa?: string;
  paDur?: number;
  hint?: string;
  hintDur?: number;
  action?: CutsceneAction;
  /** Holds the cutscene clock here until the player advances or replies. */
  dialogue?: CutsceneDialogue;
  dadChecksMap?: boolean;
}

export interface CutsceneDef {
  id: CutsceneId;
  title: string;
  beats: CutsceneBeat[];
}

export interface CutsceneOptions {
  looped?: boolean;
  chapterStart?: boolean;
  isTouch?: boolean;
  nextStop?: string;
}

const FAMILY_SHOTS: Record<DialogueLine['speaker'], CutsceneShot> = {
  Dad: { yaw: 0.15, pitch: -0.02 },
  Mom: { yaw: 0.42, pitch: -0.02 },
  You: { yaw: -0.32, pitch: 0.02 },
};

function dialogueBeat(speaker: DialogueLine['speaker'], line: string, choices?: CutsceneDialogue['choices']): CutsceneBeat {
  // Each exchange contributes one unit to progress. Advancing it takes player input.
  return { dur: 1, shot: FAMILY_SHOTS[speaker], dialogue: { speaker, line, choices } };
}

function familyConversation(): CutsceneBeat[] {
  // Suspicion per prompt: +0/+0/+4, then +0/+4/+8, then +0/+4 (up to +16 total).
  // Sanity: the joke costs 3, keeping the odd detail to yourself costs 2 (up to −5 total).
  return [
    {
      ...dialogueBeat('Dad', fillRoute('Thirteen stops on the map, counting this one. We’re getting off at {terminus}. Grandma said she’ll meet us upstairs.')),
      dadChecksMap: true,
    },
    dialogueBeat('Mom', 'Did you remember everything? You doing okay?', [
      { line: 'I’m good. Is Grandma making pancakes?' },
      { line: 'Yeah. I’m just tired.' },
      {
        line: 'I thought I saw somebody in the window.', suspicion: 4,
        reaction: { speaker: 'Mom', line: 'The window’s like a mirror in here. Hey, look at me a second.' },
      },
    ]),
    dialogueBeat('Dad', 'Stay close when we get off, okay? It gets crowded by the stairs.', [
      { line: 'I’ll stay with you.' },
      {
        line: 'I guess. I know my way.', suspicion: 4,
        reaction: { speaker: 'Dad', line: 'I know you do. Humor me, okay?' },
      },
      {
        line: 'What if I get off and you two don’t? Do I get all the brownies?', suspicion: 8, sanity: -3,
        reaction: { speaker: 'Dad', line: 'Hey. We’re getting off together.' },
      },
    ]),
    dialogueBeat('Mom', 'Grandma called this morning. She wanted to know if you still like the corner brownies.'),
    dialogueBeat('Dad', 'She wraps mine in foil and tells me to save it for later. I eat it on the stairs every time.'),
    dialogueBeat('You', 'Dad glances up at the map. In the glass, his reflection keeps looking after he’s turned back.'),
    dialogueBeat('Mom', 'What are you looking at, honey?', [
      {
        line: 'Nothing. Just the lights.', sanity: -2,
        reaction: { speaker: 'You', line: 'You look down at your shoes until the feeling passes.' },
      },
      {
        line: 'Dad’s reflection moved after he did.', suspicion: 4,
        reaction: { speaker: 'You', line: 'Mom looks at you a little longer, then checks the window herself.' },
      },
    ]),
    dialogueBeat('Mom', 'Here. Sit by me. Your hands are cold.'),
  ];
}

/**
 * Build one of the four in-engine cutscenes with current route place names.
 */
export function buildCutscene(id: CutsceneId, opts: CutsceneOptions = {}): CutsceneDef {
  switch (id) {
    case 'intro': {
      const looped = !!opts.looped;
      const chapterStart = !!opts.chapterStart;
      const isTouch = !!opts.isTouch;

      const lookHint = isTouch
        ? 'Drag to look around. Hold FLAG while looking at anything that changes.'
        : 'Move the mouse to look. Hold F while looking at anything that changes.';

      const beats: CutsceneBeat[] = [
        {
          // Silent opening: doors open, clean screen and empty PA feed on a fresh start.
          dur: 1.2,
          shot: { yaw: 0, pitch: -0.05, eye: [0, 1.18, 0.4] },
        },
        {
          dur: 1.6,
          shot: { yaw: 0.08, pitch: -0.03 },
          pa: fillRoute('This is the Last Local. {terminus}–bound {line} train.'),
          paDur: 4.0,
          sub: fillRoute('<em>You board at {origin}, between Mom and Dad.</em>'),
          subDur: 2.0,
        },
        {
          dur: 2.4,
          shot: { yaw: 0.15, pitch: -0.02 },
          sub: '<b>Dad:</b> Grab a seat right here.',
          subDur: 2.8,
          ...(looped ? {} : { hint: lookHint, hintDur: 7.0 }),
        },
        {
          dur: 1.8,
          shot: { yaw: 0.42, pitch: -0.02 },
          sub: '<b>Mom:</b> Stay where we can see you, okay?',
          subDur: 2.4,
        },
      ];

      if (looped) {
        beats.push({
          dur: 2.4,
          shot: { yaw: 0.15, pitch: -0.04 },
          sub: '<em>He said that last time, too.</em>',
          subDur: 2.4,
        });
      }

      if (!chapterStart) beats.push(...familyConversation());

      beats.push(
        {
          dur: 1.0,
          shot: { yaw: 0, pitch: -0.05 },
          pa: 'Stand clear of the closing doors, please.',
          paDur: 3.0,
          action: { type: 'chime' },
        },
        {
          dur: 1.2,
          shot: { yaw: 0, pitch: -0.05 },
          action: { type: 'closeDoors' },
        },
      );

      if (!chapterStart) {
        beats.push(dialogueBeat('Dad', `Next stop is ${opts.nextStop ?? fillRoute('{s2}')}. Eleven more after that.`));
      }

      return {
        id: 'intro',
        title: fillRoute('{origin}'),
        beats,
      };
    }

    case 'haven':
      return {
        id: 'haven',
        title: 'Safe Haven',
        beats: [
          {
            dur: 0.8,
            shot: { yaw: 0.08, pitch: -0.04 },
          },
          {
            dur: 2.7,
            shot: { yaw: 0.42, pitch: -0.02 },
            sub: '<b>Mom:</b> Feels good to stand up, right?',
            subDur: 2.6,
          },
          {
            dur: 2.9,
            shot: { yaw: 0.15, pitch: -0.02 },
            sub: `<b>Dad:</b> ${fillRoute('Couple more stops after this. Then {terminus}.')}`,
            subDur: 2.8,
          },
          {
            dur: 4.0,
            shot: { yaw: 0.15, pitch: 0.02 },
            action: { type: 'giveRecorder', where: 'haven' },
          },
        ],
      };

    case 'trial':
      return {
        id: 'trial',
        title: 'False Stop',
        beats: [
          {
            dur: 1.6,
            shot: { yaw: 0, pitch: 0.04, eye: [0, 1.6, 2.2] },
            sub: '<em>The doors shut behind you. The platform is empty.</em>',
            subDur: 2.2,
          },
          {
            dur: 1.7,
            shot: { yaw: 0.35, pitch: 0.02 },
            sub: '<em>Three ways out. None of the signs agree.</em>',
            subDur: 2.0,
          },
          {
            dur: 1.7,
            shot: { yaw: 0, pitch: 0 },
            sub: '<em>Somewhere overhead, a light flickers once.</em>',
            subDur: 1.7,
          },
        ],
      };

    case 'arrival':
      return {
        id: 'arrival',
        title: fillRoute('{terminus}'),
        beats: [
          {
            dur: 1.9,
            shot: { yaw: 0, pitch: -0.05 },
            action: { type: 'chime' },
          },
          {
            dur: 1.1,
            shot: { yaw: -0.35, pitch: -0.03 },
            action: { type: 'openDoors' },
          },
          {
            dur: 1.8,
            shot: { yaw: 0.42, pitch: -0.02 },
            sub: `<b>Mom:</b> ${fillRoute('Here we are. {terminus}.')}`,
            subDur: 3.0,
          },
          {
            dur: 1.8,
            shot: { yaw: 0.12, pitch: -0.02 },
            sub: '<em>Your parents stand up and gather their bags.</em>',
            subDur: 2.0,
          },
        ],
      };
  }
}

/**
 * Isolated cutscene player advancing strictly on its own clock.
 * Never skips a beat or its action on a large dt spike.
 */
export class CutscenePlayer {
  public readonly id: CutsceneId;
  public readonly title: string;
  public readonly beats: readonly CutsceneBeat[];
  public readonly totalDuration: number;
  public readonly interactive: boolean;

  public index = 0;
  public beatElapsed = 0;
  public elapsed = 0;
  public finished = false;
  private reply: DialogueChoice | undefined;
  private replyLine: DialogueLine | undefined;
  private showingReaction = false;
  private suspicionDelta = 0;
  private sanityDelta = 0;

  constructor(def: CutsceneDef) {
    if (!def.beats || def.beats.length === 0) {
      throw new Error(`Cutscene "${def.id}" must have at least one beat`);
    }
    let total = 0;
    for (let i = 0; i < def.beats.length; i++) {
      const dur = def.beats[i].dur;
      if (typeof dur !== 'number' || !Number.isFinite(dur) || dur <= 0) {
        throw new Error(`Cutscene "${def.id}" beat ${i} has non-positive duration: ${dur}`);
      }
      total += dur;
    }
    this.id = def.id;
    this.title = def.title;
    this.beats = def.beats;
    this.totalDuration = total;
    this.interactive = this.beats.some((beat) => !!beat.dialogue);
  }

  public get currentBeat(): CutsceneBeat {
    return this.beats[this.index];
  }

  public get dialogue(): CutsceneDialogue | undefined {
    if (this.finished) return undefined;
    if (this.showingReaction) return this.reply?.reaction;
    return this.replyLine ?? this.currentBeat.dialogue;
  }

  /** Freeze the gameplay values until the scene hands control back. Preserve a higher starting value. */
  public dialogueOutcome(suspicion: number, sanity: number): { suspicion: number; sanity: number } {
    return {
      suspicion: suspicion + Math.min(this.suspicionDelta, Math.max(0, 49 - suspicion)),
      sanity: Math.max(0, sanity + Math.max(-5, this.sanityDelta)),
    };
  }

  public choose(index: number): 'beat' | null {
    const choice = this.dialogue?.choices?.[index];
    if (!choice) return null;
    this.reply = choice;
    this.replyLine = { speaker: 'You', line: choice.line };
    this.suspicionDelta += choice.suspicion ?? 0;
    this.sanityDelta += choice.sanity ?? 0;
    return 'beat';
  }

  public advance(): 'beat' | 'finished' | null {
    if (!this.interactive || this.finished || this.dialogue?.choices) return null;
    if (this.reply?.reaction && !this.showingReaction) {
      this.showingReaction = true;
      return 'beat';
    }
    this.reply = undefined;
    this.replyLine = undefined;
    this.showingReaction = false;
    return this.finishBeat(0);
  }

  public get progress(): number {
    if (this.finished) return 1;
    if (this.totalDuration <= 0) return 1;
    return Math.max(0, Math.min(1, this.elapsed / this.totalDuration));
  }

  /**
   * Advance the cutscene clock by `dt` seconds.
   * Returns `'beat'` when the next beat starts, `'finished'` when the last beat ends, or `null`.
   * A huge `dt` advances at most one beat per call so no beat or action is ever jumped over.
   */
  public update(dt: number): 'beat' | 'finished' | null {
    if (this.finished || this.currentBeat.dialogue || dt <= 0 || !Number.isFinite(dt)) return null;

    const cur = this.beats[this.index];
    const rem = cur.dur - this.beatElapsed;
    if (dt < rem - 1e-9) {
      this.beatElapsed += dt;
      this.elapsed += dt;
      return null;
    }

    // Never carry a large dt spike into the next beat; only carry sub-frame remainder.
    const carry = dt <= 0.1 ? Math.max(0, dt - rem) : 0;
    return this.finishBeat(carry);
  }

  private finishBeat(carry: number): 'beat' | 'finished' {
    const cur = this.currentBeat;
    this.elapsed += cur.dur - this.beatElapsed;

    if (this.index + 1 >= this.beats.length) {
      this.beatElapsed = cur.dur;
      this.elapsed = this.totalDuration;
      this.finished = true;
      return 'finished';
    }

    this.index += 1;
    const next = this.beats[this.index];
    this.beatElapsed = next.dialogue ? 0 : Math.min(carry, next.dur * 0.99);
    this.elapsed += this.beatElapsed;
    return 'beat';
  }

  /**
   * End the cutscene immediately and return the actions of every beat not yet played, in order.
   * Calling skip() after the cutscene has finished is a no-op returning [].
   */
  public skip(): CutsceneAction[] {
    if (this.finished) return [];
    // Skipping at any point uses the entire calm path, including prompts already answered.
    // As on a fully watched calm path, keeping the window detail quiet costs 2 sanity.
    this.suspicionDelta = 0;
    this.sanityDelta = 0;
    for (const beat of this.beats) {
      const calm = beat.dialogue?.choices?.[0];
      this.suspicionDelta += calm?.suspicion ?? 0;
      this.sanityDelta += calm?.sanity ?? 0;
    }
    const actions: CutsceneAction[] = [];
    for (let i = this.index + 1; i < this.beats.length; i++) {
      const action = this.beats[i].action;
      if (action) actions.push(action);
    }
    this.index = this.beats.length - 1;
    this.beatElapsed = this.beats[this.index].dur;
    this.elapsed = this.totalDuration;
    this.finished = true;
    return actions;
  }
}
