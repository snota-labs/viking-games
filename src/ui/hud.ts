import { getVikingSpec } from '../art/index.ts';
import type { InputManager } from '../engine/input.ts';
import type { StageMetrics } from '../engine/stage.ts';
import type { ControlHintSpec, GameHudState, GameId, InputMode, SeatConfig } from '../games/types.ts';
import type { I18n } from '../i18n/index.ts';

export interface ActiveHudHandles {
  update(hud: GameHudState): void;
  syncMetrics(metrics: StageMetrics): void;
  destroy(): void;
}

const SVG_NS = 'http://www.w3.org/2000/svg';

function createNorseDrumArt(): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'vg-drum-art');
  svg.setAttribute('viewBox', '0 0 100 100');
  svg.setAttribute('aria-hidden', 'true');

  const add = (tag: string, attrs: Record<string, string>, parent: Element = svg): Element => {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      el.setAttribute(k, v);
    }
    parent.appendChild(el);
    return el;
  };

  // Carved oak outer hoop & seat-colored painted rim
  add('circle', { cx: '50', cy: '50', r: '47', fill: '#8B5224', stroke: '#2C2230', 'stroke-width': '4.5' });
  add('circle', { cx: '50', cy: '50', r: '41', fill: 'var(--seat-color)', stroke: '#2C2230', 'stroke-width': '2.8' });

  // Warm parchment drumhead with stitched inner sound ring
  add('circle', { cx: '50', cy: '50', r: '31.5', fill: '#FFF5DF', stroke: '#2C2230', 'stroke-width': '2.8' });
  add('circle', {
    cx: '50',
    cy: '50',
    r: '25.5',
    fill: 'none',
    stroke: '#D9B37C',
    'stroke-width': '2',
    'stroke-dasharray': '5 4',
  });

  // 8 decorative Nordic rope-lacing pegs around the hoop
  for (let i = 0; i < 8; i++) {
    const angle = (i * Math.PI) / 4;
    const x1 = 50 + Math.cos(angle) * 32.5;
    const y1 = 50 + Math.sin(angle) * 32.5;
    const x2 = 50 + Math.cos(angle) * 43;
    const y2 = 50 + Math.sin(angle) * 43;
    add('line', {
      x1: x1.toFixed(1),
      y1: y1.toFixed(1),
      x2: x2.toFixed(1),
      y2: y2.toFixed(1),
      stroke: '#FFF7E6',
      'stroke-width': '3.2',
      'stroke-linecap': 'round',
    });
    const studX = 50 + Math.cos(angle) * 38.5;
    const studY = 50 + Math.sin(angle) * 38.5;
    add('circle', {
      cx: studX.toFixed(1),
      cy: studY.toFixed(1),
      r: '3.1',
      fill: '#F6C343',
      stroke: '#2C2230',
      'stroke-width': '1.6',
    });
  }

  // Wooden drumsticks held from the player's side (handles at bottom, beaters striking upward onto the drumhead)
  const leftStick = add('g', { class: 'vg-drum-stick vg-drum-stick-l' });
  add('line', { x1: '20', y1: '81', x2: '41', y2: '53', stroke: '#2C2230', 'stroke-width': '7', 'stroke-linecap': 'round' }, leftStick);
  add('line', { x1: '20', y1: '81', x2: '41', y2: '53', stroke: '#E0A45A', 'stroke-width': '3.6', 'stroke-linecap': 'round' }, leftStick);
  add('circle', { cx: '42', cy: '51', r: '4.6', fill: '#F6C343', stroke: '#2C2230', 'stroke-width': '2' }, leftStick);

  const rightStick = add('g', { class: 'vg-drum-stick vg-drum-stick-r' });
  add('line', { x1: '80', y1: '81', x2: '59', y2: '53', stroke: '#2C2230', 'stroke-width': '7', 'stroke-linecap': 'round' }, rightStick);
  add('line', { x1: '80', y1: '81', x2: '59', y2: '53', stroke: '#F4E6C8', 'stroke-width': '3.6', 'stroke-linecap': 'round' }, rightStick);
  add('circle', { cx: '58', cy: '51', r: '4.6', fill: '#9CDCF4', stroke: '#2C2230', 'stroke-width': '2' }, rightStick);

  return svg;
}

