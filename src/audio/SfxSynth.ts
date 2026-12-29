export type VoiceCharacter =
  | 'sam'
  | 'danny'
  | 'maya'
  | 'vesper'
  | 'rivet'
  | 'static'
  | 'narrator';

export type SfxId =
  // UI & Cassette Deck Hardware
  | 'ui_cursor'
  | 'ui_confirm'
  | 'ui_cancel'
  | 'ui_error'
  | 'tape_load'
  | 'tape_save'
  | 'cassette_equip'
  // Character Dialogue Voice Blips
  | 'voice_sam'
  | 'voice_danny'
  | 'voice_maya'
  | 'voice_vesper'
  | 'voice_rivet'
  | 'voice_static'
  | 'voice_narrator'
  // Overworld & Story Foley
  | 'step_wood'
  | 'step_creak_loud'
  | 'step_wet_pavement'
  | 'step_puddle'
  | 'step_mud'
  | 'walkie_squelch_in'
  | 'walkie_squelch_out'
  | 'door_open'
  | 'light_switch'
  | 'item_pickup'
  | 'cassette_unlock'
  | 'lantern_rest'
  // Battle & Oscilloscope Combat
  | 'battle_start'
  | 'attack_swing'
  | 'hit_normal'
  | 'hit_crit'
  | 'hit_miss'
  | 'enemy_telegraph'
  | 'player_hurt'
  | 'guard_brace'
  | 'skill_heal'
  | 'enemy_pacified'
  | 'enemy_defeated'
  | 'level_up';

export interface SfxCatalogEntry {
  id: string;
  label: string;
  description: string;
  trigger: (synth: SfxSynth) => void;
}

/**
 * HOMEBOUND (1995) — Procedural Web Audio Analog SFX Synthesizer
 *
 * Routed through a dedicated `sfxGain` bus with subtle 1995 cassette-tape warmth
 * (gentle soft-clipping saturator + warm 5.2 kHz low-pass shaping + low-mid body)
 * and ±4% pitch randomization on repeating sounds so nothing sounds robotic.
 */
export class SfxSynth {
  private readonly ctx: AudioContext;
  private readonly sfxGain: GainNode;
  private readonly busInput: GainNode;
  private whiteNoiseBuffer: AudioBuffer | null = null;
  private pinkNoiseBuffer: AudioBuffer | null = null;
  private volume = 0.85;

  constructor(ctx: AudioContext, destination: AudioNode, initialVolume = 0.85) {
    this.ctx = ctx;
    this.volume = Math.max(0, Math.min(1, initialVolume));

    // Dedicated SFX bus chain: busInput -> warmthShelf -> tapeSat -> tapeLP -> sfxGain -> destination
    const busInput = ctx.createGain();
    busInput.gain.value = 1.0;

    const warmthShelf = ctx.createBiquadFilter();
    warmthShelf.type = 'lowshelf';
    warmthShelf.frequency.value = 260;
    warmthShelf.gain.value = 2.2;

    const tapeSat = ctx.createWaveShaper();
    tapeSat.curve = SfxSynth.createTapeWarmthCurve(0.18);
    tapeSat.oversample = '2x';

    const tapeLP = ctx.createBiquadFilter();
    tapeLP.type = 'lowpass';
    tapeLP.frequency.value = 5400;
    tapeLP.Q.value = 0.65;

    const sfxGain = ctx.createGain();
    sfxGain.gain.value = this.volume;

    busInput.connect(warmthShelf);
    warmthShelf.connect(tapeSat);
    tapeSat.connect(tapeLP);
    tapeLP.connect(sfxGain);
    sfxGain.connect(destination);

    this.busInput = busInput;
    this.sfxGain = sfxGain;
  }

  private static createTapeWarmthCurve(drive: number): Float32Array<ArrayBuffer> {
    const samples = 512;
    const curve = new Float32Array(new ArrayBuffer(samples * 4));
    const k = drive * 8;
    for (let i = 0; i < samples; i++) {
      const x = (i * 2) / samples - 1;
      curve[i] = ((1 + k) * x) / (1 + k * Math.abs(x));
    }
    return curve;
  }

