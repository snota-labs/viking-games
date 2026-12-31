import { NORSE_ART, VIKING_CHARACTERS } from '../art/index.ts';
import type { AnyMiniGame, GameId } from '../games/types.ts';
import type { I18n } from '../i18n/index.ts';

export interface HubViewState {
  games: readonly AnyMiniGame[];
  selectedHumans: number;
  muted: boolean;
  canStartCup: boolean;
}

export interface HubHandlers {
  onSelectHumans(count: number): void;
  onLaunchGame(gameId: GameId): void;
  onStartCup(rounds: 3 | 6): void;
  onToggleMute(): void;
  onOpenFeedback(): void;
}

export function renderHubView(
  container: HTMLElement,
  state: HubViewState,
  i18n: I18n,
  handlers: HubHandlers,
): void {
  container.innerHTML = '';

  const root = document.createElement('div');
  root.className = 'vg-hub';
  root.dataset.screen = 'hub';

  // Top Header Bar
  const header = document.createElement('header');
  header.className = 'vg-hub-header';

  const brand = document.createElement('div');
  brand.className = 'vg-brand';
  const title = document.createElement('h1');
  title.className = 'vg-title';
  title.textContent = i18n.t('appTitle');
  const subtitle = document.createElement('p');
  subtitle.className = 'vg-subtitle';
  subtitle.textContent = i18n.t('appSubtitle');
  brand.append(title, subtitle);

  const controls = document.createElement('div');
  controls.className = 'vg-top-controls';

  // Audio mute button
  const muteBtn = document.createElement('button');
  muteBtn.type = 'button';
  muteBtn.className = `vg-icon-btn${state.muted ? ' is-muted' : ''}`;
  muteBtn.dataset.action = 'toggle-mute';
  muteBtn.setAttribute('aria-pressed', String(state.muted));
  muteBtn.textContent = state.muted ? `🔇 ${i18n.t('soundOff')}` : `🔊 ${i18n.t('soundOn')}`;
  muteBtn.addEventListener('click', () => handlers.onToggleMute());

  // Hub Feedback button (1-tap direct access from Home)
  const feedbackBtn = document.createElement('button');
  feedbackBtn.type = 'button';
  feedbackBtn.className = 'vg-icon-btn';
  feedbackBtn.dataset.action = 'open-feedback';
  feedbackBtn.textContent = `💬 ${i18n.t('feedbackButton')}`;
  feedbackBtn.addEventListener('click', () => handlers.onOpenFeedback());

  controls.append(muteBtn, feedbackBtn);
  header.append(brand, controls);
  root.appendChild(header);

  // Seat Selector + Viking Cup Banner
  const setupRow = document.createElement('section');
  setupRow.className = 'vg-setup-row';

  // 1P-4P seat selector
  const seatCard = document.createElement('div');
  seatCard.className = 'vg-wood-card vg-seat-card';

  const seatHeader = document.createElement('div');
  seatHeader.className = 'vg-card-row';
  const seatLabel = document.createElement('span');
  seatLabel.className = 'vg-section-label';
  seatLabel.textContent = i18n.t('playersLabel');

  const countGroup = document.createElement('div');
  countGroup.className = 'vg-segmented';
  for (let n = 1; n <= 4; n++) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `vg-seg-btn${state.selectedHumans === n ? ' is-active' : ''}`;
    btn.dataset.players = String(n);
    btn.textContent = `${n}P`;
    btn.setAttribute('aria-pressed', String(state.selectedHumans === n));
    btn.addEventListener('click', () => handlers.onSelectHumans(n));
    countGroup.appendChild(btn);
  }
  seatHeader.append(seatLabel, countGroup);

  const seatPills = document.createElement('div');
  seatPills.className = 'vg-seat-pills';
  for (let i = 0; i < 4; i++) {
    const spec = VIKING_CHARACTERS[i]!;
    const isHuman = i < state.selectedHumans;
    const pill = document.createElement('div');
    pill.className = `vg-seat-pill${isHuman ? ' is-human' : ' is-bot'}`;
    pill.dataset.seat = String(i);
    pill.style.setProperty('--seat-color', spec.color);
    pill.style.setProperty('--seat-text', spec.textOnColor);
    pill.setAttribute(
      'aria-label',
      isHuman ? `${i18n.t('humanSeat')} ${i + 1}` : `${i18n.t('botSeat')} ${i + 1}`,
    );

    const avatar = document.createElement('canvas');
    avatar.className = 'vg-seat-avatar';
    avatar.width = 72;
    avatar.height = 72;
    avatar.setAttribute('aria-hidden', 'true');
    const actx = avatar.getContext('2d');
    if (actx) {
      NORSE_ART.drawVikingAvatar(actx, {
        x: 36,
        y: 42,
        radius: 24,
        seatIndex: i,
        mood: isHuman ? 'happy' : 'focused',
        showShadow: false,
        showEmblem: true,
      });
    }
    pill.appendChild(avatar);

    if (!isHuman) {
      const botTag = document.createElement('span');
      botTag.className = 'vg-seat-bot-badge';
      botTag.setAttribute('aria-hidden', 'true');
      botTag.textContent = '🤖';
      pill.appendChild(botTag);
    }

    seatPills.appendChild(pill);
  }
  seatCard.append(seatHeader, seatPills);

  // Viking Cup Panel
  const cupCard = document.createElement('div');
  cupCard.className = 'vg-wood-card vg-cup-card';
  const cupTitle = document.createElement('div');
  cupTitle.className = 'vg-cup-title';
  cupTitle.textContent = `🏆 ${i18n.t('cupTitle')}`;
  const cupBtns = document.createElement('div');
  cupBtns.className = 'vg-cup-actions';

  const cup3 = document.createElement('button');
  cup3.type = 'button';
  cup3.className = 'vg-btn vg-btn-gold';
  cup3.dataset.cup = '3';
  cup3.disabled = !state.canStartCup;
  cup3.textContent = i18n.t('cup3');
  cup3.addEventListener('click', () => handlers.onStartCup(3));

  const cup6 = document.createElement('button');
  cup6.type = 'button';
  cup6.className = 'vg-btn vg-btn-primary';
  cup6.dataset.cup = '6';
  cup6.disabled = !state.canStartCup;
  cup6.textContent = i18n.t('cup6');
  cup6.addEventListener('click', () => handlers.onStartCup(6));

  cupBtns.append(cup3, cup6);
  cupCard.append(cupTitle, cupBtns);

  setupRow.append(seatCard, cupCard);
  root.appendChild(setupRow);

  // Games Grid (shows only mini-games compatible with the selected player count)
  const visibleGames = state.games.filter((g) => state.selectedHumans <= g.maxHumanPlayers);
  const grid = document.createElement('section');
  grid.className = 'vg-game-grid';
  grid.dataset.count = String(visibleGames.length);

  for (const game of visibleGames) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = `vg-game-card${game.implemented ? ' is-playable' : ' is-coming-soon'}`;
    card.dataset.gameId = game.id;
    card.style.setProperty('--card-accent', game.accentColor);
    if (!game.implemented) {
      card.setAttribute('aria-disabled', 'true');
      card.disabled = true;
    } else {
      card.addEventListener('click', () => handlers.onLaunchGame(game.id));
    }

    // Procedural Canvas thumbnail
    const thumbWrap = document.createElement('div');
    thumbWrap.className = 'vg-card-thumb-wrap';
    const thumb = document.createElement('canvas');
    thumb.className = 'vg-card-thumb';
    thumb.width = 240;
    thumb.height = 120;
    const tctx = thumb.getContext('2d');
    if (tctx) {
      if (game.renderCardArt) {
        game.renderCardArt(tctx, thumb.width, thumb.height, NORSE_ART);
      } else {
        NORSE_ART.drawFjordBackdrop(tctx, thumb.width, thumb.height, 0);
      }
    }
    thumbWrap.appendChild(thumb);

    // Player count badge (highlighted when current Hub player count exceeds game max)
    const playerBadge = document.createElement('span');
    const clampedByPlayers = state.selectedHumans > game.maxHumanPlayers;
    playerBadge.className = `vg-player-badge${clampedByPlayers ? ' is-clamped' : ''}`;
    playerBadge.textContent =
      game.maxHumanPlayers === 1 ? '1P' : `1–${game.maxHumanPlayers}P`;
    thumbWrap.appendChild(playerBadge);

    if (!game.implemented) {
      const soonBadge = document.createElement('span');
      soonBadge.className = 'vg-soon-badge';
      soonBadge.textContent = i18n.t('comingSoon');
      thumbWrap.appendChild(soonBadge);
    }

    const body = document.createElement('div');
    body.className = 'vg-card-body';
    const name = document.createElement('div');
    name.className = 'vg-card-title';
    name.textContent = i18n.t(game.titleKey);
    const desc = document.createElement('div');
    desc.className = 'vg-card-desc';
    desc.textContent = i18n.t(game.descKey);
    body.append(name, desc);

    card.append(thumbWrap, body);
    grid.appendChild(card);
  }

  root.appendChild(grid);
  container.appendChild(root);
}
