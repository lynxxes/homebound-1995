import '@fontsource/press-start-2p/400.css';
import '@fontsource/silkscreen/400.css';
import '@fontsource/silkscreen/700.css';
import './styles.css';
import './smt.css';

import { AudioManager } from './audio/AudioManager';
import { SmtBattleOverlay, type SmtBattleResult } from './battle/SmtBattleOverlay';
import { SMT_MAPS, resolveLegacyMapId } from './data/smt_maps';
import { VN_POST_BATTLE_EVENTS } from './data/vn_rooms';
import { resolveBaseUrl } from './engine/AssetUrl';
import { InputManager } from './engine/InputManager';
import { VIRTUAL_HEIGHT, VIRTUAL_WIDTH } from './engine/Palette';
import { SaveManager, type SaveSlotData } from './engine/SaveManager';
import { SignalMap } from './engine/SignalMap';
import { SmtDungeonEngine } from './engine/SmtDungeonEngine';
import { TouchControls } from './input/TouchControls';
import { ColdOpenIntro } from './ui/ColdOpenIntro';
import { HardwareModals } from './ui/HardwareModals';
import { SmtDialogueOverlay } from './ui/SmtDialogueOverlay';
import { TitleScreen } from './ui/TitleScreen';
import type { BattleLaunchSpec } from './world/MapTypes';

type ActiveMode = 'title' | 'smt' | 'map';

/**
 * HOMEBOUND (1995) — Full-Screen 1-Bit First-Person SMT Dungeon Crawler
 *
 * - Title Screen (480x270 pixel-art cassette deck)
 * - Cinematic Cold-Open Intro Sequence on New Game (Title Card -> Establishing Living Room + Rain -> CRT Wipe)
 * - 100% Full-Bleed First-Person 3D Grid Exploration (`SmtDungeonEngine`) across
 *   Mercer House 1F/2F, Backyard & Sycamore Creek, and Zone 1: The Drift
 * - Live-3D Story Dialogue Overlay with transparent cutout portraits & optional scene CG cut-ins
 * - Seamless SMT Turn-Based Random Encounters & Boss Combat directly over the live 3D corridor
 * - Translucent Floating HUD (Top-Left Auto-Map + Location Stamp, Top-Right Signal Threat Radar + [DECK])
 */
