import { Capacitor } from '@capacitor/core';
import { Device } from '@capacitor/device';
import { ScreenOrientation } from '@capacitor/screen-orientation';
import { NORSE_ART, getVikingSpec } from '../art/index.ts';
import { NorseAudioEngine, type AmbientScene } from '../engine/audio.ts';
import { FxSystem } from '../engine/fx.ts';
import { NorseHapticsEngine } from '../engine/haptics.ts';
import { InputManager } from '../engine/input.ts';
import { FIXED_DT, FixedTimestepLoop } from '../engine/loop.ts';
import { createRng, type SeededRng } from '../engine/rng.ts';
import { CanvasStage } from '../engine/stage.ts';
import { ViewportGuard } from '../engine/viewportGuard.ts';
import {
  buildCupPlaylist,
  getCompatiblePlayableGames,
  getGameById,
} from '../games/registry.ts';
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  type AnyMiniGame,
  type GameHudState,
  type GameId,
  type RoundResult,
  type SeatConfig,
} from '../games/types.ts';
import {
  detectDeviceLocale,
  detectNativeDeviceLocale,
  getExplicitUrlLocale,
  I18n,
  type Locale,
} from '../i18n/index.ts';
import { applyFeedbackPendingDot, renderFeedbackModal } from '../ui/feedbackModal.ts';
import { renderHubView } from '../ui/hub.ts';
import { mountGameHud, type ActiveHudHandles } from '../ui/hud.ts';
import {
  renderHintOverlay,
  renderPauseOverlay,
  renderPodiumOverlay,
} from '../ui/overlays.ts';
import {
  awardCupRoundPoints,
  getCupLeaderSeats,
  getCupRoundWins,
  type CupSession,
} from './cup.ts';
import {
  captureCanvasSnapshot,
  FeedbackRetryScheduler,
  flushFeedbackQueue,
  getQueuedFeedbackCount,
} from './feedback.ts';
import {
  getAllSoloHighScores,
  getSoloHighScore,
  recordSoloScore,
  type SoloHighScoreResult,
} from './highScores.ts';
import { buildMatchSeats } from './seats.ts';
import { installTestHook, type AppScreen, type TestStateSnapshot } from './testHook.ts';

const HINT_DURATION_SEC = 2.0;

const SCREEN_CHROME_BG: Readonly<Record<'hub' | GameId, string>> = {
  hub: '#2B6CB0',
  'sea-serpent': '#10355E',
  'fjord-hockey': '#113A66',
  'shield-bash': '#144372',
  'longboat-drums': '#113A66',
  'feast-grab': '#4E2C16',
  'axe-toss': '#144372',
  'sled-dash': '#276FAF',
  'rune-run': '#268BB6',
  'puffin-pop': '#2B7CC2',
  'rune-echo': '#22599A',
};

const GAME_AMBIENT_SCENE: Readonly<Record<GameId, AmbientScene>> = {
  'sea-serpent': 'fjord',
  'fjord-hockey': 'alpine',
  'shield-bash': 'alpine',
  'longboat-drums': 'fjord',
  'feast-grab': 'hearth',
  'axe-toss': 'fjord',
  'sled-dash': 'alpine',
  'rune-run': 'fjord',
  'puffin-pop': 'fjord',
  'rune-echo': 'alpine',
};

export class AppController {
  private readonly stage: CanvasStage;
  private readonly uiLayer: HTMLElement;
  private readonly i18n: I18n;
  private readonly audio: NorseAudioEngine;
  private readonly haptics: NorseHapticsEngine;
  private readonly fx: FxSystem;
  private readonly input: InputManager;
  private readonly loop: FixedTimestepLoop;
  private readonly viewportGuard: ViewportGuard;
  private readonly feedbackRetry: FeedbackRetryScheduler;

