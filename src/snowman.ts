import { clamp, lerp, TAU } from './math.ts';

export interface SnowmanPalette {
  snow: string;
  shade: string;
  line: string;
  accent: string;
}

type Mood = 'idle' | 'charge' | 'windup' | 'throw' | 'dizzy' | 'heap' | 'rise';

const DURATION: Record<Exclude<Mood, 'idle'>, number> = { charge: Infinity, windup: 0.3, throw: 0.26, dizzy: 1.1, heap: 1.5, rise: 0.55 };
const INK = '#26303f';
const CARROT = '#f0883e';

/** 발밑이 (0, 0)이고 키가 약 74px인 눈사람. 귀마개와 벙어리장갑을 끼고, 팔은 그리지 않는다. */
export class Snowman {
  mood: Mood = 'idle';
  /** 바라보는 방향. -1은 왼쪽, 1은 오른쪽 */
  facing = -0.5;
  /** 얼굴에 붙은 눈의 양(0~1) */
  frosted = 0;
  /** 오래 눌러 모은 힘(0~1) */
  power = 0;
  private time = 0;
  private clock = 0;
  private lookX = -0.5;
  private lookY = 0;
  private squash = 0;
  private squashSpeed = 0;
  private lean = 0;
  private leanSpeed = 0;
  private nextBlink = 2;
  private onRelease: (() => void) | null = null;

  get busy(): boolean {
    return this.mood !== 'idle' || Math.abs(this.squash) > 0.01 || Math.abs(this.lean) > 0.01 || this.frosted > 0.01;
  }

  get canThrow(): boolean { return this.mood === 'idle'; }

  /** 바라볼 곳. 발밑을 기준으로 한 좌표를 받는다. */
  look(dx: number, dy: number): void {
    this.lookX = clamp(dx / 90, -1, 1);
    this.lookY = clamp((dy + 50) / 90, -1, 1);
  }

  /** 눈뭉치를 든 채 힘을 모은다. `fling`이나 `relax`를 부를 때까지 이 자세로 있는다. */
  charge(dx: number, dy: number): boolean {
    if (!this.canThrow) return false;
    this.turnTo(dx, dy);
    this.power = 0;
    this.enter('charge');
    return true;
  }

  /** 모은 힘으로 던진다. */
  fling(release: () => void): void {
    this.enter('throw');
    this.leanSpeed += (this.facing < 0 ? -4 : 4) * (1 + this.power);
    release();
  }

  /** 던지지 않고 팔을 내린다. */
  relax(): void {
    if (this.mood === 'charge') this.enter('idle');
  }

  windUp(dx: number, dy: number, release: () => void): boolean {
    if (!this.canThrow) return false;
    this.turnTo(dx, dy);
    this.power = 0;
    this.onRelease = release;
    this.enter('windup');
    return true;
  }

  poke(): void {
    this.squashSpeed += 7;
    this.leanSpeed += this.facing > 0 ? -2 : 2;
  }

  hit(fromLeft: boolean): void {
    if (this.mood === 'heap' || this.mood === 'rise') return;
    this.onRelease = null;
    this.frosted = 1;
    this.squashSpeed += 6;
    this.leanSpeed += fromLeft ? 7 : -7;
    this.enter('dizzy');
  }

  collapse(): void {
    this.onRelease = null;
    this.enter('heap');
  }

  /** 던지는 손의 위치. 발밑 기준 */
  hand(): [number, number] {
    const side = this.facing < 0 ? -1 : 1;
    if (this.mood === 'windup' || this.mood === 'charge') {
      const t = ease(this.time / DURATION.windup);
      const shake = this.mood === 'charge' ? Math.sin(this.clock * 46) * this.power * 1.3 : 0;
      return [lerp(side * 25, side * (-27 - this.power * 5), t) + shake, lerp(-28, -60, t)];
    }
    if (this.mood === 'throw') {
      const t = this.time / DURATION.throw;
      return t < 0.35
        ? [lerp(side * -27, side * 31, t / 0.35), lerp(-60, -54, t / 0.35) - Math.sin((t / 0.35) * Math.PI) * 14]
        : [lerp(side * 31, side * 25, (t - 0.35) / 0.65), lerp(-54, -28, (t - 0.35) / 0.65)];
    }
    return [side * 25, -28 + Math.sin(this.clock * 2) * 1.2];
  }

  update(dt: number): void {
    this.clock += dt;
    this.time += dt;
    const turn = 1 - Math.exp(-dt * 11);
    this.facing += (this.lookX - this.facing) * turn;

    this.squashSpeed += (-this.squash * 260 - this.squashSpeed * 13) * dt;
    this.squash += this.squashSpeed * dt;
    this.leanSpeed += (-this.lean * 190 - this.leanSpeed * 11) * dt;
    this.lean += this.leanSpeed * dt;
    if (this.mood !== 'dizzy') this.frosted = Math.max(0, this.frosted - dt * 0.7);
    if (this.clock > this.nextBlink + 0.13) this.nextBlink = this.clock + 1.8 + ((this.clock * 7.3) % 3);

    if (this.mood === 'idle' || this.time < DURATION[this.mood]) return;
    if (this.mood === 'windup') {
      const release = this.onRelease;
      this.onRelease = null;
      this.fling(() => release?.());
    } else if (this.mood === 'heap') {
      this.enter('rise');
    } else {
      if (this.mood === 'rise') this.squashSpeed -= 5;
      this.enter('idle');
    }
  }

