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

export const shieldBashGame = defineMiniGame<StubState>({
  id: 'shield-bash',
  titleKey: 'game_shield_bash_name',
  descKey: 'game_shield_bash_desc',
  minHumanPlayers: 1,
  maxHumanPlayers: 4,
  seatCount: () => 4,
  inputMode: 'one-button',
  defaultDurationSec: 45,
  implemented: false,
  accentColor: '#3B82C4',
  controlHint: {
    gesture: 'hold-release',
    hintKey: 'hintHoldRelease',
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
    art.drawFjordBackdrop(ctx, w, h, 2.0);
    art.drawGlacierPlatform(ctx, w * 0.5, h * 0.58, w * 0.36, h * 0.28);
    art.drawVikingAvatar(ctx, { x: w * 0.38, y: h * 0.52, radius: 18, seatIndex: 0, mood: 'focused' });
    art.drawVikingAvatar(ctx, { x: w * 0.62, y: h * 0.52, radius: 18, seatIndex: 1, mood: 'cheer' });
  },
});
