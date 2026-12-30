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

export const fjordHockeyGame = defineMiniGame<StubState>({
  id: 'fjord-hockey',
  titleKey: 'game_fjord_hockey_name',
  descKey: 'game_fjord_hockey_desc',
  minHumanPlayers: 1,
  maxHumanPlayers: 2,
  seatCount: () => 2,
  inputMode: 'drag-halves',
  defaultDurationSec: 50,
  implemented: false,
  accentColor: '#2563EB',
  controlHint: {
    gesture: 'drag-paddle',
    hintKey: 'hintDragPaddle',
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
    ctx.fillStyle = PALETTE.glacierLight;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = PALETTE.skyTop;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(w / 2, 0);
    ctx.lineTo(w / 2, h);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, Math.min(w, h) * 0.22, 0, Math.PI * 2);
    ctx.stroke();
    art.drawWoodenShield(ctx, w * 0.25, h * 0.56, 20, '#E5484D');
    art.drawWoodenShield(ctx, w * 0.75, h * 0.44, 20, '#2563EB');
    ctx.beginPath();
    ctx.arc(w * 0.52, h * 0.5, 11, 0, Math.PI * 2);
    ctx.fillStyle = PALETTE.gold;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = PALETTE.outline;
    ctx.stroke();
  },
});
