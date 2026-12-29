import { AudioManager } from '../audio/AudioManager';
import {
  VN_POST_BATTLE_EVENTS,
  VN_ROOMS,
  type VnDialogueChoice,
  type VnDialogueLine,
  type VnPortraitId,
  type VnRoomAction,
  type VnRoomDef,
} from '../data/vn_rooms';
import { resolveAssetUrl } from './AssetUrl';
import { SaveManager } from './SaveManager';
import type { BattleLaunchSpec } from '../world/MapTypes';

export interface SceneRunnerCallbacks {
  onOpenMap: () => void;
  onOpenDungeon: () => void;
  onOpenDeck: () => void;
  onOpenSave: () => void;
  onStartBattle: (spec: BattleLaunchSpec) => void;
  onActComplete: () => void;
  onShowToast: (text: string, accent?: 'amber' | 'cyan') => void;
}

const PORTRAIT_FILES: Record<Exclude<VnPortraitId, null>, string> = {
  sam: 'assets/vn/portrait_sam.png',
  danny: 'assets/vn/portrait_danny.png',
  mom: 'assets/vn/portrait_mom.png',
  dad: 'assets/vn/portrait_dad.png',
  maya: 'assets/vn/portrait_maya.png',
  travis_gabe: 'assets/vn/portrait_travis_gabe.png',
};

/**
 * Room-by-Room 1-Bit Visual Novel Engine (`src/engine/SceneRunner.ts`).
 *
 * Matches `00_REF_UI_Mockup_Room_Layout.jpg` on Desktop/Landscape (68% viewport / 32%
 * cassette-deck sidebar) and flows cleanly into a thumb-friendly Portrait stack on mobile
 * (compact top bar -> 16:9 scene + transparent portrait -> typewriter dialogue + choices ->
 * 2-column 48px+ hardware action grid, zero virtual D-pad needed).
 */
export class SceneRunner {
  private readonly root: HTMLElement;
  private readonly audio: AudioManager;
  private readonly saves: SaveManager;
  private readonly cb: SceneRunnerCallbacks;

  private currentRoom: VnRoomDef = VN_ROOMS.OAK_01!;
  private queue: VnDialogueLine[] = [];
  private currentLine: VnDialogueLine | null = null;
  private typedChars = 0;
  private charAccum = 0;
  private blipCount = 0;
  private isFading = false;
  private active = false;
  private oscPhase = 0;

  // Cached DOM references
  private topLocEl!: HTMLElement;
  private sideLocEl!: HTMLElement;
  private mobileHpEl!: HTMLElement;
  private mobileSigEl!: HTMLElement;
  private sceneImgEl!: HTMLImageElement;
  private portraitImgEl!: HTMLImageElement;
  private fadeOverlayEl!: HTMLElement;
  private speakerTabEl!: HTMLElement;
  private dialogueTextEl!: HTMLElement;
  private dialogueTapHintEl!: HTMLElement;
  private choicesWrapEl!: HTMLElement;
  private partyBoxEl!: HTMLElement;
  private oscCanvasEl!: HTMLCanvasElement;
  private tapeLabelEl!: HTMLElement;
  private actionGridEl!: HTMLElement;
  private subtitleEl!: HTMLElement;

  constructor(
    container: HTMLElement,
    audio: AudioManager,
    saves: SaveManager,
    callbacks: SceneRunnerCallbacks
  ) {
    this.root = container;
    this.audio = audio;
    this.saves = saves;
    this.cb = callbacks;
    this.buildDom();
    this.preloadVnAssets();
  }

  private preloadVnAssets(): void {
    const urls = new Set<string>();
    for (const room of Object.values(VN_ROOMS)) {
      urls.add(resolveAssetUrl(room.sceneImage));
    }
    for (const p of Object.values(PORTRAIT_FILES)) {
      urls.add(resolveAssetUrl(p));
    }
    urls.forEach((url) => {
      const img = new Image();
      img.decoding = 'async';
      img.src = url;
    });
  }

