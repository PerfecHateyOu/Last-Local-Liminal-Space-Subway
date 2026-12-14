import { SUS } from '../constants';
import type { GameEngine } from './gameState';
import type { StopLogRecord } from '../types';

/** Practice only. The bookmark belongs to this ride and never replaces a campaign save. */
export interface HollowBookmark {
  seed: number;
  sanity: number;
  suspicion: number;
  peak: number;
  interventions: number;
  checkedPhone: boolean;
  receipt: boolean;
  compared: boolean;
  recorder: boolean;
}

export interface EvidenceCard {
  heading: string;
  lines: string[];
}

export class HollowStreet {
  card: EvidenceCard | null = null;
  checkedPhone = false;
  receipt = false;
  compared = false;
  challenged = false;
  bookmark: HollowBookmark | null = null;

  constructor(private readonly game: GameEngine) {}

  private ask(heading: string, lines: string[], options: [string, () => void][]) {
    this.card = { heading, lines };
    this.game.presentChoice({
      window: Infinity,
      items: options.map(([txt], val) => ({ txt, val })),
      onPick: (value) => {
        this.card = null;
        const [, select] = options[value] ?? options[0];
        select();
      },
    });
  }

  bedford(go: () => void) {
    this.ask('Bedford–Nostrand  /  11:47 PM', [
      'Dad folds a key envelope into his coat. “Your grandmother will still be up.”',
      'Your phone lights up under your sleeve. Clara · two missed calls.',
    ], [
      ['Check the call log quietly', () => {
        this.checkedPhone = true;
        this.ask('Call history  /  Clara', [
          'Three Sundays ago · 6:51 AM and 6:52 AM',
          'You were stuck just short of Myrtle. The last call came the minute Rosa died.',
        ], [['Pocket the phone', go]]);
      }],
      ['Keep the screen dark', go],
    ]);
  }

  haven(go: () => void) {
    this.ask('Myrtle–Willoughby  /  Platform bench', [
      'A receipt sticks to the back of Dad’s envelope. Two coffees. One slice of pie.',
      'He watches you turn it over. “That was hers.”',
    ], [
      ['Read the timestamp', () => {
        this.receipt = true;
        this.ask('Thermal receipt  /  Rosa’s order', [
          'TODAY · 6:52 AM',
          'A pinhole in the paper sits exactly where Dad’s key has worn through the envelope.',
        ], [
          ['Compare with Clara’s calls', () => {
            this.checkedPhone = this.compared = true;
            this.ask('Two dates  /  One minute', [
              'Receipt · today, 6:52 AM',
              'Clara · three Sundays ago, 6:52 AM',
              'Dad presses the paper flat. “I was holding her hand then. How did she pay for this today?”',
            ], [['Keep the receipt', go]]);
          }],
          ['Fold it away', go],
        ]);
      }],
      ['Give it back unread', go],
    ]);
  }

  remember(recorder: boolean) {
    const g = this.game;
    this.bookmark = {
      seed: g.rideSeed, sanity: g.san, suspicion: g.sus, peak: g.peak, interventions: g.interventions,
      checkedPhone: this.checkedPhone, receipt: this.receipt, compared: this.compared, recorder,
    };
  }

  restore(snapshot: HollowBookmark) {
    this.bookmark = snapshot;
    this.checkedPhone = snapshot.checkedPhone;
    this.receipt = snapshot.receipt;
    this.compared = snapshot.compared;
    this.game.san = snapshot.sanity;
    this.game.sus = snapshot.suspicion;
    this.game.peak = snapshot.peak;
    this.game.interventions = snapshot.interventions;
  }

  /** A genuine mark or photo earns a specific line. Never reveal a missed change in advance. */
  challenge(rec: StopLogRecord, go: () => void) {
    const map = rec.anoms.find(a => a.id === 'mapstop' && a.hit);
    if (!map && !this.compared) return go();
    this.ask('The doors open again', [
      'Mom leans over your shoulder. “We just got back on. Why are we here again?”',
      'Speaking up will draw attention.',
    ], [
      ['Keep it to yourself', go],
      [map && !this.compared ? '“There’s no Hollow St on the G.”' : '“Dad, tell her about the two dates.”', () => {
        this.challenged = true;
        this.game.addSus(SUS.visible, 'Challenged the second arrival', this.game.carBuilder.parents[0]);
        go();
      }],
    ]);
  }

  recap(rec: StopLogRecord, go: () => void) {
    const caught = rec.anoms.find(a => a.id === 'mapstop' && a.hit);
    const reply = rec.doors === 'off'
      ? 'Mom grips your sleeve. “You were on the other side of the glass.”'
      : this.challenged
        ? this.compared
          ? 'Dad passes Mom the receipt. “Rosa’s been gone three weeks. I keep buying her coffee.”'
          : 'Mom studies the map. “I watched them tile that wall. There was never a station there.”'
        : 'Dad puts the envelope away. “She’ll have saved us the corner piece.”';
    const proof = this.compared ? 'Two dates linked' : this.receipt ? 'Receipt kept' : this.checkedPhone ? 'Call log only' : 'No time evidence';
    const map = !caught ? 'No map evidence' : caught.via === 'both' ? 'Map marked and photographed'
      : caught.via === 'photo' ? 'Map photographed' : 'Map marked privately';
    const checkpoint = this.bookmark;
    const options: [string, () => void][] = [['Continue toward Flushing Av', go]];
    if (checkpoint) options.push(['Retry from Myrtle', () => this.game.startIntro({ hollow: checkpoint })]);
    options.push(['Replay from Bedford', () => this.game.startIntro({ hollow: true })]);
    this.ask('Field notes  /  Next stop, Flushing Av', [
      reply, proof + ' · ' + map,
      (this.challenged ? 'Spoke up · +' + SUS.visible + ' suspicion' : rec.doors === 'off' ? 'Entered the trial' : 'Stayed quiet') +
        ' · Peak suspicion ' + this.game.peak,
    ], options);
  }
}
