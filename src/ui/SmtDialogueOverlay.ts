import { AudioManager, type VoiceCharacter } from '../audio/AudioManager';
import type { VnDialogueChoice, VnDialogueLine, VnPortraitId } from '../data/vn_rooms';
import { resolveVnAssetUrl } from '../engine/AssetUrl';
import { SaveManager } from '../engine/SaveManager';
import type { BattleLaunchSpec } from '../world/MapTypes';

const PORTRAIT_MAP: Record<Exclude<VnPortraitId, null>, string> = {
  sam: 'portrait_sam.png',
  danny: 'portrait_danny.png',
  mom: 'portrait_mom.png',
  dad: 'portrait_dad.png',
  maya: 'portrait_maya.png',
  travis_gabe: 'portrait_travis_gabe.png',
};

export interface SmtDialogueCallbacks {
  onOpenOverlay: () => void;
  onCloseOverlay: () => void;
  onOpenSave: () => void;
  onOpenMap: () => void;
  onStartBattle: (spec: BattleLaunchSpec) => void;
  onActComplete: () => void;
  onShowToast: (text: string, accent?: 'amber' | 'cyan') => void;
}

/**
 * Story Dialogue & Optional Scene CG Cut-In Overlay (`src/ui/SmtDialogueOverlay.ts`)
 *
 * Keeps the live 1-bit 3D viewport visible behind conversations:
 * - Slides the speaking character's transparent cutout PNG portrait cleanly above the bottom box
 * - Compact translucent #060608 dialogue box with 1px #F2F0E6 border & Cyan/Amber speaker tag
 * - Typewriter text synced to SfxSynth character voice blips + clean tap/click branching choices
 * - Supports brief full-screen `scene_*.jpg` CG cut-ins for key establishing story beats
 */
export class SmtDialogueOverlay {
  private readonly root: HTMLElement;
  private readonly audio: AudioManager;
  private readonly saves: SaveManager;
  private readonly cb: SmtDialogueCallbacks;

  private active = false;
  private mode: 'none' | 'cutin_only' | 'dialogue' = 'none';
  private queue: VnDialogueLine[] = [];
  private currentLine: VnDialogueLine | null = null;
  private onCompleteCb: (() => void) | null = null;

  private shownChars = 0;
  private charAccum = 0;
  private waitingForChoice = false;
  private pendingBattle: BattleLaunchSpec | null = null;
  private pendingSave = false;
  private pendingMap = false;
  private pendingActEnd = false;

  // DOM refs
  private cutInLayerEl!: HTMLElement;
  private cutInImgEl!: HTMLImageElement;
  private cutInTitleEl!: HTMLElement;
  private dialogLayerEl!: HTMLElement;
  private portraitWrapEl!: HTMLElement;
  private portraitImgEl!: HTMLImageElement;
  private speakerTagEl!: HTMLElement;
  private textEl!: HTMLElement;
  private hintEl!: HTMLElement;
  private choicesEl!: HTMLElement;

  constructor(
    container: HTMLElement,
    audio: AudioManager,
    saves: SaveManager,
    callbacks: SmtDialogueCallbacks
  ) {
    this.root = container;
    this.audio = audio;
    this.saves = saves;
    this.cb = callbacks;
    this.buildDom();
  }

