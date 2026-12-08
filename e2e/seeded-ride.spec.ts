import { expect, test } from './game';

test.describe('Wave 1 Milestone C1 & C2 — Seeded Gameplay Determinism & Segment Isolation', () => {
  test('identical seed reproduces anomaly, dialogue, and EVP plans even when cosmetic and passenger streams advance', async ({
    game,
  }) => {
    const result = await game(`
      const snapshot = (seed, extraCosmetic) => {
        G.newGame(seed);
        if (extraCosmetic) {
          for (let i = 0; i < 120; i++) {
            G.random('cosmetic');
            G.random('passengers');
          }
        }
        const plans = [0, 4, 5, 9, 11].map((i) => {
          G.Q = [];
          G.startSegment(i);
          return G.active.map(({ id, tids, trigger, desc }) => ({ id, tids, trigger, desc }));
        });
        return {
          plans,
          chatSwap: { ...G.chatSwap },
          misleadStop: G.misleadStop,
          frequencies: { ...window.__EVP.signalKhz },
        };
      };
      return {
        a: snapshot(44, false),
        b: snapshot(44, true),
        anotherSeed: snapshot(101, false),
      };
    `);

    expect(result.a.plans.flat().length).toBeGreaterThan(0);
    expect(Object.keys(result.a.frequencies).length).toBeGreaterThan(0);
    expect(result.a).toEqual(result.b);
    expect(result.a.plans).not.toEqual(result.anotherSeed.plans);
    expect(result.a.frequencies).not.toEqual(result.anotherSeed.frequencies);
  });

  test('ordinary unseeded rides vary naturally and runtime segment mutations never leak across restarts or routes', async ({
    game,
  }) => {
    const res = await game(`
      const seeds = new Set();
      for (let i = 0; i < 4; i++) {
        G.newGame();
        seeds.add(G.rideSeed);
      }

      // Start segment 5 (stop 6b) and mutate runtime fields
      G.newGame(77);
      G.startSegment(5);
      G.seg._masks = [{ t: 99, done: true }];
      G.seg._screech = true;
      G.seg._mislead = true;
      const firstSegRef = G.seg;

      // Switch route and restart segment 5: must receive a fresh clean segment object
      window.__RT.setRoute('L');
      G.startSegment(5);
      const secondSegRef = G.seg;
      const cleanAfterSwitch = {
        sameRef: firstSegRef === secondSegRef,
        screech: Boolean(secondSegRef._screech),
        mislead: Boolean(secondSegRef._mislead),
        masks: secondSegRef._masks ?? null,
      };
      window.__RT.setRoute('G');
      return { uniqueSeedCount: seeds.size, cleanAfterSwitch };
    `);

    expect(res.uniqueSeedCount).toBeGreaterThan(1);
    expect(res.cleanAfterSwitch).toEqual({
      sameRef: false,
      screech: false,
      mislead: false,
      masks: [],
    });
  });
});
