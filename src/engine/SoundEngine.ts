import { AudioChannelConfig } from '../types/router';

/**
 * Multi-Channel Procedural Data-Center Acoustic & Telemetry Audio Engine:
 * - Fans Channel: BIG Main Server turbine + 7 Rack exhaust fans (balanced so they never drown out beeps or breaker SFX!)
 * - Pipes Channel: Chiller fluid flow + 60Hz/120Hz pump hum
 * - Processing Beeps Channel: Continuous request- & load-reactive server processing beeps!
 *     * More requests -> faster, crisp telemetry beep cadence
 *     * High load / spike -> rich high-priority dual-tone tactical telemetry cadence with warm harmonic weight
 * - SFX Channel: Loud, punchy 3D Wall Switchboard mechanical breaker CLUNK, heavy braided cable whip, UI hand-click pop, spike swell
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

  // Continuous processing beep scheduler state
  private nextBeepAtMs = 0;
  private beepStep = 0;
  private lastPingAt = 0;

  public setEnabled(next: boolean) {
    this.enabled = next;
    if (next) {
      this.start();
    } else {
      this.stop();
    }
  }

  public setChannels(next: AudioChannelConfig) {
    this.channels = { ...next };
    this.applyChannelGains();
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

    // 2. Realistic Request-Frequency Hardware Rack Buzzer Sequencer!
    if (paused || !this.channels.beeps || !this.beepsBus) return;
    if (totalRps <= 0) return;
    const nowMs = performance.now();
    if (nowMs < this.nextBeepAtMs) return;

    // Buzzer repetition frequency directly tracks live incoming request rate (RPS)!
    // Low RPS (~15-25/s): ~260-320ms | Mid RPS (~50-75/s): ~115-165ms | High / Spike (100+/s): ~60-88ms!
    const rpsClamped = Math.max(5, Math.min(180, totalRps));
    const baseInterval = 3600 / (rpsClamped + 8);
    const intervalMs = Math.max(
      58,
      Math.min(340, baseInterval * (spikeActive ? 0.82 : 1.0))
    ) + (Math.random() - 0.5) * 16;
    this.nextBeepAtMs = nowMs + intervalMs;

    this.triggerHardwareBuzzer(loadNorm, rpsClamped / 140, spikeActive);
  }

  /**
   * Realistic industrial server-rack piezoelectric / electromagnetic buzzer pulse!
   * Gritty dual sawtooth+square low-mid buzz through resonant bandpass + crisp mechanical relay snap.
   * Sounds authentic like real enterprise data-center hardware under active request load.
   */
  private triggerHardwareBuzzer(
    loadNorm: number,
    rpsNorm: number,
    spikeActive: boolean
  ) {
    if (!this.ctx || !this.beepsBus) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const step = this.beepStep++;

    const highLoad = spikeActive || loadNorm >= 0.72;
    const dur = highLoad ? 0.044 : 0.056;

    // Slight organic pitch variation across racks (authentic industrial low-mid buzz range: 138–195 Hz!)
    const baseHz = (highLoad ? 176 : 146) + (step % 4) * 7 + (Math.random() - 0.5) * 4;

    // Primary gritty sawtooth buzz coil
    const buzzSaw = ctx.createOscillator();
    buzzSaw.type = 'sawtooth';
    buzzSaw.frequency.setValueAtTime(baseHz, now);

    // Secondary square buzz harmonic (+1 octave, slightly detuned for real electromechanical rasp!)
    const buzzSq = ctx.createOscillator();
    buzzSq.type = 'square';
    buzzSq.frequency.setValueAtTime(baseHz * 2.015, now);

    // Tight industrial buzzer enclosure resonator bandpass (removes harsh shrillness, gives authentic physical buzz!)
    const resonator = ctx.createBiquadFilter();
    resonator.type = 'bandpass';
    resonator.frequency.setValueAtTime(highLoad ? 640 : 480 + rpsNorm * 110, now);
    resonator.Q.value = 2.4;

    const env = ctx.createGain();
    const peakAmp = highLoad ? 0.165 : 0.115 + rpsNorm * 0.035;
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(peakAmp, now + 0.004);
    env.gain.setValueAtTime(peakAmp * 0.85, now + dur * 0.65);
    env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    // Subtle mechanical relay armature tick right on attack
    const tickOsc = ctx.createOscillator();
    tickOsc.type = 'square';
    tickOsc.frequency.setValueAtTime(1080 + (step % 3) * 140, now);
    const tickFilter = ctx.createBiquadFilter();
    tickFilter.type = 'bandpass';
    tickFilter.frequency.value = 1450;
    tickFilter.Q.value = 2.0;
    const tickEnv = ctx.createGain();
    tickEnv.gain.setValueAtTime(0.0001, now);
    tickEnv.gain.linearRampToValueAtTime(peakAmp * 0.42, now + 0.002);
    tickEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.012);

    const panner = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    buzzSaw.connect(resonator);
    buzzSq.connect(resonator);
    resonator.connect(env);
    tickOsc.connect(tickFilter);
    tickFilter.connect(tickEnv);

    if (panner) {
      panner.pan.value = Math.sin(step * 1.35) * 0.42;
      env.connect(panner);
      tickEnv.connect(panner);
      panner.connect(this.beepsBus);
    } else {
      env.connect(this.beepsBus);
      tickEnv.connect(this.beepsBus);
    }

    buzzSaw.start(now);
    buzzSq.start(now);
    tickOsc.start(now);
    buzzSaw.stop(now + dur + 0.015);
    buzzSq.stop(now + dur + 0.015);
    tickOsc.stop(now + 0.018);

    // Heavy load / spike: quick double-chatter second buzz pulse on alternate cycles
    if (highLoad && step % 2 === 0) {
      const t2 = now + 0.036;
      const buzz2 = ctx.createOscillator();
      buzz2.type = 'sawtooth';
      buzz2.frequency.setValueAtTime(baseHz * 1.12, t2);
      const res2 = ctx.createBiquadFilter();
      res2.type = 'bandpass';
      res2.frequency.value = 720;
      res2.Q.value = 2.8;
      const env2 = ctx.createGain();
      env2.gain.setValueAtTime(0.0001, t2);
      env2.gain.linearRampToValueAtTime(0.11, t2 + 0.004);
      env2.gain.exponentialRampToValueAtTime(0.0001, t2 + 0.034);
      buzz2.connect(res2);
      res2.connect(env2);
      env2.connect(this.beepsBus);
      buzz2.start(t2);
      buzz2.stop(t2 + 0.045);
    }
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
    if (!this.enabled || !this.channels.sfx || !this.ctx || !this.sfxBus) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const freqs = [220.0, 329.63, 440.0];
    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f * 0.94, now);
      osc.frequency.exponentialRampToValueAtTime(f * 1.12, now + 0.55);

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(0.12 / (idx + 1), now + 0.08);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 0.85);

      osc.connect(env);
      env.connect(this.sfxBus!);
      osc.start(now);
      osc.stop(now + 0.9);
    });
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