function bootstrap(): void {
  const appRoot = document.getElementById('app');
  const stageFrame = document.getElementById('stage-frame');
  const touchRoot = document.getElementById('touch-controls');
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement | null;
  const smtRoot = document.getElementById('smt-root');
  const coldOpenRoot = document.getElementById('cold-open-root');
  const smtDialogueRoot = document.getElementById('smt-dialogue-root');
  const smtBattleRoot = document.getElementById('smt-battle-root');
  const vnMapRoot = document.getElementById('vn-map-root');
  const vnModalRoot = document.getElementById('vn-modal-root');
  const vnToastRoot = document.getElementById('vn-toast-root');

  if (
    !canvas ||
    !appRoot ||
    !stageFrame ||
    !smtRoot ||
    !coldOpenRoot ||
    !smtDialogueRoot ||
    !smtBattleRoot ||
    !vnMapRoot ||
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

  const input = new InputManager(canvas);
  const audio = new AudioManager();
  const saves = new SaveManager();

  let touchControls: TouchControls | null = null;
  let activeMode: ActiveMode = 'title';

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
    const isFullScreenDom = next === 'smt' || next === 'map';
    appRoot.classList.toggle('vn-mode', isFullScreenDom);
    appRoot.classList.toggle('smt-active', next === 'smt');

    if (next === 'title') {
      smtEngine.hide();
      signalMap.hide();
      dialogueOverlay.close();
      battleOverlay.close();
      window.requestAnimationFrame(() => {
        applyCanvasScale();
        canvas.focus({ preventScroll: true });
      });
    } else if (next === 'smt') {
      signalMap.hide();
      smtEngine.show();
    } else if (next === 'map') {
      signalMap.show(smtEngine.getCurrentMapId());
    }
  };

  const syncEngineOverlayDim = (): void => {
    if (battleOverlay.isOpen()) {
      smtEngine.setOverlayState('battle');
    } else if (dialogueOverlay.isOpen()) {
      smtEngine.setOverlayState('dialogue');
    } else {
      smtEngine.setOverlayState('explore');
    }
  };

  const modals: HardwareModals = new HardwareModals(vnModalRoot, vnToastRoot, audio, saves, {
    onLoadedTape: (loaded: SaveSlotData) => {
      loadSaveIntoSmt(loaded, false);
      modals.showToast(`LOADED TAPE ${loaded.slot}`, 'cyan');
    },
    onReturnToTitle: () => {
      setMode('title');
      titleScreen.resetToMain();
    },
    onStateChanged: () => {
      smtEngine.refreshPromptAndRadar();
    },
    onShowToast: (text, accent) => modals.showToast(text, accent),
    onOpenMap: () => {
      if (saves.getFlag('zone1_map_unlocked') || smtEngine.getCurrentMap().act === 'ACT I') {
        setMode('map');
      } else {
        modals.showToast('SIGNAL MAP UNLOCKS IN THE DRIFT (ZONE 1)', 'cyan');
      }
    },
    isDpadEnabled: (): boolean => smtEngine.isDpadEnabled(),
    onToggleDpad: (enabled: boolean) => smtEngine.setDpadEnabled(enabled),
  });

  const battleOverlay = new SmtBattleOverlay(smtBattleRoot, audio, saves, {
    onBattleEnd: (result: SmtBattleResult, spec: BattleLaunchSpec) => {
      if (!result.fled && spec.defeatedFlag) {
        saves.setFlag(spec.defeatedFlag, true);
      }
      // Restore current map BGM cleanly
      const map = smtEngine.getCurrentMap();
      void audio.playCue(map.cueId);
      audio.setAmbience(map.ambienceId, 1.0);
      syncEngineOverlayDim();
      smtEngine.refreshPromptAndRadar();

      if (!result.fled) {
        const followId =
          result.pacified && spec.onSpareEventId ? spec.onSpareEventId : spec.onDefeatEventId;
        const postLines = followId ? VN_POST_BATTLE_EVENTS[followId] : undefined;
        if (postLines && postLines.length > 0) {
          dialogueOverlay.startDialogue({ lines: postLines });
        }
      }
    },
    onRewind: () => {
      const slot = saves.getActiveSlot();
      const reloaded = slot ? saves.loadSlot(slot) : null;
      if (reloaded) {
        loadSaveIntoSmt(reloaded, false);
      } else {
        saves.healActiveParty();
        syncEngineOverlayDim();
      }
    },
    onReturnTitle: () => {
      saves.ejectActiveTape();
      setMode('title');
      titleScreen.resetToMain();
    },
    onShowToast: (text, accent) => modals.showToast(text, accent),
  });

  const launchSmtBattle = (spec: BattleLaunchSpec): void => {
    smtEngine.triggerGlitchFlash(0.24);
    battleOverlay.startEncounter(spec, smtEngine.getCurrentMap().locStamp);
    syncEngineOverlayDim();
  };

  const dialogueOverlay = new SmtDialogueOverlay(smtDialogueRoot, audio, saves, {
    onOpenOverlay: () => syncEngineOverlayDim(),
    onCloseOverlay: () => syncEngineOverlayDim(),
    onOpenSave: () => modals.openSaveDeck(),
    onOpenMap: () => setMode('map'),
    onStartBattle: (spec) => launchSmtBattle(spec),
    onActComplete: () => modals.openActEnd(),
    onShowToast: (text, accent) => modals.showToast(text, accent),
  });

  const coldOpen = new ColdOpenIntro(coldOpenRoot, audio);

  const smtEngine: SmtDungeonEngine = new SmtDungeonEngine(smtRoot, audio, saves, {
    onOpenDeck: () => modals.openDeck('tapes'),
    onOpenSave: () => modals.openSaveDeck(),
    onOpenMap: () => setMode('map'),
    onStartDialogue: (opts) => dialogueOverlay.startDialogue(opts),
    onShowCutInOnly: (sceneImage, title, onDone) =>
      dialogueOverlay.showCutInOnly(sceneImage, title, onDone),
    onStartBattle: (spec) => launchSmtBattle(spec),
    onShowToast: (text, accent) => modals.showToast(text, accent),
    isBlockedByOverlay: (): boolean =>
      coldOpen.isOpen() ||
      modals.isOpen() ||
      dialogueOverlay.isOpen() ||
      battleOverlay.isOpen() ||
      activeMode !== 'smt',
  });

  const signalMap = new SignalMap(vnMapRoot, audio, saves, {
    onTravelToRoom: (roomId: string) => {
      setMode('smt');
      if (roomId === 'DRF_03') {
        // Drop right inside the warm amber Bus Stop Safe Zone facing Maya & Camp Lantern!
        smtEngine.enterMap('DRF_01', {
          x: 2,
          y: 4,
          dir: 3,
          fade: true,
          cutInScene: 'assets/vn/scene_drf_03_bus_stop.jpg',
          cutInTitle: 'BUS STOP (SAFE) // AMBER CAMP LANTERN',
        });
      } else {
        smtEngine.enterMap(resolveLegacyMapId(roomId), { fade: true });
      }
    },
    onOpenDeck: () => modals.openDeck('tapes'),
    onOpenSave: () => modals.openSaveDeck(),
    onShowToast: (text, accent) => modals.showToast(text, accent),
  });

  const loadSaveIntoSmt = (save: SaveSlotData, isNewTape: boolean): void => {
    audio.setBattleAmbienceDucking(false);
    audio.syncCassetteFromSave(save);
    const targetMap = resolveLegacyMapId(save.mapId);
    setMode('smt');

    if (isNewTape && targetMap === 'OAK_1F') {
      // Load 3D living room underneath facing the cyan Channel-3 TV, run cinematic Cold-Open Intro,
      // then gently reveal live 3D for 420ms before Danny's portrait slides in smoothly!
      smtEngine.enterMap('OAK_1F', {
        x: 2,
        y: 3,
        dir: 0,
        fade: false,
        skipIntro: true,
      });
      coldOpen.start(() => {
        smtEngine.triggerGlitchFlash(0.18);
        const oakIntro = SMT_MAPS.OAK_1F?.introLines;
        if (oakIntro && oakIntro.length > 0 && !saves.getFlag('vn_saw_oak01_intro')) {
          saves.setFlag('vn_saw_oak01_intro', true);
          window.setTimeout(() => {
            if (activeMode !== 'smt') return;
            dialogueOverlay.startDialogue({ lines: oakIntro });
          }, 420);
        }
      });
      return;
    }

    smtEngine.enterMap(targetMap, {
      x: isNewTape ? undefined : save.playerPos?.x || undefined,
      y: isNewTape ? undefined : save.playerPos?.y || undefined,
      fade: false,
      skipIntro: !isNewTape,
    });
  };

  const titleScreen = new TitleScreen(
    input,
    audio,
    saves,
    (save: SaveSlotData, isNewTape: boolean) => {
      loadSaveIntoSmt(save, isNewTape);
    }
  );

  // Global keyboard shortcuts for Cold-Open Intro, Modals, Live-3D Dialogue, and Signal Map
  window.addEventListener('keydown', (e) => {
    if (coldOpen.isOpen()) {
      if (e.key === ' ' || e.key === 'Enter' || e.key === 'z' || e.key === 'Z' || e.key === 'e' || e.key === 'E') {
        e.preventDefault();
        coldOpen.handleAdvance();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        const skipBtn = coldOpenRoot.querySelector<HTMLButtonElement>('[data-action="skip"]');
        skipBtn?.click();
      }
      return;
    }

    if (modals.isOpen()) {
      if (e.key === 'Escape' || e.key === 'x' || e.key === 'X' || e.key === 'Tab') {
        e.preventDefault();
        modals.close();
      }
      return;
    }

    if (dialogueOverlay.isOpen()) {
      if (e.key === ' ' || e.key === 'Enter' || e.key === 'z' || e.key === 'Z' || e.key === 'e' || e.key === 'E') {
        e.preventDefault();
        dialogueOverlay.handleAdvance();
      }
      return;
    }

    if (activeMode === 'map') {
      if (e.key === 'Enter' || e.key === 'z' || e.key === 'Z' || e.key === ' ') {
        e.preventDefault();
        signalMap.travelSelected();
      } else if (e.key === 'Escape' || e.key === 'm' || e.key === 'M' || e.key === 'Tab') {
        e.preventDefault();
        setMode('smt');
      }
    }
  });

  // Unlock Web Audio cleanly on first pointer/touch anywhere
  window.addEventListener(
    'pointerdown',
    () => {
      audio.unlock();
    },
    { passive: true }
  );

  canvas.focus({ preventScroll: true });

  // Register PWA service worker on deployed HTTPS hosts (skip localhost & iframes)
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

  // Deterministic 60 FPS loop (keeps live 3D raycaster animating softly behind Dialogue & Battle!)
  let lastTime = performance.now();
  const frame = (now: number): void => {
    const dt = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
    lastTime = now;

    if (activeMode === 'title') {
      input.update(dt);
      ctx.imageSmoothingEnabled = false;
      titleScreen.update(dt);
      titleScreen.render(ctx);
    } else if (activeMode === 'smt') {
      smtEngine.update(dt);
      coldOpen.update(dt);
      dialogueOverlay.update(dt);
      battleOverlay.update(dt);
    } else if (activeMode === 'map') {
      signalMap.update(dt);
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