  public setVolume(volume: number): void {
    this.volume = Math.max(0, Math.min(1, volume));
    this.sfxGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.015);
  }

  public getVolume(): number {
    return this.volume;
  }

  private ensureRunning(): boolean {
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => undefined);
    }
    return this.ctx.state !== 'closed';
  }

  /**
   * Subtle ±4% pitch randomization so repeating ticks, blips, and footsteps stay organic.
   */
  private jitter(base: number, spread = 0.04): number {
    return base * (1 - spread + Math.random() * spread * 2);
  }

  private getWhiteNoiseBuffer(): AudioBuffer {
    if (this.whiteNoiseBuffer) return this.whiteNoiseBuffer;
    const sampleRate = this.ctx.sampleRate;
    const length = sampleRate * 2;
    const buffer = this.ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.whiteNoiseBuffer = buffer;
    return buffer;
  }

  private getPinkNoiseBuffer(): AudioBuffer {
    if (this.pinkNoiseBuffer) return this.pinkNoiseBuffer;
    const sampleRate = this.ctx.sampleRate;
    const length = sampleRate * 2;
    const buffer = this.ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.969 * b2 + white * 0.153852;
      b3 = 0.8665 * b3 + white * 0.3104856;
      b4 = 0.55 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.016898;
      data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11));
      b6 = white * 0.115926;
    }
    this.pinkNoiseBuffer = buffer;
    return buffer;
  }

  private playFilteredNoise(
    start: number,
    dur: number,
    opts: {
      pink?: boolean;
      filterType: BiquadFilterType;
      freqStart: number;
      freqEnd?: number;
      q?: number;
      gain: number;
      attack?: number;
    }
  ): void {
    const src = this.ctx.createBufferSource();
    src.buffer = opts.pink ? this.getPinkNoiseBuffer() : this.getWhiteNoiseBuffer();

    const filter = this.ctx.createBiquadFilter();
    filter.type = opts.filterType;
    filter.frequency.setValueAtTime(opts.freqStart, start);
    if (opts.freqEnd !== undefined) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(20, opts.freqEnd), start + dur);
    }
    if (opts.q !== undefined) {
      filter.Q.setValueAtTime(opts.q, start);
    }

    const g = this.ctx.createGain();
    const atk = Math.min(dur * 0.4, opts.attack ?? 0.004);
    g.gain.setValueAtTime(0.0008, start);
    g.gain.linearRampToValueAtTime(opts.gain, start + atk);
    g.gain.exponentialRampToValueAtTime(0.0008, start + dur);

    src.connect(filter).connect(g).connect(this.busInput);
    src.start(start, Math.random() * 0.9);
    src.stop(start + dur + 0.02);
  }

  private playTone(
    start: number,
    dur: number,
    opts: {
      type: OscillatorType;
      freqStart: number;
      freqEnd?: number;
      gain: number;
      attack?: number;
      lowpassHz?: number;
      detune?: number;
    }
  ): void {
    const osc = this.ctx.createOscillator();
    osc.type = opts.type;
    osc.frequency.setValueAtTime(opts.freqStart, start);
    if (opts.freqEnd !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.freqEnd), start + dur);
    }
    if (opts.detune !== undefined) {
      osc.detune.setValueAtTime(opts.detune, start);
    }

    const g = this.ctx.createGain();
    const atk = Math.min(dur * 0.4, opts.attack ?? 0.005);
    g.gain.setValueAtTime(0.0008, start);
    g.gain.linearRampToValueAtTime(opts.gain, start + atk);
    g.gain.exponentialRampToValueAtTime(0.0008, start + dur);

    if (opts.lowpassHz) {
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(opts.lowpassHz, start);
      osc.connect(lp).connect(g).connect(this.busInput);
    } else {
      osc.connect(g).connect(this.busInput);
    }

    osc.start(start);
    osc.stop(start + dur + 0.015);
  }

  private playRhodesNote(start: number, freq: number, dur: number, gain: number): void {
    // Warm electric piano: triangle fundamental + soft bell overtone
    this.playTone(start, dur, {
      type: 'triangle',
      freqStart: freq,
      gain,
      attack: 0.008,
      lowpassHz: 2400,
    });
    this.playTone(start, Math.min(dur * 0.55, 0.14), {
      type: 'sine',
      freqStart: freq * 2.002,
      gain: gain * 0.34,
      attack: 0.004,
    });
    this.playTone(start, Math.min(dur * 0.22, 0.055), {
      type: 'sine',
      freqStart: freq * 4.0,
      gain: gain * 0.12,
      attack: 0.002,
    });
  }

  // ============================================================================
  // UNIFIED `play(id)` ENTRYPOINT
  // ============================================================================

  public play(id: SfxId, opts?: { pitch?: number }): void {
    if (!this.ensureRunning()) return;
    const pitch = opts?.pitch ?? 1.0;

    switch (id) {
      // UI & Cassette Deck Hardware
      case 'ui_cursor':
        this.playTunerTick(pitch);
        break;
      case 'ui_confirm':
        this.playUiConfirm();
        break;
      case 'ui_cancel':
        this.playUiCancel();
        break;
      case 'ui_error':
        this.playUiError();
        break;
      case 'tape_load':
        this.playTapeLoad();
        break;
      case 'tape_save':
        this.playTapeSave();
        break;
      case 'cassette_equip':
        this.playCassetteEquip();
        break;

      // Character Dialogue Voice Blips
      case 'voice_sam':
        this.playVoiceBlip('sam');
        break;
      case 'voice_danny':
        this.playVoiceBlip('danny');
        break;
      case 'voice_maya':
        this.playVoiceBlip('maya');
        break;
      case 'voice_vesper':
        this.playVoiceBlip('vesper');
        break;
      case 'voice_rivet':
        this.playVoiceBlip('rivet');
        break;
      case 'voice_static':
        this.playVoiceBlip('static');
        break;
      case 'voice_narrator':
        this.playVoiceBlip('narrator');
        break;

      // Overworld & Story Foley
      case 'step_wood':
        this.playStepWood();
        break;
      case 'step_creak_loud':
        this.playStepCreakLoud();
        break;
      case 'step_wet_pavement':
        this.playStepWetPavement();
        break;
      case 'step_puddle':
        this.playStepPuddle();
        break;
      case 'step_mud':
        this.playStepMud();
        break;
      case 'walkie_squelch_in':
        this.playWalkieSquelchIn();
        break;
      case 'walkie_squelch_out':
        this.playWalkieSquelchOut();
        break;
      case 'door_open':
        this.playDoorOpen();
        break;
      case 'light_switch':
        this.playLightSwitch();
        break;
      case 'item_pickup':
        this.playItemPickup();
        break;
      case 'cassette_unlock':
        this.playCassetteUnlock();
        break;
      case 'lantern_rest':
        this.playLanternRest();
        break;

      // Battle & Oscilloscope Combat
      case 'battle_start':
        this.playBattleStart();
        break;
      case 'attack_swing':
        this.playAttackSwing();
        break;
      case 'hit_normal':
        this.playHitNormal();
        break;
      case 'hit_crit':
        this.playHitCrit();
        break;
      case 'hit_miss':
        this.playHitMiss();
        break;
      case 'enemy_telegraph':
        this.playEnemyTelegraph();
        break;
      case 'player_hurt':
        this.playPlayerHurt();
        break;
      case 'guard_brace':
        this.playGuardBrace();
        break;
      case 'skill_heal':
        this.playSkillHeal();
        break;
      case 'enemy_pacified':
        this.playEnemyPacified();
        break;
      case 'enemy_defeated':
        this.playEnemyDefeated();
        break;
      case 'level_up':
        this.playLevelUp();
        break;
    }
  }

  // ============================================================================
  // 1. UI & CASSETTE DECK HARDWARE
  // ============================================================================

  /** `ui_cursor`: tactile radio-dial detent tick (±4% pitch variation) */
  public playTunerTick(pitchMultiplier = 1): void {
    if (!this.ensureRunning()) return;
    const now = this.ctx.currentTime;
    const p = this.jitter(pitchMultiplier, 0.04);

    this.playTone(now, 0.022, {
      type: 'square',
      freqStart: 1380 * p,
      freqEnd: 580 * p,
      gain: 0.13,
      attack: 0.002,
      lowpassHz: 3200,
    });
    this.playFilteredNoise(now, 0.013, {
      filterType: 'bandpass',
      freqStart: 2700 * p,
      q: 2.2,
      gain: 0.09,
      attack: 0.001,
    });
  }

  /** `ui_confirm`: crisp cassette play-button clunk + warm subtle chime */
  private playUiConfirm(): void {
    const now = this.ctx.currentTime;
    const p = this.jitter(1, 0.025);
    // Mechanical button press thud
    this.playTone(now, 0.055, {
      type: 'triangle',
      freqStart: 135 * p,
      freqEnd: 46,
      gain: 0.28,
      attack: 0.003,
    });
    this.playFilteredNoise(now + 0.012, 0.022, {
      filterType: 'bandpass',
      freqStart: 1900,
      q: 2.4,
      gain: 0.18,
      attack: 0.002,
    });
    // Warm subtle chime (E5 -> B5)
    this.playRhodesNote(now + 0.024, 659.25 * p, 0.09, 0.14);
    this.playRhodesNote(now + 0.072, 987.77 * p, 0.16, 0.15);
  }

  /** `ui_cancel`: soft cassette stop-button click */
  private playUiCancel(): void {
    const now = this.ctx.currentTime;
    const p = this.jitter(1, 0.03);
    this.playFilteredNoise(now, 0.018, {
      filterType: 'bandpass',
      freqStart: 1250 * p,
      q: 1.9,
      gain: 0.17,
      attack: 0.002,
    });
    this.playTone(now + 0.008, 0.06, {
      type: 'triangle',
      freqStart: 360 * p,
      freqEnd: 210 * p,
      gain: 0.16,
      attack: 0.003,
      lowpassHz: 1500,
    });
  }

  /** `ui_error`: short walkie-talkie static buzz */
  private playUiError(): void {
    const now = this.ctx.currentTime;
    this.playFilteredNoise(now, 0.11, {
      filterType: 'bandpass',
      freqStart: 1200,
      freqEnd: 780,
      q: 1.4,
      gain: 0.22,
      attack: 0.006,
    });
    this.playTone(now, 0.095, {
      type: 'sawtooth',
      freqStart: 145,
      freqEnd: 118,
      gain: 0.14,
      attack: 0.004,
      lowpassHz: 900,
    });
  }

  /** `tape_load`: mechanical cassette latch clunk + brief tape-motor whir */
  private playTapeLoad(): void {
    const now = this.ctx.currentTime;
    this.playCassetteClunk();
    // Tape motor spin-up whir
    this.playTone(now + 0.085, 0.22, {
      type: 'sawtooth',
      freqStart: 140,
      freqEnd: 310,
      gain: 0.08,
      attack: 0.04,
      lowpassHz: 950,
    });
    this.playFilteredNoise(now + 0.09, 0.21, {
      pink: true,
      filterType: 'bandpass',
      freqStart: 620,
      freqEnd: 1150,
      q: 2.0,
      gain: 0.1,
      attack: 0.03,
    });
  }

  /** `tape_save`: mechanical cassette latch clunk + REC-head lock + motor whir */
  private playTapeSave(): void {
    const now = this.ctx.currentTime;
    this.playCassetteClunk();
    this.playTone(now + 0.08, 0.24, {
      type: 'triangle',
      freqStart: 175,
      freqEnd: 265,
      gain: 0.11,
      attack: 0.03,
      lowpassHz: 1100,
    });
    this.playFilteredNoise(now + 0.085, 0.22, {
      pink: true,
      filterType: 'bandpass',
      freqStart: 780,
      freqEnd: 940,
      q: 1.8,
      gain: 0.09,
      attack: 0.025,
    });
    // Warm REC confirm tone
    this.playRhodesNote(now + 0.22, 523.25, 0.16, 0.14);
    this.playRhodesNote(now + 0.30, 783.99, 0.22, 0.16);
  }

  /** `cassette_equip`: tape insert click + 200ms speed-up pitch sweep */
  private playCassetteEquip(): void {
    const now = this.ctx.currentTime;
    this.playCassetteClunk();
    // 200ms tape capstan speed-up pitch sweep
    this.playTone(now + 0.065, 0.2, {
      type: 'triangle',
      freqStart: 220,
      freqEnd: 660,
      gain: 0.15,
      attack: 0.015,
      lowpassHz: 2200,
    });
    this.playTone(now + 0.065, 0.2, {
      type: 'sawtooth',
      freqStart: 110,
      freqEnd: 330,
      gain: 0.06,
      attack: 0.02,
      lowpassHz: 1400,
    });
  }

  /** Tactile mechanical cassette deck latch thud + plastic spring snap (legacy & core helper) */
  public playCassetteClunk(): void {
    if (!this.ensureRunning()) return;
    const now = this.ctx.currentTime;
    const p = this.jitter(1, 0.03);

    this.playTone(now, 0.082, {
      type: 'triangle',
      freqStart: 118 * p,
      freqEnd: 38,
      gain: 0.36,
      attack: 0.004,
    });
    this.playFilteredNoise(now + 0.03, 0.028, {
      filterType: 'bandpass',
      freqStart: 1650 * p,
      q: 2.5,
      gain: 0.26,
      attack: 0.002,
    });
    this.playTone(now + 0.064, 0.026, {
      type: 'square',
      freqStart: 260 * p,
      freqEnd: 140 * p,
      gain: 0.09,
      attack: 0.002,
      lowpassHz: 1600,
    });
  }

  public playConfirmChime(): void {
    if (!this.ensureRunning()) return;
    this.playUiConfirm();
  }

  public playCancelChime(): void {
    if (!this.ensureRunning()) return;
    this.playUiCancel();
  }

  public playStaticBurst(durationSec = 0.14): void {
    if (!this.ensureRunning()) return;
    const now = this.ctx.currentTime;
    const dur = Math.max(0.04, Math.min(0.6, durationSec));
    this.playFilteredNoise(now, dur, {
      filterType: 'bandpass',
      freqStart: 1350,
      freqEnd: 920,
      q: 1.1,
      gain: 0.22,
      attack: 0.01,
    });
  }

  public playTapeRewind(): void {
    if (!this.ensureRunning()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const lp = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(280, now);
    osc.frequency.exponentialRampToValueAtTime(1120, now + 0.14);
    osc.frequency.exponentialRampToValueAtTime(340, now + 0.24);
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1800, now);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.13, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    osc.connect(lp).connect(gain).connect(this.busInput);
    osc.start(now);
    osc.stop(now + 0.26);
  }

  public playSignalPing(): void {
    if (!this.ensureRunning()) return;
    this.playEnemyTelegraph();
  }

  // ============================================================================
  // 2. CHARACTER DIALOGUE VOICE BLIPS
  // ============================================================================

  public playVoiceBlip(voice: VoiceCharacter | number = 'sam'): void {
    if (!this.ensureRunning()) return;
    const now = this.ctx.currentTime;

    if (typeof voice === 'number') {
      this.playTone(now, 0.042, {
        type: 'triangle',
        freqStart: this.jitter(voice, 0.04),
        gain: 0.14,
        attack: 0.004,
        lowpassHz: 2200,
      });
      return;
    }

    switch (voice) {
      case 'sam': {
        // Warm, gentle mid-register triangle/Rhodes blip
        const f = this.jitter(392, 0.04);
        this.playTone(now, 0.048, {
          type: 'triangle',
          freqStart: f,
          freqEnd: f * 0.97,
          gain: 0.16,
          attack: 0.005,
          lowpassHz: 2200,
        });
        this.playTone(now, 0.028, {
          type: 'sine',
          freqStart: f * 2,
          gain: 0.055,
          attack: 0.003,
        });
        break;
      }
      case 'danny': {
        // Slightly deeper muted acoustic / lo-fi square blip
        const f = this.jitter(248, 0.04);
        this.playTone(now, 0.054, {
          type: 'square',
          freqStart: f,
          freqEnd: f * 0.95,
          gain: 0.11,
          attack: 0.005,
          lowpassHz: 1100,
        });
        this.playTone(now, 0.05, {
          type: 'triangle',
          freqStart: f * 0.5,
          gain: 0.1,
          attack: 0.004,
        });
        break;
      }
      case 'maya': {
        // Light, crisp nylon-pluck woody blip
        const f = this.jitter(588, 0.04);
        this.playTone(now, 0.042, {
          type: 'triangle',
          freqStart: f * 1.12,
          freqEnd: f,
          gain: 0.14,
          attack: 0.002,
          lowpassHz: 2800,
        });
        this.playFilteredNoise(now, 0.012, {
          filterType: 'bandpass',
          freqStart: 2200,
          q: 3.0,
          gain: 0.06,
          attack: 0.001,
        });
        break;
      }
      case 'vesper': {
        // Snappy 16-bit synth-punk pulse blip
        const f = this.jitter(218, 0.04);
        this.playTone(now, 0.046, {
          type: 'sawtooth',
          freqStart: f * 1.06,
          freqEnd: f * 0.94,
          gain: 0.12,
          attack: 0.002,
          lowpassHz: 2400,
          detune: -8,
        });
        this.playTone(now, 0.04, {
          type: 'square',
          freqStart: f * 2,
          gain: 0.045,
          attack: 0.002,
          lowpassHz: 2600,
          detune: 9,
        });
        break;
      }
      case 'rivet': {
        // Deep boombox sub-thump + tiny radio click
        const f = this.jitter(118, 0.04);
        this.playTone(now, 0.062, {
          type: 'sine',
          freqStart: f * 1.35,
          freqEnd: f * 0.65,
          gain: 0.24,
          attack: 0.003,
        });
        this.playFilteredNoise(now, 0.014, {
          filterType: 'highpass',
          freqStart: 2600,
          gain: 0.08,
          attack: 0.001,
        });
        break;
      }
      case 'static': {
        // Detuned bitcrushed interference warble (Drift entities / Static King)
        const f = this.jitter(185, 0.12);
        this.playTone(now, 0.055, {
          type: 'sawtooth',
          freqStart: f,
          freqEnd: f * (Math.random() > 0.5 ? 1.45 : 0.68),
          gain: 0.09,
          attack: 0.002,
          lowpassHz: 1900,
          detune: (Math.random() - 0.5) * 90,
        });
        this.playFilteredNoise(now, 0.048, {
          filterType: 'bandpass',
          freqStart: this.jitter(1650, 0.18),
          q: 3.5,
          gain: 0.12,
          attack: 0.002,
        });
        break;
      }
      case 'narrator': {
        // Soft muted typewriter tick
        const p = this.jitter(1, 0.04);
        this.playFilteredNoise(now, 0.015, {
          filterType: 'bandpass',
          freqStart: 1950 * p,
          q: 2.6,
          gain: 0.085,
          attack: 0.001,
        });
        this.playTone(now, 0.016, {
          type: 'triangle',
          freqStart: 520 * p,
          freqEnd: 280 * p,
          gain: 0.06,
          attack: 0.001,
          lowpassHz: 1400,
        });
        break;
      }
    }
  }

  // ============================================================================
  // 3. OVERWORLD & STORY FOLEY
  // ============================================================================

  /** `step_wood`: muted indoor hardwood thud */
  private playStepWood(): void {
    const now = this.ctx.currentTime;
    const p = this.jitter(1, 0.04);
    this.playTone(now, 0.042, {
      type: 'triangle',
      freqStart: 148 * p,
      freqEnd: 68 * p,
      gain: 0.13,
      attack: 0.003,
      lowpassHz: 600,
    });
    this.playFilteredNoise(now, 0.024, {
      pink: true,
      filterType: 'bandpass',
      freqStart: 540 * p,
      q: 1.5,
      gain: 0.06,
      attack: 0.002,
    });
  }

  /** `step_creak_loud`: Mercer House stairs Steps 4 & 9 resonant floorboard creak */
  private playStepCreakLoud(): void {
    const now = this.ctx.currentTime;
    const p = this.jitter(1, 0.04);
    this.playStepWood();
    // Creaking wooden plank friction groan (frequency-modulated narrow resonance)
    const osc = this.ctx.createOscillator();
    const lfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();
    const bp = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(190 * p, now + 0.01);
    osc.frequency.linearRampToValueAtTime(142 * p, now + 0.14);
    osc.frequency.linearRampToValueAtTime(215 * p, now + 0.25);

    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(26 * p, now + 0.01);
    lfoGain.gain.setValueAtTime(24, now + 0.01);
    lfo.connect(lfoGain).connect(osc.frequency);

    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(680 * p, now + 0.01);
    bp.Q.setValueAtTime(4.2, now + 0.01);

    g.gain.setValueAtTime(0.0008, now + 0.01);
    g.gain.linearRampToValueAtTime(0.18, now + 0.045);
    g.gain.exponentialRampToValueAtTime(0.0008, now + 0.27);

    osc.connect(bp).connect(g).connect(this.busInput);
    osc.start(now + 0.01);
    lfo.start(now + 0.01);
    osc.stop(now + 0.29);
    lfo.stop(now + 0.29);
  }

  /** `step_wet_pavement`: rain-slick asphalt shoe tap + subtle wet sheen */
  private playStepWetPavement(): void {
    const now = this.ctx.currentTime;
    const p = this.jitter(1, 0.04);
    this.playTone(now, 0.03, {
      type: 'triangle',
      freqStart: 190 * p,
      freqEnd: 85 * p,
      gain: 0.09,
      attack: 0.002,
      lowpassHz: 900,
    });
    this.playFilteredNoise(now, 0.048, {
      filterType: 'bandpass',
      freqStart: 2400 * p,
      freqEnd: 1500 * p,
      q: 1.4,
      gain: 0.08,
      attack: 0.004,
    });
  }

  /** `step_puddle`: crisp shallow puddle splash */
  private playStepPuddle(): void {
    const now = this.ctx.currentTime;
    const p = this.jitter(1, 0.04);
    this.playFilteredNoise(now, 0.12, {
      filterType: 'bandpass',
      freqStart: 1450 * p,
      freqEnd: 3100 * p,
      q: 1.1,
      gain: 0.14,
      attack: 0.008,
    });
    this.playTone(now + 0.015, 0.055, {
      type: 'sine',
      freqStart: 420 * p,
      freqEnd: 880 * p,
      gain: 0.055,
      attack: 0.005,
    });
  }

  /** `step_mud`: damp earth/pine-needle squelch */
  private playStepMud(): void {
    const now = this.ctx.currentTime;
    const p = this.jitter(1, 0.04);
    this.playFilteredNoise(now, 0.085, {
      pink: true,
      filterType: 'lowpass',
      freqStart: 920 * p,
      freqEnd: 380 * p,
      q: 2.0,
      gain: 0.13,
      attack: 0.01,
    });
    this.playTone(now, 0.05, {
      type: 'sine',
      freqStart: 115 * p,
      freqEnd: 62 * p,
      gain: 0.1,
      attack: 0.006,
    });
  }

  /** `walkie_squelch_in`: classic 90s radio PTT click + static burst */
  private playWalkieSquelchIn(): void {
    const now = this.ctx.currentTime;
    // Plastic PTT switch click
    this.playFilteredNoise(now, 0.014, {
      filterType: 'highpass',
      freqStart: 2200,
      gain: 0.22,
      attack: 0.001,
    });
    // Squelch static burst
    this.playFilteredNoise(now + 0.014, 0.14, {
      filterType: 'bandpass',
      freqStart: 1850,
      freqEnd: 1100,
      q: 1.6,
      gain: 0.24,
      attack: 0.006,
    });
    // Subtle carrier lock tone
    this.playTone(now + 0.03, 0.07, {
      type: 'sine',
      freqStart: 1140,
      gain: 0.07,
      attack: 0.004,
    });
  }

  /** `walkie_squelch_out`: static tail + classic 90s walkie-talkie roger beep */
  private playWalkieSquelchOut(): void {
    const now = this.ctx.currentTime;
    this.playFilteredNoise(now, 0.09, {
      filterType: 'bandpass',
      freqStart: 1550,
      freqEnd: 950,
      q: 1.5,
      gain: 0.19,
      attack: 0.004,
    });
    // Classic crisp 1995 radio roger beep (two-tone)
    this.playTone(now + 0.08, 0.065, {
      type: 'sine',
      freqStart: 1760,
      gain: 0.14,
      attack: 0.003,
    });
    this.playTone(now + 0.15, 0.09, {
      type: 'sine',
      freqStart: 1318.5,
      gain: 0.14,
      attack: 0.003,
    });
  }

  /** `door_open`: wooden latch snap + low hollow swing */
  private playDoorOpen(): void {
    const now = this.ctx.currentTime;
    const p = this.jitter(1, 0.03);
    this.playFilteredNoise(now, 0.025, {
      filterType: 'bandpass',
      freqStart: 2100 * p,
      q: 2.5,
      gain: 0.22,
      attack: 0.002,
    });
    this.playTone(now + 0.022, 0.12, {
      type: 'triangle',
      freqStart: 145 * p,
      freqEnd: 74 * p,
      gain: 0.22,
      attack: 0.01,
      lowpassHz: 700,
    });
    this.playFilteredNoise(now + 0.04, 0.14, {
      pink: true,
      filterType: 'lowpass',
      freqStart: 620,
      freqEnd: 260,
      gain: 0.1,
      attack: 0.02,
    });
  }

  /** `light_switch`: crisp plastic wall/flashlight click */
  private playLightSwitch(): void {
    const now = this.ctx.currentTime;
    const p = this.jitter(1, 0.03);
    this.playFilteredNoise(now, 0.012, {
      filterType: 'highpass',
      freqStart: 2600 * p,
      gain: 0.24,
      attack: 0.001,
    });
    this.playTone(now + 0.004, 0.018, {
      type: 'square',
      freqStart: 1850 * p,
      freqEnd: 920 * p,
      gain: 0.12,
      attack: 0.001,
    });
  }

  /** `item_pickup`: warm 3-note analog chime */
  private playItemPickup(): void {
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99]; // C5 -> E5 -> G5
    notes.forEach((freq, i) => {
      this.playRhodesNote(now + i * 0.068, freq, i === 2 ? 0.26 : 0.12, 0.17);
    });
  }

  /** `cassette_unlock`: nostalgic 5-note Rhodes arpeggio */
  private playCassetteUnlock(): void {
    const now = this.ctx.currentTime;
    // Nostalgic warm Maj9 arpeggio: C4 -> E4 -> G4 -> B4 -> D5
    const notes = [261.63, 329.63, 392.0, 493.88, 587.33];
    this.playCassetteClunk();
    notes.forEach((freq, i) => {
      this.playRhodesNote(now + 0.08 + i * 0.085, freq, i === 4 ? 0.55 : 0.22, 0.17);
    });
  }

  /** `lantern_rest`: warm swelling hum + gentle heal shimmer */
  private playLanternRest(): void {
    const now = this.ctx.currentTime;
    // Warm swelling amber lamp hum
    this.playTone(now, 0.65, {
      type: 'sine',
      freqStart: 196,
      freqEnd: 220,
      gain: 0.14,
      attack: 0.18,
    });
    this.playTone(now, 0.65, {
      type: 'triangle',
      freqStart: 293.66,
      freqEnd: 329.63,
      gain: 0.09,
      attack: 0.2,
      lowpassHz: 1200,
    });
    // Gentle ascending heal shimmer
    const shimmer = [523.25, 659.25, 783.99, 1046.5];
    shimmer.forEach((f, idx) => {
      this.playRhodesNote(now + 0.14 + idx * 0.09, f, 0.34, 0.13);
    });
  }

  // ============================================================================
  // 4. BATTLE & OSCILLOSCOPE COMBAT
  // ============================================================================

  /** `battle_start`: CRT power-on whine + short TV-static burst */
  private playBattleStart(): void {
    const now = this.ctx.currentTime;
    // CRT flyback power-on sweep (audible retro high whine settling down)
    this.playTone(now, 0.28, {
      type: 'sine',
      freqStart: 2600,
      freqEnd: 4200,
      gain: 0.1,
      attack: 0.015,
    });
    this.playTone(now, 0.22, {
      type: 'triangle',
      freqStart: 95,
      freqEnd: 48,
      gain: 0.26,
      attack: 0.008,
    });
    // Short TV-static burst
    this.playFilteredNoise(now + 0.04, 0.2, {
      filterType: 'bandpass',
      freqStart: 1700,
      freqEnd: 880,
      q: 1.0,
      gain: 0.26,
      attack: 0.01,
    });
  }

  /** `attack_swing`: crisp air whoosh */
  private playAttackSwing(): void {
    const now = this.ctx.currentTime;
    const p = this.jitter(1, 0.04);
    this.playFilteredNoise(now, 0.13, {
      pink: true,
      filterType: 'bandpass',
      freqStart: 520 * p,
      freqEnd: 2100 * p,
      q: 1.6,
      gain: 0.22,
      attack: 0.018,
    });
  }

  /** `hit_normal`: punchy lo-fi thud */
  private playHitNormal(): void {
    const now = this.ctx.currentTime;
    const p = this.jitter(1, 0.04);
    this.playTone(now, 0.11, {
      type: 'triangle',
      freqStart: 175 * p,
      freqEnd: 46,
      gain: 0.38,
      attack: 0.003,
    });
    this.playFilteredNoise(now, 0.065, {
      filterType: 'bandpass',
      freqStart: 980 * p,
      freqEnd: 380,
      q: 1.2,
      gain: 0.24,
      attack: 0.002,
    });
  }

  /** `hit_crit`: resonant oscilloscope sweet-spot harmonic chord */
  private playHitCrit(): void {
    const now = this.ctx.currentTime;
    const p = this.jitter(1, 0.02);
    // Impact punch
    this.playTone(now, 0.12, {
      type: 'triangle',
      freqStart: 195 * p,
      freqEnd: 48,
      gain: 0.36,
      attack: 0.002,
    });
    // Resonant oscilloscope sweet-spot chord (A4 + E5 + A5 + C#6)
    const chord = [440, 659.25, 880, 1108.73];
    chord.forEach((f, idx) => {
      this.playTone(now + idx * 0.018, 0.32, {
        type: idx % 2 === 0 ? 'triangle' : 'sine',
        freqStart: f * p,
        freqEnd: f * p * 1.006,
        gain: 0.14 - idx * 0.015,
        attack: 0.006,
      });
    });
  }

  /** `hit_miss`: dry air whiff */
  private playHitMiss(): void {
    const now = this.ctx.currentTime;
    const p = this.jitter(1, 0.04);
    this.playFilteredNoise(now, 0.14, {
      filterType: 'bandpass',
      freqStart: 1100 * p,
      freqEnd: 420 * p,
      q: 2.2,
      gain: 0.15,
      attack: 0.012,
    });
  }

  /** `enemy_telegraph`: sharp radio ping */
  private playEnemyTelegraph(): void {
    const now = this.ctx.currentTime;
    const p = this.jitter(1, 0.03);
    this.playTone(now, 0.24, {
      type: 'sine',
      freqStart: 987.77 * p,
      freqEnd: 940 * p,
      gain: 0.17,
      attack: 0.004,
    });
    this.playTone(now, 0.1, {
      type: 'square',
      freqStart: 1975.5 * p,
      gain: 0.05,
      attack: 0.002,
      lowpassHz: 3400,
    });
  }

  /** `player_hurt`: crunchy static impact */
  private playPlayerHurt(): void {
    const now = this.ctx.currentTime;
    const p = this.jitter(1, 0.04);
    this.playTone(now, 0.14, {
      type: 'sawtooth',
      freqStart: 155 * p,
      freqEnd: 52,
      gain: 0.28,
      attack: 0.003,
      lowpassHz: 1100,
    });
    this.playFilteredNoise(now, 0.15, {
      filterType: 'bandpass',
      freqStart: 1400 * p,
      freqEnd: 560,
      q: 1.0,
      gain: 0.26,
      attack: 0.003,
    });
  }

  /** `guard_brace`: tight muted clack */
  private playGuardBrace(): void {
    const now = this.ctx.currentTime;
    const p = this.jitter(1, 0.04);
    this.playTone(now, 0.045, {
      type: 'square',
      freqStart: 540 * p,
      freqEnd: 240 * p,
      gain: 0.15,
      attack: 0.002,
      lowpassHz: 1400,
    });
    this.playFilteredNoise(now, 0.025, {
      filterType: 'bandpass',
      freqStart: 1500 * p,
      q: 2.8,
      gain: 0.16,
      attack: 0.001,
    });
  }

  /** `skill_heal`: warm ascending synth-flute / Rhodes shimmer */
  private playSkillHeal(): void {
    const now = this.ctx.currentTime;
    const notes = [440, 554.37, 659.25, 880]; // A4 -> C#5 -> E5 -> A5
    notes.forEach((f, idx) => {
      const start = now + idx * 0.07;
      this.playRhodesNote(start, f, 0.26, 0.14);
      this.playTone(start, 0.22, {
        type: 'sine',
        freqStart: f * 2,
        gain: 0.045,
        attack: 0.02,
      });
    });
  }

  /** `enemy_pacified`: soft descending tape-stop / warm harmonic release */
  private playEnemyPacified(): void {
    const now = this.ctx.currentTime;
    // Gentle resonant chord fading into calm tape settle
    this.playRhodesNote(now, 523.25, 0.36, 0.15);
    this.playRhodesNote(now + 0.07, 659.25, 0.42, 0.15);
    this.playTone(now + 0.12, 0.38, {
      type: 'triangle',
      freqStart: 440,
      freqEnd: 220,
      gain: 0.12,
      attack: 0.02,
      lowpassHz: 1600,
    });
    this.playFilteredNoise(now + 0.05, 0.35, {
      pink: true,
      filterType: 'lowpass',
      freqStart: 1200,
      freqEnd: 220,
      gain: 0.1,
      attack: 0.03,
    });
  }

  /** `enemy_defeated`: descending tape-stop + static dissolve */
  private playEnemyDefeated(): void {
    const now = this.ctx.currentTime;
    // Classic analog cassette tape-stop pitch drop
    this.playTone(now, 0.42, {
      type: 'sawtooth',
      freqStart: 420,
      freqEnd: 58,
      gain: 0.16,
      attack: 0.01,
      lowpassHz: 1400,
    });
    this.playFilteredNoise(now, 0.44, {
      filterType: 'bandpass',
      freqStart: 1850,
      freqEnd: 260,
      q: 1.2,
      gain: 0.2,
      attack: 0.015,
    });
  }

  /** `level_up`: retro 16-bit fanfare arpeggio */
  private playLevelUp(): void {
    const now = this.ctx.currentTime;
    // Uplifting 16-bit Rhodes + square fanfare: C5 -> E5 -> G5 -> B5 -> C6
    const notes = [523.25, 659.25, 783.99, 987.77, 1046.5];
    notes.forEach((f, idx) => {
      const start = now + idx * 0.075;
      const dur = idx === notes.length - 1 ? 0.45 : 0.14;
      this.playRhodesNote(start, f, dur, 0.18);
      this.playTone(start, dur * 0.7, {
        type: 'square',
        freqStart: f,
        gain: 0.05,
        attack: 0.004,
        lowpassHz: 2800,
      });
    });
  }
}