  private buildDom(): void {
    this.root.innerHTML = `
      <div class="smt-dlg-root" data-role="dlg-root">
        <!-- Optional Full-Screen Story CG Cut-In Layer -->
        <div class="smt-cutin-layer hidden" data-role="cutin-layer">
          <img class="smt-cutin-img" data-role="cutin-img" alt="" />
          <div class="smt-cutin-bar">
            <span class="smt-cutin-title" data-role="cutin-title"></span>
            <span class="smt-cutin-hint">TAP / [SPACE] ▶</span>
          </div>
        </div>

        <!-- Live-3D Story Dialogue Overlay (Exact Match to 00_REF_SMT_02_Dialogue.jpg) -->
        <div class="smt-dlg-layer hidden" data-role="dlg-layer">
          <div class="smt-portrait-stage" data-role="portrait-wrap">
            <img class="smt-portrait-img" data-role="portrait-img" alt="" />
          </div>
          <div class="smt-dlg-box" data-role="dlg-box">
            <div class="smt-speaker-tab-anchor">
              <span class="smt-speaker-tag is-cyan" data-role="speaker-tag">DANNY</span>
            </div>
            <span class="smt-dlg-hint" data-role="dlg-hint">TAP / [SPACE] ▶</span>
            <div class="smt-dlg-text" data-role="dlg-text"></div>
            <div class="smt-dlg-choices" data-role="dlg-choices"></div>
          </div>
        </div>
      </div>
    `;

    this.cutInLayerEl = this.root.querySelector('[data-role="cutin-layer"]')!;
    this.cutInImgEl = this.root.querySelector('[data-role="cutin-img"]')!;
    this.cutInTitleEl = this.root.querySelector('[data-role="cutin-title"]')!;
    this.dialogLayerEl = this.root.querySelector('[data-role="dlg-layer"]')!;
    this.portraitWrapEl = this.root.querySelector('[data-role="portrait-wrap"]')!;
    this.portraitImgEl = this.root.querySelector('[data-role="portrait-img"]')!;
    this.speakerTagEl = this.root.querySelector('[data-role="speaker-tag"]')!;
    this.textEl = this.root.querySelector('[data-role="dlg-text"]')!;
    this.hintEl = this.root.querySelector('[data-role="dlg-hint"]')!;
    this.choicesEl = this.root.querySelector('[data-role="dlg-choices"]')!;

    // Tap anywhere to advance cut-in or dialogue!
    this.root.addEventListener('click', (e) => {
      if (!this.active) return;
      if ((e.target as HTMLElement)?.closest('.smt-choice-btn')) return;
      this.handleAdvance();
    });
  }

  public isOpen(): boolean {
    return this.active;
  }

  /** Brief establishing CG cut-in only, dropping seamlessly back into 3D */
  public showCutInOnly(sceneImage: string, title: string, onDone?: () => void): void {
    this.active = true;
    this.mode = 'cutin_only';
    this.onCompleteCb = onDone ?? null;
    this.root.classList.add('open');

    this.cutInImgEl.src = resolveVnAssetUrl(sceneImage);
    this.cutInTitleEl.textContent = title.toUpperCase();
    this.cutInLayerEl.classList.remove('hidden');
    this.dialogLayerEl.classList.add('hidden');
    this.cb.onOpenOverlay();
  }

  /** Launch story dialogue over the live 3D viewport (with optional initial CG cut-in) */
  public startDialogue(opts: {
    lines: VnDialogueLine[];
    cutInScene?: string;
    cutInTitle?: string;
    onComplete?: () => void;
  }): void {
    if (opts.lines.length === 0) {
      opts.onComplete?.();
      return;
    }

    this.active = true;
    this.mode = 'dialogue';
    this.queue = [...opts.lines];
    this.currentLine = null;
    this.onCompleteCb = opts.onComplete ?? null;
    this.pendingBattle = null;
    this.pendingSave = false;
    this.pendingMap = false;
    this.pendingActEnd = false;
    this.waitingForChoice = false;

    this.root.classList.add('open');
    this.audio.setDialogueDucking(true);
    this.cb.onOpenOverlay();

    if (opts.cutInScene) {
      this.cutInImgEl.src = resolveVnAssetUrl(opts.cutInScene);
      this.cutInTitleEl.textContent = (opts.cutInTitle ?? '').toUpperCase();
      this.cutInLayerEl.classList.remove('hidden', 'brief-bg');
      this.cutInLayerEl.classList.add('brief-bg');
    } else {
      this.cutInLayerEl.classList.add('hidden');
      this.cutInLayerEl.classList.remove('brief-bg');
    }

    this.dialogLayerEl.classList.remove('hidden');
    this.popNextLine();
  }

  private setPortrait(portrait: VnPortraitId | undefined): void {
    if (!portrait) {
      this.portraitWrapEl.classList.remove('visible');
      this.portraitImgEl.removeAttribute('src');
      return;
    }
    const file = PORTRAIT_MAP[portrait];
    if (!file) {
      this.portraitWrapEl.classList.remove('visible');
      return;
    }
    const resolved = resolveVnAssetUrl(file);
    if (this.portraitImgEl.getAttribute('src') !== resolved) {
      this.portraitImgEl.src = resolved;
    }
    this.portraitImgEl.setAttribute('aria-label', `${portrait.toUpperCase()} portrait`);
    this.portraitWrapEl.classList.add('visible');
  }

