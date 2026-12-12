import { AudioChannelConfig } from '../types/router';

export interface BuzzerPreset {
  wave: OscillatorType;
  frequency: number;
  detune: number;
  sweep: number;
  duration: number;
  pulses: number;
  gap: number;
  attack: number;
  release: number;
  volume: number;
  drive: number;
  cutoff: number;
  resonance: number;
  tremRate: number;
  tremDepth: number;
}

export const BUZZER: BuzzerPreset = {
  wave: 'square',
  frequency: 866,
  detune: 0,
  sweep: 0,
  duration: 3,
  pulses: 1,
  gap: 0,
  attack: 0,
  release: 0.05,
  volume: 0.6,
  drive: 8,
  cutoff: 3000,
  resonance: 2.5,
  tremRate: 30,
  tremDepth: 0,
};

interface ActiveBuzzerHandle {
  duration: number;
  stop: () => void;
}

/**
 * Multi-Channel Procedural Data-Center Acoustic & Telemetry Audio Engine:
 * - Fans Channel: BIG Main Server turbine + 7 Rack exhaust fans (balanced so they never drown out beeps or breaker SFX!)
 * - Pipes Channel: Chiller fluid flow + 60Hz/120Hz pump hum
 * - Buzzer Channel: 866 Hz square-wave driven hardware buzzer (request-cadence pulses + full 3s sustained spike buzzer)
 * - SFX Channel: Loud, punchy 3D Wall Switchboard mechanical breaker CLUNK, heavy braided cable whip, UI hand-click pop
 * - Music Channel: Optional ambient synth pad
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private reverbNode: ConvolverNode | null = null;

  // Independent channel gain buses (rebalanced so beeps & breaker/cable SFX cut cleanly through fans!)
  private fansBus: GainNode | null = null;
  private pipesBus: GainNode | null = null;
  private beepsBus: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private musicBus: GainNode | null = null;

  // Dynamic mechanical nodes modulated by live system load
  private bigFanFilter: BiquadFilterNode | null = null;
  private bigFanBladeOsc: OscillatorNode | null = null;
  private rackFanFilter: BiquadFilterNode | null = null;
  private rackFanGain: GainNode | null = null;
  private pipeFlowFilter: BiquadFilterNode | null = null;

  private activeSources: AudioScheduledSourceNode[] = [];
  private enabled = false;
  private channels: AudioChannelConfig = {
    fans: true,
    pipes: true,
    beeps: true,
    sfx: true,
    music: false,
  };

  // Continuous processing buzzer scheduler state & sustained alarm tracker
  private nextBeepAtMs = 0;
  private beepStep = 0;
  private lastPingAt = 0;
  private wasSpikeActive = false;
  private sustainedBuzzerUntilMs = 0;
  private activeBuzzerHandles = new Set<ActiveBuzzerHandle>();
  private driveCurveCache = new Map<number, Float32Array<ArrayBuffer>>();

  public setEnabled(next: boolean) {
    this.enabled = next;
    if (next) {
      this.start();
    } else {
      this.stopAllBuzzers();
      this.stop();
    }
  }

  public setChannels(next: AudioChannelConfig) {
    this.channels = { ...next };
    if (!next.beeps) {
      this.stopAllBuzzers();
    }
    this.applyChannelGains();
  }

  private getDriveCurve(drive: number): Float32Array<ArrayBuffer> | null {
    if (drive <= 0) return null;
    const cached = this.driveCurveCache.get(drive);
    if (cached) return cached;
    const curve = new Float32Array(new ArrayBuffer(1024 * 4));
    for (let i = 0; i < 1024; i++) {
      const x = (i / 1023) * 2 - 1;
      curve[i] = ((1 + drive) * x) / (1 + drive * Math.abs(x));
    }
    this.driveCurveCache.set(drive, curve);
    return curve;
  }

  private stopAllBuzzers() {
    this.activeBuzzerHandles.forEach((h) => h.stop());
    this.activeBuzzerHandles.clear();
    this.sustainedBuzzerUntilMs = 0;
  }

  private synthesizeBuzzer(
    ctx: AudioContext,
    destination: AudioNode,
    s: BuzzerPreset,
    when = ctx.currentTime + 0.01
  ): ActiveBuzzerHandle {
    const sources: AudioScheduledSourceNode[] = [];
    const pulses = Math.max(1, Math.round(s.pulses));
    const total = pulses * s.duration + (pulses - 1) * s.gap;
    const curve = this.getDriveCurve(s.drive);

    for (let p = 0; p < pulses; p++) {
      const t = when + p * (s.duration + s.gap);
      const end = t + s.duration;

      const mix = ctx.createGain();
      mix.gain.value = 0.5;

      [s.frequency, s.frequency + s.detune].forEach((f) => {
        const osc = ctx.createOscillator();
        osc.type = s.wave;
        osc.frequency.setValueAtTime(f, t);
        osc.frequency.linearRampToValueAtTime(Math.max(20, f + s.sweep), end);
        osc.connect(mix);
        osc.start(t);
        osc.stop(end);
        sources.push(osc);
      });

      let node: AudioNode = mix;
      if (curve) {
        const shaper = ctx.createWaveShaper();
        shaper.curve = curve;
        node.connect(shaper);
        node = shaper;
      }

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = s.cutoff;
      filter.Q.value = s.resonance;

      const trem = ctx.createGain();
      trem.gain.value = 1 - s.tremDepth / 2;
      const lfo = ctx.createOscillator();
      const lfoAmt = ctx.createGain();
      lfo.type = 'square';
      lfo.frequency.value = s.tremRate;
      lfoAmt.gain.value = s.tremDepth / 2;
      lfo.connect(lfoAmt).connect(trem.gain);
      lfo.start(t);
      lfo.stop(end);
      sources.push(lfo);

      const env = ctx.createGain();
      const attack = Math.min(s.attack, s.duration / 2);
      const release = Math.min(s.release, s.duration / 2);
      env.gain.setValueAtTime(0, t);
      env.gain.linearRampToValueAtTime(s.volume, t + attack);
      env.gain.setValueAtTime(s.volume, Math.max(t + attack, end - release));
      env.gain.linearRampToValueAtTime(0, end);

      node.connect(filter).connect(trem).connect(env).connect(destination);
    }

    let stopped = false;
    const handle: ActiveBuzzerHandle = {
      duration: total,
      stop: () => {
        if (stopped) return;
        stopped = true;
        sources.forEach((n) => {
          try {
            n.stop();
          } catch {
            // already stopped
          }
        });
        this.activeBuzzerHandles.delete(handle);
      },
    };
    this.activeBuzzerHandles.add(handle);
    if (sources.length > 0) {
      sources[0].onended = () => {
        this.activeBuzzerHandles.delete(handle);
      };
    }
    return handle;
  }

  /**
   * Triggers the exact 866 Hz driven square-wave BUZZER preset (or a custom override).
   */
  public playBuzzer(overrides?: Partial<BuzzerPreset>): ActiveBuzzerHandle | null {
    if (!this.enabled || !this.channels.beeps || !this.ctx || !this.beepsBus) return null;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    const preset: BuzzerPreset = overrides ? { ...BUZZER, ...overrides } : BUZZER;
    return this.synthesizeBuzzer(this.ctx, this.beepsBus, preset, this.ctx.currentTime + 0.01);
  }

  private applyChannelGains() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    // Balanced mix: fans & pipes sit warmly in the bed while processing beeps & breaker/cable SFX stay super crisp!
    if (this.fansBus) {
      this.fansBus.gain.setTargetAtTime(this.channels.fans ? 0.24 : 0.0001, now, 0.14);
    }
    if (this.pipesBus) {
      this.pipesBus.gain.setTargetAtTime(this.channels.pipes ? 0.17 : 0.0001, now, 0.14);
    }
    if (this.beepsBus) {
      this.beepsBus.gain.setTargetAtTime(this.channels.beeps ? 0.85 : 0.0001, now, 0.06);
    }
    if (this.sfxBus) {
      this.sfxBus.gain.setTargetAtTime(this.channels.sfx ? 1.05 : 0.0001, now, 0.05);
    }
    if (this.musicBus) {
      this.musicBus.gain.setTargetAtTime(this.channels.music ? 0.16 : 0.0001, now, 0.25);
    }
  }

  private createNoiseBuffer(ctx: AudioContext, seconds = 3.0, pink = true): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      let b3 = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        if (pink) {
          b0 = 0.997 * b0 + white * 0.029;
          b1 = 0.985 * b1 + white * 0.032;
          b2 = 0.95 * b2 + white * 0.048;
          b3 = 0.85 * b3 + white * 0.075;
          data[i] = (b0 + b1 + b2 + b3 + white * 0.06) * 0.65;
        } else {
          data[i] = white * 0.5;
        }
      }
    }
    return buffer;
  }

  private createImpulseResponse(ctx: AudioContext, durationSec = 1.6, decay = 2.8): AudioBuffer {
    const sampleRate = ctx.sampleRate;
    const length = Math.floor(sampleRate * durationSec);
    const buffer = ctx.createBuffer(2, length, sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < length; i++) {
        const t = i / length;
        const env = Math.pow(1 - t, decay);
        const white = Math.random() * 2 - 1;
        lp = lp * 0.68 + white * 0.32;
        data[i] = lp * env * 0.38;
      }
    }
    return buffer;
  }

  private start() {
    if (typeof window === 'undefined') return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    if (!this.ctx) {
      const ctx = new AudioCtx();
      this.ctx = ctx;

      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.value = -14;
      compressor.knee.value = 14;
      compressor.ratio.value = 3.5;
      compressor.connect(ctx.destination);

      const master = ctx.createGain();
      master.gain.value = 0.0001;
      master.connect(compressor);
      this.masterGain = master;

      const reverb = ctx.createConvolver();
      reverb.buffer = this.createImpulseResponse(ctx, 1.5, 2.9);
      const reverbGain = ctx.createGain();
      reverbGain.gain.value = 0.24;
      reverb.connect(reverbGain);
      reverbGain.connect(master);
      this.reverbNode = reverb;

      this.fansBus = ctx.createGain();
      this.fansBus.connect(master);

      this.pipesBus = ctx.createGain();
      this.pipesBus.connect(master);

      this.beepsBus = ctx.createGain();
      this.beepsBus.connect(master);
      this.beepsBus.connect(reverb);

      this.sfxBus = ctx.createGain();
      this.sfxBus.connect(master);
      this.sfxBus.connect(reverb);

      this.musicBus = ctx.createGain();
      this.musicBus.connect(master);
      this.musicBus.connect(reverb);

      const pinkBuf = this.createNoiseBuffer(ctx, 3.5, true);

      // 1. FANS CHANNEL: BIG MAIN SERVER TURBINE + 7 RACK EXHAUST FANS
      const bigAirNoise = ctx.createBufferSource();
      bigAirNoise.buffer = pinkBuf;
      bigAirNoise.loop = true;

      const bigFanFilter = ctx.createBiquadFilter();
      bigFanFilter.type = 'bandpass';
      bigFanFilter.frequency.value = 185;
      bigFanFilter.Q.value = 0.9;
      this.bigFanFilter = bigFanFilter;

      const bigAirGain = ctx.createGain();
      bigAirGain.gain.value = 0.52;
      bigAirNoise.connect(bigFanFilter);
      bigFanFilter.connect(bigAirGain);
      bigAirGain.connect(this.fansBus);
      bigAirNoise.start();
      this.activeSources.push(bigAirNoise);

      const bladeOsc = ctx.createOscillator();
      bladeOsc.type = 'sawtooth';
      bladeOsc.frequency.value = 52;
      this.bigFanBladeOsc = bladeOsc;

      const bladeLp = ctx.createBiquadFilter();
      bladeLp.type = 'lowpass';
      bladeLp.frequency.value = 128;
      const bladeGain = ctx.createGain();
      bladeGain.gain.value = 0.14;
      bladeOsc.connect(bladeLp);
      bladeLp.connect(bladeGain);
      bladeGain.connect(this.fansBus);
      bladeOsc.start();
      this.activeSources.push(bladeOsc);

      const rackNoise = ctx.createBufferSource();
      rackNoise.buffer = pinkBuf;
      rackNoise.loop = true;

      const rackFilter = ctx.createBiquadFilter();
      rackFilter.type = 'bandpass';
      rackFilter.frequency.value = 700;
      rackFilter.Q.value = 1.2;
      this.rackFanFilter = rackFilter;

      const rackGain = ctx.createGain();
      rackGain.gain.value = 0.22;
      this.rackFanGain = rackGain;

      rackNoise.connect(rackFilter);
      rackFilter.connect(rackGain);
      rackGain.connect(this.fansBus);
      rackNoise.start(0, 1.1);
      this.activeSources.push(rackNoise);

      // 2. COOLING PIPES CHANNEL
      const pipeNoise = ctx.createBufferSource();
      pipeNoise.buffer = pinkBuf;
      pipeNoise.loop = true;

      const pipeFilter = ctx.createBiquadFilter();
      pipeFilter.type = 'bandpass';
      pipeFilter.frequency.value = 330;
      pipeFilter.Q.value = 2.6;
      this.pipeFlowFilter = pipeFilter;

      const pipeFlowGain = ctx.createGain();
      pipeFlowGain.gain.value = 0.26;
      pipeNoise.connect(pipeFilter);
      pipeFilter.connect(pipeFlowGain);
      pipeFlowGain.connect(this.pipesBus);
      pipeNoise.start(0, 0.5);
      this.activeSources.push(pipeNoise);

      for (const [freq, amp] of [
        [60, 0.14],
        [120, 0.05],
      ] as Array<[number, number]>) {
        const pumpOsc = ctx.createOscillator();
        pumpOsc.type = 'sine';
        pumpOsc.frequency.value = freq;
        const g = ctx.createGain();
        g.gain.value = amp;
        pumpOsc.connect(g);
        g.connect(this.pipesBus);
        pumpOsc.start();
        this.activeSources.push(pumpOsc);
      }

      // 3. OPTIONAL AMBIENT MUSIC PAD CHANNEL
      const padFilter = ctx.createBiquadFilter();
      padFilter.type = 'lowpass';
      padFilter.frequency.value = 230;
      padFilter.Q.value = 1.1;
      padFilter.connect(this.musicBus);

      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 0.08;
      const lfoDepth = ctx.createGain();
      lfoDepth.gain.value = 80;
      lfo.connect(lfoDepth);
      lfoDepth.connect(padFilter.frequency);
      lfo.start();
      this.activeSources.push(lfo);

      const padVoices: Array<{ freq: number; gain: number; detune: number }> = [
        { freq: 73.42, gain: 0.4, detune: -4 },
        { freq: 110.0, gain: 0.24, detune: 4 },
        { freq: 164.81, gain: 0.14, detune: -3 },
        { freq: 220.0, gain: 0.08, detune: 5 },
      ];
      for (const v of padVoices) {
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = v.freq;
        osc.detune.value = v.detune;
        const g = ctx.createGain();
        g.gain.value = v.gain;
        osc.connect(g);
        g.connect(padFilter);
        osc.start();
        this.activeSources.push(osc);
      }

      this.applyChannelGains();
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }

    if (this.masterGain && this.ctx) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(0.74, now, 0.24);
    }
    this.applyChannelGains();
  }

  private stop() {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setTargetAtTime(0.0001, now, 0.14);
  }

  /**
   * Called each render tick (~15-60 Hz) to modulate turbine/rack fans, cooling pipes,
   * AND fire continuous load- & request-frequency reactive processing beeps!
   */
  public updateTelemetryAudio(
    coreLoad: number,
    totalRps: number,
    onlineRatio: number,
    spikeActive: boolean,
    paused: boolean
  ) {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    const loadNorm = Math.min(1, Math.max(0, coreLoad / 100));
    const boost = spikeActive ? 0.35 : 0;

    // 1. Modulate turbine & rack fan pitch + pipe flow
    if (this.bigFanFilter) {
      this.bigFanFilter.frequency.setTargetAtTime(
        165 + (loadNorm + boost) * 195,
        now,
        0.22
      );
    }
    if (this.bigFanBladeOsc) {
      this.bigFanBladeOsc.frequency.setTargetAtTime(
        46 + (loadNorm + boost) * 48,
        now,
        0.22
      );
    }
    if (this.rackFanFilter && this.rackFanGain) {
      this.rackFanFilter.frequency.setTargetAtTime(
        580 + (loadNorm + boost) * 620,
        now,
        0.22
      );
      this.rackFanGain.gain.setTargetAtTime(
        (0.14 + loadNorm * 0.2 + boost * 0.15) * Math.max(0.12, onlineRatio),
        now,
        0.22
      );
    }
    if (this.pipeFlowFilter) {
      this.pipeFlowFilter.frequency.setTargetAtTime(
        290 + (loadNorm + boost) * 190,
        now,
        0.28
      );
    }

    // 2. Hardware Rack Buzzer Sequencer (exact 866 Hz driven square-wave buzzer voice!)
    if (paused || !this.channels.beeps || !this.beepsBus) {
      this.wasSpikeActive = spikeActive;
      return;
    }

    const nowMs = performance.now();

    // When a traffic spike starts, sound the full sustained 3-second BUZZER preset
    if (spikeActive && !this.wasSpikeActive) {
      this.wasSpikeActive = true;
      this.stopAllBuzzers();
      const handle = this.playBuzzer(BUZZER);
      if (handle) {
        this.sustainedBuzzerUntilMs = nowMs + handle.duration * 1000 + 80;
        this.nextBeepAtMs = this.sustainedBuzzerUntilMs;
      }
      return;
    }
    this.wasSpikeActive = spikeActive;

    // Wait while the sustained 3-second spike buzzer is ringing out
    if (nowMs < this.sustainedBuzzerUntilMs) return;

    if (totalRps <= 0) return;
    if (nowMs < this.nextBeepAtMs) return;

    // Buzzer pulse repetition rate directly tracks live incoming request rate (RPS)
    const rpsClamped = Math.max(5, Math.min(180, totalRps));
    const baseInterval = 3600 / (rpsClamped + 8);
    const intervalMs =
      Math.max(85, Math.min(360, baseInterval * (spikeActive ? 0.85 : 1.0))) +
      (Math.random() - 0.5) * 14;
    this.nextBeepAtMs = nowMs + intervalMs;

    this.triggerHardwareBuzzer(loadNorm, rpsClamped / 140, spikeActive);
  }

  /**
   * Request-cadence pulse using the exact 866 Hz square-wave BUZZER synth chain
   * (dual square oscillators -> drive=8 waveshaper -> 3000 Hz Q=2.5 lowpass -> LFO tremolo -> env).
   */
  private triggerHardwareBuzzer(
    loadNorm: number,
    rpsNorm: number,
    spikeActive: boolean
  ) {
    if (!this.ctx || !this.beepsBus) return;
    const ctx = this.ctx;
    const step = this.beepStep++;
    const highLoad = spikeActive || loadNorm >= 0.72;

    const dest: AudioNode = ctx.createStereoPanner
      ? (() => {
          const panner = ctx.createStereoPanner();
          panner.pan.value = Math.sin(step * 1.35) * 0.35;
          panner.connect(this.beepsBus!);
          return panner;
        })()
      : this.beepsBus;

    this.synthesizeBuzzer(
      ctx,
      dest,
      {
        ...BUZZER,
        duration: highLoad ? 0.068 : 0.056,
        release: 0.02,
        volume: highLoad ? 0.24 : 0.14 + rpsNorm * 0.06,
      },
      ctx.currentTime + 0.005
    );
  }

  /**
   * Loud, punchy industrial electrical wall-breaker CLUNK when toggling room lights!
   */
  public playBreakerSwitch(turningOn: boolean) {
    if (!this.enabled || !this.channels.sfx || !this.ctx || !this.sfxBus) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const thud = ctx.createOscillator();
    thud.type = 'triangle';
    thud.frequency.setValueAtTime(turningOn ? 210 : 155, now);
    thud.frequency.exponentialRampToValueAtTime(44, now + 0.095);

    const thudEnv = ctx.createGain();
    thudEnv.gain.setValueAtTime(0.001, now);
    thudEnv.gain.linearRampToValueAtTime(0.55, now + 0.006);
    thudEnv.gain.exponentialRampToValueAtTime(0.001, now + 0.13);

    thud.connect(thudEnv);
    thudEnv.connect(this.sfxBus);
    thud.start(now);
    thud.stop(now + 0.15);

    const snap = ctx.createOscillator();
    snap.type = 'square';
    snap.frequency.setValueAtTime(turningOn ? 1050 : 680, now + 0.014);
    snap.frequency.exponentialRampToValueAtTime(220, now + 0.05);

    const snapFilter = ctx.createBiquadFilter();
    snapFilter.type = 'bandpass';
    snapFilter.frequency.value = 1550;

    const snapEnv = ctx.createGain();
    snapEnv.gain.setValueAtTime(0.001, now + 0.014);
    snapEnv.gain.linearRampToValueAtTime(0.32, now + 0.018);
    snapEnv.gain.exponentialRampToValueAtTime(0.001, now + 0.065);

    snap.connect(snapFilter);
    snapFilter.connect(snapEnv);
    snapEnv.connect(this.sfxBus);
    snap.start(now + 0.014);
    snap.stop(now + 0.075);

    if (turningOn) {
      const ballast = ctx.createOscillator();
      ballast.type = 'sine';
      ballast.frequency.setValueAtTime(120, now + 0.04);
      const bEnv = ctx.createGain();
      bEnv.gain.setValueAtTime(0.001, now + 0.04);
      bEnv.gain.linearRampToValueAtTime(0.09, now + 0.12);
      bEnv.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
      ballast.connect(bEnv);
      bEnv.connect(this.sfxBus);
      ballast.start(now + 0.04);
      ballast.stop(now + 0.6);
    }
  }

  /**
   * Tactile UI click chirp when pinching a Control Panel button with your hand!
   */
  public playUiClick() {
    if (!this.enabled || !this.channels.sfx || !this.ctx || !this.sfxBus) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(980, now);
    osc.frequency.exponentialRampToValueAtTime(1480, now + 0.045);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.001, now);
    env.gain.linearRampToValueAtTime(0.18, now + 0.005);
    env.gain.exponentialRampToValueAtTime(0.001, now + 0.065);

    osc.connect(env);
    env.connect(this.sfxBus);
    osc.start(now);
    osc.stop(now + 0.08);
  }

  public playDispatchPing(_nodeIndex: number, _highPriority: boolean) {
    // Handled authentically by the live request-frequency hardware buzzer sequencer
    void this.lastPingAt;
  }

  public playSelectWhoosh() {
    if (!this.enabled || !this.channels.sfx || !this.ctx || !this.sfxBus) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(175, now);
    osc.frequency.exponentialRampToValueAtTime(360, now + 0.16);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.14, now + 0.03);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.36);

    osc.connect(env);
    env.connect(this.sfxBus);
    osc.start(now);
    osc.stop(now + 0.4);
  }

  /**
   * Deep heavy armored cable tension thud (clearly audible even when turbine fans are running!)
   */
  public playCablePluck(intensity = 0.5) {
    if (!this.enabled || !this.channels.sfx || !this.ctx || !this.sfxBus) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const amp = Math.min(1, Math.max(0.22, intensity));

    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    const baseFreq = 78 + Math.random() * 28;
    osc.frequency.setValueAtTime(baseFreq * 1.45, now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.62, now + 0.28);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(620, now);
    filter.frequency.exponentialRampToValueAtTime(140, now + 0.28);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.28 * amp, now + 0.01);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.32);

    osc.connect(filter);
    filter.connect(env);
    env.connect(this.sfxBus);
    osc.start(now);
    osc.stop(now + 0.35);
  }

  public playSpikeAlarm() {
    if (!this.enabled || !this.ctx) return;
    const dest = this.channels.beeps && this.beepsBus ? this.beepsBus : this.channels.sfx ? this.sfxBus : null;
    if (!dest) return;
    this.stopAllBuzzers();
    const handle = this.synthesizeBuzzer(this.ctx, dest, BUZZER, this.ctx.currentTime + 0.01);
    this.sustainedBuzzerUntilMs = performance.now() + handle.duration * 1000 + 80;
  }

  public playDoorSlide(opening: boolean) {
    if (!this.enabled || !this.channels.sfx || !this.ctx || !this.sfxBus) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    // 1. Pneumatic air-lock release hiss
    const dur = 0.48;
    const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < ch.length; i++) {
      ch[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ch.length * 0.45));
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buf;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(opening ? 1450 : 920, now);
    filter.frequency.exponentialRampToValueAtTime(opening ? 640 : 420, now + dur);
    filter.Q.value = 1.6;

    const hissGain = ctx.createGain();
    hissGain.gain.setValueAtTime(0.001, now);
    hissGain.gain.linearRampToValueAtTime(0.11, now + 0.04);
    hissGain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    noise.connect(filter);
    filter.connect(hissGain);
    hissGain.connect(this.sfxBus);
    noise.start(now);
    noise.stop(now + dur);

    // 2. Heavy motorized rail hum + crisp access tone
    const servo = ctx.createOscillator();
    servo.type = 'sawtooth';
    servo.frequency.setValueAtTime(opening ? 76 : 94, now);
    servo.frequency.exponentialRampToValueAtTime(opening ? 104 : 62, now + 0.45);

    const servoLp = ctx.createBiquadFilter();
    servoLp.type = 'lowpass';
    servoLp.frequency.value = 240;

    const servoGain = ctx.createGain();
    servoGain.gain.setValueAtTime(0.001, now);
    servoGain.gain.linearRampToValueAtTime(0.075, now + 0.08);
    servoGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.5);

    servo.connect(servoLp);
    servoLp.connect(servoGain);
    servoGain.connect(this.sfxBus);
    servo.start(now);
    servo.stop(now + 0.52);

    const chime = ctx.createOscillator();
    chime.type = 'sine';
    chime.frequency.setValueAtTime(opening ? 660 : 420, now + 0.03);
    chime.frequency.setValueAtTime(opening ? 880 : 310, now + 0.12);

    const chimeGain = ctx.createGain();
    chimeGain.gain.setValueAtTime(0.001, now + 0.03);
    chimeGain.gain.linearRampToValueAtTime(0.07, now + 0.05);
    chimeGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.34);

    chime.connect(chimeGain);
    chimeGain.connect(this.sfxBus);
    chime.start(now + 0.03);
    chime.stop(now + 0.36);
  }

  public dispose() {
    this.stopAllBuzzers();
    for (const src of this.activeSources) {
      try {
        src.stop();
      } catch {
        // ignore
      }
    }
    this.activeSources = [];
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.masterGain = null;
    this.reverbNode = null;
    this.fansBus = null;
    this.pipesBus = null;
    this.beepsBus = null;
    this.sfxBus = null;
    this.musicBus = null;
  }
}
