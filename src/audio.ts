/** Kleine prozedurale Sound-Engine (WebAudio), keine Assets nötig. */
export class AudioSys {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private padGain: GainNode | null = null;
  muted = false;

  start(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    const ctx = new Ctor();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.55;
    this.master.connect(ctx.destination);

    // Rausch-Buffer
    const len = Math.floor(ctx.sampleRate * 1.2);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;

    this.buildAmbience();
  }

  private buildAmbience(): void {
    const ctx = this.ctx!;
    const out = ctx.createGain();
    out.gain.value = 0.5;
    out.connect(this.master!);

    // dunkler Pad
    const pad = ctx.createGain();
    pad.gain.value = 0.028;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 340;
    lp.Q.value = 0.7;
    pad.connect(lp).connect(out);
    [55, 82.5, 110].forEach((f, i) => {
      const o = ctx.createOscillator();
      o.type = i === 2 ? 'triangle' : 'sine';
      o.frequency.value = f;
      o.detune.value = i === 0 ? -6 : i === 1 ? 5 : -3;
      const g = ctx.createGain();
      g.gain.value = i === 2 ? 0.18 : 0.5;
      o.connect(g).connect(pad);
      o.start();
    });

    // Wind
    if (this.noiseBuf) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      src.loop = true;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 420;
      bp.Q.value = 0.6;
      const g = ctx.createGain();
      g.gain.value = 0.012;
      src.connect(bp).connect(g).connect(out);
      src.start();
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 0.07;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 0.008;
      lfo.connect(lfoGain).connect(g.gain);
      lfo.start();
    }

    this.padGain = pad;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.ctx && this.master) {
      this.master.gain.setTargetAtTime(muted ? 0 : 0.55, this.ctx.currentTime, 0.05);
    }
  }

  toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  private tone(freq: number, dur: number, type: OscillatorType, vol: number, slideTo?: number, delay = 0): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo !== undefined) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private noise(dur: number, vol: number, freq: number, q = 1, type: BiquadFilterType = 'lowpass', delay = 0): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || !this.noiseBuf) return;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(80, freq * 0.35), t + dur);
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  swing(): void {
    this.noise(0.18, 0.16, 3200, 1.4, 'bandpass');
    this.tone(320, 0.12, 'triangle', 0.05, 180);
  }

  heavySwing(): void {
    this.noise(0.42, 0.3, 1800, 1.1, 'bandpass');
    this.tone(120, 0.35, 'sawtooth', 0.12, 60);
  }

  swordHit(heavy = false): void {
    this.noise(heavy ? 0.22 : 0.12, heavy ? 0.32 : 0.2, 900, 0.9);
    this.tone(heavy ? 90 : 160, 0.1, 'square', 0.09, 50);
  }

  bowDraw(): void {
    this.tone(220, 0.3, 'sine', 0.02, 320);
  }

  bowShoot(charged = false): void {
    this.noise(0.14, 0.14, 2600, 2.2, 'bandpass');
    this.tone(charged ? 520 : 380, 0.18, 'sine', 0.08, charged ? 180 : 260);
  }

  arrowHit(): void {
    this.noise(0.1, 0.16, 1800, 1.4, 'bandpass');
    this.tone(700, 0.07, 'triangle', 0.05, 400);
  }

  hurt(): void {
    this.tone(180, 0.25, 'sawtooth', 0.13, 70);
    this.noise(0.2, 0.18, 600, 0.7);
  }

  enemyDie(): void {
    this.tone(240, 0.28, 'sawtooth', 0.06, 70);
    this.noise(0.2, 0.1, 500, 0.7);
  }

  pickup(): void {
    this.tone(880, 0.1, 'sine', 0.05, 1320);
  }

  heal(): void {
    this.tone(440, 0.18, 'sine', 0.07, 660);
    this.tone(660, 0.22, 'sine', 0.05, 990, 0.06);
  }

  dash(): void {
    this.noise(0.2, 0.2, 1200, 0.8, 'bandpass');
    this.tone(300, 0.16, 'sine', 0.05, 140);
  }

  levelUp(): void {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, i) => this.tone(f, 0.5, 'triangle', 0.09, f * 1.01, i * 0.09));
    this.tone(130.8, 0.9, 'sine', 0.06, 261.6);
  }

  waveStart(): void {
    this.tone(98, 0.7, 'sawtooth', 0.1, 82);
    this.tone(196, 0.6, 'triangle', 0.06, 196);
    this.noise(0.6, 0.12, 400, 0.6);
  }

  bossSpawn(): void {
    this.tone(55, 1.6, 'sawtooth', 0.16, 41);
    this.tone(82, 1.4, 'square', 0.07, 55);
    this.noise(1.4, 0.18, 260, 0.5);
  }

  bossSlam(): void {
    this.tone(70, 0.5, 'sawtooth', 0.2, 35);
    this.noise(0.4, 0.28, 300, 0.7);
  }

  enemySwing(): void {
    this.noise(0.16, 0.1, 1100, 1.2, 'bandpass');
    this.tone(150, 0.14, 'sawtooth', 0.05, 80);
  }

  uiClick(): void {
    this.tone(520, 0.06, 'sine', 0.05, 700);
  }
}