  private screen: AppScreen = 'hub';
  private selectedHumans = 1;
  private activeGame: AnyMiniGame | null = null;
  private activeGameState: unknown = null;
  private activeSeats: SeatConfig[] = [];
  private activeHumanSeatSet = new Set<number>();
  private activeHumans = 1;
  private activeHud: ActiveHudHandles | null = null;
  private activeOverlay: HTMLElement | null = null;
  private feedbackEl: HTMLElement | null = null;
  private feedbackOrigin: 'hub' | 'paused' | 'podium' | null = null;
  private toastEl: HTMLElement | null = null;
  private toastTimerId: number | null = null;
  private rotatePromptEl: HTMLElement | null = null;
  private rotateTitleEl: HTMLElement | null = null;
  private rotateBodyEl: HTMLElement | null = null;
  private rotateContinueBtn: HTMLButtonElement | null = null;
  private capturedSnapshot = '';
  private hintTimer = 0;
  private roundRng: SeededRng = createRng(1337);
  private currentSeed = 1337;
  private seedOverride: number | null = null;
  private nextAutoSeed = 202601;
  private cup: CupSession | null = null;
  private lastCupRoundAwarded: number[] = [];
  private lastResult: RoundResult | null = null;
  private lastSoloBest: SoloHighScoreResult | null = null;
  private lastHudState: GameHudState = {
    scores: [],
    timeLeftSec: 0,
    totalDurationSec: 0,
    frenzy: false,
  };
  private backdropTimeSec = 0;
  private manualTestLocale = false;

  constructor(canvas: HTMLCanvasElement, uiLayer: HTMLElement) {
    this.stage = new CanvasStage(canvas);
    this.uiLayer = uiLayer;
    this.i18n = new I18n();
    this.audio = new NorseAudioEngine();
    this.haptics = new NorseHapticsEngine();
    this.fx = new FxSystem();
    this.input = new InputManager(this.stage, {
      onPauseRequested: () => {
        if (this.screen === 'playing' || this.screen === 'hint') {
          this.openPause();
        }
      },
      onFirstGesture: () => {
        this.audio.unlock();
      },
    });

    this.loop = new FixedTimestepLoop({
      onFixedStep: (dt) => this.fixedStep(dt),
      onRender: (alpha, frameDt, elapsedSec) => this.renderFrame(alpha, frameDt, elapsedSec),
    });

    document.documentElement.lang = this.i18n.getLocale();
    this.viewportGuard = new ViewportGuard({
      rootEl: canvas.parentElement,
      onSync: this.handleResize,
    });
    this.feedbackRetry = new FeedbackRetryScheduler({
      getQueuedCount: () => getQueuedFeedbackCount(),
      flush: () =>
        flushFeedbackQueue({
          onProgress: () => {
            this.syncFeedbackPendingIndicator();
          },
        }),
      onFlushed: (sentCount, notifyUser) => {
        this.syncFeedbackPendingIndicator();
        if (notifyUser && sentCount > 0 && this.screen !== 'playing' && this.screen !== 'hint') {
          this.showToast(`✓ ${this.i18n.t('feedbackQueuedSent')}`);
        }
      },
    });
    this.feedbackRetry.setVisible(!document.hidden);
    window.addEventListener('languagechange', this.handleLanguageSync);
    window.addEventListener('online', this.handleOnlineFlush);
    document.addEventListener('visibilitychange', this.handleVisibilitySync);
    document.addEventListener('pointerdown', this.handleGlobalGesture, { passive: true });

    this.i18n.onChange(() => {
      this.updateRotatePromptText();
      if (this.screen === 'hub') {
        this.showHub();
      }
    });

    this.mountRotatePrompt();

    installTestHook({
      getState: () => this.getTestSnapshot(),
      setSeed: (seed: number) => {
        if (Number.isFinite(seed)) {
          this.seedOverride = seed >>> 0;
        }
      },
      skipHint: () => {
        if (this.screen === 'hint') {
          this.enterPlaying();
        }
      },
      setLocale: (locale: Locale) => {
        this.manualTestLocale = true;
        this.i18n.setLocale(locale);
      },
      stepFrames: (frames: number) => {
        this.stepDeterministicFrames(frames);
      },
    });

    this.showHub();
    void this.syncDeviceLocale();
    void this.lockNativePhonePortrait();
    void this.tryFlushQueuedFeedback(false);
    this.loop.start();
  }

  private readonly handleResize = (): void => {
    const metrics = this.stage.resize();
    this.activeHud?.syncMetrics(metrics);
    if (metrics.layout === 'portrait' && this.rotatePromptEl) {
      this.rotatePromptEl.classList.remove('is-dismissed');
    }
  };

