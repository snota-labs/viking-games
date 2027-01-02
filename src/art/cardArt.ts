import axeTossCardUrl from '../assets/cards/axe-toss.webp';
import feastGrabCardUrl from '../assets/cards/feast-grab.webp';
import fjordHockeyCardUrl from '../assets/cards/fjord-hockey.webp';
import longboatDrumsCardUrl from '../assets/cards/longboat-drums.webp';
import seaSerpentCardUrl from '../assets/cards/sea-serpent.webp';
import shieldBashCardUrl from '../assets/cards/shield-bash.webp';
import type { GameId } from '../games/types.ts';

export const CARD_ART_URLS: Readonly<Record<GameId, string>> = {
  'sea-serpent': seaSerpentCardUrl,
  'fjord-hockey': fjordHockeyCardUrl,
  'shield-bash': shieldBashCardUrl,
  'longboat-drums': longboatDrumsCardUrl,
  'feast-grab': feastGrabCardUrl,
  'axe-toss': axeTossCardUrl,
};

export function getCardArtUrl(gameId: GameId): string {
  return CARD_ART_URLS[gameId];
}