  draw(g: CanvasRenderingContext2D, x: number, y: number, scale: number, p: SnowmanPalette): void {
    let flat = clamp(this.squash, -0.25, 0.4);
    if (this.mood === 'heap') flat = lerp(flat, 0.8, ease(this.time / 0.22));
    if (this.mood === 'rise') flat = lerp(0.8, -0.08, ease(this.time / DURATION.rise));
    if (this.mood === 'windup' || this.mood === 'charge') flat += (0.09 + this.power * 0.1) * ease(this.time / DURATION.windup);
    const sy = 1 - flat;
    const sx = 1 + flat * 0.45;
    const breathe = this.mood === 'idle' ? Math.sin(this.clock * 2) * 0.008 : 0;

    g.save();
    g.translate(x, y);
    g.scale(scale, scale);
    g.rotate(this.lean * 0.5);

    g.save();
    g.scale(sx, sy + breathe);
    this.drawBody(g, p);
    g.restore();

    // 얼굴은 찌그러지지 않게 높이만 따라간다.
    if (flat < 0.55) {
      g.save();
      g.translate(0, 54 * flat);
      this.drawFace(g, p);
      g.restore();
    }
    this.drawMuffs(g, p, sx, sy);
    if (flat < 0.55) this.drawMittens(g, p, 28 * flat);
    if (this.mood === 'dizzy') this.drawStars(g, p);
    g.restore();
  }

  private turnTo(dx: number, dy: number): void {
    this.look(dx, dy);
    if (Math.abs(this.lookX) < 0.35) this.lookX = 0.35 * (this.lookX < 0 ? -1 : 1);
  }

  private enter(mood: Mood): void {
    this.mood = mood;
    this.time = 0;
  }

  private drawBody(g: CanvasRenderingContext2D, p: SnowmanPalette): void {
    const body = new Path2D(
      'M-20 1C-28-8-27-25-16-34C-23-47-16-65-4-68C-3-73 1-76 5-75C3-73 3-70 5-68C17-64 23-47 16-34C27-25 28-8 20 1C12 5-12 5-20 1Z',
    );
    g.fillStyle = p.snow;
    g.fill(body);
    g.save();
    g.clip(body);
    // 빛은 왼쪽 위에서 온다. 몸과 머리의 오른쪽 아래에 그늘을 둔다.
    g.fillStyle = p.shade;
    g.globalAlpha = 0.5;
    g.beginPath();
    g.rect(-40, -34, 80, 42);
    g.ellipse(-7, -20, 25, 23, 0, 0, TAU);
    g.fill('evenodd');
    g.beginPath();
    g.rect(-40, -78, 80, 44);
    g.ellipse(-5, -55, 20, 20, 0, 0, TAU);
    g.fill('evenodd');
    g.globalAlpha = 0.45;
    g.beginPath();
    g.ellipse(1, -32.5, 17, 3.4, 0, 0, TAU);
    g.fill();
    g.restore();
    g.strokeStyle = p.line;
    g.lineWidth = 1;
    g.stroke(body);
    g.fillStyle = INK;
    for (const [by, r] of [[-22, 1.9], [-12, 2.1]]) {
      g.beginPath();
      g.arc(this.facing * 6, by, r, 0, TAU);
      g.fill();
    }
  }