  private syncChromeBackground(screenKey: 'hub' | GameId): void {
    const color = SCREEN_CHROME_BG[screenKey] ?? '#2B6CB0';
    if (typeof document !== 'undefined') {
      if (document.documentElement) {
        document.documentElement.style.backgroundColor = color;
      }
      if (document.body) {
        document.body.style.backgroundColor = color;
      }
      const themeMeta = document.querySelector('meta[name="theme-color"]');
      if (themeMeta) {
        themeMeta.setAttribute('content', color);
      }
    }
  }

  private mountRotatePrompt(): void {
    const prompt = document.createElement('div');
    prompt.className = 'vg-rotate-prompt';
    prompt.dataset.role = 'rotate-prompt';
    prompt.setAttribute('aria-live', 'polite');

    const card = document.createElement('div');
    card.className = 'vg-rotate-card';

    const icon = document.createElement('div');
    icon.className = 'vg-rotate-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = '📱↻';

    const title = document.createElement('h2');
    title.className = 'vg-rotate-title';

    const body = document.createElement('p');
    body.className = 'vg-rotate-body';

    const continueBtn = document.createElement('button');
    continueBtn.type = 'button';
    continueBtn.className = 'vg-btn vg-btn-secondary vg-rotate-continue';
    continueBtn.dataset.action = 'dismiss-rotate';
    continueBtn.addEventListener('click', () => {
      prompt.classList.add('is-dismissed');
    });

    card.append(icon, title, body, continueBtn);
    prompt.appendChild(card);
    document.body.appendChild(prompt);

    this.rotatePromptEl = prompt;
    this.rotateTitleEl = title;
    this.rotateBodyEl = body;
    this.rotateContinueBtn = continueBtn;
    this.updateRotatePromptText();
  }

  private updateRotatePromptText(): void {
    if (this.rotateTitleEl) this.rotateTitleEl.textContent = this.i18n.t('rotateTitle');
    if (this.rotateBodyEl) this.rotateBodyEl.textContent = this.i18n.t('rotateBody');
    if (this.rotateContinueBtn) this.rotateContinueBtn.textContent = this.i18n.t('rotateContinue');
  }

  private readonly handleLanguageSync = (): void => {
    void this.syncDeviceLocale();
  };

  private readonly handleOnlineFlush = (): void => {
    void this.tryFlushQueuedFeedback(true);
  };

  private readonly handleVisibilitySync = (): void => {
    this.feedbackRetry.setVisible(!document.hidden);
    if (!document.hidden) {
      void this.syncDeviceLocale();
      void this.lockNativePhonePortrait();
      void this.tryFlushQueuedFeedback(true);
    }
  };

  private async lockNativePhonePortrait(): Promise<void> {
    try {
      if (!Capacitor.isNativePlatform()) return;
      let isPhone = false;
      try {
        const info = await Device.getInfo();
        const model = (info.model ?? '').toLowerCase();
        if (model.includes('iphone')) {
          isPhone = true;
        } else if (model.includes('ipad')) {
          isPhone = false;
        } else {
          isPhone = Math.min(window.screen.width, window.screen.height) < 600;
        }
      } catch {
        isPhone = Math.min(window.screen.width, window.screen.height) < 600;
      }
      if (isPhone) {
        await ScreenOrientation.lock({ orientation: 'portrait' });
      }
    } catch {
      // Ignore on environments where native orientation lock is unavailable.
    }
  }

  private syncFeedbackPendingIndicator(): void {
    const count = getQueuedFeedbackCount();
    const buttons = this.uiLayer.querySelectorAll<HTMLButtonElement>(
      '[data-action="open-feedback"]',
    );
    for (const btn of buttons) {
      applyFeedbackPendingDot(btn, count, this.i18n);
    }
  }

  private async tryFlushQueuedFeedback(notifyUser: boolean): Promise<void> {
    await this.feedbackRetry.triggerFlush({
      notifyUser,
      resetBackoff: true,
    });
    this.syncFeedbackPendingIndicator();
  }

  private async syncDeviceLocale(): Promise<void> {
    if (this.manualTestLocale || getExplicitUrlLocale() !== null) return;
    const nativeLocale = await detectNativeDeviceLocale();
    if (this.manualTestLocale || getExplicitUrlLocale() !== null) return;
    if (nativeLocale) {
      this.i18n.setLocale(nativeLocale);
      return;
    }
    this.i18n.setLocale(detectDeviceLocale());
  }

