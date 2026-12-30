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

export const seaSerpentGame = defineMiniGame<StubState>({
  id: 'sea-serpent',
  titleKey: 'game_sea_serpent_name',
  descKey: 'game_sea_serpent_desc',
  minHumanPlayers: 1,
  maxHumanPlayers: 1,
  seatCount: () => 4,
  inputMode: 'drag-free',
  defaultDurationSec: 45,
  implemented: false,
  accentColor: '#0D9488',
  controlHint: {
    gesture: 'drag',
    hintKey: 'hintDrag',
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
    art.drawFjordBackdrop(ctx, w, h, 1.2);
    // Friendly coiled sea serpent silhouette
    ctx.save();
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 22;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(w * 0.16, h * 0.72);
    ctx.bezierCurveTo(w * 0.35, h * 0.25, w * 0.56, h * 0.85, w * 0.74, h * 0.44);
    ctx.stroke();
    ctx.strokeStyle = '#14B8A6';
    ctx.lineWidth = 15;
    ctx.stroke();
    // Cute head
    ctx.beginPath();
    ctx.arc(w * 0.77, h * 0.42, 16, 0, Math.PI * 2);
    ctx.fillStyle = '#14B8A6';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = PALETTE.outline;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(w * 0.81, h * 0.38, 3.5, 0, Math.PI * 2);
    ctx.fillStyle = PALETTE.outline;
    ctx.fill();
    art.drawVikingFood(ctx, 'fish', w * 0.34, h * 0.44, 15);
    ctx.restore();
  },
});
