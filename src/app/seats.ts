import { getVikingSpec } from '../art/index.ts';
import type { BotProfile, SeatConfig } from '../games/types.ts';

/**
 * Builds the shipped seat lineup for a match so AppController and automated
 * balance tests always evaluate the exact same bot difficulty mix.
 *
 * Solo & family matches mix `clumsy` and `casual` opponents so 6yo and 12yo
 * players never face an oppressive wall of identical bots.
 */
export function buildMatchSeats(totalSeats: number, humanCount: number): SeatConfig[] {
  const seats: SeatConfig[] = [];
  const botCount = Math.max(0, totalSeats - humanCount);
  const botProfiles: readonly BotProfile[] =
    botCount >= 3
      ? ['clumsy', 'casual', 'clumsy']
      : botCount === 2
        ? ['clumsy', 'casual']
        : totalSeats === 2
          ? ['casual']
          : ['clumsy'];
  let botIdx = 0;
  for (let i = 0; i < totalSeats; i++) {
    const spec = getVikingSpec(i);
    const isBot = i >= humanCount;
    const botProfile: BotProfile = isBot ? (botProfiles[botIdx++] ?? 'clumsy') : 'casual';
    seats.push({
      seatIndex: i,
      isBot,
      botProfile,
      name: spec.name,
      color: spec.color,
      textOnColor: spec.textOnColor,
      emblemSymbol: spec.emblemSymbol,
    });
  }
  return seats;
}