  private drawFace(g: CanvasRenderingContext2D, p: SnowmanPalette): void {
    const fx = this.facing * 6.5;
    const fy = this.lookY * 2;
    const blink = this.clock > this.nextBlink ? 0.12 : 1;
    g.lineCap = 'round';

    g.fillStyle = p.accent;
    g.globalAlpha = 0.28;
    for (const side of [-1, 1]) {
      g.beginPath();
      g.ellipse(fx + side * 9.5, -46 + fy, 3.2, 2.1, 0, 0, TAU);
      g.fill();
    }
    g.globalAlpha = 1;

    for (const side of [-1, 1]) {
      const ex = fx + side * 5.6;
      const ey = -53 + fy;
      if (this.mood === 'dizzy') {
        g.strokeStyle = INK;
        g.lineWidth = 1.6;
        g.beginPath();
        g.moveTo(ex - 2, ey - 2); g.lineTo(ex + 2, ey + 2);
        g.moveTo(ex + 2, ey - 2); g.lineTo(ex - 2, ey + 2);
        g.stroke();
      } else {
        g.fillStyle = INK;
        g.beginPath();
        g.ellipse(ex, ey, 1.9, 2.7 * blink, 0, 0, TAU);
        g.fill();
      }
    }

    // 정면에서는 당근이 짧고, 옆을 볼수록 길어 보인다.
    const tip = this.facing * 13;
    g.fillStyle = CARROT;
    g.beginPath();
    g.moveTo(fx, -51 + fy);
    g.quadraticCurveTo(fx + tip * 0.7, -50 + fy, fx + tip, -46.8 + fy);
    g.quadraticCurveTo(fx + tip * 0.5, -45.4 + fy, fx, -45.8 + fy);
    g.ellipse(fx, -48.4 + fy, 2.6, 2.6, 0, Math.PI / 2, Math.PI * 1.5, this.facing < 0);
    g.fill();

    g.strokeStyle = INK;
    g.fillStyle = INK;
    g.lineWidth = 1.4;
    g.beginPath();
    if (this.mood === 'windup' || this.mood === 'charge' || this.mood === 'throw') {
      g.ellipse(fx, -41 + fy, 1.9, 2.3, 0, 0, TAU);
      g.fill();
    } else if (this.mood === 'dizzy') {
      g.moveTo(fx - 4, -41 + fy);
      g.quadraticCurveTo(fx - 2, -43 + fy, fx, -41 + fy);
      g.quadraticCurveTo(fx + 2, -39 + fy, fx + 4, -41 + fy);
      g.stroke();
    } else {
      g.arc(fx, -43.5 + fy, 3.4, 0.35, Math.PI - 0.35);
      g.stroke();
    }

    if (this.frosted > 0.02) {
      g.fillStyle = p.snow;
      g.strokeStyle = p.line;
      g.lineWidth = 0.8;
      g.globalAlpha = Math.min(1, this.frosted * 1.6);
      for (const [ox, oy, r] of [[-3, -56, 4.6], [4, -50, 3.6], [-6, -46, 2.8]]) {
        g.beginPath();
        g.arc(fx + ox, oy + (1 - this.frosted) * 9, r, 0, TAU);
        g.fill();
        g.stroke();
      }
      g.globalAlpha = 1;
    }
  }

  private drawMuffs(g: CanvasRenderingContext2D, p: SnowmanPalette, sx: number, sy: number): void {
    const cy = -51 * sy;
    const w = 18.5 * Math.min(sx, 1.15);
    const shift = this.facing * -1.5;
    g.strokeStyle = p.accent;
    g.lineWidth = 2.6;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(-w + shift, cy);
    g.bezierCurveTo(-w + shift, cy - 25 * sy, w + shift, cy - 25 * sy, w + shift, cy);
    g.stroke();
    for (const side of [-1, 1]) {
      const near = 1 - side * this.facing * 0.18;
      g.fillStyle = p.accent;
      g.beginPath();
      g.ellipse(side * w + shift, cy + 1, 4.6 * near, 6.8, 0, 0, TAU);
      g.fill();
      g.fillStyle = 'rgba(255,255,255,.28)';
      g.beginPath();
      g.ellipse(side * w + shift - 1.2, cy - 1.5, 1.8 * near, 2.8, 0, 0, TAU);
      g.fill();
    }
  }

  private drawMittens(g: CanvasRenderingContext2D, p: SnowmanPalette, drop: number): void {
    const [hx, hy] = this.hand();
    const side = this.facing < 0 ? -1 : 1;
    this.drawMitten(g, p, hx, hy + drop, hx < 0 ? -1 : 1);
    this.drawMitten(g, p, side * -25, -27 + drop - Math.sin(this.clock * 2) * 1.2, -side);
  }

  private drawMitten(g: CanvasRenderingContext2D, p: SnowmanPalette, x: number, y: number, side: number): void {
    g.save();
    g.translate(x, y);
    g.scale(side, 1);
    g.fillStyle = p.accent;
    g.beginPath();
    g.ellipse(1, -1.5, 5, 5.8, 0.25, 0, TAU);
    g.ellipse(-3.6, -2.5, 2, 3.2, -0.6, 0, TAU);
    g.fill();
    g.fillStyle = p.snow;
    g.strokeStyle = p.line;
    g.lineWidth = 1;
    g.beginPath();
    g.roundRect(-4.6, 3, 9, 3.6, 1.8);
    g.fill();
    g.stroke();
    g.restore();
  }

  private drawStars(g: CanvasRenderingContext2D, p: SnowmanPalette): void {
    g.strokeStyle = p.accent;
    g.lineWidth = 1.5;
    for (let i = 0; i < 3; i++) {
      const a = this.clock * 5 + (i * TAU) / 3;
      const x = Math.cos(a) * 19;
      const y = -80 + Math.sin(a) * 4.5;
      g.beginPath();
      for (let k = 0; k < 3; k++) {
        const b = (k * Math.PI) / 3 + a;
        g.moveTo(x - Math.cos(b) * 3, y - Math.sin(b) * 3);
        g.lineTo(x + Math.cos(b) * 3, y + Math.sin(b) * 3);
      }
      g.stroke();
    }
  }
}

function ease(t: number): number {
  const c = clamp(t, 0, 1);
  return 1 - (1 - c) ** 3;
}