  private applyLineSideEffects(line: VnDialogueLine): void {
    if (line.sfx) this.audio.playSfx(line.sfx);
    if (line.cueId) void this.audio.playCue(line.cueId);
    if (line.ambienceId) this.audio.setAmbience(line.ambienceId, 1.0);
    if (line.setFlag) this.saves.setFlag(line.setFlag.key, line.setFlag.value);

    if (line.giveItem) {
      this.saves.addItem(line.giveItem.id, line.giveItem.qty ?? 1);
      this.audio.playSfx('item_pickup');
      if (line.giveItem.toast) this.cb.onShowToast(line.giveItem.toast, 'amber');
    }
    if (line.equipWeapon) {
      const save = this.saves.getActiveSave();
      const member = save?.party.find((m) => m.id === line.equipWeapon!.memberId);
      if (member) {
        member.weapon = line.equipWeapon.weaponId;
        member.atk = Math.max(member.atk, 14);
      }
    }
    if (line.giveTape) {
      this.saves.addItem(line.giveTape.cassetteId, 1);
      const save = this.saves.getActiveSave();
      if (save && !save.lostTapes.includes(line.giveTape.title)) {
        save.lostTapes.push(line.giveTape.title);
      }
      this.audio.playSfx('cassette_unlock');
      this.cb.onShowToast(`TAPE ACQUIRED: ${line.giveTape.title}`, 'amber');
    }
    if (line.recruitMember) {
      const joined = this.saves.recruitMember(line.recruitMember);
      if (joined) {
        this.audio.playSfx('item_pickup');
        this.cb.onShowToast(`${line.recruitMember.toUpperCase()} JOINED THE PARTY`, 'cyan');
      }
    }
    if (line.healParty) {
      this.saves.healActiveParty();
    }

    if (line.startBattle) this.pendingBattle = line.startBattle;
    if (line.openSaveDeck) this.pendingSave = true;
    if (line.openMap) this.pendingMap = true;
    if (line.triggerActEnd) this.pendingActEnd = true;
  }

  private popNextLine(): void {
    const next = this.queue.shift() ?? null;
    if (!next) {
      this.finishDialogue();
      return;
    }

    this.currentLine = next;
    this.shownChars = 0;
    this.charAccum = 0;
    this.waitingForChoice = false;
    this.choicesEl.innerHTML = '';

    // Hide initial CG cut-in after the first establishing line so player sees live 3D behind conversation!
    if (this.queue.length === 0 && !next.choices && this.cutInLayerEl.classList.contains('brief-bg')) {
      // Keep CG visible if only 1 line, otherwise drop back to live 3D cleanly
    }

    this.applyLineSideEffects(next);

    const speaker = (next.speaker ?? 'SIGNAL').toUpperCase();
    this.speakerTagEl.textContent = speaker;
    const isAmberSpeaker =
      speaker.includes('CAMP') ||
      speaker.includes('LOCKER') ||
      speaker.includes('CRATE') ||
      speaker.includes('STAIR') ||
      speaker.includes('SIGNAL LOST') ||
      speaker.includes('OCTOBER');
    this.speakerTagEl.classList.toggle('is-cyan', !isAmberSpeaker);
    this.speakerTagEl.classList.toggle('is-amber', isAmberSpeaker);

    this.setPortrait(next.portrait);
    this.textEl.textContent = '';
    this.hintEl.textContent = '…';
  }

