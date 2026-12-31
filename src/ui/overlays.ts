import { getVikingSpec } from '../art/index.ts';
import type { AnyMiniGame, RoundResult, SeatConfig } from '../games/types.ts';
import type { I18n } from '../i18n/index.ts';

export function renderHintOverlay(
  container: HTMLElement,
  game: AnyMiniGame,
  humanCount: number,
  i18n: I18n,
  onSkip: () => void,
): HTMLElement {
  const overlay = document.createElement('div');
  overlay.className = 'vg-overlay vg-hint-overlay';
  overlay.dataset.screen = 'hint';

  const card = document.createElement('div');
  card.className = 'vg-modal vg-hint-card';

  const title = document.createElement('h2');
  title.className = 'vg-modal-title';
  title.textContent = i18n.t(game.titleKey);

  // Visual animated gesture cue
  const visual = document.createElement('div');
  visual.className = `vg-gesture-anim vg-gesture-${game.controlHint.gesture}`;
  const ring = document.createElement('span');
  ring.className = 'vg-gesture-ring';
  const hand = document.createElement('span');
  hand.className = 'vg-gesture-hand';
  hand.textContent =
    game.controlHint.gesture === 'drag'
      ? '🕹️'
      : game.controlHint.gesture === 'drag-paddle'
        ? '🛡️'
        : game.controlHint.gesture === 'press-release'
          ? '🥁'
          : '👇';
  visual.append(ring, hand);

  const hintText = document.createElement('p');
  hintText.className = 'vg-hint-text';
  hintText.textContent =
    game.inputMode === 'one-button' &&
    humanCount === 1 &&
    game.controlHint.gesture === 'tap'
      ? i18n.t('tapAnywhere')
      : i18n.t(game.controlHint.hintKey);

  const ready = document.createElement('div');
  ready.className = 'vg-hint-ready';
  ready.textContent = i18n.t('readyGo');

  card.append(title, visual, hintText, ready);
  overlay.appendChild(card);

  let dismissed = false;
  const dismiss = (e: Event): void => {
    e.preventDefault();
    e.stopPropagation();
    if (dismissed) return;
    dismissed = true;
    onSkip();
  };
  // Guard against WebKit ghost-click synthesis hitting HUD buttons underneath on lift.
  overlay.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
  });
  overlay.addEventListener('pointerup', dismiss);
  overlay.addEventListener('click', dismiss);

  container.appendChild(overlay);
  return overlay;
}

export function renderPauseOverlay(
  container: HTMLElement,
  opts: {
    gameTitle: string;
    muted: boolean;
    i18n: I18n;
    onResume(): void;
    onRestart(): void;
    onToggleMute(): void;
    onFeedback(): void;
    onHome(): void;
  },
): HTMLElement {
  const { i18n } = opts;
  const overlay = document.createElement('div');
  overlay.className = 'vg-overlay';
  overlay.dataset.screen = 'paused';

  const card = document.createElement('div');
  card.className = 'vg-modal';

  const heading = document.createElement('h2');
  heading.className = 'vg-modal-title';
  heading.textContent = i18n.t('pauseTitle');

  const sub = document.createElement('p');
  sub.className = 'vg-modal-sub';
  sub.textContent = opts.gameTitle;

  const actions = document.createElement('div');
  actions.className = 'vg-modal-stack';

  const resumeBtn = document.createElement('button');
  resumeBtn.type = 'button';
  resumeBtn.className = 'vg-btn vg-btn-gold';
  resumeBtn.dataset.action = 'resume';
  resumeBtn.textContent = `▶ ${i18n.t('resume')}`;
  resumeBtn.addEventListener('click', () => opts.onResume());

  const restartBtn = document.createElement('button');
  restartBtn.type = 'button';
  restartBtn.className = 'vg-btn vg-btn-primary';
  restartBtn.dataset.action = 'restart';
  restartBtn.textContent = `↺ ${i18n.t('restart')}`;
  restartBtn.addEventListener('click', () => opts.onRestart());

  const muteBtn = document.createElement('button');
  muteBtn.type = 'button';
  muteBtn.className = 'vg-btn vg-btn-secondary';
  muteBtn.dataset.action = 'pause-mute';
  muteBtn.textContent = opts.muted ? `🔇 ${i18n.t('soundOff')}` : `🔊 ${i18n.t('soundOn')}`;
  muteBtn.addEventListener('click', () => opts.onToggleMute());

  const feedbackBtn = document.createElement('button');
  feedbackBtn.type = 'button';
  feedbackBtn.className = 'vg-btn vg-btn-secondary';
  feedbackBtn.dataset.action = 'open-feedback';
  feedbackBtn.textContent = `💬 ${i18n.t('feedbackButton')}`;
  feedbackBtn.addEventListener('click', () => opts.onFeedback());

  const homeBtn = document.createElement('button');
  homeBtn.type = 'button';
  homeBtn.className = 'vg-btn vg-btn-ghost';
  homeBtn.dataset.action = 'home';
  homeBtn.textContent = `🏠 ${i18n.t('backToHub')}`;
  homeBtn.addEventListener('click', () => opts.onHome());

  actions.append(resumeBtn, restartBtn, muteBtn, feedbackBtn, homeBtn);
  card.append(heading, sub, actions);
  overlay.appendChild(card);
  container.appendChild(overlay);
  return overlay;
}

