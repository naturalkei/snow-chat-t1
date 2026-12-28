export type Cue = 'throw' | 'burst' | 'hit' | 'pat' | 'win' | 'lose';

/** 소리 파일 없이 잡음과 짧은 음으로 만드는 효과음 */
export class Sound {
  muted: boolean;
  private ctx: AudioContext | null = null;
  private noise: AudioBuffer | null = null;

  constructor(muted: boolean) { this.muted = muted; }

  /** 브라우저는 누른 뒤에만 소리를 허용한다. */
  unlock(): void {
    if (this.muted || typeof AudioContext === 'undefined') return;
    this.ctx ??= new AudioContext();
    if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {});
  }

  play(cue: Cue): void {
    const c = this.ctx;
    if (!c || this.muted || c.state !== 'running') return;
    if (cue === 'throw') this.puff(c, 0.13, 900, 2600, 0.09);
    if (cue === 'burst') this.puff(c, 0.16, 1500, 380, 0.16);
    if (cue === 'pat') this.puff(c, 0.07, 700, 500, 0.12);
    if (cue === 'hit') { this.puff(c, 0.2, 2200, 420, 0.26); this.tone(c, 190, 70, 0, 0.16, 0.2); }
    if (cue === 'win') [523, 659, 784, 1047].forEach((f, i) => this.tone(c, f, f, i * 0.11, 0.26, 0.09));
    if (cue === 'lose') [392, 330, 262].forEach((f, i) => this.tone(c, f, f * 0.97, i * 0.17, 0.3, 0.09));
  }

  private puff(c: AudioContext, time: number, from: number, to: number, volume: number): void {
    if (!this.noise) {
      this.noise = c.createBuffer(1, c.sampleRate * 0.3, c.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    const src = c.createBufferSource();
    const filter = c.createBiquadFilter();
    src.buffer = this.noise;
    filter.type = 'bandpass';
    filter.Q.value = 0.8;
    filter.frequency.setValueAtTime(from, c.currentTime);
    filter.frequency.exponentialRampToValueAtTime(to, c.currentTime + time);
    src.connect(filter).connect(this.fade(c, 0, time, volume));
    src.start();
    src.stop(c.currentTime + time);
  }

  private tone(c: AudioContext, from: number, to: number, delay: number, time: number, volume: number): void {
    const osc = c.createOscillator();
    const at = c.currentTime + delay;
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(from, at);
    osc.frequency.exponentialRampToValueAtTime(to, at + time);
    osc.connect(this.fade(c, delay, time, volume));
    osc.start(at);
    osc.stop(at + time);
  }

  private fade(c: AudioContext, delay: number, time: number, volume: number): GainNode {
    const gain = c.createGain();
    const at = c.currentTime + delay;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(volume, at + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + time);
    gain.connect(c.destination);
    return gain;
  }
}