export const SFX_CATALOG: readonly SfxCatalogEntry[] = [
  {
    id: 'ui_cursor',
    label: 'UI CURSOR TICK',
    description: 'Tactile 88-108 MHz radio-dial detent tick',
    trigger: (s) => s.play('ui_cursor'),
  },
  {
    id: 'ui_confirm',
    label: 'UI CONFIRM CLUNK',
    description: 'Cassette play-button clunk + warm subtle chime',
    trigger: (s) => s.play('ui_confirm'),
  },
  {
    id: 'ui_cancel',
    label: 'UI CANCEL CLICK',
    description: 'Soft cassette stop-button click',
    trigger: (s) => s.play('ui_cancel'),
  },
  {
    id: 'ui_error',
    label: 'UI ERROR STATIC',
    description: 'Short walkie-talkie static buzz',
    trigger: (s) => s.play('ui_error'),
  },
  {
    id: 'tape_save',
    label: 'TAPE SAVE / REC',
    description: 'Mechanical cassette latch + tape-motor whir',
    trigger: (s) => s.play('tape_save'),
  },
  {
    id: 'cassette_equip',
    label: 'CASSETTE EQUIP',
    description: 'Tape insert click + 200ms capstan speed-up sweep',
    trigger: (s) => s.play('cassette_equip'),
  },
  {
    id: 'voice_sam',
    label: 'VOICE: SAM',
    description: 'Warm mid-register triangle/Rhodes voice blip',
    trigger: (s) => s.play('voice_sam'),
  },
  {
    id: 'voice_danny',
    label: 'VOICE: DANNY',
    description: 'Deeper muted acoustic / lo-fi square blip',
    trigger: (s) => s.play('voice_danny'),
  },
  {
    id: 'voice_maya',
    label: 'VOICE: MAYA',
    description: 'Light crisp nylon-pluck woody blip',
    trigger: (s) => s.play('voice_maya'),
  },
  {
    id: 'voice_vesper',
    label: 'VOICE: VESPER',
    description: 'Snappy 16-bit synth-punk pulse blip',
    trigger: (s) => s.play('voice_vesper'),
  },
  {
    id: 'voice_rivet',
    label: 'VOICE: RIVET',
    description: 'Deep boombox sub-thump + tiny radio click',
    trigger: (s) => s.play('voice_rivet'),
  },
  {
    id: 'voice_static',
    label: 'VOICE: STATIC',
    description: 'Detuned bitcrushed Drift interference warble',
    trigger: (s) => s.play('voice_static'),
  },
  {
    id: 'step_creak_loud',
    label: 'STEP 4 / 9 CREAK',
    description: 'Mercer House stairs resonant floorboard creak',
    trigger: (s) => s.play('step_creak_loud'),
  },
  {
    id: 'walkie_squelch_out',
    label: 'WALKIE ROGER BEEP',
    description: '1995 radio PTT static burst + roger beep',
    trigger: (s) => s.play('walkie_squelch_out'),
  },
  {
    id: 'cassette_unlock',
    label: 'CASSETTE UNLOCK',
    description: 'Nostalgic 5-note Rhodes arpeggio fanfare',
    trigger: (s) => s.play('cassette_unlock'),
  },
  {
    id: 'battle_start',
    label: 'BATTLE CRT START',
    description: 'CRT power-on whine + TV-static burst',
    trigger: (s) => s.play('battle_start'),
  },
  {
    id: 'hit_crit',
    label: 'TUNER SWEET CRIT',
    description: 'Resonant oscilloscope sweet-spot harmonic chord',
    trigger: (s) => s.play('hit_crit'),
  },
  {
    id: 'level_up',
    label: 'TUNED UP FANFARE',
    description: 'Retro 16-bit level-up arpeggio',
    trigger: (s) => s.play('level_up'),
  },
];