  private renderChoices(choices: VnDialogueChoice[]): void {
    this.waitingForChoice = true;
    this.hintEl.textContent = 'SELECT';
    this.choicesEl.innerHTML = choices
      .map(
        (c, idx) =>
          `<button type="button" class="smt-choice-btn ${idx === 0 ? 'is-primary' : ''}" data-choice-idx="${idx}"><span class="smt-choice-arrow">${idx === 0 ? '▶' : '&nbsp;'}</span><span>${c.label}</span></button>`
      )
      .join('');

    this.choicesEl.querySelectorAll<HTMLButtonElement>('[data-choice-idx]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const choice = choices[Number(btn.dataset.choiceIdx)];
        if (!choice) return;
        this.audio.playSfx('ui_confirm');
        this.applyChoice(choice);
      });
    });
  }

  private applyChoice(choice: VnDialogueChoice): void {
    this.waitingForChoice = false;
    this.choicesEl.innerHTML = '';

    // Drop any establishing cut-in as soon as conversation branches so live 3D shines through!
    this.cutInLayerEl.classList.add('hidden');
    this.cutInLayerEl.classList.remove('brief-bg');

    if (choice.setFlag) this.saves.setFlag(choice.setFlag.key, choice.setFlag.value);
    if (choice.giveItem) {
      this.saves.addItem(choice.giveItem.id, choice.giveItem.qty ?? 1);
      this.audio.playSfx('item_pickup');
      if (choice.giveItem.toast) this.cb.onShowToast(choice.giveItem.toast, 'amber');
    }
    if (choice.giveTape) {
      this.saves.addItem(choice.giveTape.cassetteId, 1);
      this.audio.playSfx('cassette_unlock');
      this.cb.onShowToast(`TAPE ACQUIRED: ${choice.giveTape.title}`, 'amber');
    }
    if (choice.recruitMember) {
      this.saves.recruitMember(choice.recruitMember);
    }
    if (choice.healParty) this.saves.healActiveParty();
    if (choice.startBattle) this.pendingBattle = choice.startBattle;
    if (choice.openSaveDeck) this.pendingSave = true;
    if (choice.openMap) this.pendingMap = true;
    if (choice.triggerActEnd) this.pendingActEnd = true;

    if (choice.lines && choice.lines.length > 0) {
      this.queue = [...choice.lines, ...this.queue];
    }
    this.popNextLine();
  }

  public handleAdvance(): void {
    if (!this.active) return;
    this.audio.unlock();

    if (this.mode === 'cutin_only') {
      this.audio.playSfx('ui_confirm');
      const cb = this.onCompleteCb;
      this.close();
      cb?.();
      return;
    }

    if (!this.currentLine || this.waitingForChoice) return;

    // Fast-forward typewriter if mid-line
    if (this.shownChars < this.currentLine.text.length) {
      this.shownChars = this.currentLine.text.length;
      this.textEl.textContent = this.currentLine.text;
      if (this.currentLine.choices && this.currentLine.choices.length > 0) {
        this.renderChoices(this.currentLine.choices);
      } else {
        this.hintEl.textContent = 'TAP / [SPACE] ▶';
      }
      return;
    }

    // Dismiss initial establishing CG after line 1 so remaining dialogue plays directly over live 3D!
    if (!this.cutInLayerEl.classList.contains('hidden')) {
      this.cutInLayerEl.classList.add('hidden');
      this.cutInLayerEl.classList.remove('brief-bg');
    }

    this.audio.playSfx('ui_cursor');
    this.popNextLine();
  }

  private finishDialogue(): void {
    const battle = this.pendingBattle;
    const openSave = this.pendingSave;
    const openMap = this.pendingMap;
    const actEnd = this.pendingActEnd;
    const doneCb = this.onCompleteCb;

    this.close();

    if (battle) {
      this.cb.onStartBattle(battle);
      return;
    }
    if (actEnd) {
      this.cb.onActComplete();
      return;
    }
    if (openSave) {
      this.cb.onOpenSave();
      return;
    }
    if (openMap) {
      this.cb.onOpenMap();
      return;
    }
    doneCb?.();
  }

  public close(): void {
    this.active = false;
    this.mode = 'none';
    this.currentLine = null;
    this.queue = [];
    this.onCompleteCb = null;
    this.waitingForChoice = false;
    this.root.classList.remove('open');
    this.cutInLayerEl.classList.add('hidden');
    this.dialogLayerEl.classList.add('hidden');
    this.audio.setDialogueDucking(false);
    this.cb.onCloseOverlay();
  }

  public update(dt: number): void {
    if (!this.active || this.mode !== 'dialogue' || !this.currentLine) return;

    const full = this.currentLine.text;
    if (this.shownChars < full.length) {
      this.charAccum += dt * 52;
      while (this.charAccum >= 1 && this.shownChars < full.length) {
        this.charAccum -= 1;
        this.shownChars++;
        const ch = full[this.shownChars - 1] ?? '';
        if (this.shownChars % 2 === 1 && /[a-zA-Z0-9]/.test(ch)) {
          const voice: VoiceCharacter = this.currentLine.voice ?? 'narrator';
          this.audio.sfx.playVoiceBlip(voice);
        }
      }
      this.textEl.textContent = full.slice(0, this.shownChars);
      if (this.shownChars >= full.length) {
        if (this.currentLine.choices && this.currentLine.choices.length > 0) {
          this.renderChoices(this.currentLine.choices);
        } else {
          this.hintEl.textContent = 'TAP / [SPACE] ▶';
        }
      }
    }
  }
}