  private readonly handleGlobalGesture = (): void => {
    this.audio.unlock();
  };

  private allocateSeed(): number {
    if (this.seedOverride !== null) {
      const s = this.seedOverride;
      this.seedOverride = null;
      return s;
    }
    this.nextAutoSeed = (this.nextAutoSeed + 7919) >>> 0;
    return this.nextAutoSeed;
  }

  private clearActiveOverlays(): void {
    this.feedbackEl?.remove();
    this.feedbackEl = null;
    this.feedbackOrigin = null;
    this.activeOverlay?.remove();
    this.activeOverlay = null;
  }

  private clearHud(): void {
    this.activeHud?.destroy();
    this.activeHud = null;
  }

  private buildSeats(totalSeats: number, humanCount: number): SeatConfig[] {
    return buildMatchSeats(totalSeats, humanCount);
  }

  private stepDeterministicFrames(frames: number): void {
    if (!Number.isFinite(frames)) return;
    const count = Math.max(0, Math.min(5400, Math.floor(frames)));
    if (count === 0) return;
    for (let i = 0; i < count; i++) {
      if (this.screen !== 'playing') break;
      this.backdropTimeSec += FIXED_DT;
      this.fixedStep(FIXED_DT);
    }
    this.renderFrame(0, 0, this.backdropTimeSec);
    this.loop.resetAccumulator();
  }

  private clearToast(): void {
    this.toastEl?.remove();
    this.toastEl = null;
    if (this.toastTimerId !== null) {
      window.clearTimeout(this.toastTimerId);
      this.toastTimerId = null;
    }
  }

  private showToast(message: string): void {
    this.clearToast();
    const toast = document.createElement('div');
    toast.className = 'vg-toast';
    toast.setAttribute('role', 'status');
    toast.textContent = message;
    document.body.appendChild(toast);
    this.toastEl = toast;
    this.toastTimerId = window.setTimeout(() => {
      toast.remove();
      if (this.toastEl === toast) {
        this.toastEl = null;
      }
      this.toastTimerId = null;
    }, 2400);
  }

  showHub(): void {
    const enteringHub = this.screen !== 'hub';
    this.screen = 'hub';
    this.cup = null;
    this.activeGame = null;
    this.activeGameState = null;
    this.lastResult = null;
    this.syncChromeBackground('hub');
    this.clearActiveOverlays();
    this.clearHud();
    this.input.setActive(false);
    this.audio.setPaused(false);
    this.audio.setActiveGame(null);
    this.audio.setAmbientScene('none');
    this.haptics.setPaused(false);
    this.fx.clear();
    this.viewportGuard.resetViewport({ settle: true });

    const games = getCompatiblePlayableGames(this.selectedHumans);
    const canStartCup = games.length > 0;
    const queuedFeedbackCount = getQueuedFeedbackCount();
    const soloHighScores =
      this.selectedHumans === 1 ? getAllSoloHighScores(games) : undefined;

    renderHubView(
      this.uiLayer,
      {
        games,
        selectedHumans: this.selectedHumans,
        muted: this.audio.isMuted(),
        canStartCup,
        queuedFeedbackCount,
        soloHighScores,
      },
      this.i18n,
      {
        onSelectHumans: (count) => {
          this.audio.unlock();
          this.audio.playUiTap();
          this.haptics.playUiTap();
          this.selectedHumans = Math.max(1, Math.min(4, count));
          this.showHub();
        },
        onLaunchGame: (gameId) => {
          this.audio.unlock();
          this.audio.playUiTap();
          this.haptics.playUiTap();
          this.cup = null;
          this.launchGame(gameId, this.selectedHumans, 'quick');
        },
        onStartCup: (rounds) => {
          this.audio.unlock();
          this.audio.playUiTap();
          this.haptics.playUiTap();
          this.startCup(rounds);
        },
        onToggleMute: () => {
          this.audio.unlock();
          this.audio.toggleMute();
          this.haptics.playUiTap();
          this.showHub();
        },
        onOpenFeedback: () => {
          this.audio.unlock();
          this.audio.playUiTap();
          this.haptics.playUiTap();
          this.openFeedbackModal('hub');
        },
      },
    );

    if (enteringHub && queuedFeedbackCount > 0) {
      void this.tryFlushQueuedFeedback(true);
    }
  }

