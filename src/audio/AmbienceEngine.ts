export type AmbienceId =
  | 'AMB_RAIN_INDOOR'
  | 'AMB_RAIN_OUTDOOR'
  | 'AMB_FLASH_FLOOD'
  | 'AMB_DRIFT_STATIC'
  | 'AMB_SAFE_LANTERN'
  | 'AMB_PAYPHONE_FOG'
  | 'AMB_HIGH_VOLTAGE'
  | 'AMB_NONE';

interface ActiveAmbienceBed {
  id: AmbienceId;
  gain: GainNode;
  stopNodes: Array<{ stop: () => void; disconnect: () => void }>;
  allNodes: AudioNode[];
  timers: number[];
  disposed: boolean;
}

const DEFAULT_CROSSFADE_SEC = 1.2;
const BATTLE_DUCK_LEVEL = 0.42;

/**
 * HOMEBOUND (1995) — Procedural Web Audio Atmospheric Ambience Engine
 *
 * Routed through a dedicated `ambienceGain` bus with smooth 1.2s crossfades
 * completely independent of MP3 BGM, plus automatic gentle battle ducking.
 *
 * Soundscapes:
 *  - `AMB_RAIN_INDOOR`  : muffled windowpane rain + 60Hz house/fridge hum + quiet wall-clock tick
 *  - `AMB_RAIN_OUTDOOR` : steady autumn drizzle + slow modulated wind gusts
 *  - `AMB_FLASH_FLOOD`  : heavy storm rain + roaring creek water + distant rolling thunder
 *  - `AMB_DRIFT_STATIC` : eerie CRT Channel-3 snow hiss + 60Hz hum + echoing water droplets
 *  - `AMB_SAFE_LANTERN` : gentle rain + warm cozy low-frequency streetlight/lantern hum
 *  - `AMB_PAYPHONE_FOG` : wet fog drizzle + subtle distant metallic phone-line hum
 *  - `AMB_HIGH_VOLTAGE` : rainy wind + 60Hz/120Hz power-line buzz + intermittent arc crackles
 *  - `AMB_NONE`         : clean fade-out for title screen or silent dramatic beats
 */
export class AmbienceEngine {
  private readonly ctx: AudioContext;
  private readonly ambienceGain: GainNode;
  private readonly battleDuckGain: GainNode;

  private pinkBuffer: AudioBuffer | null = null;
  private brownBuffer: AudioBuffer | null = null;
  private whiteBuffer: AudioBuffer | null = null;

  private currentBed: ActiveAmbienceBed | null = null;
  private currentId: AmbienceId = 'AMB_NONE';
  private pendingId: AmbienceId | null = null;
  private volume = 0.75;
  private battleDucked = false;

  constructor(ctx: AudioContext, destination: AudioNode, initialVolume = 0.75) {
    this.ctx = ctx;
    this.volume = Math.max(0, Math.min(1, initialVolume));

    const battleDuckGain = ctx.createGain();
    battleDuckGain.gain.value = 1.0;

    const ambienceGain = ctx.createGain();
    ambienceGain.gain.value = this.volume;

    battleDuckGain.connect(ambienceGain);
    ambienceGain.connect(destination);

    this.battleDuckGain = battleDuckGain;
    this.ambienceGain = ambienceGain;
  }

  public getCurrentAmbience(): AmbienceId {
    return this.currentId;
  }

  public getVolume(): number {
    return this.volume;
  }

