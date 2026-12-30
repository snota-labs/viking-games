import './styles.css';
import { AppController } from './app/controller.ts';

function bootstrap(): void {
  const canvas = document.getElementById('game-canvas');
  const uiLayer = document.getElementById('ui-layer');
  if (!(canvas instanceof HTMLCanvasElement) || !(uiLayer instanceof HTMLElement)) {
    throw new Error('Missing required #game-canvas or #ui-layer elements');
  }
  new AppController(canvas, uiLayer);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrap, { once: true });
} else {
  bootstrap();
}