  private startCup(rounds: 3 | 6): void {
    const seed = this.allocateSeed();
    const playlist = buildCupPlaylist(this.selectedHumans, rounds, createRng(seed));
    if (playlist.length === 0) return;

    this.cup = {
      totalRounds: rounds,
      currentRound: 1,
      playlist,
      totals: [0, 0, 0, 0],
      cupSeats: this.buildSeats(4, this.selectedHumans),
      humanCount: this.selectedHumans,
      history: [],
    };
    this.lastCupRoundAwarded = [];
    const firstGame = playlist[0]!;
    this.launchGame(firstGame.id, this.cup.humanCount, 'cup');
  }

  private launchGame(gameId: GameId, requestedHumans: number, mode: 'quick' | 'cup'): void {
    const game = getGameById(gameId);
    if (!game || !game.implemented) return;

    this.clearActiveOverlays();
    this.clearHud();
    this.clearToast();
    this.uiLayer.innerHTML = '';

    // Clamp active humans for this match WITHOUT mutating the user's Hub selectedHumans
    const clampedHumans = Math.max(1, Math.min(requestedHumans, game.maxHumanPlayers));
    const totalSeats = game.seatCount(clampedHumans, mode);
    const seats = this.buildSeats(totalSeats, clampedHumans);

    const seed = this.allocateSeed();
    this.currentSeed = seed;
    this.roundRng = createRng(seed);
    this.activeGame = game;
    this.activeHumans = clampedHumans;
    this.activeSeats = seats;
    this.activeHumanSeatSet = new Set(
      seats.filter((s) => !s.isBot).map((s) => s.seatIndex),
    );
    this.lastResult = null;
    this.lastSoloBest = null;
    this.fx.clear();

    this.stage.configureLayout(game.inputMode, clampedHumans, game.id, totalSeats);
    this.syncChromeBackground(game.id);
    this.viewportGuard.resetViewport({ settle: true });
    this.input.configure(game.inputMode, clampedHumans, false);
    this.audio.setPaused(false);
    this.audio.setActiveGame(game.id);
    this.audio.setAmbientScene('none');
    this.haptics.setPaused(false);
    this.haptics.resetCooldowns();

    this.activeGameState = game.createInitialState(
      {
        seats,
        seed,
        durationSec: game.defaultDurationSec,
        arena: { width: ARENA_WIDTH, height: ARENA_HEIGHT },
        mode,
      },
      this.roundRng,
    );
    this.lastHudState = game.getHudState(this.activeGameState);

    const cupBanner = this.cup
      ? this.i18n.t('roundOf', {
          current: this.cup.currentRound,
          total: this.cup.totalRounds,
        })
      : undefined;

    const soloBest =
      !this.cup && clampedHumans === 1 && game.soloHighScore
        ? getSoloHighScore(game.id, game.scoreBalanceVersion ?? 1)
        : null;

    this.activeHud = mountGameHud(this.uiLayer, {
      gameId: game.id,
      seats,
      humanCount: clampedHumans,
      inputMode: game.inputMode,
      metrics: this.stage.getMetrics(),
      controlHint: game.controlHint,
      muted: this.audio.isMuted(),
      onMuteChange: (fn) => this.audio.onMuteChange(fn),
      cupBanner,
      cupLeaders: getCupLeaderSeats(this.cup),
      soloBest: soloBest ?? undefined,
      i18n: this.i18n,
      input: this.input,
      onPause: () => this.openPause(),
      onToggleMute: () => {
        this.audio.unlock();
        this.audio.toggleMute();
        this.haptics.playUiTap();
      },
    });
    this.activeHud.update(this.lastHudState);

    this.screen = 'hint';
    this.hintTimer = HINT_DURATION_SEC;
    this.activeOverlay = renderHintOverlay(
      this.uiLayer,
      game,
      clampedHumans,
      this.i18n,
      () => {
        this.audio.unlock();
        this.enterPlaying();
      },
    );
    this.loop.resetAccumulator();
  }

