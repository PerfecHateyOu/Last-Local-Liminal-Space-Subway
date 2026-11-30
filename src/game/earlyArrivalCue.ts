/** One learned sound on G: normal at Fulton and Clinton, wrong at Classon.
 * Reinforces the existing first false stop without changing its door timing or scoring.
 * Departure/tutorial chimes don't count; chapter skips must not invent a baseline.
 */
export class EarlyArrivalCue {
  private normalStops = new Set<number>();

  public reset() {
    this.normalStops.clear();
  }

  public play(route: string, stop: number, chime: (altered: boolean) => boolean) {
    const altered = route === 'G' && stop === 4
      && this.normalStops.has(2) && this.normalStops.has(3);
    const audible = chime(altered);
    if (audible && route === 'G' && (stop === 2 || stop === 3)) {
      this.normalStops.add(stop);
    }
  }
}