export function renderPodiumOverlay(
  container: HTMLElement,
  opts: {
    gameTitle: string;
    seats: readonly SeatConfig[];
    result: RoundResult;
    cup: {
      active: boolean;
      currentRound: number;
      totalRounds: number;
      totals: readonly number[];
      isFinalRound: boolean;
    } | null;
    i18n: I18n;
    onPrimary(): void;
    onFeedback(): void;
    onHome(): void;
  },
): HTMLElement {
  const { i18n, result, seats, cup } = opts;
  const overlay = document.createElement('div');
  overlay.className = 'vg-overlay';
  overlay.dataset.screen = 'podium';

  const card = document.createElement('div');
  card.className = 'vg-modal vg-podium-modal';

  const heading = document.createElement('h2');
  heading.className = 'vg-modal-title';
  if (cup?.active && cup.isFinalRound) {
    heading.textContent = `🏆 ${i18n.t('cupChampion')}`;
  } else {
    heading.textContent =
      result.winnerSeatIndices.length > 1
        ? `🎉 ${i18n.t('tieWinner')}`
        : `👑 ${i18n.t('winner')}`;
  }

  const sub = document.createElement('p');
  sub.className = 'vg-modal-sub';
  sub.textContent = cup?.active
    ? `${opts.gameTitle} · ${i18n.t('roundOf', {
        current: cup.currentRound,
        total: cup.totalRounds,
      })}`
    : opts.gameTitle;

  const list = document.createElement('ol');
  list.className = 'vg-podium-list';

  // Display cup totals on final cup round, otherwise round scores
  const isCupFinal = Boolean(cup?.active && cup.isFinalRound);
  const scoreForSeat = (seatIdx: number): number =>
    isCupFinal ? (cup?.totals[seatIdx] ?? 0) : (result.scores[seatIdx] ?? 0);

  const displayOrder = isCupFinal
    ? seats
        .map((s) => s.seatIndex)
        .sort((a, b) => scoreForSeat(b) - scoreForSeat(a) || a - b)
    : result.rankings;

  const uniqueDescScores = Array.from(new Set(displayOrder.map(scoreForSeat))).sort((a, b) => b - a);
  const topScore = uniqueDescScores[0] ?? 0;
  const medals = ['🥇', '🥈', '🥉', '🛡️'] as const;

  displayOrder.forEach((seatIdx) => {
    const seat = seats[seatIdx];
    if (!seat) return;
    const spec = getVikingSpec(seatIdx);
    const rowScore = scoreForSeat(seatIdx);
    const trueRankIdx = Math.max(0, uniqueDescScores.indexOf(rowScore));
    const isFirst = rowScore === topScore;

    const li = document.createElement('li');
    li.className = `vg-podium-row${isFirst ? ' is-first' : ''}`;
    li.style.setProperty('--seat-color', spec.color);
    li.style.setProperty('--seat-text', spec.textOnColor);

    const rankEl = document.createElement('span');
    rankEl.className = 'vg-podium-rank';
    rankEl.textContent = medals[trueRankIdx] ?? `${trueRankIdx + 1}.`;

    const badge = document.createElement('span');
    badge.className = 'vg-podium-badge';
    badge.textContent = spec.emblemSymbol;

    const nameEl = document.createElement('span');
    nameEl.className = 'vg-podium-name';
    nameEl.textContent = seat.isBot
      ? `${i18n.t('botSeat')} ${seatIdx + 1}`
      : `${i18n.t('humanSeat')} ${seatIdx + 1}`;

    const scoreEl = document.createElement('span');
    scoreEl.className = 'vg-podium-score';
    const roundScore = result.scores[seatIdx] ?? 0;
    if (cup?.active) {
      const cupTotal = cup.totals[seatIdx] ?? 0;
      scoreEl.textContent = isCupFinal
        ? `${cupTotal} ${i18n.t('points')}`
        : `${roundScore} ${i18n.t('points')} · 🏆 ${cupTotal}`;
    } else {
      scoreEl.textContent = `${roundScore} ${i18n.t('points')}`;
    }

    li.append(rankEl, badge, nameEl, scoreEl);
    list.appendChild(li);
  });

  const actions = document.createElement('div');
  actions.className = 'vg-modal-actions';

  const primaryBtn = document.createElement('button');
  primaryBtn.type = 'button';
  primaryBtn.className = 'vg-btn vg-btn-gold';
  primaryBtn.dataset.action = cup?.active && !cup.isFinalRound ? 'next-round' : 'play-again';
  primaryBtn.textContent =
    cup?.active && !cup.isFinalRound ? `➡ ${i18n.t('nextRound')}` : `↺ ${i18n.t('playAgain')}`;
  primaryBtn.addEventListener('click', () => opts.onPrimary());

  const feedbackBtn = document.createElement('button');
  feedbackBtn.type = 'button';
  feedbackBtn.className = 'vg-btn vg-btn-secondary';
  feedbackBtn.dataset.action = 'open-feedback';
  feedbackBtn.textContent = `💬 ${i18n.t('feedbackButton')}`;
  feedbackBtn.addEventListener('click', () => opts.onFeedback());

  const homeBtn = document.createElement('button');
  homeBtn.type = 'button';
  homeBtn.className = 'vg-btn vg-btn-ghost';
  homeBtn.dataset.action = 'home';
  homeBtn.textContent = `🏠 ${i18n.t('backToHub')}`;
  homeBtn.addEventListener('click', () => opts.onHome());

  actions.append(primaryBtn, feedbackBtn, homeBtn);
  card.append(heading, sub, list, actions);
  overlay.appendChild(card);
  container.appendChild(overlay);
  return overlay;
}