  private enterPlaying(): void {
    if (this.screen !== 'hint') return;
    this.activeOverlay?.remove();
    this.activeOverlay = null;
    this.screen = 'playing';
    this.input.setActive(true);
    this.audio.playEvent({ type: 'horn', kind: 'start' });
    if (this.activeGame) {
      this.audio.setAmbientScene(GAME_AMBIENT_SCENE[this.activeGame.id]);
    }
    this.haptics.setPaused(false);
    this.haptics.handleEvent({ type: 'horn', kind: 'start' });
    this.loop.resetAccumulator();
  }

  private openPause(): void {
    if (!this.activeGame) return;
    if (this.screen !== 'playing' && this.screen !== 'hint') return;

    // Capture clean canvas gameplay frame BEFORE mounting Pause/Feedback overlay
    this.renderFrame(0, 0, this.backdropTimeSec);
    this.capturedSnapshot = captureCanvasSnapshot(this.stage.canvas);

    this.activeOverlay?.remove();
    this.activeOverlay = null;
    this.screen = 'paused';
    this.input.setActive(false);
    this.audio.setPaused(true);
    this.haptics.setPaused(true);
    this.haptics.playUiTap();

    this.mountPauseOverlay();
  }

  private mountPauseOverlay(): void {
    if (!this.activeGame) return;
    this.activeOverlay?.remove();
    this.activeOverlay = renderPauseOverlay(this.uiLayer, {
      gameTitle: this.i18n.t(this.activeGame.titleKey),
      muted: this.audio.isMuted(),
      queuedFeedbackCount: getQueuedFeedbackCount(),
      i18n: this.i18n,
      onResume: () => {
        this.audio.unlock();
        this.audio.setPaused(false);
        this.audio.playUiTap();
        this.haptics.setPaused(false);
        this.haptics.playUiTap();
        this.activeOverlay?.remove();
        this.activeOverlay = null;
        this.screen = 'playing';
        this.input.setActive(true);
        this.loop.resetAccumulator();
      },
      onRestart: () => {
        if (!this.activeGame) return;
        this.audio.unlock();
        this.audio.playUiTap();
        this.haptics.playUiTap();
        this.launchGame(
          this.activeGame.id,
          this.cup ? this.cup.humanCount : this.selectedHumans,
          this.cup ? 'cup' : 'quick',
        );
      },
      onToggleMute: () => {
        this.audio.unlock();
        this.audio.toggleMute();
        this.haptics.playUiTap();
        this.mountPauseOverlay();
      },
      onFeedback: () => {
        this.haptics.playUiTap();
        this.openFeedbackModal('paused');
      },
      onHome: () => {
        this.audio.unlock();
        this.audio.playUiTap();
        this.haptics.playUiTap();
        this.showHub();
      },
    });
  }

  private finishRound(): void {
    if (!this.activeGame || this.activeGameState === null) return;

    // Capture clean canvas gameplay frame BEFORE showing Podium overlay
    this.renderFrame(0, 0, this.backdropTimeSec);
    this.capturedSnapshot = captureCanvasSnapshot(this.stage.canvas);

    const result = this.activeGame.getResults(this.activeGameState);
    this.lastResult = result;
    this.screen = 'podium';
    this.input.setActive(false);
    this.audio.setAmbientScene('none');
    this.haptics.setPaused(false);
    this.activeOverlay?.remove();
    this.activeOverlay = null;

    // Award Viking Cup points (4 / 3 / 2 / 1 by score rank; tied players share higher rank points;
    // unseated Vikings in 2-seat games receive neutral +2 so mixed 2-seat/4-seat Cups stay fair).
    if (this.cup) {
      this.lastCupRoundAwarded = awardCupRoundPoints(this.cup, this.activeGame.id, result);
      this.lastSoloBest = null;
    } else {
      this.lastCupRoundAwarded = [];
      this.lastSoloBest =
        this.activeHumans === 1 && this.activeGame.soloHighScore
          ? recordSoloScore(
              this.activeGame.id,
              result.scores[0] ?? 0,
              this.activeGame.scoreBalanceVersion ?? 1,
            )
          : null;
    }

    const isCupFinal = Boolean(this.cup && this.cup.currentRound >= this.cup.totalRounds);
    const celebrationSeatIndices = isCupFinal
      ? getCupLeaderSeats(this.cup)
      : result.winnerSeatIndices;
    const winnerColors = celebrationSeatIndices.map((idx) => getVikingSpec(idx).color);
    const isTie = celebrationSeatIndices.length > 1;

    this.fx.celebratePodium({ isCupFinal, winnerColors });
    this.audio.playPodiumFanfare({ isCupFinal, isTie });
    this.haptics.playPodiumCelebration(isCupFinal);

    this.mountPodiumOverlay();
  }

