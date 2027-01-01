import type { AnyMiniGame, GameId, RoundResult, SeatConfig } from '../games/types.ts';

export interface CupRoundHistoryEntry {
  readonly roundNumber: number;
  readonly gameId: GameId;
  readonly winnerSeatIndices: readonly number[];
  readonly roundPointsAwarded: readonly number[];
}

export interface CupSession {
  totalRounds: 3 | 6;
  currentRound: number; // 1-indexed
  playlist: AnyMiniGame[];
  totals: number[];
  cupSeats: SeatConfig[];
  humanCount: number;
  history: CupRoundHistoryEntry[];
}

/**
 * Awards Viking Cup points for a completed round (4 / 3 / 2 / 1 by unique descending
 * round score; tied seats share the higher rank's points; unseated Vikings in 2-seat
 * rounds receive neutral +2 so mixed 2-seat/4-seat Cups stay fair) and records the
 * round in `cup.history`.
 */
export function awardCupRoundPoints(
  cup: CupSession,
  gameId: GameId,
  result: RoundResult,
): number[] {
  const uniqueDesc = Array.from(new Set(result.scores)).sort((a, b) => b - a);
  const awarded: number[] = [];

  for (let seatIdx = 0; seatIdx < cup.totals.length; seatIdx++) {
    let pts: number;
    if (seatIdx < result.scores.length) {
      const score = result.scores[seatIdx] ?? 0;
      const rankIdx = uniqueDesc.indexOf(score);
      pts = Math.max(1, 4 - rankIdx);
    } else {
      pts = 2;
    }
    awarded.push(pts);
    cup.totals[seatIdx] = (cup.totals[seatIdx] ?? 0) + pts;
  }

  cup.history.push({
    roundNumber: cup.currentRound,
    gameId,
    winnerSeatIndices: [...result.winnerSeatIndices],
    roundPointsAwarded: awarded,
  });

  return awarded;
}

/**
 * Returns the seat indices currently leading the Viking Cup.
 * Returns an empty array before Round 1 has been scored so nobody wears a crown prematurely.
 */
export function getCupLeaderSeats(cup: CupSession | null): number[] {
  if (!cup || cup.history.length === 0 || cup.totals.length === 0) {
    return [];
  }
  let maxTotal = -Infinity;
  for (const total of cup.totals) {
    if (total > maxTotal) maxTotal = total;
  }
  if (maxTotal <= 0) return [];

  const leaders: number[] = [];
  for (let i = 0; i < cup.totals.length; i++) {
    if (cup.totals[i] === maxTotal) {
      leaders.push(i);
    }
  }
  return leaders;
}

/**
 * Returns seat indices ordered by descending Cup total, breaking ties by seat index.
 */
export function getCupStandingsOrder(cup: CupSession): number[] {
  return cup.cupSeats
    .map((s) => s.seatIndex)
    .sort((a, b) => (cup.totals[b] ?? 0) - (cup.totals[a] ?? 0) || a - b);
}

/**
 * Counts how many completed Cup rounds each seat won (including shared round ties).
 */
export function getCupRoundWins(cup: CupSession): number[] {
  const wins = new Array<number>(cup.totals.length).fill(0);
  for (const entry of cup.history) {
    for (const seatIdx of entry.winnerSeatIndices) {
      if (seatIdx >= 0 && seatIdx < wins.length) {
        wins[seatIdx] = (wins[seatIdx] ?? 0) + 1;
      }
    }
  }
  return wins;
}
