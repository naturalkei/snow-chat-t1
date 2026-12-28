import { clamp, createRng, lerp, TAU } from '../../src/math.ts';
import { Snowman } from '../../src/snowman.ts';
import type { Duel, Fighter, GameEvent, Side } from './duel.ts';
import { squat } from './duel.ts';
import type { Prop } from './rivals.ts';
import { disc, HUES, paintScenery, type Hue } from './scenery.ts';

type Ctx = CanvasRenderingContext2D;

const MY_ACCENT = '#1d3f63';
/** 어두운 배경에서 묻히지 않는 색 */
const MY_ACCENT_NIGHT = '#4a8fd4';
const MY_SCARF = '#c2253f';

interface Ring { x: number; y: number; r: number; age: number }
interface Flake { x: number; y: number; r: number; fall: number; sway: number }

/** 화면 크기에 맞춰 두 눈사람 사이의 거리(월드 px)를 정한다. */
export function fitGap(w: number, h: number): number {
  const unit = Math.min(h / 480, w / 400);
  return Math.round(clamp(w / unit - 130, 270, 520));
}

export class View {
  readonly canvas: HTMLCanvasElement;
  calm = false;
  private readonly g: Ctx;
  private readonly back: HTMLCanvasElement;
  private readonly rng = createRng(20261228);
  private men: Record<Side, Snowman> = { me: new Snowman(), foe: new Snowman() };
  private rings: Ring[] = [];
  private flakes: Flake[];
  private shake = 0;
  private clock = 0;
  private duel!: Duel;
  private w = 1;
  private h = 1;
  private dpr = 1;
  private unit = 1;
  private cx = 0;
  private cy = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.g = canvas.getContext('2d', { alpha: false })!;
    this.back = document.createElement('canvas');
    this.flakes = Array.from({ length: 70 }, () => ({
      x: this.rng(), y: this.rng(), r: 0.9 + this.rng() * 1.7, fall: 26 + this.rng() * 34, sway: this.rng() * TAU,
    }));
  }

  private get mine(): string { return this.hue.stars ? MY_ACCENT_NIGHT : MY_ACCENT; }

  get hue(): Hue { return HUES[this.duel.rival.hour]; }

  show(duel: Duel): void {
    this.duel = duel;
    this.men = { me: new Snowman(), foe: new Snowman() };
    this.men.me.look(90, -50);
    this.men.foe.look(-90, -50);
    this.men.me.facing = 1;
    this.men.foe.facing = -1;
    this.rings = [];
    this.shake = 0;
    this.fit();
  }

  fit(): void {
    const w = this.canvas.clientWidth || 1;
    const h = this.canvas.clientHeight || 1;
    this.dpr = Math.min(2, devicePixelRatio || 1);
    this.w = w;
    this.h = h;
    this.unit = Math.min(h / 480, w / (this.duel.gap + 130));
    this.cx = w / 2;
    // 세로로 긴 화면에서는 땅을 올려서 엄지로 누를 자리를 남긴다.
    this.cy = h * lerp(0.77, 0.63, clamp((1.2 - w / h) / 0.6, 0, 1));
    for (const c of [this.canvas, this.back]) {
      c.width = Math.round(w * this.dpr);
      c.height = Math.round(h * this.dpr);
    }
    const b = this.back.getContext('2d')!;
    b.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    paintScenery(b, w, h, this.cy, this.unit, this.duel.rival.hour);
  }

  /** 화면 좌표를 월드 좌표로 바꾼다. */
  toWorld(x: number, y: number): [number, number] {
    return [(x - this.cx) / this.unit, (this.cy - y) / this.unit];
  }

  react(e: GameEvent): void {
    if (e.type === 'burst') { this.rings.push({ x: e.x, y: e.y, r: e.r * 1.4, age: 0 }); return; }
    if (e.type === 'clash') { this.rings.push({ x: e.x, y: e.y, r: 20, age: 0 }); return; }
    const man = this.men[e.side];
    const f = this.duel[e.side];
    if (e.type === 'charge') { man.relax(); man.mood = 'idle'; man.charge(f.dir * 90, -50); }
    if (e.type === 'relax') man.relax();
    if (e.type === 'throw') man.fling(() => {});
    if (e.type === 'pat') man.poke();
    if (e.type === 'hit') {
      this.rings.push({ x: e.x, y: e.y, r: 30, age: 0 });
      this.shake = this.calm ? 0 : e.damage > 1 ? 9 : 5;
      if (e.down) man.collapse();
      else man.hit(f.dir < 0);
    }
  }

  draw(dt: number): void {
    const { g, duel, unit } = this;
    const hue = this.hue;
    this.clock += dt;
    this.shake *= Math.exp(-dt * 11);
    const jx = Math.sin(this.clock * 71) * this.shake;
    const jy = Math.cos(this.clock * 83) * this.shake * 0.6;

    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(this.back, 0, 0);
    this.drawFlakes(dt, hue);

    const k = this.dpr * unit;
    g.setTransform(k, 0, 0, k, this.dpr * this.cx + jx * k, this.dpr * this.cy + jy * k);
    for (const f of [duel.foe, duel.me]) this.drawFighter(f, dt, hue);
    this.drawGround(hue);
    this.drawPreview(hue);
    this.drawSnow(hue);
    this.drawRings(dt);
  }

  private drawFlakes(dt: number, hue: Hue): void {
    const { g } = this;
    const wind = this.duel.wind;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.fillStyle = hue.flake;
    g.strokeStyle = hue.flake;
    const move = this.calm ? 0 : dt * this.unit;
    // 바람은 눈발의 기울기와 길이로 보여 준다.
    const blow = wind * 1.1;
    for (const f of this.flakes) {
      f.sway += dt;
      f.x = (f.x + ((blow + Math.sin(f.sway) * 9) * move) / this.w + 1) % 1;
      f.y = (f.y + ((f.fall + Math.abs(blow) * 0.12) * move) / this.cy) % 1;
      const x = f.x * this.w;
      const y = f.y * this.cy;
      g.globalAlpha = 0.45 + f.r * 0.2;
      if (Math.abs(blow) < 30) disc(g, x, y, f.r * this.unit);
      else {
        g.lineWidth = f.r * 1.5 * this.unit;
        g.lineCap = 'round';
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x - blow * 0.07 * f.r * this.unit, y - f.fall * 0.08 * this.unit);
        g.stroke();
      }
    }
    g.globalAlpha = 1;
  }

  private drawGround(hue: Hue): void {
    const { g, unit } = this;
    const t = this.duel.terrain;
    const x0 = -this.cx / unit - 12;
    const x1 = (this.w - this.cx) / unit + 12;
    const bottom = (this.h - this.cy) / unit + 12;
    const line = (drop: number, soft: number): void => {
      g.beginPath();
      g.moveTo(x0, bottom);
      for (let x = x0; x <= x1; x += 2) g.lineTo(x, -t.height(x) * soft + drop);
      g.lineTo(x1, bottom);
      g.closePath();
    };
    line(0, 1);
    g.fillStyle = hue.snow;
    g.fill();
    g.strokeStyle = hue.line;
    g.lineWidth = 1.1;
    g.globalAlpha = 0.55;
    g.stroke();
    // 아래로 갈수록 그늘진 눈 두 겹
    g.fillStyle = hue.shade;
    for (const [drop, soft, alpha] of [[13, 0.86, 0.2], [44, 0.35, 0.2]]) {
      g.globalAlpha = alpha;
      line(drop, soft);
      g.fill();
    }
    g.globalAlpha = 1;
  }

  private drawFighter(f: Fighter, dt: number, hue: Hue): void {
    const { g, duel } = this;
    const man = this.men[f.side];
    man.power = f.pose === 'charge' ? f.power * 0.6 : 0;
    // 진 눈사람은 무너진 채로 있는다.
    if (!(f.pose === 'down' && man.mood === 'heap' && man['time'] > 0.5)) man.update(dt);
    const won = duel.winner === f.side;
    const hop = won && !this.calm ? Math.abs(Math.sin(this.clock * 7)) * 15 : 0;
    const k = squat(f);
    const p = { snow: hue.snow, shade: hue.shade, line: hue.line, accent: f.side === 'me' ? this.mine : duel.rival.accent };
    const prop: Prop = f.side === 'me' ? 'scarf' : duel.rival.prop;

    g.save();
    // 무너진 눈사람은 덮인 눈 위로 조금 올려서 누가 졌는지 보이게 한다.
    const lift = f.pose === 'down' ? Math.min(1, f.time * 3) * 11 * f.scale : 0;
    g.translate(f.x, -f.y + 3 - lift);
    g.fillStyle = hue.line;
    g.globalAlpha = 0.18;
    g.beginPath();
    g.ellipse(0, 0, 25 * f.scale, 5 * f.scale, 0, 0, TAU);
    g.fill();
    // 다시 맞지 않는 동안은 깜빡인다.
    g.globalAlpha = f.safe > 0 && f.pose !== 'dizzy' && f.pose !== 'down' && Math.sin(this.clock * 34) > 0.2 ? 0.55 : 1;
    g.translate(0, -hop);
    g.scale(f.scale * (1 + 0.07 * f.crouch), f.scale * k);
    if (prop === 'cape') this.drawCape(p.accent);
    man.draw(g, 0, 0, 1, p);
    this.drawProp(man, prop, f.side === 'me' ? MY_SCARF : p.accent, f, hue);
    if (f.pose === 'charge') {
      const [hx, hy] = man.hand();
      const r = (f.ball / f.scale) * lerp(0.4, 1, clamp(f.time / 0.25, 0, 1));
      ball(g, hx, hy - 3 - r * 0.6, r, hue);
    }
    g.restore();
    g.globalAlpha = 1;
  }

  private drawProp(man: Snowman, prop: Prop, color: string, f: Fighter, hue: Hue): void {
    const { g } = this;
    // 몸이 찌그러지고 기우는 만큼 소품도 따라간다.
    const heap = man.mood === 'heap';
    const flat = heap ? clamp(man['time'] / 0.22, 0, 1) * 0.76 : clamp(man['squash'], -0.25, 0.4) + (man.mood === 'charge' ? 0.1 + man.power * 0.1 : 0);
    const flow = Math.sin(this.clock * 6) * 2 + clamp(this.duel.wind * 0.07, -14, 14);
    g.save();
    g.rotate(man['lean'] * 0.5);
    if (prop === 'scarf' || prop === 'stripes') {
      const y = -33.5 * (1 - flat);
      const back = -f.dir;
      const long = prop === 'stripes' ? 30 : 19;
      g.strokeStyle = color;
      g.lineCap = 'round';
      g.lineWidth = 7;
      const tail = (): void => {
        g.beginPath();
        g.moveTo(back * 12, y + 1);
        g.quadraticCurveTo(back * 20 + flow * 0.4, y + 3, back * (12 + long * 0.55) + flow, y + long * 0.75);
        g.stroke();
      };
      const band = (): void => {
        g.beginPath();
        g.moveTo(-15, y - 1);
        g.quadraticCurveTo(0, y + 6, 15, y - 1);
        g.stroke();
      };
      tail();
      band();
      if (prop === 'stripes') {
        g.strokeStyle = '#7a4a1c';
        g.lineCap = 'butt';
        g.setLineDash([3, 6]);
        tail();
        band();
        g.setLineDash([]);
      }
    }
    const top = 54 * flat;
    if (prop === 'beanie') {
      g.translate(0, top);
      g.fillStyle = color;
      g.beginPath();
      g.moveTo(-18, -60);
      g.bezierCurveTo(-18, -84, 18, -84, 18, -60);
      g.closePath();
      g.fill();
      g.fillStyle = hue.snow;
      g.strokeStyle = hue.line;
      g.lineWidth = 0.9;
      g.beginPath();
      g.roundRect(-20, -64, 40, 7.5, 3.7);
      g.fill();
      g.stroke();
      g.beginPath();
      g.arc(0, -80, 5.6, 0, TAU);
      g.fill();
      g.stroke();
    }
    if (prop === 'hat') {
      // 삿갓
      g.translate(0, top);
      g.fillStyle = '#c99a55';
      g.beginPath();
      g.moveTo(0, -90);
      g.quadraticCurveTo(12, -74, 36, -61);
      g.quadraticCurveTo(0, -52, -36, -61);
      g.quadraticCurveTo(-12, -74, 0, -90);
      g.fill();
      g.strokeStyle = '#8f6428';
      g.lineWidth = 1;
      for (const x of [-22, -8, 8, 22]) {
        g.beginPath();
        g.moveTo(0, -88);
        g.quadraticCurveTo(x * 0.4, -74, x, -57.5 - Math.abs(x) * 0.05);
        g.stroke();
      }
      g.fillStyle = hue.snow;
      g.beginPath();
      g.moveTo(-13, -76);
      g.quadraticCurveTo(-4, -92, 0, -92);
      g.quadraticCurveTo(4, -92, 13, -76);
      g.quadraticCurveTo(8, -73, 4, -77);
      g.quadraticCurveTo(0, -72, -5, -77);
      g.quadraticCurveTo(-9, -72, -13, -76);
      g.fill();
    }
    g.restore();
  }

  private drawCape(color: string): void {
    const { g } = this;
    const wind = clamp(this.duel.wind * 0.12, -26, 26);
    const wave = Math.sin(this.clock * 7) * 3;
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(-13, -38);
    g.quadraticCurveTo(-26 + wind * 0.4, -20, -29 + wind + wave, -3);
    g.quadraticCurveTo(wind, 3 - wave, 29 + wind - wave, -3);
    g.quadraticCurveTo(26 + wind * 0.4, -20, 13, -38);
    g.fill();
  }

  private drawPreview(hue: Hue): void {
    const { g, duel } = this;
    if (duel.me.pose !== 'charge') return;
    duel.preview(duel.me).forEach(([x, y], i) => {
      g.globalAlpha = 1 - i * 0.075;
      g.fillStyle = this.mine;
      disc(g, x, -y, 4.4 - i * 0.2);
      g.fillStyle = hue.snow;
      disc(g, x, -y, 3 - i * 0.16);
    });
    g.globalAlpha = 1;
  }

  private drawSnow(hue: Hue): void {
    const { g, duel } = this;
    for (const [color, grow] of [[hue.line, 0.7], [hue.snow, 0]] as const) {
      g.fillStyle = color;
      for (const p of duel.grains) disc(g, p.x, -p.y, p.r + grow);
    }
    for (const b of duel.balls) {
      g.fillStyle = hue.snow;
      for (let i = 4; i > 0; i--) {
        const t = Math.min(b.age, i * 0.022);
        g.globalAlpha = 0.34 - i * 0.07;
        disc(g, b.x - b.vx * t, -(b.y - b.vy * t), b.r * (1 - i * 0.13));
      }
      g.globalAlpha = 1;
      ball(g, b.x, -b.y, b.r, hue);
    }
  }

  private drawRings(dt: number): void {
    const { g } = this;
    this.rings = this.rings.filter((r) => (r.age += dt) < 0.32);
    g.strokeStyle = '#ffffff';
    for (const r of this.rings) {
      const t = r.age / 0.32;
      g.globalAlpha = 1 - t;
      g.lineWidth = 3.5 * (1 - t);
      g.beginPath();
      g.arc(r.x, -r.y, r.r * (0.5 + t), 0, TAU);
      g.stroke();
    }
    g.globalAlpha = 1;
  }
}

function ball(g: Ctx, x: number, y: number, r: number, hue: Hue): void {
  g.fillStyle = hue.line;
  disc(g, x, y, r + 1.1);
  g.fillStyle = hue.shade;
  disc(g, x, y, r);
  g.fillStyle = hue.snow;
  disc(g, x - r * 0.14, y - r * 0.16, r * 0.84);
}
