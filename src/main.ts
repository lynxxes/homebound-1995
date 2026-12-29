import '@fontsource/press-start-2p/400.css';
import '@fontsource/silkscreen/400.css';
import '@fontsource/silkscreen/700.css';
import './styles.css';

import { BattleScene, type BattleVictoryResult } from './battle/BattleScene';
import { AudioManager } from './audio/AudioManager';
import { resolveBaseUrl } from './engine/AssetUrl';
import { InputManager } from './engine/InputManager';
import { VIRTUAL_HEIGHT, VIRTUAL_WIDTH } from './engine/Palette';
import { SaveManager, type SaveSlotData } from './engine/SaveManager';
import { SpriteCache } from './engine/SpriteCache';
import { TouchControls } from './input/TouchControls';
import { TitleScreen } from './ui/TitleScreen';
import type { BattleLaunchSpec } from './world/MapTypes';
import { OverworldScene } from './world/OverworldScene';

type ActiveScene = 'title' | 'overworld' | 'battle';

/**
 * HOMEBOUND (1995) — Bootloader, Integer Canvas Scaler (480x270), & 60 FPS Game Loop
 */
function bootstrap(): void {
  const appRoot = document.getElementById('app');
  const stageFrame = document.getElementById('stage-frame');
  const touchRoot = document.getElementById('touch-controls');
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
  if (!canvas || !appRoot || !stageFrame) {
    throw new Error('Missing #app, #stage-frame, or #game-canvas element.');
  }

  canvas.width = VIRTUAL_WIDTH;
  canvas.height = VIRTUAL_HEIGHT;

  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) {
    throw new Error('2D Canvas context is unavailable.');
  }
  ctx.imageSmoothingEnabled = false;

  // Shared core engine systems
  const input = new InputManager(canvas);
  const audio = new AudioManager();
  const saves = new SaveManager();
  const sprites = new SpriteCache();

  let touchControls: TouchControls | null = null;

  // Strict integer scaling on desktop & itch.io embeds (1x, 2x = 960x540, 3x, 4x = 1080p)
  // and crisp aspect-preserving 16:9 pixelated fit inside #stage-frame on mobile handheld screens.
  const applyCanvasScale = (): void => {
    const vw = stageFrame.clientWidth || document.documentElement.clientWidth || window.innerWidth;
    const vh = stageFrame.clientHeight || document.documentElement.clientHeight || window.innerHeight;
    const fitScale = Math.min(vw / VIRTUAL_WIDTH, vh / VIRTUAL_HEIGHT);
    const isMobileHandheld = Boolean(touchControls?.isVisible());

    if (!isMobileHandheld && fitScale >= 1) {
      const intScale = Math.max(1, Math.floor(fitScale));
      canvas.style.width = `${VIRTUAL_WIDTH * intScale}px`;
      canvas.style.height = `${VIRTUAL_HEIGHT * intScale}px`;
    } else if (isMobileHandheld && fitScale >= 2) {
      const intScale = Math.floor(fitScale);
      canvas.style.width = `${VIRTUAL_WIDTH * intScale}px`;
      canvas.style.height = `${VIRTUAL_HEIGHT * intScale}px`;
    } else {
      canvas.style.width = `${Math.max(1, Math.floor(VIRTUAL_WIDTH * fitScale))}px`;
      canvas.style.height = `${Math.max(1, Math.floor(VIRTUAL_HEIGHT * fitScale))}px`;
    }
    ctx.imageSmoothingEnabled = false;
  };

  if (touchRoot) {
    touchControls = new TouchControls({
      appRoot,
      container: touchRoot,
      input,
      audio,
      onLayoutChange: () => {
        window.requestAnimationFrame(applyCanvasScale);
      },
    });
  }

  applyCanvasScale();
  window.addEventListener('resize', applyCanvasScale);
  window.addEventListener('orientationchange', () => {
    window.setTimeout(applyCanvasScale, 60);
  });
  document.addEventListener('fullscreenchange', applyCanvasScale);

  let activeScene: ActiveScene = 'title';

  const battle = new BattleScene(input, audio, saves, sprites);

  const launchBattle = (spec: BattleLaunchSpec): void => {
    battle.startEncounter(
      spec.enemyId,
      {
        onVictory: (result: BattleVictoryResult) => {
          activeScene = 'overworld';
          overworld.onBattleCompleted(result, spec);
        },
        onRewind: () => {
          const slot = saves.getActiveSlot();
          const reloaded = slot ? saves.loadSlot(slot) : null;
          if (reloaded) {
            overworld.loadFromSave(reloaded, false);
          } else {
            saves.healActiveParty();
          }
          activeScene = 'overworld';
        },
        onReturnTitle: () => {
          saves.ejectActiveTape();
          activeScene = 'title';
          titleScreen.resetToMain();
        },
      },
      { cueId: spec.cueId }
    );
    activeScene = 'battle';
  };

  const overworld = new OverworldScene(
    input,
    audio,
    saves,
    () => {
      activeScene = 'title';
      titleScreen.resetToMain();
    },
    {
      sprites,
      onStartBattle: launchBattle,
      getTouchControlsMode: () => touchControls?.getMode() ?? 'auto',
      onCycleTouchControlsMode: () => touchControls?.cycleMode() ?? 'auto',
      isTouchControlsVisible: () => Boolean(touchControls?.isVisible()),
    }
  );

  const titleScreen = new TitleScreen(
    input,
    audio,
    saves,
    (save: SaveSlotData, isNewTape: boolean) => {
      overworld.loadFromSave(save, isNewTape);
      activeScene = 'overworld';
    }
  );

  // Focus canvas so Arrow/WASD/Z/X/C work immediately (including inside itch.io iframes)
  canvas.focus({ preventScroll: true });

  // Register lightweight PWA service worker in top-level production hosts (e.g., GitHub Pages);
  // skip inside embedded iframes (like itch.io) to avoid cross-upload cache staleness.
  const isTopLevelWindow = (() => {
    try {
      return window.self === window.top;
    } catch {
      return false;
    }
  })();

  if (import.meta.env.PROD && isTopLevelWindow && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      void navigator.serviceWorker.register(resolveBaseUrl('sw.js')).catch(() => undefined);
    });
  }

  // Deterministic clamped-dt 60 FPS loop
  let lastTime = performance.now();

  const frame = (now: number): void => {
    const dt = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
    lastTime = now;

    input.update(dt);

    ctx.imageSmoothingEnabled = false;
    if (activeScene === 'title') {
      titleScreen.update(dt);
      titleScreen.render(ctx);
    } else if (activeScene === 'overworld') {
      overworld.update(dt);
      overworld.render(ctx);
    } else {
      battle.update(dt);
      battle.render(ctx);
    }

    window.requestAnimationFrame(frame);
  };

  const startLoop = (): void => {
    lastTime = performance.now();
    window.requestAnimationFrame(frame);
  };

  if (document.fonts && document.fonts.ready) {
    void document.fonts.ready.then(startLoop);
  } else {
    startLoop();
  }
}

bootstrap();