export function mountGameHud(
  container: HTMLElement,
  opts: {
    gameId?: GameId;
    seats: readonly SeatConfig[];
    humanCount: number;
    inputMode: InputMode;
    metrics: StageMetrics;
    controlHint?: ControlHintSpec;
    muted: boolean;
    onMuteChange(fn: (muted: boolean) => void): () => void;
    cupBanner?: string;
    cupLeaders?: readonly number[];
    soloBest?: number;
    i18n: I18n;
    input: InputManager;
    onPause(): void;
    onToggleMute(): void;
  },
): ActiveHudHandles {
  const { seats, humanCount, inputMode, i18n, input } = opts;
  const cleanups: (() => void)[] = [];

  const root = document.createElement('div');
  root.className = 'vg-hud-root';
  root.dataset.layout = opts.metrics.layout;
  root.dataset.humans = String(humanCount);
  root.dataset.inputMode = inputMode;
  if (opts.gameId) {
    root.dataset.game = opts.gameId;
  }

  const syncJoystickPositions = (metrics: StageMetrics): void => {
    if (inputMode !== 'drag-free' || metrics.layout !== 'portrait') {
      root.style.removeProperty('--vg-joy-bottom-cy');
      root.style.removeProperty('--vg-joy-top-cy');
      return;
    }

    const padSize = humanCount === 1 ? 100 : 84;
    const halfPad = padSize / 2;
    const boardTop = metrics.contentRect.y;
    const boardBottom = metrics.contentRect.y + metrics.contentRect.height;

    // Center bottom joystick(s) evenly between the bottom wooden board rim and the bottom edge of the screen
    const visualBottom = metrics.cssHeight - Math.min(metrics.safeInsets.bottom * 0.4, 14);
    const minBottomCy = boardBottom + halfPad + 5;
    const maxBottomCy = metrics.cssHeight - Math.max(8, Math.round(metrics.safeInsets.bottom * 0.45)) - halfPad;
    const idealBottomCy = (boardBottom + visualBottom) / 2;
    const bottomCy =
      minBottomCy <= maxBottomCy
        ? Math.max(minBottomCy, Math.min(maxBottomCy, idealBottomCy))
        : (minBottomCy + maxBottomCy) / 2;
    root.style.setProperty('--vg-joy-bottom-cy', `${bottomCy.toFixed(1)}px`);

    // Center top joystick(s) (2P–4P portrait) evenly between the top HUD clearance and the top wooden board rim
    if (humanCount >= 2) {
      const hudClearY =
        (humanCount === 2
          ? metrics.cssWidth <= 520
            ? opts.cupBanner
              ? 72
              : 62
            : 66
          : metrics.cssWidth <= 520
            ? 48
            : 58) + metrics.safeInsets.top;
      const minTopCy = hudClearY + halfPad + 2;
      const maxTopCy = boardTop - halfPad - 5;
      const idealTopCy = (hudClearY + boardTop) / 2;
      const topCy =
        minTopCy <= maxTopCy
          ? Math.max(minTopCy, Math.min(maxTopCy, idealTopCy))
          : Math.max(minTopCy, (hudClearY + boardTop) / 2);
      root.style.setProperty('--vg-joy-top-cy', `${topCy.toFixed(1)}px`);
    } else {
      root.style.removeProperty('--vg-joy-top-cy');
    }
  };
  syncJoystickPositions(opts.metrics);

  // Top HUD bar
  const topBar = document.createElement('div');
  topBar.className = 'vg-hud-top';

  // Left: Score chips
  const scoreRow = document.createElement('div');
  scoreRow.className = 'vg-hud-scores';
  const scoreValueEls: HTMLElement[] = [];
  const scoreChipEls: HTMLElement[] = [];
  const cupLeaderSet = new Set(opts.cupLeaders ?? []);

  for (const seat of seats) {
    const spec = getVikingSpec(seat.seatIndex);
    const chip = document.createElement('div');
    const isCupLeader = cupLeaderSet.has(seat.seatIndex);
    chip.className = `vg-score-chip${isCupLeader ? ' is-cup-leader' : ''}`;
    chip.style.setProperty('--seat-color', spec.color);
    chip.style.setProperty('--seat-text', spec.textOnColor);
    if (isCupLeader) {
      chip.dataset.cupLeader = 'true';
      chip.title = i18n.t('cupLeader');
      const crown = document.createElement('span');
      crown.className = 'vg-leader-crown';
      crown.setAttribute('aria-hidden', 'true');
      crown.textContent = '👑';
      chip.appendChild(crown);
    }

    const emb = document.createElement('span');
    emb.className = 'vg-score-emblem';
    emb.textContent = spec.emblemSymbol;

    const val = document.createElement('span');
    val.className = 'vg-score-val';
    val.textContent = '0';
    scoreValueEls.push(val);
    scoreChipEls.push(chip);

    chip.append(emb, val);
    scoreRow.appendChild(chip);
  }

  let soloBestEl: HTMLElement | null = null;
  let soloBestValEl: HTMLElement | null = null;
  const initialSoloBest =
    typeof opts.soloBest === 'number' && opts.soloBest > 0 ? opts.soloBest : null;
  let liveBestShown = initialSoloBest ?? 0;

  if (initialSoloBest !== null) {
    const bestPill = document.createElement('div');
    bestPill.className = 'vg-hud-best-pill';
    bestPill.dataset.role = 'hud-best';
    const label = i18n.t('personalBest', { score: initialSoloBest });
    bestPill.title = label;
    bestPill.setAttribute('aria-label', label);

    const icon = document.createElement('span');
    icon.className = 'vg-hud-best-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = '🏆';

    const val = document.createElement('span');
    val.className = 'vg-hud-best-val';
    val.textContent = String(initialSoloBest);

    bestPill.append(icon, val);
    scoreRow.appendChild(bestPill);
    soloBestEl = bestPill;
    soloBestValEl = val;
  }

  // Center: Timer + optional Cup/Frenzy badge
  const timerWrap = document.createElement('div');
  timerWrap.className = 'vg-hud-timer-wrap';

  const timerEl = document.createElement('div');
  timerEl.className = 'vg-hud-timer';
  timerEl.textContent = '00';
  timerWrap.appendChild(timerEl);

  if (opts.cupBanner) {
    const cupEl = document.createElement('div');
    cupEl.className = 'vg-hud-cup-pill';
    cupEl.textContent = opts.cupBanner;
    timerWrap.appendChild(cupEl);
  }

  const frenzyEl = document.createElement('div');
  frenzyEl.className = 'vg-frenzy-pill';
  frenzyEl.textContent = i18n.t('frenzyBanner');
  frenzyEl.hidden = true;
  timerWrap.appendChild(frenzyEl);

  // Right: Mute + Pause buttons
  const actionRow = document.createElement('div');
  actionRow.className = 'vg-hud-actions';

  const muteBtn = document.createElement('button');
  muteBtn.type = 'button';
  muteBtn.className = 'vg-hud-btn';
  muteBtn.dataset.action = 'hud-mute';
  const updateMuteVisual = (muted: boolean): void => {
    muteBtn.setAttribute('aria-label', muted ? i18n.t('soundOff') : i18n.t('soundOn'));
    muteBtn.setAttribute('aria-pressed', String(muted));
    muteBtn.textContent = muted ? '🔇' : '🔊';
  };
  updateMuteVisual(opts.muted);
  cleanups.push(opts.onMuteChange(updateMuteVisual));
  muteBtn.addEventListener('click', () => {
    opts.onToggleMute();
  });

  const pauseBtn = document.createElement('button');
  pauseBtn.type = 'button';
  pauseBtn.className = 'vg-hud-btn vg-hud-pause';
  pauseBtn.dataset.action = 'pause';
  pauseBtn.setAttribute('aria-label', i18n.t('pauseTitle'));
  pauseBtn.textContent = '⏸';
  pauseBtn.addEventListener('click', () => opts.onPause());

  actionRow.append(muteBtn, pauseBtn);
  topBar.append(scoreRow, timerWrap, actionRow);
  root.appendChild(topBar);

  // Dedicated touch pads for one-button games (2P switches to opposite short ends in portrait)
  if (inputMode === 'one-button') {
    const isDrumGame = opts.gameId === 'longboat-drums';
    const cornerClasses =
      humanCount === 1
        ? ['vg-pad-bottom-center']
        : humanCount === 2
          ? ['vg-pad-2p-p1', 'vg-pad-2p-p2']
          : ['vg-pad-bottom-left', 'vg-pad-bottom-right', 'vg-pad-top-left', 'vg-pad-top-right'];

    for (let i = 0; i < humanCount; i++) {
      const spec = getVikingSpec(i);
      const pad = document.createElement('button');
      pad.type = 'button';
      pad.className = `vg-corner-pad ${isDrumGame ? 'vg-drum-pad ' : ''}${cornerClasses[i] ?? 'vg-pad-bottom-left'}`;
      pad.dataset.seatPad = String(i);
      pad.style.setProperty('--seat-color', spec.color);
      pad.style.setProperty('--seat-text', spec.textOnColor);
      pad.setAttribute('aria-label', `${i18n.t('humanSeat')} ${i + 1}`);

      if (isDrumGame) {
        pad.appendChild(createNorseDrumArt());

        const badge = document.createElement('span');
        badge.className = 'vg-drum-emblem';
        badge.textContent = spec.emblemSymbol;
        pad.appendChild(badge);

        const label = document.createElement('span');
        label.className = humanCount === 1 ? 'vg-drum-ribbon' : 'vg-drum-seat-tag';
        if (humanCount === 1) {
          label.textContent =
            opts.controlHint &&
            (opts.controlHint.gesture !== 'tap' || opts.controlHint.hintKey !== 'hintTap')
              ? i18n.t(opts.controlHint.hintKey)
              : i18n.t('tapAnywhere');
        } else {
          label.textContent = `P${i + 1}`;
        }
        pad.appendChild(label);
      } else {
        const sym = document.createElement('span');
        sym.className = 'vg-pad-symbol';
        sym.textContent = spec.emblemSymbol;

        const label = document.createElement('span');
        label.className = 'vg-pad-label';
        if (humanCount === 1) {
          label.textContent =
            opts.controlHint &&
            (opts.controlHint.gesture !== 'tap' || opts.controlHint.hintKey !== 'hintTap')
              ? i18n.t(opts.controlHint.hintKey)
              : i18n.t('tapAnywhere');
        } else {
          label.textContent = `P${i + 1}`;
        }

        pad.append(sym, label);
      }
      root.appendChild(pad);
      cleanups.push(input.bindSeatButton(i, pad));
    }
  } else if (inputMode === 'drag-free') {
    // Dedicated 360° circular joystick pads (1P bottom-center; 2P opposite ends in portrait / left-right in landscape; 3-4P corners)
    const zoneClasses =
      humanCount === 1
        ? ['vg-joy-zone-1p']
        : humanCount === 2
          ? ['vg-joy-zone-p1', 'vg-joy-zone-p2']
          : ['vg-joy-zone-bl', 'vg-joy-zone-br', 'vg-joy-zone-tl', 'vg-joy-zone-tr'];

    for (let i = 0; i < humanCount; i++) {
      const spec = getVikingSpec(i);
      const zone = document.createElement('div');
      zone.className = `vg-joy-zone ${zoneClasses[i] ?? 'vg-joy-zone-p1'}`;
      zone.style.setProperty('--seat-color', spec.color);
      zone.style.setProperty('--seat-text', spec.textOnColor);

      const pad = document.createElement('div');
      pad.className = 'vg-joy-pad';
      pad.dataset.seatJoystick = String(i);
      pad.setAttribute('role', 'slider');
      pad.setAttribute('aria-label', `${i18n.t('humanSeat')} ${i + 1}`);

      const arrows: readonly [string, string][] = [
        ['n', '▲'],
        ['e', '▶'],
        ['s', '▼'],
        ['w', '◀'],
      ];
      for (const [dir, glyph] of arrows) {
        const arrow = document.createElement('span');
        arrow.className = `vg-joy-arrow vg-joy-arrow-${dir}`;
        arrow.setAttribute('aria-hidden', 'true');
        arrow.textContent = glyph;
        pad.appendChild(arrow);
      }

      const knob = document.createElement('div');
      knob.className = 'vg-joy-knob';
      knob.textContent = spec.emblemSymbol;
      pad.appendChild(knob);

      zone.appendChild(pad);
      root.appendChild(zone);
      cleanups.push(input.bindSeatJoystick(i, pad, knob));
    }
  } else if (inputMode === 'swipe-lanes') {
    const spec = getVikingSpec(0);
    const laneBar = document.createElement('div');
    laneBar.className = 'vg-lane-controls';
    laneBar.style.setProperty('--seat-color', spec.color);
    laneBar.style.setProperty('--seat-text', spec.textOnColor);

    const makeLaneBtn = (
      action: 'left' | 'jump' | 'right',
      glyph: string,
      ariaKey: 'laneLeftAria' | 'laneJumpAria' | 'laneRightAria',
      extraClass: string,
    ): HTMLButtonElement => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `vg-lane-btn ${extraClass}`;
      btn.dataset.laneAction = action;
      if (action === 'jump') {
        btn.dataset.seatPad = '0';
      }
      btn.setAttribute('aria-label', i18n.t(ariaKey));
      btn.textContent = glyph;
      cleanups.push(input.bindLaneActionButton(0, action, btn));
      return btn;
    };

    const leftBtn = makeLaneBtn('left', '◀', 'laneLeftAria', 'vg-lane-btn-side');
    const jumpBtn = makeLaneBtn('jump', '▲', 'laneJumpAria', 'vg-lane-btn-jump');
    const rightBtn = makeLaneBtn('right', '▶', 'laneRightAria', 'vg-lane-btn-side');

    laneBar.append(leftBtn, jumpBtn, rightBtn);
    root.appendChild(laneBar);
  }

  container.appendChild(root);

  let initializedScores = false;
  const prevScores = new Array<number>(scoreValueEls.length).fill(0);

  return {
    update(hud: GameHudState): void {
      const showTargetSuffix =
        typeof hud.targetScore === 'number' && hud.targetScore >= 2 && hud.targetScore <= 10;
      const targetSuffix = showTargetSuffix ? `/${hud.targetScore}` : '';
      for (let i = 0; i < scoreValueEls.length; i++) {
        const el = scoreValueEls[i];
        const nextVal = hud.scores[i] ?? 0;
        if (el) {
          el.textContent = `${nextVal}${targetSuffix}`;
        }
        if (initializedScores && nextVal > (prevScores[i] ?? 0)) {
          const chip = scoreChipEls[i];
          if (chip) {
            chip.classList.remove('is-score-pop');
            // Force reflow only on score change so repeated rapid scores re-trigger cleanly
            void chip.offsetWidth;
            chip.classList.add('is-score-pop');
          }
        }
        prevScores[i] = nextVal;
      }
      if (soloBestEl && soloBestValEl && initialSoloBest !== null) {
        const p1Score = hud.scores[0] ?? 0;
        const beaten = p1Score > initialSoloBest;
        const displayBest = beaten ? p1Score : initialSoloBest;
        if (displayBest !== liveBestShown) {
          liveBestShown = displayBest;
          soloBestValEl.textContent = String(displayBest);
          const nextLabel = i18n.t('personalBest', { score: displayBest });
          soloBestEl.title = nextLabel;
          soloBestEl.setAttribute('aria-label', nextLabel);
        }
        soloBestEl.classList.toggle('is-new-best', beaten);
      }
      initializedScores = true;
      const secs = Math.max(0, Math.ceil(hud.timeLeftSec));
      timerEl.textContent = `${secs}s`;
      timerEl.classList.toggle('is-urgent', secs <= 5);
      frenzyEl.textContent =
        hud.frenzyKind === 'sprint'
          ? i18n.t('frenzySprintBanner')
          : i18n.t('frenzyBanner');
      frenzyEl.hidden = !hud.frenzy;
    },
    syncMetrics(metrics: StageMetrics): void {
      root.dataset.layout = metrics.layout;
      syncJoystickPositions(metrics);
    },
    destroy(): void {
      for (const fn of cleanups) fn();
      root.remove();
    },
  };
}
