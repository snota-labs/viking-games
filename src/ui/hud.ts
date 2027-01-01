import { getVikingSpec } from '../art/index.ts';
import type { InputManager } from '../engine/input.ts';
import type { ControlHintSpec, GameHudState, InputMode, SeatConfig } from '../games/types.ts';
import type { I18n } from '../i18n/index.ts';

export interface ActiveHudHandles {
  update(hud: GameHudState): void;
  setLayout(layout: 'landscape' | 'portrait'): void;
  destroy(): void;
}

export function mountGameHud(
  container: HTMLElement,
  opts: {
    seats: readonly SeatConfig[];
    humanCount: number;
    inputMode: InputMode;
    layout: 'landscape' | 'portrait';
    controlHint?: ControlHintSpec;
    muted: boolean;
    onMuteChange(fn: (muted: boolean) => void): () => void;
    cupBanner?: string;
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
  root.dataset.layout = opts.layout;
  root.dataset.humans = String(humanCount);
  root.dataset.inputMode = inputMode;

  // Top HUD bar
  const topBar = document.createElement('div');
  topBar.className = 'vg-hud-top';

  // Left: Score chips
  const scoreRow = document.createElement('div');
  scoreRow.className = 'vg-hud-scores';
  const scoreValueEls: HTMLElement[] = [];

  for (const seat of seats) {
    const spec = getVikingSpec(seat.seatIndex);
    const chip = document.createElement('div');
    chip.className = 'vg-score-chip';
    chip.style.setProperty('--seat-color', spec.color);
    chip.style.setProperty('--seat-text', spec.textOnColor);

    const emb = document.createElement('span');
    emb.className = 'vg-score-emblem';
    emb.textContent = spec.emblemSymbol;

    const val = document.createElement('span');
    val.className = 'vg-score-val';
    val.textContent = '0';
    scoreValueEls.push(val);

    chip.append(emb, val);
    scoreRow.appendChild(chip);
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
      pad.className = `vg-corner-pad ${cornerClasses[i] ?? 'vg-pad-bottom-left'}`;
      pad.dataset.seatPad = String(i);
      pad.style.setProperty('--seat-color', spec.color);
      pad.style.setProperty('--seat-text', spec.textOnColor);
      pad.setAttribute('aria-label', `${i18n.t('humanSeat')} ${i + 1}`);

      const sym = document.createElement('span');
      sym.className = 'vg-pad-symbol';
      sym.textContent = spec.emblemSymbol;

      const label = document.createElement('span');
      label.className = 'vg-pad-label';
      if (humanCount === 1) {
        label.textContent =
          opts.controlHint && opts.controlHint.gesture !== 'tap'
            ? i18n.t(opts.controlHint.hintKey)
            : i18n.t('tapAnywhere');
      } else {
        label.textContent = `P${i + 1}`;
      }

      pad.append(sym, label);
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
  }

  container.appendChild(root);

  return {
    update(hud: GameHudState): void {
      for (let i = 0; i < scoreValueEls.length; i++) {
        const el = scoreValueEls[i];
        if (el) {
          el.textContent = String(hud.scores[i] ?? 0);
        }
      }
      const secs = Math.max(0, Math.ceil(hud.timeLeftSec));
      timerEl.textContent = `${secs}s`;
      timerEl.classList.toggle('is-urgent', secs <= 5);
      frenzyEl.hidden = !hud.frenzy;
    },
    setLayout(layout: 'landscape' | 'portrait'): void {
      root.dataset.layout = layout;
    },
    destroy(): void {
      for (const fn of cleanups) fn();
      root.remove();
    },
  };
}
