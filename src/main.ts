import '@fontsource/press-start-2p/400.css';
import '@fontsource/silkscreen/400.css';
import '@fontsource/silkscreen/700.css';
import './styles.css';

import { BattleScene, type BattleVictoryResult } from './battle/BattleScene';
import { AudioManager } from './audio/AudioManager';
import { resolveBaseUrl } from './engine/AssetUrl';
import { DungeonCrawler } from './engine/DungeonCrawler';
import { InputManager } from './engine/InputManager';
import { VIRTUAL_HEIGHT, VIRTUAL_WIDTH } from './engine/Palette';
import { SaveManager, type SaveSlotData } from './engine/SaveManager';
import { SceneRunner } from './engine/SceneRunner';
import { SignalMap } from './engine/SignalMap';
import { SpriteCache } from './engine/SpriteCache';
import { TouchControls } from './input/TouchControls';
import { HardwareModals } from './ui/HardwareModals';
import { TitleScreen } from './ui/TitleScreen';
import type { BattleLaunchSpec } from './world/MapTypes';

type ActiveMode = 'title' | 'vn' | 'map' | 'dungeon' | 'battle';

/**
 * HOMEBOUND (1995) — Mobile-First 1-Bit Visual Novel × Signal Map × Raycaster Dungeon × Oscilloscope Combat
 */