  private mountPodiumOverlay(): void {
    if (!this.activeGame || !this.lastResult) return;
    this.activeOverlay?.remove();

    const cupInfo = this.cup
      ? {
          active: true,
          currentRound: this.cup.currentRound,
          totalRounds: this.cup.totalRounds,
          totals: this.cup.totals,
          roundPointsAwarded: this.lastCupRoundAwarded,
          roundWins: getCupRoundWins(this.cup),
          history: this.cup.history,
          isFinalRound: this.cup.currentRound >= this.cup.totalRounds,
        }
      : null;

    this.activeOverlay = renderPodiumOverlay(this.uiLayer, {
      gameTitle: this.i18n.t(this.activeGame.titleKey),
      scoreUnit: this.activeGame.scoreUnit,
      queuedFeedbackCount: getQueuedFeedbackCount(),
      soloBest: this.lastSoloBest,
      seats: cupInfo?.isFinalRound && this.cup ? this.cup.cupSeats : this.activeSeats,
      result: this.lastResult,
      cup: cupInfo,
      i18n: this.i18n,
      onPrimary: () => {
        this.audio.unlock();
        this.audio.playUiTap();
        this.haptics.playUiTap();
        if (this.cup && this.cup.currentRound < this.cup.totalRounds) {
          this.cup.currentRound += 1;
          const nextGame = this.cup.playlist[this.cup.currentRound - 1];
          if (nextGame) {
            this.launchGame(nextGame.id, this.cup.humanCount, 'cup');
            return;
          }
        }
        if (this.cup) {
          this.startCup(this.cup.totalRounds);
          return;
        }
        if (this.activeGame) {
          this.launchGame(this.activeGame.id, this.selectedHumans, 'quick');
        }
      },
      onFeedback: () => {
        this.haptics.playUiTap();
        this.openFeedbackModal('podium');
      },
      onHome: () => {
        this.audio.unlock();
        this.audio.playUiTap();
        this.haptics.playUiTap();
        this.showHub();
      },
    });
  }

  private openFeedbackModal(origin: 'hub' | 'paused' | 'podium'): void {
    if (this.feedbackEl) return;
    if (getQueuedFeedbackCount() > 0) {
      void this.tryFlushQueuedFeedback(true);
    }
    this.feedbackOrigin = origin;
    if (origin !== 'hub') {
      this.activeOverlay?.setAttribute('hidden', 'true');
    }

    const metrics = this.stage.getMetrics();
    const isHub = origin === 'hub';
    const context: Record<string, unknown> = {
      screen: origin,
      gameId: isHub ? 'hub' : (this.activeGame?.id ?? 'hub'),
      locale: this.i18n.getLocale(),
      players: isHub ? this.selectedHumans : this.activeHumans,
      seats: isHub ? 4 : this.activeSeats.length,
      cupActive: Boolean(this.cup),
      viewport: `${metrics.cssWidth}x${metrics.cssHeight}`,
      layout: metrics.layout,
      appVersion: '1.0.0',
    };

    this.feedbackEl = renderFeedbackModal(this.uiLayer, {
      context,
      screenshotPngB64: isHub ? '' : this.capturedSnapshot,
      i18n: this.i18n,
      onSubmitted: () => {
        this.syncFeedbackPendingIndicator();
        this.showToast(`✓ ${this.i18n.t('feedbackThanks')}`);
        if (getQueuedFeedbackCount() > 0) {
          void this.tryFlushQueuedFeedback(false);
        }
      },
      onQueued: () => {
        this.syncFeedbackPendingIndicator();
        this.feedbackRetry.notifyEnqueued();
        this.showToast(`✓ ${this.i18n.t('feedbackQueued')}`);
      },
      onQueueChanged: () => {
        this.syncFeedbackPendingIndicator();
        if (getQueuedFeedbackCount() > 0) {
          this.feedbackRetry.notifyEnqueued();
        }
      },
      onAfterError: () => {
        this.viewportGuard.resetViewport({ settle: true });
      },
      onClose: () => {
        const returnTo = this.feedbackOrigin;
        this.feedbackEl?.remove();
        this.feedbackEl = null;
        this.feedbackOrigin = null;
        // Return strictly to the exact overlay/screen that opened Feedback (never unpause mid-action)
        if (returnTo === 'paused' || returnTo === 'podium') {
          this.activeOverlay?.removeAttribute('hidden');
        }
        this.viewportGuard.resetViewport({ settle: true });
      },
    });
  }

