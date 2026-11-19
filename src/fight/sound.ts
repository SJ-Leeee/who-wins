// 경기 소리 (파일 없이 합성): 깔리는 관중 웅성거림, 타격음
export interface Sound {
  /** 브라우저 정책상 첫 터치 뒤에야 소리를 낼 수 있다 */
  unlock(): void;
  thud(power: number): void;
  /** 맞은 곳에 따라 다른 소리: 얼굴은 날카롭게, 몸통은 둔하게, 가드는 짧고 딱딱하게 */
  hit(kind: 'head' | 'body' | 'block', power: number): void;
  crowd(level: number, seconds: number): void;
  close(): void;
}

export function createSound(): Sound {
  let ctx: AudioContext | null = null;
  let crowdGain: GainNode | null = null;
  return {
    unlock() {
      if (ctx) {
        if (ctx.state === 'suspended') void ctx.resume();
        return;
      }
      try {
        ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
      } catch {
        return;
      }
      const len = ctx.sampleRate * 2;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i++) {
        last = last * 0.97 + (Math.random() * 2 - 1) * 0.03;
        data[i] = last * 6;
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const band = ctx.createBiquadFilter();
      band.type = 'bandpass';
      band.frequency.value = 700;
      band.Q.value = 0.5;
      crowdGain = ctx.createGain();
      crowdGain.gain.value = 0.05;
      src.connect(band).connect(crowdGain).connect(ctx.destination);
      src.start();
    },
    crowd(level, seconds) {
      if (!ctx || !crowdGain) return;
      const t = ctx.currentTime;
      crowdGain.gain.cancelScheduledValues(t);
      crowdGain.gain.setValueAtTime(crowdGain.gain.value, t);
      crowdGain.gain.linearRampToValueAtTime(level, t + 0.15);
      crowdGain.gain.linearRampToValueAtTime(0.05, t + seconds);
    },
    thud(power) {
      if (!ctx) return;
      const t = ctx.currentTime;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(150, t);
      osc.frequency.exponentialRampToValueAtTime(45, t + 0.15);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.8 * power, t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
      osc.connect(g).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.22);
      const len = Math.floor(ctx.sampleRate * 0.07);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
      const noise = ctx.createBufferSource();
      noise.buffer = buf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1500;
      bp.Q.value = 0.7;
      const g2 = ctx.createGain();
      g2.gain.value = 0.6 * power;
      noise.connect(bp).connect(g2).connect(ctx.destination);
      noise.start(t);
    },
    hit(kind, power) {
      if (!ctx) return;
      const t = ctx.currentTime;
      const pitch = 0.85 + Math.random() * 0.3;
      // 바탕: 낮은 쿵
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = kind === 'block' ? 'triangle' : 'sine';
      const f0 = (kind === 'head' ? 190 : kind === 'body' ? 110 : 320) * pitch;
      osc.frequency.setValueAtTime(f0, t);
      osc.frequency.exponentialRampToValueAtTime(f0 * 0.3, t + (kind === 'body' ? 0.22 : 0.12));
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime((kind === 'block' ? 0.35 : 0.9) * power, t + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, t + (kind === 'body' ? 0.3 : 0.16));
      osc.connect(g).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.32);
      // 위: 찰싹 (얼굴은 높고 길게, 몸통은 낮고 짧게)
      const len = Math.floor(ctx.sampleRate * (kind === 'head' ? 0.09 : 0.05));
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, kind === 'head' ? 2 : 4);
      const noise = ctx.createBufferSource();
      noise.buffer = buf;
      const f = ctx.createBiquadFilter();
      f.type = kind === 'head' ? 'highpass' : 'bandpass';
      f.frequency.value = (kind === 'head' ? 1800 : kind === 'body' ? 700 : 2600) * pitch;
      const g2 = ctx.createGain();
      g2.gain.value = (kind === 'head' ? 0.9 : 0.5) * power;
      noise.connect(f).connect(g2).connect(ctx.destination);
      noise.start(t);
    },
    close() {
      void ctx?.close().catch(() => {});
      ctx = null;
    },
  };
}