  public setVolume(volume: number): void {
    this.volume = Math.max(0, Math.min(1, volume));
    this.ambienceGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.02);
  }

  /**
   * Auto-duck ambience slightly during battles so combat SFX and oscilloscope beats stay crisp.
   */
  public setBattleDucking(active: boolean): void {
    if (this.battleDucked === active) return;
    this.battleDucked = active;
    const now = this.ctx.currentTime;
    const target = active ? BATTLE_DUCK_LEVEL : 1.0;
    this.battleDuckGain.gain.cancelScheduledValues(now);
    this.battleDuckGain.gain.setValueAtTime(this.battleDuckGain.gain.value, now);
    this.battleDuckGain.gain.linearRampToValueAtTime(target, now + 0.45);
  }

  /**
   * Flush any ambience bed requested prior to AudioContext unlock.
   */
  public flushPending(): void {
    if (this.pendingId && this.ctx.state === 'running') {
      const id = this.pendingId;
      this.pendingId = null;
      this.setAmbience(id, DEFAULT_CROSSFADE_SEC);
    }
  }

  /**
   * Crossfade smoothly (default 1.2s) to a new procedural ambience bed.
   */
  public setAmbience(id: AmbienceId, crossfadeSec = DEFAULT_CROSSFADE_SEC): void {
    if (id === this.currentId && (this.currentBed !== null || id === 'AMB_NONE')) {
      return;
    }

    if (this.ctx.state === 'suspended') {
      this.pendingId = id;
      this.currentId = id;
      return;
    }

    this.pendingId = null;
    this.currentId = id;
    const fadeSec = Math.max(0.08, crossfadeSec);

    // Fade out and tear down outgoing bed cleanly
    if (this.currentBed) {
      const outgoing = this.currentBed;
      this.currentBed = null;
      this.fadeOutAndDispose(outgoing, fadeSec);
    }

    if (id === 'AMB_NONE') {
      return;
    }

    const incoming = this.createBed(id);
    this.currentBed = incoming;

    const now = this.ctx.currentTime;
    incoming.gain.gain.cancelScheduledValues(now);
    incoming.gain.gain.setValueAtTime(0.0001, now);
    incoming.gain.gain.linearRampToValueAtTime(1.0, now + fadeSec);
  }

  public stopAll(fadeSec = 0.4): void {
    this.setAmbience('AMB_NONE', fadeSec);
  }

  private fadeOutAndDispose(bed: ActiveAmbienceBed, fadeSec: number): void {
    if (bed.disposed) return;
    bed.disposed = true;
    for (const timer of bed.timers) {
      window.clearTimeout(timer);
      window.clearInterval(timer);
    }
    bed.timers.length = 0;

    const now = this.ctx.currentTime;
    bed.gain.gain.cancelScheduledValues(now);
    bed.gain.gain.setValueAtTime(bed.gain.gain.value, now);
    bed.gain.gain.linearRampToValueAtTime(0.0001, now + fadeSec);

    window.setTimeout(() => {
      for (const src of bed.stopNodes) {
        try {
          src.stop();
          src.disconnect();
        } catch {
          // already stopped
        }
      }
      for (const node of bed.allNodes) {
        try {
          node.disconnect();
        } catch {
          // already disconnected
        }
      }
    }, Math.ceil((fadeSec + 0.12) * 1000));
  }

  // ============================================================================
  // SHARED LOOPING NOISE BUFFERS (4 SECONDS EACH FOR SEAMLESS TEXTURE)
  // ============================================================================

  private getWhiteBuffer(): AudioBuffer {
    if (this.whiteBuffer) return this.whiteBuffer;
    const len = this.ctx.sampleRate * 4;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.whiteBuffer = buf;
    return buf;
  }

  private getPinkBuffer(): AudioBuffer {
    if (this.pinkBuffer) return this.pinkBuffer;
    const len = this.ctx.sampleRate * 4;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;
    for (let i = 0; i < len; i++) {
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
    this.pinkBuffer = buf;
    return buf;
  }

  private getBrownBuffer(): AudioBuffer {
    if (this.brownBuffer) return this.brownBuffer;
    const len = this.ctx.sampleRate * 4;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      lastOut = (lastOut + 0.02 * white) / 1.02;
      data[i] = Math.max(-1, Math.min(1, lastOut * 3.2));
    }
    this.brownBuffer = buf;
    return buf;
  }

  // ============================================================================
  // BED BUILDERS
  // ============================================================================

  private addLoopingNoise(
    bed: ActiveAmbienceBed,
    kind: 'white' | 'pink' | 'brown',
    filterType: BiquadFilterType,
    freq: number,
    q: number,
    gainVal: number,
    lfo?: { rateHz: number; depthHz: number }
  ): void {
    const src = this.ctx.createBufferSource();
    src.buffer =
      kind === 'white'
        ? this.getWhiteBuffer()
        : kind === 'brown'
          ? this.getBrownBuffer()
          : this.getPinkBuffer();
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.value = freq;
    filter.Q.value = q;

    const g = this.ctx.createGain();
    g.gain.value = gainVal;

    src.connect(filter).connect(g).connect(bed.gain);
    src.start(this.ctx.currentTime, Math.random() * 2);

    bed.stopNodes.push(src);
    bed.allNodes.push(src, filter, g);

    if (lfo) {
      const lfoOsc = this.ctx.createOscillator();
      const lfoGain = this.ctx.createGain();
      lfoOsc.type = 'sine';
      lfoOsc.frequency.value = lfo.rateHz;
      lfoGain.gain.value = lfo.depthHz;
      lfoOsc.connect(lfoGain).connect(filter.frequency);
      lfoOsc.start();
      bed.stopNodes.push(lfoOsc);
      bed.allNodes.push(lfoOsc, lfoGain);
    }
  }

  private addHumOsc(
    bed: ActiveAmbienceBed,
    type: OscillatorType,
    freq: number,
    gainVal: number,
    lowpassHz?: number
  ): void {
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;

    const g = this.ctx.createGain();
    g.gain.value = gainVal;

    if (lowpassHz) {
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = lowpassHz;
      osc.connect(lp).connect(g).connect(bed.gain);
      bed.allNodes.push(lp);
    } else {
      osc.connect(g).connect(bed.gain);
    }

    osc.start();
    bed.stopNodes.push(osc);
    bed.allNodes.push(osc, g);
  }

  private scheduleRandomEvent(
    bed: ActiveAmbienceBed,
    minMs: number,
    maxMs: number,
    fn: () => void
  ): void {
    const tick = (): void => {
      if (bed.disposed) return;
      if (this.ctx.state === 'running') {
        fn();
      }
      const nextDelay = minMs + Math.random() * (maxMs - minMs);
      const id = window.setTimeout(tick, nextDelay);
      bed.timers.push(id);
    };
    const initial = window.setTimeout(tick, minMs * 0.4 + Math.random() * (maxMs - minMs) * 0.5);
    bed.timers.push(initial);
  }

  private createBed(id: AmbienceId): ActiveAmbienceBed {
    const gain = this.ctx.createGain();
    gain.gain.value = 0.0001;
    gain.connect(this.battleDuckGain);

    const bed: ActiveAmbienceBed = {
      id,
      gain,
      stopNodes: [],
      allNodes: [gain],
      timers: [],
      disposed: false,
    };

    switch (id) {
      case 'AMB_RAIN_INDOOR': {
        // Muffled rain on windowpanes
        this.addLoopingNoise(bed, 'pink', 'lowpass', 620, 0.7, 0.22, {
          rateHz: 0.14,
          depthHz: 110,
        });
        this.addLoopingNoise(bed, 'brown', 'lowpass', 240, 0.6, 0.12);
        // Subtle 60Hz house / Admiral fridge hum + 120Hz harmonic
        this.addHumOsc(bed, 'sine', 60, 0.035);
        this.addHumOsc(bed, 'triangle', 120, 0.012, 260);
        // Quiet 1 Hz wall-clock tick-tock
        let tickToggle = false;
        const clockTimer = window.setInterval(() => {
          if (bed.disposed || this.ctx.state !== 'running') return;
          tickToggle = !tickToggle;
          const now = this.ctx.currentTime;
          const src = this.ctx.createBufferSource();
          src.buffer = this.getWhiteBuffer();
          const bp = this.ctx.createBiquadFilter();
          bp.type = 'bandpass';
          bp.frequency.value = tickToggle ? 2150 : 1780;
          bp.Q.value = 6.5;
          const g = this.ctx.createGain();
          g.gain.setValueAtTime(0.0005, now);
          g.gain.linearRampToValueAtTime(0.045, now + 0.002);
          g.gain.exponentialRampToValueAtTime(0.0005, now + 0.022);
          src.connect(bp).connect(g).connect(bed.gain);
          src.start(now, Math.random());
          src.stop(now + 0.03);
        }, 1000);
        bed.timers.push(clockTimer);
        break;
      }

      case 'AMB_RAIN_OUTDOOR': {
        // Steady autumn drizzle
        this.addLoopingNoise(bed, 'pink', 'bandpass', 1450, 0.55, 0.22);
        // Slow modulated autumn wind gusts
        this.addLoopingNoise(bed, 'brown', 'bandpass', 360, 1.4, 0.18, {
          rateHz: 0.11,
          depthHz: 180,
        });
        this.addLoopingNoise(bed, 'white', 'highpass', 3400, 0.5, 0.035);
        break;
      }

      case 'AMB_FLASH_FLOOD': {
        // Heavy storm rain + roaring low-passed creek surge
        this.addLoopingNoise(bed, 'pink', 'bandpass', 1650, 0.5, 0.3);
        this.addLoopingNoise(bed, 'brown', 'lowpass', 420, 0.9, 0.34, {
          rateHz: 0.22,
          depthHz: 140,
        });
        // Occasional distant rolling thunder
        this.scheduleRandomEvent(bed, 6500, 13000, () => {
          const now = this.ctx.currentTime;
          const dur = 2.4 + Math.random() * 1.4;
          const src = this.ctx.createBufferSource();
          src.buffer = this.getBrownBuffer();
          const lp = this.ctx.createBiquadFilter();
          lp.type = 'lowpass';
          lp.frequency.setValueAtTime(160, now);
          lp.frequency.exponentialRampToValueAtTime(55, now + dur);
          const g = this.ctx.createGain();
          g.gain.setValueAtTime(0.001, now);
          g.gain.linearRampToValueAtTime(0.32, now + 0.18);
          g.gain.exponentialRampToValueAtTime(0.001, now + dur);
          src.connect(lp).connect(g).connect(bed.gain);
          src.start(now, Math.random() * 1.5);
          src.stop(now + dur + 0.05);
        });
        break;
      }

      case 'AMB_DRIFT_STATIC': {
        // Eerie soft CRT Channel-3 snow hiss
        this.addLoopingNoise(bed, 'white', 'bandpass', 2200, 0.85, 0.085, {
          rateHz: 0.17,
          depthHz: 420,
        });
        this.addLoopingNoise(bed, 'pink', 'lowpass', 780, 0.7, 0.12);
        // Faint 60Hz CRT/transformer hum
        this.addHumOsc(bed, 'sine', 60, 0.042);
        this.addHumOsc(bed, 'sine', 180, 0.01);
        // Occasional echoing culvert water droplet
        this.scheduleRandomEvent(bed, 2400, 5600, () => {
          const now = this.ctx.currentTime;
          const baseFreq = 920 + Math.random() * 520;
          for (let echo = 0; echo < 3; echo++) {
            const t = now + echo * 0.24;
            const osc = this.ctx.createOscillator();
            const g = this.ctx.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(baseFreq, t);
            osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.48, t + 0.055);
            const vol = 0.075 * Math.pow(0.42, echo);
            g.gain.setValueAtTime(0.0005, t);
            g.gain.linearRampToValueAtTime(vol, t + 0.006);
            g.gain.exponentialRampToValueAtTime(0.0005, t + 0.075);
            osc.connect(g).connect(bed.gain);
            osc.start(t);
            osc.stop(t + 0.085);
          }
        });
        break;
      }

      case 'AMB_SAFE_LANTERN': {
        // Gentle rain + warm cozy low-frequency amber lantern/streetlight hum
        this.addLoopingNoise(bed, 'pink', 'lowpass', 880, 0.65, 0.15);
        this.addHumOsc(bed, 'sine', 60, 0.045);
        this.addHumOsc(bed, 'triangle', 120, 0.024, 300);
        this.addHumOsc(bed, 'sine', 240, 0.009);
        break;
      }

      case 'AMB_PAYPHONE_FOG': {
        // Wet fog drizzle + subtle distant metallic phone-line hum (350Hz + 440Hz faint dial ghost)
        this.addLoopingNoise(bed, 'pink', 'bandpass', 1100, 0.7, 0.17, {
          rateHz: 0.12,
          depthHz: 180,
        });
        this.addHumOsc(bed, 'sine', 60, 0.032);
        this.addHumOsc(bed, 'sine', 350, 0.011);
        this.addHumOsc(bed, 'sine', 440, 0.009);
        break;
      }

      case 'AMB_HIGH_VOLTAGE': {
        // Rainy wind + 60Hz/120Hz power-line buzz + intermittent crisp electrical arc crackles
        this.addLoopingNoise(bed, 'pink', 'bandpass', 1350, 0.6, 0.19, {
          rateHz: 0.18,
          depthHz: 260,
        });
        this.addHumOsc(bed, 'sawtooth', 60, 0.038, 320);
        this.addHumOsc(bed, 'sawtooth', 120, 0.026, 640);
        this.scheduleRandomEvent(bed, 1600, 4600, () => {
          const now = this.ctx.currentTime;
          const sparks = 2 + Math.floor(Math.random() * 3);
          for (let s = 0; s < sparks; s++) {
            const t = now + s * (0.028 + Math.random() * 0.045);
            const src = this.ctx.createBufferSource();
            src.buffer = this.getWhiteBuffer();
            const hp = this.ctx.createBiquadFilter();
            hp.type = 'bandpass';
            hp.frequency.value = 3200 + Math.random() * 2400;
            hp.Q.value = 2.4;
            const g = this.ctx.createGain();
            g.gain.setValueAtTime(0.0008, t);
            g.gain.linearRampToValueAtTime(0.14, t + 0.002);
            g.gain.exponentialRampToValueAtTime(0.0008, t + 0.024);
            src.connect(hp).connect(g).connect(bed.gain);
            src.start(t, Math.random());
            src.stop(t + 0.03);
          }
        });
        break;
      }

      case 'AMB_NONE':
        break;
    }

    return bed;
  }
}
