import type { CupRoundHistoryEntry } from '../app/cup.ts';
import { getVikingSpec } from '../art/index.ts';
import type { AnyMiniGame, RoundResult, SeatConfig } from '../games/types.ts';
import type { I18n } from '../i18n/index.ts';
import { applyFeedbackPendingDot } from './feedbackModal.ts';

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
          : game.controlHint.gesture === 'swipe-lanes' ||
              game.controlHint.gesture === 'tap-targets'
            ? '👆'
            : '👇';
  visual.append(ring, hand);

  const hintText = document.createElement('p');
  hintText.className = 'vg-hint-text';
  hintText.textContent =
    game.inputMode === 'one-button' &&
    humanCount === 1 &&
    game.controlHint.gesture === 'tap' &&
    game.controlHint.hintKey === 'hintTap'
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
    queuedFeedbackCount?: number;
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
  applyFeedbackPendingDot(feedbackBtn, opts.queuedFeedbackCount ?? 0, i18n);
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
    scoreUnit?: 'points' | 'wins' | 'goals';
    queuedFeedbackCount?: number;
    soloBest?: {
      bestScore: number;
      isNewBest: boolean;
    } | null;
    seats: readonly SeatConfig[];
    result: RoundResult;
    cup: {
      active: boolean;
      currentRound: number;
      totalRounds: number;
      totals: readonly number[];
      roundPointsAwarded: readonly number[];
      roundWins: readonly number[];
      history: readonly CupRoundHistoryEntry[];
      isFinalRound: boolean;
    } | null;
    i18n: I18n;
    onPrimary(): void;
    onFeedback(): void;
    onHome(): void;
  },
): HTMLElement {
  const { i18n, result, seats, cup } = opts;
  const isCupFinal = Boolean(cup?.active && cup.isFinalRound);
  const overlay = document.createElement('div');
  overlay.className = 'vg-overlay';
  overlay.dataset.screen = 'podium';

  const card = document.createElement('div');
  card.className = `vg-modal vg-podium-modal${isCupFinal ? ' is-cup-final' : ''}`;

  // Display cup totals on final cup round, otherwise round scores
  const scoreForSeat = (seatIdx: number): number =>
    isCupFinal ? (cup?.totals[seatIdx] ?? 0) : (result.scores[seatIdx] ?? 0);

  const displayOrder = isCupFinal
    ? seats
        .map((s) => s.seatIndex)
        .sort((a, b) => scoreForSeat(b) - scoreForSeat(a) || a - b)
    : result.rankings;

  const uniqueDescScores = Array.from(new Set(displayOrder.map(scoreForSeat))).sort((a, b) => b - a);
  const topScore = uniqueDescScores[0] ?? 0;
  const topSeatIndices = displayOrder.filter((seatIdx) => scoreForSeat(seatIdx) === topScore);

  if (isCupFinal) {
    const crest = document.createElement('div');
    crest.className = 'vg-cup-crest';
    crest.setAttribute('aria-hidden', 'true');

    const rays = document.createElement('div');
    rays.className = 'vg-cup-rays';
    const trophy = document.createElement('div');
    trophy.className = 'vg-cup-trophy';
    trophy.textContent = '🏆';

    const champBadges = document.createElement('div');
    champBadges.className = 'vg-cup-champs';
    for (const champIdx of topSeatIndices) {
      const spec = getVikingSpec(champIdx);
      const pill = document.createElement('span');
      pill.className = 'vg-cup-champ-pill';
      pill.style.setProperty('--seat-color', spec.color);
      pill.style.setProperty('--seat-text', spec.textOnColor);
      pill.textContent = spec.emblemSymbol;
      champBadges.appendChild(pill);
    }

    crest.append(rays, trophy, champBadges);
    card.appendChild(crest);
  }

  const heading = document.createElement('h2');
  heading.className = 'vg-modal-title';
  if (isCupFinal) {
    heading.textContent = i18n.t('cupChampion');
  } else if (seats.length === 1) {
    heading.textContent = `🏔️ ${i18n.t('soloRunComplete')}`;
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

  card.append(heading, sub);

  const formatScoreLabel = (val: number): string => {
    if (opts.scoreUnit === 'wins') {
      return `${val} ${i18n.t(val === 1 ? 'winSingular' : 'winPlural')}`;
    }
    if (opts.scoreUnit === 'goals') {
      return `${val} ${i18n.t(val === 1 ? 'goalSingular' : 'goalPlural')}`;
    }
    return `${val} ${i18n.t('points')}`;
  };

  if (!cup?.active && opts.soloBest && opts.soloBest.bestScore > 0) {
    // Only celebrate "New Best!" prominently when playing pure 1-seat solo or when P1 won the match;
    // when a bot wins a multi-seat match, show the quiet Personal Best tally instead of celebrating a loss.
    const celebrateNewBest =
      opts.soloBest.isNewBest && (seats.length === 1 || result.winnerSeatIndices.includes(0));
    const bestPill = document.createElement('div');
    bestPill.className = `vg-podium-best${celebrateNewBest ? ' is-new-best' : ''}`;
    bestPill.dataset.role = 'solo-best-pill';
    bestPill.textContent = celebrateNewBest
      ? `★ ${i18n.t('newBest')}`
      : `🏅 ${i18n.t('personalBest', { score: formatScoreLabel(opts.soloBest.bestScore) })}`;
    card.appendChild(bestPill);
  }

  // Compact visual Cup Round Progress Strip (shows round-by-round winner emblems + remaining slots)
  if (cup?.active) {
    const strip = document.createElement('div');
    strip.className = 'vg-cup-rounds-strip';
    strip.dataset.role = 'cup-rounds-strip';
    strip.setAttribute('aria-label', i18n.t('cupStandings'));

    for (let roundNum = 1; roundNum <= cup.totalRounds; roundNum++) {
      const entry = cup.history.find((h) => h.roundNumber === roundNum);
      const dot = document.createElement('span');
      if (entry) {
        const winners = entry.winnerSeatIndices;
        if (winners.length === 1) {
          const spec = getVikingSpec(winners[0]!);
          dot.className = 'vg-cup-dot is-done';
          dot.style.setProperty('--seat-color', spec.color);
          dot.style.setProperty('--seat-text', spec.textOnColor);
          dot.textContent = spec.emblemSymbol;
        } else {
          dot.className = 'vg-cup-dot is-done is-tie';
          dot.textContent = '★';
        }
      } else {
        dot.className = 'vg-cup-dot is-upcoming';
        dot.textContent = String(roundNum);
      }
      strip.appendChild(dot);
    }
    card.appendChild(strip);
  }

  const list = document.createElement('ol');
  list.className = 'vg-podium-list';

  const medals = ['🥇', '🥈', '🥉', '🛡️'] as const;

  displayOrder.forEach((seatIdx, rowIdx) => {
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
    li.style.setProperty('--row-idx', String(rowIdx));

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

    const scoreGroup = document.createElement('span');
    scoreGroup.className = 'vg-podium-score-group';

    const roundScore = result.scores[seatIdx] ?? 0;
    const formatRoundScore = formatScoreLabel;
    if (cup?.active) {
      const cupTotal = cup.totals[seatIdx] ?? 0;
      const gained = cup.roundPointsAwarded[seatIdx] ?? 0;
      const winsCount = cup.roundWins[seatIdx] ?? 0;

      if (isCupFinal) {
        if (winsCount > 0) {
          const winsBadge = document.createElement('span');
          winsBadge.className = 'vg-podium-medals';
          winsBadge.textContent = winsCount > 1 ? `🏅×${winsCount}` : '🏅';
          scoreGroup.appendChild(winsBadge);
        }
        const totalEl = document.createElement('span');
        totalEl.className = 'vg-podium-score';
        totalEl.textContent = `🏆 ${cupTotal} ${i18n.t('points')}`;
        scoreGroup.appendChild(totalEl);
      } else {
        const roundEl = document.createElement('span');
        roundEl.className = 'vg-podium-round-pts';
        roundEl.textContent = formatRoundScore(roundScore);

        const deltaEl = document.createElement('span');
        deltaEl.className = 'vg-podium-delta';
        deltaEl.textContent = `+${gained}`;

        const totalEl = document.createElement('span');
        totalEl.className = 'vg-podium-score';
        totalEl.textContent = `🏆 ${cupTotal}`;

        scoreGroup.append(roundEl, deltaEl, totalEl);
      }
    } else {
      const scoreEl = document.createElement('span');
      scoreEl.className = 'vg-podium-score';
      scoreEl.textContent = formatRoundScore(roundScore);
      scoreGroup.appendChild(scoreEl);
    }

    li.append(rankEl, badge, nameEl, scoreGroup);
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
  applyFeedbackPendingDot(feedbackBtn, opts.queuedFeedbackCount ?? 0, i18n);
  feedbackBtn.addEventListener('click', () => opts.onFeedback());

  const homeBtn = document.createElement('button');
  homeBtn.type = 'button';
  homeBtn.className = 'vg-btn vg-btn-ghost';
  homeBtn.dataset.action = 'home';
  homeBtn.textContent = `🏠 ${i18n.t('backToHub')}`;
  homeBtn.addEventListener('click', () => opts.onHome());

  actions.append(primaryBtn, feedbackBtn, homeBtn);
  card.append(list, actions);
  overlay.appendChild(card);
  container.appendChild(overlay);
  return overlay;
}