  private buildDom(): void {
    this.root.innerHTML = `
      <div class="vn-shell">
        <!-- Desktop Top System Strip (matches 00_REF_UI_Mockup_Room_Layout.jpg) -->
        <header class="vn-sys-header">
          <span class="vn-sys-title">HOMEBOUND // v1.04 // 1995 // SIGNAL DETECTED</span>
          <span class="vn-sys-sub" data-role="subtitle">LIVING ROOM // OCT 14, 1995</span>
        </header>

        <!-- Mobile Compact Top Bar -->
        <header class="vn-mobile-topbar">
          <div class="vn-mobile-loc" data-role="top-loc">LOC // MERCER HOUSE</div>
          <div class="vn-mobile-stats">
            <span class="vn-stat-pill amber">HP <strong data-role="m-hp">100%</strong></span>
            <span class="vn-stat-pill cyan">SIG <strong data-role="m-sig">100%</strong></span>
            <button type="button" class="vn-mini-btn" data-action="open-deck">DECK</button>
          </div>
        </header>

        <!-- Main Workspace: 68% Left Viewport+Dialogue / 32% Right Cassette Deck Sidebar -->
        <div class="vn-main-grid">
          <section class="vn-left-col">
            <!-- 16:9 1-Bit Scene Viewport + Transparent Character Portrait -->
            <div class="vn-viewport" data-action="advance-dialogue">
              <img class="vn-scene-img" data-role="scene-img" alt="Room Scene" />
              <img class="vn-portrait-img" data-role="portrait-img" alt="" />
              <div class="vn-scanlines" aria-hidden="true"></div>
              <div class="vn-fade-veil" data-role="fade-veil"></div>
            </div>

            <!-- Crisp 1-Bit Dialogue Box + Tappable Choice Buttons -->
            <div class="vn-dialogue-panel" data-action="advance-dialogue">
              <div class="vn-speaker-row">
                <div class="vn-speaker-tab" data-role="speaker-tab">DANNY</div>
                <span class="vn-tap-hint" data-role="tap-hint">TAP / [Z] ▶</span>
              </div>
              <div class="vn-dialogue-text" data-role="dialogue-text"></div>
              <div class="vn-choices" data-role="choices"></div>
            </div>
          </section>

          <aside class="vn-sidebar">
            <!-- Location Plate -->
            <div class="vn-loc-plate">
              <span class="vn-corner-tri tl"></span>
              <span class="vn-loc-plate-text" data-role="side-loc">LOC // MERCER HOUSE</span>
              <span class="vn-corner-tri tr"></span>
            </div>

            <!-- Party HP & Signal Meters -->
            <div class="vn-card vn-party-card" data-role="party-box"></div>

            <!-- Live Oscilloscope + Analog Cassette Deck -->
            <div class="vn-card vn-deck-card">
              <div class="vn-osc-frame">
                <canvas class="vn-osc-canvas" data-role="osc-canvas" width="180" height="44"></canvas>
                <span class="vn-rec-led" title="Signal Locked"></span>
              </div>
              <div class="vn-cassette-graphic" aria-hidden="true">
                <div class="vn-cass-label-bar"></div>
                <div class="vn-cass-reels">
                  <span class="vn-reel"></span>
                  <span class="vn-reel-window"></span>
                  <span class="vn-reel"></span>
                </div>
              </div>
              <div class="vn-tape-readout" data-role="tape-label">TAPE: COLD GREEN BEANS</div>
            </div>

            <!-- Room Actions (Desktop Sidebar Stack / Mobile 2-Column Thumb Grid) -->
            <div class="vn-actions-block">
              <div class="vn-section-rule"><span>ROOM ACTIONS</span></div>
              <div class="vn-actions-grid" data-role="actions-grid"></div>
            </div>

            <footer class="vn-sidebar-footer">
              <span>CH-95 // SIGNAL DETECTED</span>
              <span class="vn-tower-glyph">▲</span>
            </footer>
          </aside>
        </div>
      </div>
    `;

    this.topLocEl = this.root.querySelector('[data-role="top-loc"]')!;
    this.sideLocEl = this.root.querySelector('[data-role="side-loc"]')!;
    this.subtitleEl = this.root.querySelector('[data-role="subtitle"]')!;
    this.mobileHpEl = this.root.querySelector('[data-role="m-hp"]')!;
    this.mobileSigEl = this.root.querySelector('[data-role="m-sig"]')!;
    this.sceneImgEl = this.root.querySelector('[data-role="scene-img"]')!;
    this.portraitImgEl = this.root.querySelector('[data-role="portrait-img"]')!;
    this.fadeOverlayEl = this.root.querySelector('[data-role="fade-veil"]')!;
    this.speakerTabEl = this.root.querySelector('[data-role="speaker-tab"]')!;
    this.dialogueTextEl = this.root.querySelector('[data-role="dialogue-text"]')!;
    this.dialogueTapHintEl = this.root.querySelector('[data-role="tap-hint"]')!;
    this.choicesWrapEl = this.root.querySelector('[data-role="choices"]')!;
    this.partyBoxEl = this.root.querySelector('[data-role="party-box"]')!;
    this.oscCanvasEl = this.root.querySelector('[data-role="osc-canvas"]')!;
    this.tapeLabelEl = this.root.querySelector('[data-role="tape-label"]')!;
    this.actionGridEl = this.root.querySelector('[data-role="actions-grid"]')!;

    this.root.querySelector('[data-action="open-deck"]')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.audio.unlock();
      this.audio.playSfx('ui_confirm');
      this.cb.onOpenDeck();
    });

    const advanceEls = this.root.querySelectorAll('[data-action="advance-dialogue"]');
    advanceEls.forEach((el) => {
      el.addEventListener('click', (e) => {
        const target = e.target as HTMLElement | null;
        if (target?.closest('button')) return;
        this.audio.unlock();
        this.handleAdvanceTap();
      });
    });
  }

  public show(): void {
    this.active = true;
    this.root.classList.add('active');
    this.refreshSidebarStats();
    this.renderRoomActions();
  }

  public hide(): void {
    this.active = false;
    this.root.classList.remove('active');
    this.audio.setDialogueDucking(false);
  }

  public isActive(): boolean {
    return this.active;
  }

  public getCurrentRoomId(): string {
    return this.currentRoom.id;
  }

  /**
   * Enter a VN room with an optional smooth 250ms fade-to-black transition,
   * automatically updating music cue, AmbienceEngine bed, save location, and intro lines.
   */
  public enterRoom(roomId: string, options: { fade?: boolean; skipIntro?: boolean } = {}): void {
    const next = VN_ROOMS[roomId] ?? VN_ROOMS.OAK_01!;
    const doSwap = () => {
      this.currentRoom = next;
      this.queue = [];
      this.currentLine = null;
      this.typedChars = 0;

      // Sync active save state
      const save = this.saves.getActiveSave();
      if (save) {
        save.mapId = next.id;
        save.zoneName = next.locLabel;
        save.zoneId = next.act === 'ACT I' ? 'zone_01_drowned_outskirts' : 'zone_00_oakhaven';
        save.act = next.act;
      }

      // Scene & Portrait artwork
      this.sceneImgEl.src = resolveAssetUrl(next.sceneImage);
      this.setPortrait(next.defaultPortrait ?? null);

      // Headers
      const locText = `LOC // ${next.locLabel}`;
      this.topLocEl.textContent = locText;
      this.sideLocEl.textContent = locText;
      this.subtitleEl.textContent = next.subtitle;

      // Audio Cue + Procedural Ambience Bed
      void this.audio.playCue(next.cueId);
      this.audio.setAmbience(next.ambienceId, 1.2);
      this.audio.setDialogueDucking(false);

      this.refreshSidebarStats();
      this.renderRoomActions();

      // Play first-visit intro sequence if applicable
      if (
        !options.skipIntro &&
        next.introLines &&
        next.introLines.length > 0 &&
        (!next.introOnceFlag || !this.saves.getFlag(next.introOnceFlag))
      ) {
        if (next.introOnceFlag) {
          this.saves.setFlag(next.introOnceFlag, true);
        }
        this.startDialogue(next.introLines);
      } else {
        this.showIdleRoomDescription();
      }
    };

    if (options.fade === false) {
      doSwap();
      return;
    }

    if (this.isFading) return;
    this.isFading = true;
    this.fadeOverlayEl.classList.add('opaque');
    window.setTimeout(() => {
      doSwap();
      window.requestAnimationFrame(() => {
        this.fadeOverlayEl.classList.remove('opaque');
        window.setTimeout(() => {
          this.isFading = false;
        }, 250);
      });
    }, 250);
  }

  /**
   * Trigger a post-battle VN dialogue sequence (e.g. after Tutorial or Culvert Leviathan).
   */
  public playPostBattleEvent(eventId: string | undefined): void {
    this.refreshSidebarStats();
    this.renderRoomActions();
    void this.audio.playCue(this.currentRoom.cueId);
    this.audio.setAmbience(this.currentRoom.ambienceId, 1.0);

    if (eventId && VN_POST_BATTLE_EVENTS[eventId]) {
      this.startDialogue(VN_POST_BATTLE_EVENTS[eventId]!);
    } else {
      this.showIdleRoomDescription();
    }
  }

  private setPortrait(portrait: VnPortraitId): void {
    if (!portrait) {
      this.portraitImgEl.classList.remove('visible');
      this.portraitImgEl.removeAttribute('src');
      return;
    }
    const path = PORTRAIT_FILES[portrait];
    this.portraitImgEl.src = resolveAssetUrl(path);
    this.portraitImgEl.alt = portrait.toUpperCase();
    this.portraitImgEl.classList.add('visible');
  }

  private showIdleRoomDescription(): void {
    this.currentLine = null;
    this.queue = [];
    this.choicesWrapEl.innerHTML = '';
    this.speakerTabEl.textContent = this.currentRoom.idleSpeaker ?? 'INSPECT';
    this.dialogueTextEl.textContent = this.currentRoom.idleText;
    this.dialogueTapHintEl.style.visibility = 'hidden';
    this.setPortrait(this.currentRoom.defaultPortrait ?? null);
    this.audio.setDialogueDucking(false);
    this.renderRoomActions();
  }

  public startDialogue(lines: VnDialogueLine[]): void {
    if (lines.length === 0) {
      this.showIdleRoomDescription();
      return;
    }
    this.queue = [...lines];
    this.audio.setDialogueDucking(true);
    this.beginNextLine();
  }

  private beginNextLine(): void {
    const next = this.queue.shift() ?? null;
    this.currentLine = next;
    this.choicesWrapEl.innerHTML = '';

    if (!next) {
      this.showIdleRoomDescription();
      return;
    }

    this.typedChars = 0;
    this.charAccum = 0;
    this.blipCount = 0;
    this.speakerTabEl.textContent = next.speaker ?? 'INSPECT';
    this.dialogueTextEl.textContent = '';
    this.dialogueTapHintEl.style.visibility = 'visible';

    if (next.portrait !== undefined) {
      this.setPortrait(next.portrait);
    }

    this.applyLineEffects(next);
  }

  private applyLineEffects(line: VnDialogueLine): void {
    if (line.sfx) {
      this.audio.playSfx(line.sfx);
    }
    if (line.cueId) {
      void this.audio.playCue(line.cueId);
    }
    if (line.ambienceId) {
      this.audio.setAmbience(line.ambienceId, 1.2);
    }
    if (line.setFlag) {
      this.saves.setFlag(line.setFlag.key, line.setFlag.value);
    }
    if (line.giveItem) {
      this.saves.addItem(line.giveItem.id, line.giveItem.qty ?? 1);
      if (!line.sfx) this.audio.playSfx('item_pickup');
      if (line.giveItem.toast) this.cb.onShowToast(line.giveItem.toast, 'cyan');
    }
    if (line.equipWeapon) {
      const save = this.saves.getActiveSave();
      const m = save?.party.find((p) => p.id === line.equipWeapon?.memberId);
      if (m) m.weapon = line.equipWeapon.weaponId;
    }
    if (line.giveTape) {
      const save = this.saves.getActiveSave();
      if (save && !save.lostTapes.includes(line.giveTape.title)) {
        save.lostTapes.push(line.giveTape.title);
      }
      this.saves.addItem(line.giveTape.cassetteId, 1);
      this.audio.playSfx('cassette_unlock');
      this.cb.onShowToast(`TAPE ACQUIRED: ${line.giveTape.title}`, 'amber');
    }
    if (line.recruitMember) {
      this.saves.recruitMember(line.recruitMember);
      this.audio.playSfx('item_pickup');
      this.cb.onShowToast(`${line.recruitMember.toUpperCase()} JOINED THE PARTY!`, 'amber');
    }
    if (line.healParty) {
      this.saves.healActiveParty();
      this.audio.playSfx('lantern_rest');
      this.cb.onShowToast('PARTY HP & SIGNAL RESTORED!', 'amber');
    }
    this.refreshSidebarStats();
    this.renderRoomActions();
  }

  private renderChoices(choices: VnDialogueChoice[]): void {
    this.choicesWrapEl.innerHTML = '';
    this.dialogueTapHintEl.style.visibility = 'hidden';

    choices.forEach((choice, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = idx === 0 ? 'vn-choice-btn primary' : 'vn-choice-btn';
      btn.innerHTML = `<span class="vn-choice-arrow">▶</span><span>[ ${choice.label} ]</span>`;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.audio.unlock();
        this.audio.playSfx('ui_confirm');
        this.executeChoice(choice);
      });
      this.choicesWrapEl.appendChild(btn);
    });
  }

  private executeChoice(choice: VnDialogueChoice): void {
    if (choice.setFlag) this.saves.setFlag(choice.setFlag.key, choice.setFlag.value);
    if (choice.giveItem) {
      this.saves.addItem(choice.giveItem.id, choice.giveItem.qty ?? 1);
      this.audio.playSfx('item_pickup');
      if (choice.giveItem.toast) this.cb.onShowToast(choice.giveItem.toast, 'cyan');
    }
    if (choice.giveTape) {
      const save = this.saves.getActiveSave();
      if (save && !save.lostTapes.includes(choice.giveTape.title)) {
        save.lostTapes.push(choice.giveTape.title);
      }
      this.saves.addItem(choice.giveTape.cassetteId, 1);
      this.audio.playSfx('cassette_unlock');
      this.cb.onShowToast(`TAPE ACQUIRED: ${choice.giveTape.title}`, 'amber');
    }
    if (choice.recruitMember) {
      this.saves.recruitMember(choice.recruitMember);
    }
    if (choice.healParty) {
      this.saves.healActiveParty();
      this.audio.playSfx('lantern_rest');
    }

    this.refreshSidebarStats();
    this.renderRoomActions();

    if (choice.lines && choice.lines.length > 0) {
      this.queue = [...choice.lines, ...this.queue];
      this.beginNextLine();
      return;
    }
    if (choice.startBattle) {
      this.audio.setDialogueDucking(false);
      this.cb.onStartBattle(choice.startBattle);
      return;
    }
    if (choice.goToRoom) {
      this.enterRoom(choice.goToRoom);
      return;
    }
    if (choice.openMap) {
      this.cb.onOpenMap();
      return;
    }
    if (choice.openDungeon) {
      this.cb.onOpenDungeon();
      return;
    }
    if (choice.openSaveDeck) {
      this.cb.onOpenSave();
      return;
    }
    if (choice.triggerActEnd) {
      this.cb.onActComplete();
      return;
    }

    this.beginNextLine();
  }

  public handleAdvanceTap(): void {
    if (!this.active || this.isFading || !this.currentLine) return;

    const fullText = this.currentLine.text;
    if (this.typedChars < fullText.length) {
      this.typedChars = fullText.length;
      this.dialogueTextEl.textContent = fullText;
      if (this.currentLine.choices && this.currentLine.choices.length > 0) {
        this.renderChoices(this.currentLine.choices);
      }
      return;
    }

    // Wait for player to pick a choice button if choices are visible
    if (this.currentLine.choices && this.currentLine.choices.length > 0) {
      return;
    }

    const finished = this.currentLine;
    this.audio.playSfx('ui_cursor', { pitch: 1.08 });

    if (finished.startBattle) {
      this.currentLine = null;
      this.queue = [];
      this.audio.setDialogueDucking(false);
      this.cb.onStartBattle(finished.startBattle);
      return;
    }
    if (finished.goToRoom) {
      this.enterRoom(finished.goToRoom);
      return;
    }
    if (finished.openMap) {
      this.currentLine = null;
      this.queue = [];
      this.audio.setDialogueDucking(false);
      this.cb.onOpenMap();
      return;
    }
    if (finished.openDungeon) {
      this.currentLine = null;
      this.queue = [];
      this.audio.setDialogueDucking(false);
      this.cb.onOpenDungeon();
      return;
    }
    if (finished.openSaveDeck) {
      this.cb.onOpenSave();
    }
    if (finished.triggerActEnd) {
      this.currentLine = null;
      this.queue = [];
      this.audio.setDialogueDucking(false);
      this.cb.onActComplete();
      return;
    }

    this.beginNextLine();
  }

  private renderRoomActions(): void {
    this.actionGridEl.innerHTML = '';

    const visibleActions: VnRoomAction[] = this.currentRoom.actions.filter((act) => {
      if (act.showIfFlag && !this.saves.getFlag(act.showIfFlag)) return false;
      if (act.hideIfFlag && this.saves.getFlag(act.hideIfFlag)) return false;
      return true;
    });

    // Once Zone 1 map is unlocked, ensure [SIGNAL MAP] is always reachable even from Prologue rooms
    if (
      this.saves.getFlag('zone1_map_unlocked') &&
      !visibleActions.some((a) => a.openMap)
    ) {
      visibleActions.push({
        id: 'quick_map',
        label: 'SIGNAL MAP',
        accent: 'cyan',
        openMap: true,
      });
    }

    for (const act of visibleActions) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `vn-action-btn ${act.accent ? `accent-${act.accent}` : ''}`;
      btn.textContent = `[${act.label}]`;
      btn.addEventListener('click', () => {
        if (this.isFading) return;
        this.audio.unlock();
        if (act.sfx) {
          this.audio.playSfx(act.sfx);
        } else {
          this.audio.playSfx('ui_confirm');
        }
        this.handleRoomAction(act);
      });
      this.actionGridEl.appendChild(btn);
    }
  }

  private handleRoomAction(act: VnRoomAction): void {
    if (act.openMap) {
      this.cb.onOpenMap();
      return;
    }
    if (act.openDungeon) {
      this.cb.onOpenDungeon();
      return;
    }
    if (act.openDeck) {
      this.cb.onOpenDeck();
      return;
    }
    if (act.openSave) {
      this.cb.onOpenSave();
      return;
    }
    if (act.goToRoom) {
      this.enterRoom(act.goToRoom);
      return;
    }
    if (act.altIfFlag && this.saves.getFlag(act.altIfFlag) && act.altLines) {
      this.startDialogue(act.altLines);
      return;
    }
    if (act.lines && act.lines.length > 0) {
      this.startDialogue(act.lines);
    }
  }

  public refreshSidebarStats(): void {
    const save = this.saves.getActiveSave();
    const party = save?.party ?? [];
    const lead = party[0];

    const hpPct = lead ? Math.round((lead.hp / Math.max(1, lead.maxHp)) * 100) : 100;
    const sigPct = lead ? Math.round((lead.hz / Math.max(1, lead.maxHz)) * 100) : 100;

    this.mobileHpEl.textContent = `${hpPct}%`;
    this.mobileSigEl.textContent = `${sigPct}%`;

    const buildBars = (pct: number, cls: 'amber' | 'cyan'): string => {
      const lit = Math.round((pct / 100) * 10);
      let html = '';
      for (let i = 0; i < 10; i++) {
        html += `<span class="vn-seg ${i < lit ? `lit-${cls}` : ''}"></span>`;
      }
      return html;
    };

    const rows = party
      .slice(0, 3)
      .map((m) => {
        const mh = Math.round((m.hp / Math.max(1, m.maxHp)) * 100);
        const ms = Math.round((m.hz / Math.max(1, m.maxHz)) * 100);
        return `
          <div class="vn-member-block">
            <div class="vn-member-head">
              <span>${m.name.toUpperCase()}</span>
              <span class="vn-member-lv">LV.${m.lv}</span>
            </div>
            <div class="vn-meter-row">
              <span class="vn-meter-lbl amber">HP</span>
              <div class="vn-seg-bar">${buildBars(mh, 'amber')}</div>
              <span class="vn-meter-val">${mh}%</span>
            </div>
            <div class="vn-meter-row">
              <span class="vn-meter-lbl cyan">SIGNAL</span>
              <div class="vn-seg-bar">${buildBars(ms, 'cyan')}</div>
              <span class="vn-meter-val">${ms}%</span>
            </div>
          </div>
        `;
      })
      .join('');

    this.partyBoxEl.innerHTML = rows || '<div class="vn-member-block">SAM // READY</div>';
  }

  public update(dt: number): void {
    if (!this.active) return;

    this.saves.tickOdometer(dt);
    this.oscPhase += dt;

    // Typewriter advancement + SfxSynth character voice blips
    if (this.currentLine && this.typedChars < this.currentLine.text.length) {
      this.charAccum += dt * 46;
      while (this.charAccum >= 1 && this.typedChars < this.currentLine.text.length) {
        this.charAccum -= 1;
        const ch = this.currentLine.text[this.typedChars] ?? '';
        this.typedChars++;
        if (/[A-Za-z0-9]/.test(ch)) {
          this.blipCount++;
          if (this.blipCount % 2 === 1) {
            this.audio.sfx.playVoiceBlip(this.currentLine.voice ?? 'sam');
          }
        }
      }
      this.dialogueTextEl.textContent = this.currentLine.text.slice(0, this.typedChars);

      if (
        this.typedChars >= this.currentLine.text.length &&
        this.currentLine.choices &&
        this.currentLine.choices.length > 0
      ) {
        this.renderChoices(this.currentLine.choices);
      }
    }

    // Update now-playing cassette readout
    const track = this.audio.getCurrentTrack();
    const label = track ? track.title.split('(')[0]!.trim().toUpperCase() : 'SIGNAL STANDBY';
    this.tapeLabelEl.textContent = `TAPE: ${label}`;

    // Render live cyan oscilloscope waveform inside sidebar deck
    this.renderOscilloscope();
  }

  private renderOscilloscope(): void {
    const ctx = this.oscCanvasEl.getContext('2d');
    if (!ctx) return;
    const w = this.oscCanvasEl.width;
    const h = this.oscCanvasEl.height;
    ctx.imageSmoothingEnabled = false;

    ctx.fillStyle = '#060608';
    ctx.fillRect(0, 0, w, h);

    // Subtle grid line
    ctx.fillStyle = 'rgba(54, 181, 204, 0.18)';
    ctx.fillRect(0, Math.floor(h / 2), w, 1);

    // Crisp retro stepped cyan waveform
    const speakingBoost =
      this.currentLine && this.typedChars < this.currentLine.text.length ? 1.5 : 0.85;
    ctx.strokeStyle = '#36B5CC';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let x = 0; x <= w; x += 6) {
      const t = x / w;
      const env = Math.sin(t * Math.PI);
      const y =
        h / 2 +
        (Math.sin(t * 22 + this.oscPhase * 6.5) * 10 +
          Math.cos(t * 48 - this.oscPhase * 10) * 4) *
          env *
          speakingBoost;
      if (x === 0) ctx.moveTo(x, Math.round(y));
      else ctx.lineTo(x, Math.round(y));
    }
    ctx.stroke();
  }
}
