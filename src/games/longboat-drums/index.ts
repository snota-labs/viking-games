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

export const longboatDrumsGame = defineMiniGame<StubState>({
  id: 'longboat-drums',
  titleKey: 'game_longboat_drums_name',
  descKey: 'game_longboat_drums_desc',
  minHumanPlayers: 1,
  maxHumanPlayers: 4,
  seatCount: () => 4,
  inputMode: 'one-button',
  defaultDurationSec: 40,
  implemented: false,
  accentColor: '#D99B52',
  controlHint: {
    gesture: 'press-release',
    hintKey: 'hintPressRelease',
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
    art.drawFjordBackdrop(ctx, w, h, 3.0);
    // Cheerful drum + drumsticks
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(w * 0.5, h * 0.62, 30, 18, 0, 0, Math.PI * 2);
    ctx.fillStyle = PALETTE.woodPine;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = PALETTE.outline;
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(w * 0.5, h * 0.52, 30, 14, 0, 0, Math.PI * 2);
    ctx.fillStyle = PALETTE.parchment;
    ctx.fill();
    ctx.stroke();
    // Crossed drumsticks
    ctx.strokeStyle = PALETTE.woodBirch;
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(w * 0.28, h * 0.28);
    ctx.lineTo(w * 0.46, h * 0.5);
    ctx.moveTo(w * 0.72, h * 0.28);
    ctx.lineTo(w * 0.54, h * 0.5);
    ctx.stroke();
    ctx.restore();
  },
});
