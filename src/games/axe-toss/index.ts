import { PALETTE } from '../../art/index.ts';
import {
  computeRankings,
  createIdleSeatInput,
  defineMiniGame,
  type RoundConfig,
} from '../types.ts';

interface StubState {
  scores: number[];
  durationSec: number;
}

function makeStubState(config: RoundConfig): StubState {
  return {
    scores: config.seats.map(() => 0),
    durationSec: config.durationSec,
  };
}

export const axeTossGame = defineMiniGame<StubState>({
  id: 'axe-toss',
  titleKey: 'game_axe_toss_name',
  descKey: 'game_axe_toss_desc',
  minHumanPlayers: 1,
  maxHumanPlayers: 4,
  seatCount: () => 4,
  inputMode: 'one-button',
  defaultDurationSec: 45,
  implemented: false,
  accentColor: '#9C5E2B',
  controlHint: {
    gesture: 'tap',
    hintKey: 'hintTap',
  },
  createInitialState: (config) => makeStubState(config),
  step: (state) => ({ state, events: [], finished: true }),
  computeBotInput: (_state, seatIndex) => createIdleSeatInput(seatIndex),
  getHudState: (state) => ({
    scores: state.scores,
    timeLeftSec: state.durationSec,
    totalDurationSec: state.durationSec,
    frenzy: false,
  }),
  getResults: (state) => ({
    scores: state.scores,
    ...computeRankings(state.scores),
    durationSec: 0,
  }),
  render: () => {},
  renderCardArt(ctx, w, h, art) {
    art.drawFjordBackdrop(ctx, w, h, 4.0);
    // Spinning wooden target (strictly non-violent target practice!)
    const r = Math.min(w, h) * 0.3;
    art.drawWoodenShield(ctx, w * 0.5, h * 0.52, r, '#E5484D', PALETTE.parchment, 0.35);
    ctx.beginPath();
    ctx.arc(w * 0.5, h * 0.52, r * 0.58, 0, Math.PI * 2);
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 2.5;
    ctx.stroke();
  },
});
