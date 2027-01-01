import { describe, expect, it } from 'vitest';
import { getVikingSpec } from '../art/palette.ts';
import type { RoundResult, SeatConfig } from '../games/types.ts';
import {
  awardCupRoundPoints,
  getCupLeaderSeats,
  getCupRoundWins,
  getCupStandingsOrder,
  type CupSession,
} from './cup.ts';

function makeCup(totalRounds: 3 | 6 = 3): CupSession {
  const cupSeats: SeatConfig[] = [0, 1, 2, 3].map((seatIndex) => {
    const spec = getVikingSpec(seatIndex);
    return {
      seatIndex,
      isBot: seatIndex > 0,
      botProfile: 'casual',
      name: spec.name,
      color: spec.color,
      textOnColor: spec.textOnColor,
      emblemSymbol: spec.emblemSymbol,
    };
  });
  return {
    totalRounds,
    currentRound: 1,
    playlist: [],
    totals: [0, 0, 0, 0],
    cupSeats,
    humanCount: 1,
    history: [],
  };
}

describe('Viking Cup scoring, leader crown, and history', () => {
  it('awards 4/3/2/1 for distinct 4-seat finishes and identifies the Cup leader starting Round 2', () => {
    const cup = makeCup(3);
    expect(getCupLeaderSeats(cup)).toEqual([]);

    const r1: RoundResult = {
      scores: [12, 18, 9, 4],
      rankings: [1, 0, 2, 3],
      winnerSeatIndices: [1],
      durationSec: 40,
    };
    const pts = awardCupRoundPoints(cup, 'sea-serpent', r1);
    expect(pts).toEqual([3, 4, 2, 1]);
    expect(cup.totals).toEqual([3, 4, 2, 1]);
    expect(getCupLeaderSeats(cup)).toEqual([1]);
    expect(getCupStandingsOrder(cup)).toEqual([1, 0, 2, 3]);
    expect(cup.history).toHaveLength(1);
    expect(cup.history[0]?.winnerSeatIndices).toEqual([1]);
  });

  it('shares higher rank points on ties and crowns all co-leaders fairly', () => {
    const cup = makeCup(3);
    const r1: RoundResult = {
      scores: [15, 15, 8, 8],
      rankings: [0, 1, 2, 3],
      winnerSeatIndices: [0, 1],
      durationSec: 45,
    };
    const pts = awardCupRoundPoints(cup, 'feast-grab', r1);
    expect(pts).toEqual([4, 4, 3, 3]);
    expect(getCupLeaderSeats(cup)).toEqual([0, 1]);
    expect(getCupRoundWins(cup)).toEqual([1, 1, 0, 0]);
  });

  it('gives unseated Vikings neutral +2 points during 2-seat Fjord Hockey rounds', () => {
    const cup = makeCup(6);
    const r1: RoundResult = {
      scores: [5, 2],
      rankings: [0, 1],
      winnerSeatIndices: [0],
      durationSec: 50,
    };
    const pts = awardCupRoundPoints(cup, 'fjord-hockey', r1);
    expect(pts).toEqual([4, 3, 2, 2]);
    expect(cup.totals).toEqual([4, 3, 2, 2]);

    cup.currentRound = 2;
    const r2: RoundResult = {
      scores: [1, 4, 9, 6],
      rankings: [2, 3, 1, 0],
      winnerSeatIndices: [2],
      durationSec: 45,
    };
    const pts2 = awardCupRoundPoints(cup, 'axe-toss', r2);
    expect(pts2).toEqual([1, 2, 4, 3]);
    expect(cup.totals).toEqual([5, 5, 6, 5]);
    expect(getCupLeaderSeats(cup)).toEqual([2]);
    expect(getCupRoundWins(cup)).toEqual([1, 0, 1, 0]);
  });
});
