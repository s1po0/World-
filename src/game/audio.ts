/**
 * Zero-dependency procedural Web Audio synthesizer for realistic island ambience:
 * ocean surf wash, mountain wind gusts, dirt/grass footsteps, bolt-action sniper
 * crack with distant valley echo, and hit confirmation ticks.
 */
export interface AudioSystem {
  unlock: () => void;
  updateAmbience: (elevation: number, windSpeed: number, isNight: boolean) => void;
  playFootstep: (inWater: boolean, sprinting: boolean) => void;
  playGunshot: () => void;
  playHit: (isCrit: boolean) => void;
  playDiscoveryChime: () => void;
}

export function createAudioSystem(): AudioSystem {
  let ctx: AudioContext | null = null;
  let windGain: GainNode | null = null;
  let surfGain: GainNode | null = null;
  let noiseBuffer: AudioBuffer | null = null;

  const ensureBuffer = (audioCtx: AudioContext) => {
    const sampleRate = audioCtx.sampleRate;
    const length = sampleRate * 2;
    const buffer = audioCtx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      // Pink-ish smoothing for warm natural noise
      data[i] = (last + 0.04 * white) / 1.04;
      last = data[i];
      data[i] *= 2.4;
    }
    return buffer;
  };

  const unlock = () => {
    if (ctx) {
      if (ctx.state === 'suspended') {
        void ctx.resume();
      }
      return;
    }
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    ctx = new AudioCtx();
    noiseBuffer = ensureBuffer(ctx);

    // Continuous looping mountain wind
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = noiseBuffer;
    windSrc.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 340;
    windFilter.Q.value = 0.7;
    windGain = ctx.createGain();
    windGain.gain.value = 0.04;
    windSrc.connect(windFilter).connect(windGain).connect(ctx.destination);
    windSrc.start();

    // Continuous low ocean surf bed
    const surfSrc = ctx.createBufferSource();
    surfSrc.buffer = noiseBuffer;
    surfSrc.loop = true;
    const surfFilter = ctx.createBiquadFilter();
    surfFilter.type = 'lowpass';
    surfFilter.frequency.value = 210;
    surfGain = ctx.createGain();
    surfGain.gain.value = 0.06;
    surfSrc.connect(surfFilter).connect(surfGain).connect(ctx.destination);
    surfSrc.start();
  };

  const updateAmbience = (elevation: number, windSpeed: number, isNight: boolean) => {
    if (!ctx || !windGain || !surfGain) return;
    const now = ctx.currentTime;
    const coastFactor = Math.max(0.08, 1 - Math.max(0, elevation) / 38);
    surfGain.gain.setTargetAtTime(0.09 * coastFactor, now, 0.3);
    const windLevel = Math.min(0.14, 0.025 + (windSpeed / 6) * 0.065 + (elevation > 30 ? 0.035 : 0) + (isNight ? 0.015 : 0));
    windGain.gain.setTargetAtTime(windLevel, now, 0.3);
  };

  const playFootstep = (inWater: boolean, sprinting: boolean) => {
    if (!ctx || !noiseBuffer) return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = inWater ? 'bandpass' : 'lowpass';
    filter.frequency.value = inWater ? 680 + Math.random() * 240 : 280 + Math.random() * 140;
    const g = ctx.createGain();
    const vol = sprinting ? 0.16 : 0.085;
    g.gain.setValueAtTime(0.001, now);
    g.gain.exponentialRampToValueAtTime(vol, now + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, now + (inWater ? 0.22 : 0.11));
    src.connect(filter).connect(g).connect(ctx.destination);
    src.start(now);
    src.stop(now + 0.26);
  };

  const playGunshot = () => {
    if (!ctx || !noiseBuffer) return;
    const now = ctx.currentTime;

    // Punchy low-end rifle thump
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.18);
    const oscGain = ctx.createGain();
    oscGain.gain.setValueAtTime(0.48, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(oscGain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.26);

    // Sharp supersonic crack + subtle mountain echo
    [0, 0.26, 0.56].forEach((delay, idx) => {
      if (!ctx || !noiseBuffer) return;
      const src = ctx.createBufferSource();
      src.buffer = noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = idx === 0 ? 'bandpass' : 'lowpass';
      filter.frequency.value = idx === 0 ? 1150 : 620 - idx * 140;
      const g = ctx.createGain();
      const peak = idx === 0 ? 0.65 : idx === 1 ? 0.18 : 0.08;
      g.gain.setValueAtTime(0.001, now + delay);
      g.gain.exponentialRampToValueAtTime(peak, now + delay + 0.012);
      g.gain.exponentialRampToValueAtTime(0.001, now + delay + (idx === 0 ? 0.34 : 0.5));
      src.connect(filter).connect(g).connect(ctx.destination);
      src.start(now + delay);
      src.stop(now + delay + 0.55);
    });
  };

  const playHit = (isCrit: boolean) => {
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(isCrit ? 1180 : 720, now);
    osc.frequency.exponentialRampToValueAtTime(isCrit ? 580 : 420, now + 0.09);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(g).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.12);
  };

  const playDiscoveryChime = () => {
    if (!ctx) return;
    const now = ctx.currentTime;
    [392, 494, 587.3, 784].forEach((freq, i) => {
      if (!ctx) return;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      const g = ctx.createGain();
      const t = now + i * 0.12;
      g.gain.setValueAtTime(0.001, t);
      g.gain.exponentialRampToValueAtTime(0.11, t + 0.03);
      g.gain.exponentialRampToValueAtTime(0.001, t + 1.1);
      osc.connect(g).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 1.15);
    });
  };

  return {
    unlock,
    updateAmbience,
    playFootstep,
    playGunshot,
    playHit,
    playDiscoveryChime,
  };
}
