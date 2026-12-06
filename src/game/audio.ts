class ProceduralAudio {
  private ctx: AudioContext | null = null;
  private muted = false;
  private lastShotTime = 0;
  private lastHitTime = 0;
  private lastGrowlTime = 0;

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx && typeof window !== 'undefined') {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public unlock() {
    this.ensureContext();
  }

  public setMuted(m: boolean) {
    this.muted = m;
  }

  public isMuted(): boolean {
    return this.muted;
  }

  private noiseBuffer: AudioBuffer | null = null;

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const len = Math.floor(ctx.sampleRate * 0.5);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buf;
    return buf;
  }

  public playShot(kind: string) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (now - this.lastShotTime < 0.042) return;
    this.lastShotTime = now;

    const isHeavy =
      kind === 'shotgun' ||
      kind === 'rocket_launcher' ||
      kind === 'revolver_heavy' ||
      kind === 'cryo_lance';
    const isSniper = kind === 'railgun' || kind === 'sniper';
    const isSuppressed = kind === 'arc_caster' || kind === 'crossbow';

    // 1. Crisp supersonic gunpowder crack (filtered noise transient)
    const crack = ctx.createBufferSource();
    crack.buffer = this.getNoiseBuffer(ctx);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(
      isSuppressed ? 1850 : isHeavy ? 920 : isSniper ? 1650 : 1380,
      now
    );
    bp.Q.setValueAtTime(isSuppressed ? 1.4 : 0.75, now);

    const crackGain = ctx.createGain();
    const dur = isHeavy ? 0.19 : isSniper ? 0.22 : isSuppressed ? 0.065 : 0.11;
    crackGain.gain.setValueAtTime(
      isSuppressed ? 0.075 : isHeavy ? 0.22 : isSniper ? 0.19 : 0.135,
      now
    );
    crackGain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    crack.connect(bp).connect(crackGain).connect(ctx.destination);
    crack.start(now);
    crack.stop(now + dur + 0.01);

    // 2. Low-end chamber punch / breech thump
    const thump = ctx.createOscillator();
    const thumpGain = ctx.createGain();
    thump.type = isHeavy ? 'sawtooth' : 'triangle';
    thump.frequency.setValueAtTime(
      isHeavy ? 145 : isSniper ? 190 : isSuppressed ? 240 : 175,
      now
    );
    thump.frequency.exponentialRampToValueAtTime(
      isHeavy ? 34 : 48,
      now + (isHeavy ? 0.13 : 0.08)
    );
    thumpGain.gain.setValueAtTime(
      isSuppressed ? 0.045 : isHeavy ? 0.16 : isSniper ? 0.14 : 0.095,
      now
    );
    thumpGain.gain.exponentialRampToValueAtTime(0.001, now + (isHeavy ? 0.14 : 0.085));
    thump.connect(thumpGain).connect(ctx.destination);
    thump.start(now);
    thump.stop(now + (isHeavy ? 0.15 : 0.09));
  }

  public playHit(killed = false) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (!killed && now - this.lastHitTime < 0.06) return;
    this.lastHitTime = now;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = killed ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(killed ? 210 : 140, now);
    osc.frequency.exponentialRampToValueAtTime(
      killed ? 65 : 70,
      now + (killed ? 0.11 : 0.05)
    );
    gain.gain.setValueAtTime(killed ? 0.09 : 0.04, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (killed ? 0.12 : 0.055));
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + (killed ? 0.12 : 0.06));
  }

  public playZombieGrowl(isBoss = false) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (!isBoss && now - this.lastGrowlTime < 2.2) return;
    this.lastGrowlTime = now;

    const osc = ctx.createOscillator();
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    const gain = ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(isBoss ? 68 : 95, now);
    osc.frequency.linearRampToValueAtTime(isBoss ? 44 : 62, now + (isBoss ? 0.75 : 0.4));

    lfo.frequency.setValueAtTime(isBoss ? 18 : 26, now);
    lfoGain.gain.setValueAtTime(14, now);
    lfo.connect(lfoGain).connect(osc.frequency);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(isBoss ? 340 : 420, now);

    gain.gain.setValueAtTime(isBoss ? 0.16 : 0.075, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (isBoss ? 0.8 : 0.42));

    osc.connect(filter).connect(gain).connect(ctx.destination);
    lfo.start(now);
    osc.start(now);
    lfo.stop(now + (isBoss ? 0.82 : 0.44));
    osc.stop(now + (isBoss ? 0.82 : 0.44));
  }

  public playExplosion() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const bufferSize = Math.floor(ctx.sampleRate * 0.3);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.35));
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(420, now);
    filter.frequency.exponentialRampToValueAtTime(60, now + 0.28);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);

    noise.connect(filter).connect(gain).connect(ctx.destination);
    noise.start(now);
  }

  public playPower() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(190, now);
    osc.frequency.exponentialRampToValueAtTime(620, now + 0.14);
    osc.frequency.exponentialRampToValueAtTime(280, now + 0.32);

    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);

    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.35);
  }

  public playDash() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(320, now);
    osc.frequency.exponentialRampToValueAtTime(110, now + 0.12);

    gain.gain.setValueAtTime(0.07, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);

    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  public playPickup() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(540, now);
    osc.frequency.setValueAtTime(760, now + 0.05);
    gain.gain.setValueAtTime(0.06, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.15);
  }

  public playWaveClear() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [330, 440, 554.37, 659.25];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + idx * 0.07);
      gain.gain.setValueAtTime(0.08, now + idx * 0.07);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.07 + 0.28);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + idx * 0.07);
      osc.stop(now + idx * 0.07 + 0.3);
    });
  }

  public playSecretUnlock() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [392, 523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1600, now);
      osc.frequency.setValueAtTime(freq, now + idx * 0.08);
      gain.gain.setValueAtTime(0.09, now + idx * 0.08);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.08 + 0.42);
      osc.connect(filter).connect(gain).connect(ctx.destination);
      osc.start(now + idx * 0.08);
      osc.stop(now + idx * 0.08 + 0.45);
    });
  }

  public playWeakspotHit() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(980, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.075);
    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.085);
  }

  public playMeleeSwing() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(240, now);
    osc.frequency.exponentialRampToValueAtTime(75, now + 0.12);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  public playReload() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    [480, 690].forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(f, now + idx * 0.09);
      gain.gain.setValueAtTime(0.035, now + idx * 0.09);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.09 + 0.045);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + idx * 0.09);
      osc.stop(now + idx * 0.09 + 0.05);
    });
  }

  public playSwap() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(380, now);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.045);
    gain.gain.setValueAtTime(0.04, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.055);
  }

  public playRelicHeal() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    [392, 523.25, 659.25].forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, now + idx * 0.06);
      gain.gain.setValueAtTime(0.07, now + idx * 0.06);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.06 + 0.34);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now + idx * 0.06);
      osc.stop(now + idx * 0.06 + 0.36);
    });
  }

  public playDoorSlide(opening: boolean) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Hydraulic air hiss
    const hiss = ctx.createBufferSource();
    hiss.buffer = this.getNoiseBuffer(ctx);
    const hp = ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.setValueAtTime(opening ? 900 : 620, now);
    hp.frequency.linearRampToValueAtTime(opening ? 1500 : 420, now + 0.32);
    const hGain = ctx.createGain();
    hGain.gain.setValueAtTime(0.08, now);
    hGain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
    hiss.connect(hp).connect(hGain).connect(ctx.destination);
    hiss.start(now);
    hiss.stop(now + 0.36);

    // Heavy steel latch clunk
    const clunk = ctx.createOscillator();
    const cGain = ctx.createGain();
    clunk.type = 'triangle';
    clunk.frequency.setValueAtTime(opening ? 130 : 95, now + 0.14);
    clunk.frequency.exponentialRampToValueAtTime(38, now + 0.28);
    cGain.gain.setValueAtTime(0.14, now + 0.14);
    cGain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    clunk.connect(cGain).connect(ctx.destination);
    clunk.start(now + 0.14);
    clunk.stop(now + 0.31);
  }

  public playDoorBang() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(88, now);
    osc.frequency.exponentialRampToValueAtTime(30, now + 0.18);
    gain.gain.setValueAtTime(0.13, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.21);
  }

  public playSteamHiss() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.getNoiseBuffer(ctx);
    const filt = ctx.createBiquadFilter();
    filt.type = 'highpass';
    filt.frequency.setValueAtTime(1400, now);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
    src.connect(filt).connect(gain).connect(ctx.destination);
    src.start(now);
    src.stop(now + 0.46);
  }

  public playElectricArc() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    for (let i = 0; i < 3; i++) {
      const t = now + i * 0.055;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(420 + Math.random() * 520, t);
      osc.frequency.exponentialRampToValueAtTime(110, t + 0.05);
      gain.gain.setValueAtTime(0.09, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.055);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.06);
    }
  }

  public playLockerOpen() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(310, now);
    osc.frequency.linearRampToValueAtTime(520, now + 0.06);
    osc.frequency.exponentialRampToValueAtTime(190, now + 0.16);
    gain.gain.setValueAtTime(0.055, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.17);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.18);
  }

  public playFlashlightClick(on: boolean) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(on ? 1550 : 1120, now);
    osc.frequency.exponentialRampToValueAtTime(on ? 2100 : 760, now + 0.025);
    gain.gain.setValueAtTime(0.065, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.032);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.035);
  }

  private lastShriekTime = 0;

  public playMonsterShriek(kind: 'shambler' | 'runner' | 'spitter' | 'brute' | 'boss') {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (kind !== 'boss' && now - this.lastShriekTime < 0.65) return;
    this.lastShriekTime = now;

    const isBoss = kind === 'boss';
    const isRunner = kind === 'runner';
    const isBrute = kind === 'brute';
    const dur = isBoss ? 0.95 : isBrute ? 0.65 : isRunner ? 0.44 : 0.48;

    // Layer 1: Dissonant twin vocal-cord sawtooth oscillators with rapid guttural vibrato
    const baseFreq = isBoss ? 145 : isBrute ? 92 : isRunner ? 540 : kind === 'spitter' ? 320 : 210;
    const endFreq = isBoss ? 62 : isBrute ? 46 : isRunner ? 980 : kind === 'spitter' ? 140 : 115;

    [1.0, isRunner ? 1.13 : 1.07].forEach((ratio, idx) => {
      const osc = ctx.createOscillator();
      const vib = ctx.createOscillator();
      const vibGain = ctx.createGain();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(baseFreq * ratio, now);
      if (isRunner) {
        osc.frequency.exponentialRampToValueAtTime(endFreq * ratio, now + dur * 0.45);
        osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.72, now + dur);
      } else {
        osc.frequency.linearRampToValueAtTime(baseFreq * ratio * 1.24, now + dur * 0.2);
        osc.frequency.exponentialRampToValueAtTime(endFreq * ratio, now + dur);
      }

      vib.frequency.setValueAtTime(isRunner ? 48 : isBoss ? 22 : 34, now);
      vibGain.gain.setValueAtTime(isRunner ? 55 : 26, now);
      vib.connect(vibGain).connect(osc.frequency);

      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(isRunner ? 1450 : isBoss ? 520 : 840, now);
      filter.Q.setValueAtTime(2.6, now);

      const peak = (isBoss ? 0.16 : isRunner ? 0.11 : 0.1) * (idx === 0 ? 1 : 0.7);
      gain.gain.setValueAtTime(0.002, now);
      gain.gain.linearRampToValueAtTime(peak, now + 0.045);
      gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

      osc.connect(filter).connect(gain).connect(ctx.destination);
      vib.start(now);
      osc.start(now);
      vib.stop(now + dur + 0.02);
      osc.stop(now + dur + 0.02);
    });

    // Layer 2: Wet rasping throat hiss (bandpassed noise)
    const hiss = ctx.createBufferSource();
    hiss.buffer = this.getNoiseBuffer(ctx);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(isRunner ? 2400 : 1200, now);
    bp.Q.setValueAtTime(1.8, now);
    const hGain = ctx.createGain();
    hGain.gain.setValueAtTime(isBoss ? 0.13 : 0.085, now);
    hGain.gain.exponentialRampToValueAtTime(0.001, now + Math.min(0.45, dur));
    hiss.connect(bp).connect(hGain).connect(ctx.destination);
    hiss.start(now);
    hiss.stop(now + Math.min(0.47, dur + 0.02));
  }

  public playMonsterLunge() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const whoosh = ctx.createBufferSource();
    whoosh.buffer = this.getNoiseBuffer(ctx);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(360, now);
    bp.frequency.exponentialRampToValueAtTime(1400, now + 0.12);
    bp.frequency.exponentialRampToValueAtTime(260, now + 0.24);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    whoosh.connect(bp).connect(g).connect(ctx.destination);
    whoosh.start(now);
    whoosh.stop(now + 0.26);
  }

  public playHorrorImpact(heavy = false) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Brutal sub-bass chest thud
    const sub = ctx.createOscillator();
    const subGain = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(heavy ? 118 : 96, now);
    sub.frequency.exponentialRampToValueAtTime(24, now + (heavy ? 0.28 : 0.18));
    subGain.gain.setValueAtTime(heavy ? 0.28 : 0.2, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + (heavy ? 0.3 : 0.2));
    sub.connect(subGain).connect(ctx.destination);
    sub.start(now);
    sub.stop(now + 0.32);

    // Wet bone-crunch & tear burst
    const tear = ctx.createBufferSource();
    tear.buffer = this.getNoiseBuffer(ctx);
    const filt = ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.setValueAtTime(heavy ? 920 : 1280, now);
    filt.Q.setValueAtTime(1.2, now);
    const tGain = ctx.createGain();
    tGain.gain.setValueAtTime(heavy ? 0.19 : 0.13, now);
    tGain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    tear.connect(filt).connect(tGain).connect(ctx.destination);
    tear.start(now);
    tear.stop(now + 0.16);

    // Brief eerie tinnitus horror sting on heavy hits
    if (heavy) {
      const sting = ctx.createOscillator();
      const sGain = ctx.createGain();
      sting.type = 'sine';
      sting.frequency.setValueAtTime(2950, now);
      sting.frequency.linearRampToValueAtTime(2680, now + 0.35);
      sGain.gain.setValueAtTime(0.028, now);
      sGain.gain.exponentialRampToValueAtTime(0.0005, now + 0.36);
      sting.connect(sGain).connect(ctx.destination);
      sting.start(now);
      sting.stop(now + 0.38);
    }
  }

  public playBioSpit(bioKind: 'bile_sac' | 'bone_shard' | 'charnel_orb') {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    if (bioKind === 'bile_sac') {
      // Wet retching acidic launch
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(260, now);
      osc.frequency.exponentialRampToValueAtTime(95, now + 0.18);
      const filt = ctx.createBiquadFilter();
      filt.type = 'bandpass';
      filt.frequency.setValueAtTime(680, now);
      filt.frequency.exponentialRampToValueAtTime(1450, now + 0.14);
      g.gain.setValueAtTime(0.11, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
      osc.connect(filt).connect(g).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.22);
    } else if (bioKind === 'bone_shard') {
      // Sharp bone-snap & spinning whip launch
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(720, now);
      osc.frequency.exponentialRampToValueAtTime(190, now + 0.12);
      g.gain.setValueAtTime(0.11, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
      osc.connect(g).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.14);
    } else {
      // Screaming charnel orb launch wail
      const osc = ctx.createOscillator();
      const lfo = ctx.createOscillator();
      const lfoG = ctx.createGain();
      const g = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(340, now);
      osc.frequency.exponentialRampToValueAtTime(620, now + 0.15);
      osc.frequency.exponentialRampToValueAtTime(180, now + 0.42);
      lfo.frequency.setValueAtTime(28, now);
      lfoG.gain.setValueAtTime(38, now);
      lfo.connect(lfoG).connect(osc.frequency);
      const filt = ctx.createBiquadFilter();
      filt.type = 'bandpass';
      filt.frequency.setValueAtTime(980, now);
      g.gain.setValueAtTime(0.12, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.44);
      osc.connect(filt).connect(g).connect(ctx.destination);
      lfo.start(now);
      osc.start(now);
      lfo.stop(now + 0.45);
      osc.stop(now + 0.45);
    }
  }

  public playBioImpact(bioKind: 'bile_sac' | 'bone_shard' | 'charnel_orb') {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = this.getNoiseBuffer(ctx);
    const filt = ctx.createBiquadFilter();
    filt.type = bioKind === 'bile_sac' ? 'highpass' : 'bandpass';
    filt.frequency.setValueAtTime(
      bioKind === 'bile_sac' ? 1900 : bioKind === 'bone_shard' ? 1100 : 480,
      now
    );
    const g = ctx.createGain();
    g.gain.setValueAtTime(bioKind === 'charnel_orb' ? 0.18 : 0.11, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + (bioKind === 'bile_sac' ? 0.3 : 0.2));
    src.connect(filt).connect(g).connect(ctx.destination);
    src.start(now);
    src.stop(now + 0.32);
  }
}

export const soundFX = new ProceduralAudio();