  private fixedStep(dt: number): void {
    if (this.screen === 'hint') {
      this.hintTimer -= dt;
      if (this.hintTimer <= 0) {
        this.enterPlaying();
      }
      return;
    }

    if (this.screen === 'podium') {
      this.fx.update(dt);
      return;
    }

    if (this.screen !== 'playing' || !this.activeGame || this.activeGameState === null) {
      return;
    }

    this.fx.update(dt);
    if (this.fx.consumeHitstop(dt)) {
      return;
    }

    const humanInputs = this.input.consumeStepInputs(this.activeSeats.length, dt);
    const mergedInputs = this.activeSeats.map((seat, i) => {
      if (!seat.isBot) {
        const inp = humanInputs[i]!;
        if (inp.laneDelta) {
          this.haptics.playLaneShift();
        }
        return inp;
      }
      return this.activeGame!.computeBotInput(
        this.activeGameState,
        seat.seatIndex,
        seat.botProfile,
        this.roundRng,
      );
    });

    const res = this.activeGame.step(this.activeGameState, dt, mergedInputs, this.roundRng);
    this.activeGameState = res.state;

    for (const ev of res.events) {
      this.audio.playEvent(ev, this.activeHumanSeatSet);
      this.fx.handleEvent(ev);
    }
    this.haptics.handleEvents(res.events, this.activeHumanSeatSet);

    this.lastHudState = this.activeGame.getHudState(this.activeGameState);
    this.activeHud?.update(this.lastHudState);

    if (res.finished) {
      this.finishRound();
    }
  }

  private renderFrame(alpha: number, frameDt: number, _elapsedSec: number): void {
    if (this.screen !== 'paused') {
      this.backdropTimeSec += frameDt;
    }
    const metrics = this.stage.getMetrics();
    const ctx = this.stage.ctx;

    this.stage.beginFrame();
    NORSE_ART.drawFjordBackdrop(ctx, metrics.cssWidth, metrics.cssHeight, this.backdropTimeSec);

    if (this.activeGame && this.activeGameState !== null && this.screen !== 'hub') {
      const shake = this.fx.getShakeOffset();
      this.stage.beginArena(shake.x, shake.y);
      this.activeGame.render(
        ctx,
        this.activeGameState,
        {
          arenaWidth: ARENA_WIDTH,
          arenaHeight: ARENA_HEIGHT,
          layout: metrics.layout,
          rotatedArena: metrics.rotatedArena,
          timeSec: this.backdropTimeSec,
          alpha,
          locale: this.i18n.getLocale(),
          visibleArena: metrics.visibleArena,
        },
        NORSE_ART,
      );
      this.fx.render(ctx, metrics.rotatedArena);
      this.stage.endArena();
      this.fx.renderScreenConfetti(ctx, metrics.cssWidth, metrics.cssHeight);
    }

    this.stage.markFrameRendered();
  }

  private getTestSnapshot(): TestStateSnapshot {
    return {
      screen: this.screen,
      feedbackOpen: this.feedbackEl !== null,
      feedbackOrigin: this.feedbackOrigin,
      locale: this.i18n.getLocale(),
      muted: this.audio.isMuted(),
      selectedHumans: this.selectedHumans,
      activeGameId: this.activeGame?.id ?? null,
      activeHumans: this.activeHumans,
      scores: this.lastHudState.scores,
      timeLeftSec: this.lastHudState.timeLeftSec,
      totalDurationSec: this.lastHudState.totalDurationSec,
      frenzy: this.lastHudState.frenzy,
      seed: this.currentSeed,
      cup: this.cup
        ? {
            active: true,
            currentRound: this.cup.currentRound,
            totalRounds: this.cup.totalRounds,
            totals: this.cup.totals,
            leaders: getCupLeaderSeats(this.cup),
            completedRounds: this.cup.history.length,
          }
        : null,
      lastResult: this.lastResult,
    };
  }
}