function bootstrap(): void {
  const appRoot = document.getElementById('app');
  const stageFrame = document.getElementById('stage-frame');
  const touchRoot = document.getElementById('touch-controls');
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
  const vnRoomRoot = document.getElementById('vn-room-root');
  const vnMapRoot = document.getElementById('vn-map-root');
  const vnDungeonRoot = document.getElementById('vn-dungeon-root');
  const vnModalRoot = document.getElementById('vn-modal-root');
  const vnToastRoot = document.getElementById('vn-toast-root');

  if (
    !canvas ||
    !appRoot ||
    !stageFrame ||
    !vnRoomRoot ||
    !vnMapRoot ||
    !vnDungeonRoot ||
    !vnModalRoot ||
    !vnToastRoot
  ) {
    throw new Error('Missing required HOMEBOUND DOM mount containers.');
  }

  canvas.width = VIRTUAL_WIDTH;
  canvas.height = VIRTUAL_HEIGHT;

  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) {
    throw new Error('2D Canvas context is unavailable.');
  }
  ctx.imageSmoothingEnabled = false;

  // Shared core engine systems (preserved intact!)
  const input = new InputManager(canvas);
  const audio = new AudioManager();
  const saves = new SaveManager();
  const sprites = new SpriteCache();

  let touchControls: TouchControls | null = null;
  let activeMode: ActiveMode = 'title';
  let battleReturnMode: 'vn' | 'dungeon' = 'vn';

  const applyCanvasScale = (): void => {
    const vw = stageFrame.clientWidth || document.documentElement.clientWidth || window.innerWidth;
    const vh = stageFrame.clientHeight || document.documentElement.clientHeight || window.innerHeight;
    const fitScale = Math.min(vw / VIRTUAL_WIDTH, vh / VIRTUAL_HEIGHT);
    const isMobileHandheld = Boolean(touchControls?.isVisible());

    if (!isMobileHandheld && fitScale >= 1) {
      const intScale = Math.max(1, Math.floor(fitScale));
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
  window.addEventListener('orientationchange', () => window.setTimeout(applyCanvasScale, 60));
  document.addEventListener('fullscreenchange', applyCanvasScale);

  const setMode = (next: ActiveMode): void => {
    activeMode = next;
    const isDomUi = next === 'vn' || next === 'map' || next === 'dungeon';
    appRoot.classList.toggle('vn-mode', isDomUi);

    if (next !== 'vn') sceneRunner.hide();
    if (next !== 'map') signalMap.hide();
    if (next !== 'dungeon') dungeonCrawler.hide();

    if (next === 'vn') sceneRunner.show();
    if (next === 'map') signalMap.show(sceneRunner.getCurrentRoomId());
    if (next === 'dungeon') dungeonCrawler.enter(false);

    if (!isDomUi) {
      window.requestAnimationFrame(() => {
        applyCanvasScale();
        canvas.focus({ preventScroll: true });
      });
    }
  };

  const battle = new BattleScene(input, audio, saves, sprites);

  const launchBattle = (spec: BattleLaunchSpec, returnTo: 'vn' | 'dungeon'): void => {
    battleReturnMode = returnTo;
    battle.startEncounter(
      spec.enemyId,
      {
        onVictory: (result: BattleVictoryResult) => {
          if (spec.defeatedFlag) {
            saves.setFlag(spec.defeatedFlag, true);
          }
          if (battleReturnMode === 'dungeon') {
            setMode('dungeon');
            modals.showToast(
              result.pacified ? 'SIGNAL QUIETED! PATH CLEAR' : 'STATIC CLEARED!',
              'amber'
            );
          } else {
            setMode('vn');
            const followUp =
              result.pacified && spec.onSpareEventId
                ? spec.onSpareEventId
                : spec.onDefeatEventId;
            sceneRunner.playPostBattleEvent(followUp);
          }
        },
        onRewind: () => {
          const slot = saves.getActiveSlot();
          const reloaded = slot ? saves.loadSlot(slot) : null;
          if (reloaded) {
            loadSaveIntoVn(reloaded, false);
          } else {
            saves.healActiveParty();
            setMode(battleReturnMode);
          }
        },
        onReturnTitle: () => {
          saves.ejectActiveTape();
          setMode('title');
          titleScreen.resetToMain();
        },
      },
      { cueId: spec.cueId }
    );
    setMode('battle');
  };

  const modals = new HardwareModals(vnModalRoot, vnToastRoot, audio, saves, {
    onLoadedTape: (loaded: SaveSlotData) => {
      loadSaveIntoVn(loaded, false);
      modals.showToast(`LOADED TAPE ${loaded.slot}`, 'cyan');
    },
    onReturnToTitle: () => {
      setMode('title');
      titleScreen.resetToMain();
    },
    onStateChanged: () => {
      sceneRunner.refreshSidebarStats();
    },
    onShowToast: (text, accent) => modals.showToast(text, accent),
  });

  const sceneRunner = new SceneRunner(vnRoomRoot, audio, saves, {
    onOpenMap: () => setMode('map'),
    onOpenDungeon: () => {
      dungeonCrawler.enter(true);
      setMode('dungeon');
    },
    onOpenDeck: () => modals.openDeck('tapes'),
    onOpenSave: () => modals.openSaveDeck(),
    onStartBattle: (spec) => launchBattle(spec, 'vn'),
    onActComplete: () => modals.openActEnd(),
    onShowToast: (text, accent) => modals.showToast(text, accent),
  });

  const signalMap = new SignalMap(vnMapRoot, audio, saves, {
    onTravelToRoom: (roomId: string) => {
      setMode('vn');
      sceneRunner.enterRoom(roomId, { fade: true });
    },
    onOpenDeck: () => modals.openDeck('tapes'),
    onOpenSave: () => modals.openSaveDeck(),
    onShowToast: (text, accent) => modals.showToast(text, accent),
  });

  const dungeonCrawler = new DungeonCrawler(vnDungeonRoot, audio, saves, {
    onReachBossChamber: () => {
      setMode('vn');
      sceneRunner.enterRoom('DRF_08', { fade: true });
    },
    onExitToMap: () => setMode('map'),
    onOpenDeck: () => modals.openDeck('tapes'),
    onStartBattle: (spec) => launchBattle(spec, 'dungeon'),
    onShowToast: (text, accent) => modals.showToast(text, accent),
  });

  const loadSaveIntoVn = (save: SaveSlotData, isNewTape: boolean): void => {
    audio.setBattleAmbienceDucking(false);
    audio.syncCassetteFromSave(save);
    // Map legacy overworld mapIds cleanly into our VN room IDs
    let targetRoom = save.mapId;
    if (targetRoom === 'mercer_house') targetRoom = 'OAK_01';
    else if (targetRoom === 'oakhaven_town') targetRoom = 'OAK_05';
    else if (targetRoom === 'outskirts_culvert') targetRoom = 'DRF_01';
    if (!targetRoom) targetRoom = 'OAK_01';

    setMode('vn');
    sceneRunner.enterRoom(targetRoom, { fade: false, skipIntro: !isNewTape });
  };

  const titleScreen = new TitleScreen(
    input,
    audio,
    saves,
    (save: SaveSlotData, isNewTape: boolean) => {
      loadSaveIntoVn(save, isNewTape);
    }
  );

  // Keyboard shortcuts for VN/Map/Dungeon (Z/Enter advance dialogue, C/Esc open Cassette Deck)
  window.addEventListener('keydown', (e) => {
    if (modals.isOpen()) {
      if (e.key === 'Escape' || e.key === 'x' || e.key === 'X') {
        e.preventDefault();
        modals.close();
      }
      return;
    }
    if (activeMode === 'vn') {
      if (e.key === 'z' || e.key === 'Z' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        sceneRunner.handleAdvanceTap();
      } else if (e.key === 'c' || e.key === 'C' || e.key === 'Escape') {
        e.preventDefault();
        audio.playSfx('ui_confirm');
        modals.openDeck('tapes');
      }
    } else if (activeMode === 'map') {
      if (e.key === 'Enter' || e.key === 'z' || e.key === 'Z') {
        e.preventDefault();
        signalMap.travelSelected();
      } else if (e.key === 'c' || e.key === 'C' || e.key === 'Escape') {
        e.preventDefault();
        modals.openDeck('tapes');
      }
    } else if (activeMode === 'dungeon') {
      if (e.key === 'c' || e.key === 'C' || e.key === 'Escape') {
        e.preventDefault();
        modals.openDeck('tapes');
      }
    }
  });

  // Unlock Web Audio cleanly on first pointer/touch anywhere
  const unlockOnce = (): void => {
    audio.unlock();
  };
  window.addEventListener('pointerdown', unlockOnce, { passive: true });

  // Focus canvas so Arrow/WASD/Z/X/C work immediately on Title Screen
  canvas.focus({ preventScroll: true });

  // Register PWA service worker on deployed HTTPS hosts (e.g., GitHub Pages);
  // skip on localhost/127.0.0.1 and embedded iframes (itch.io) to prevent stale/sandboxed SW intercepts.
  const isTopLevelWindow = (() => {
    try {
      return window.self === window.top;
    } catch {
      return false;
    }
  })();
  const isLocalHost =
    window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';

  if (import.meta.env.PROD && isTopLevelWindow && !isLocalHost && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      void navigator.serviceWorker.register(resolveBaseUrl('sw.js')).catch(() => undefined);
    });
  } else if (isLocalHost && 'serviceWorker' in navigator) {
    void navigator.serviceWorker
      .getRegistrations()
      .then((regs) => Promise.all(regs.map((r) => r.unregister())))
      .catch(() => undefined);
  }

  // Deterministic clamped-dt 60 FPS loop
  let lastTime = performance.now();
  const frame = (now: number): void => {
    const dt = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
    lastTime = now;

    if (activeMode === 'title' || activeMode === 'battle') {
      input.update(dt);
      ctx.imageSmoothingEnabled = false;
      if (activeMode === 'title') {
        titleScreen.update(dt);
        titleScreen.render(ctx);
      } else {
        battle.update(dt);
        battle.render(ctx);
      }
    } else if (activeMode === 'vn') {
      sceneRunner.update(dt);
    } else if (activeMode === 'map') {
      signalMap.update(dt);
    } else if (activeMode === 'dungeon') {
      dungeonCrawler.update(dt);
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
