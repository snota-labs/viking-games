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

export const feastGrabGame = defineMiniGame<StubState>({
  id: 'feast-grab',
  titleKey: 'game_feast_grab_name',
  descKey: 'game_feast_grab_desc',
  minHumanPlayers: 1,
  maxHumanPlayers: 4,
  seatCount: () => 4,
  inputMode: 'one-button',
  defaultDurationSec: 40,
  implemented: false,
  accentColor: '#E5484D',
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
    art.drawWoodenPanel(ctx, 10, 10, w - 20, h - 20, 14);
    art.drawVikingFood(ctx, 'apple', w * 0.3, h * 0.48, 18);
    art.drawVikingFood(ctx, 'cheese', w * 0.52, h * 0.54, 19);
    art.drawVikingFood(ctx, 'honeycake', w * 0.72, h * 0.48, 18);
  },
});
