import { clamp, GRAVITY, lerp, type Rng } from '../../src/math.ts';
import type { Rival } from './rivals.ts';
import { Terrain } from './terrain.ts';

export const TAP = 0.2;
/** 힘이 다 모이는 데 걸리는 시간. 라이브러리의 오래 누르기와 같다. */
export const FULL = 1.2;
export const DIZZY = 1.1;
export const MIN_ANGLE = 24;
export const MAX_ANGLE = 66;
const THROW = 0.26;
const RAD = Math.PI / 180;
const WALL_GAP = 46;
const MY_WALL = 44;
const DT = 1 / 120;

export type Pose = 'rest' | 'charge' | 'throw' | 'dizzy' | 'down';
export type Side = 'me' | 'foe';

export interface Fighter {
  side: Side;
  /** 던지는 방향. 1은 오른쪽 */
  dir: 1 | -1;
  x: number;
  /** 발밑의 높이(위쪽이 +) */
  y: number;
  home: number;
  wall: number;
  scale: number;
  hp: number;
  max: number;
  pose: Pose;
  /** 지금 자세로 있은 시간 */
  time: number;
  /** 모은 힘(0~1) */
  power: number;
  angle: number;
  /** 웅크린 정도(0~1) */
  crouch: number;
  /** 이 시간이 지날 때까지 맞지 않는다. */
  safe: number;
  ball: number;
  damage: number;
}

export interface Ball { x: number; y: number; vx: number; vy: number; r: number; side: Side; damage: number; age: number }
export interface Grain { x: number; y: number; vx: number; vy: number; r: number; volume: number; bounced: boolean }

export type GameEvent =
  | { type: 'charge' | 'relax' | 'throw' | 'pat'; side: Side }
  | { type: 'hit'; side: Side; x: number; y: number; damage: number; down: boolean; dropped: boolean }
  | { type: 'burst'; x: number; y: number; r: number }
  | { type: 'clash'; x: number; y: number };

interface Plan { next: number; shots: number; goal: number; angle: number; aimX: number; pats: number }

const snowIn = (r: number): number => Math.PI * r * r;

/** 한 판의 규칙과 물리. 좌표는 오른쪽과 위쪽이 +이고, 화면을 모른다. */
export class Duel {
  readonly terrain: Terrain;
  readonly me: Fighter;
  readonly foe: Fighter;
  readonly rival: Rival;
  readonly gap: number;
  balls: Ball[] = [];
  grains: Grain[] = [];
  events: GameEvent[] = [];
  wind = 0;
  clock = 0;
  winner: Side | null = null;
  /** 참이면 상대가 던지지 않고 기다린다. */
  waiting = false;
  private windGoal = 0;
  private windNext = 0;
  private readonly rng: Rng;
  private readonly error: number;
  private left = 0;
  private plan: Plan;
  private pressed = -1;

  /** `gap`은 두 눈사람 사이의 거리, `reach`는 가운데에서 눈밭 끝까지의 거리다. `losses`번 진 만큼 상대의 겨냥이 무뎌진다. */
  constructor(rival: Rival, gap: number, reach: number, rng: Rng, losses = 0) {
    this.rival = rival;
    this.gap = gap;
    this.rng = rng;
    // 가까이서 겨루는 좁은 화면에서는 덜 빗나가게 해서 난이도를 맞춘다.
    this.error = rival.error * Math.sqrt(gap / 520) * (1 + 0.18 * Math.min(4, losses));
    this.terrain = new Terrain(-reach, reach);
    this.me = this.makeFighter('me', 1, 3, 1, 8, 1);
    this.foe = this.makeFighter('foe', -1, rival.hp, rival.scale, rival.ball, rival.damage);
    this.build(this.me.wall, MY_WALL);
    this.build(this.foe.wall, rival.wall);
    this.plan = { next: 1.6, shots: 0, goal: this.foe.home, angle: 45, aimX: 0, pats: 0 };
    this.windGoal = rival.wind * (rng() < 0.5 ? -1 : 1);
    this.wind = this.windGoal * 0.6;
    this.windNext = 6;
  }

  // ---- 플레이어 입력 ----

  press(): void {
    if (this.pressed < 0) this.pressed = this.clock;
  }

  release(): void {
    if (this.pressed < 0) return;
    const held = this.clock - this.pressed;
    this.pressed = -1;
    if (this.me.pose === 'charge') this.launch(this.me, this.speedFor(this.me));
    else if (held < TAP + 0.05) this.pat(this.me);
  }

  /** 던지지 않고 팔을 내린다. */
  cancel(): void {
    this.pressed = -1;
    if (this.me.pose === 'charge') this.relax(this.me);
  }

  get pressing(): boolean { return this.pressed >= 0; }

  /** 화면 폭이 달라 거리가 짧아져도 같은 힘이 상대에게 닿도록 거리로 바꾼다. */
  range(power: number): number { return this.gap * (0.3 + 1.05 * power); }

  speedFor(f: Fighter): { vx: number; vy: number } {
    const [x, y] = this.hand(f);
    const target = f.x + f.dir * this.range(f.power);
    return solve(target - x, 20 - y, f.angle * RAD) ?? { vx: f.dir * 200, vy: 200 };
  }

  /** 던지는 순간 눈뭉치가 손을 떠나는 자리 */
  hand(f: Fighter): [number, number] {
    return [f.x + f.dir * 27 * f.scale, f.y + 58 * f.scale];
  }

  /** 앞으로 날아갈 길의 앞부분. 끝까지는 보여 주지 않는다. */
  preview(f: Fighter, share = 0.5): [number, number][] {
    const v = this.speedFor(f);
    const [x0, y0] = this.hand(f);
    const flight = (2 * v.vy) / GRAVITY;
    const points: [number, number][] = [];
    const span = Math.max(0.16, flight * share);
    for (let i = 1; i <= 9; i++) {
      const t = (span * i) / 9;
      points.push([x0 + v.vx * t + (this.wind * t * t) / 2, y0 + v.vy * t - (GRAVITY * t * t) / 2]);
    }
    return points;
  }

  // ---- 시간 ----

  update(dt: number): void {
    this.left = Math.min(this.left + dt, 0.1);
    while (this.left >= DT) {
      this.left -= DT;
      this.step(DT);
    }
  }

  private step(dt: number): void {
    this.clock += dt;
    this.stepWind(dt);
    if (this.pressed >= 0 && !this.winner && this.me.pose === 'rest' && this.clock - this.pressed >= TAP) this.charge(this.me);
    if (!this.winner && !this.waiting) this.think(dt);
    this.stepFighter(this.me, dt);
    this.stepFighter(this.foe, dt);
    this.stepBalls(dt);
    this.stepGrains(dt);
    this.terrain.settle();
    this.terrain.level(dt, [this.me.wall, this.foe.wall]);
  }

  private stepWind(dt: number): void {
    if (!this.rival.wind) return;
    if (this.clock > this.windNext) {
      this.windNext = this.clock + 5 + this.rng() * 3;
      this.windGoal = -Math.sign(this.windGoal || 1) * this.rival.wind * (0.55 + this.rng() * 0.45);
    }
    this.wind += (this.windGoal - this.wind) * (1 - Math.exp(-dt * 1.4));
  }

  private stepFighter(f: Fighter, dt: number): void {
    f.time += dt;
    f.safe = Math.max(0, f.safe - dt);
    f.y += (this.terrain.stand(f.x) - 5 - f.y) * (1 - Math.exp(-dt * 14));
    const up = f.pose === 'charge' || f.pose === 'throw' || (this.winner === f.side);
    f.crouch += ((up ? 0 : 1) - f.crouch) * (1 - Math.exp(-dt * (up ? 16 : 11)));
    if (f.pose === 'charge') {
      if (f.side === 'me') f.power = sway((f.time / FULL) % 2);
      else f.power = clamp(f.time / this.rival.charge, 0, 1);
    }
    if (f.pose === 'throw' && f.time > THROW) this.pose(f, 'rest');
    if (f.pose === 'dizzy' && f.time > DIZZY) this.pose(f, 'rest');
  }

  private stepBalls(dt: number): void {
    for (const b of this.balls) {
      b.age += dt;
      b.x += b.vx * dt + (this.wind * dt * dt) / 2;
      b.y += b.vy * dt - (GRAVITY * dt * dt) / 2;
      b.vx += this.wind * dt;
      b.vy -= GRAVITY * dt;
    }
    this.clash();
    this.balls = this.balls.filter((b) => {
      const target = b.side === 'me' ? this.foe : this.me;
      if (target.pose !== 'down' && target.safe <= 0 && touches(b, target)) {
        this.strike(b, target);
        return false;
      }
      if (b.y - b.r * 0.4 > this.terrain.height(b.x)) return true;
      this.land(b);
      return false;
    });
  }

  /** 공중에서 부딪친 눈뭉치는 터진다. 큰 눈뭉치는 작아지기만 한다. */
  private clash(): void {
    for (const a of this.balls) {
      for (const b of this.balls) {
        if (a.side !== 'me' || b.side !== 'foe' || !a.r || !b.r) continue;
        if (Math.hypot(a.x - b.x, a.y - b.y) > a.r + b.r + 3) continue;
        const x = (a.x + b.x) / 2;
        const y = (a.y + b.y) / 2;
        this.events.push({ type: 'clash', x, y });
        const small = Math.min(a.r, b.r);
        for (const ball of [a, b]) {
          const rest = ball.r - small * 0.75;
          const kept = rest > 8 ? rest : 0;
          this.scatter(x, y, snowIn(ball.r) - snowIn(kept), ball.vx * 0.2, 150, 9);
          ball.r = kept;
          ball.damage = 1;
        }
      }
    }
    this.balls = this.balls.filter((b) => b.r > 0);
  }

  private strike(b: Ball, f: Fighter): void {
    const dropped = f.pose === 'charge';
    f.hp = Math.max(0, f.hp - b.damage);
    f.safe = DIZZY + 0.5;
    f.power = 0;
    const down = f.hp === 0;
    this.pose(f, down ? 'down' : 'dizzy');
    this.scatter(b.x, b.y, snowIn(b.r), b.vx * 0.12, 170, 9);
    // 상대는 맞으면 자리를 옮기고 반드시 한 번 되던진다. 맞힌 뒤에는 숨어야 한다.
    if (f.side === 'foe') {
      f.safe = DIZZY + 0.45 + this.rival.charge + 0.1;
      const { front, back } = this.room;
      const ahead = f.x < f.home + (front + back) / 2;
      this.plan = { ...this.plan, shots: 0, pats: 0, next: this.clock + DIZZY + 0.45, goal: f.home + (ahead ? back : front) * (0.75 + this.rng() * 0.25) };
    }
    if (down) this.winner = f.side === 'me' ? 'foe' : 'me';
    this.events.push({ type: 'hit', side: f.side, x: b.x, y: b.y, damage: b.damage, down, dropped });
  }

  private land(b: Ball): void {
    const t = this.terrain;
    const speed = Math.hypot(b.vx, b.vy);
    // 벽 옆구리를 맞히면 조금 안쪽까지 허문다.
    const x = b.x + Math.sign(b.vx) * b.r * 0.6;
    const dug = t.dig(x, 9 + b.r * 1.7, b.r * 1.55);
    this.scatter(x, t.height(x) + b.r, dug + snowIn(b.r), b.vx * 0.17, clamp(speed * 0.4, 110, 260), 15, b.r);
    this.events.push({ type: 'burst', x: b.x, y: b.y, r: b.r });
  }

  private stepGrains(dt: number): void {
    const t = this.terrain;
    this.grains = this.grains.filter((p) => {
      p.vy -= GRAVITY * dt;
      p.vx += this.wind * 0.8 * dt;
      p.vx *= 1 - dt * 0.7;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const top = t.height(p.x);
      if (p.vy > 0 || p.y > top) return true;
      if (!p.bounced && p.r > 2 && p.vy < -110) {
        const slope = (t.height(p.x + 5) - t.height(p.x - 5)) / 10;
        p.bounced = true;
        p.y = top;
        p.vx = p.vx * 0.45 + slope * p.vy * 0.4;
        p.vy *= -0.24;
        return true;
      }
      t.add(p.x, 5 + p.r * 1.6, p.volume);
      return false;
    });
  }

  private scatter(x: number, y: number, volume: number, drift: number, power: number, size: number, width = 5): void {
    if (volume < 0.5) return;
    if (this.grains.length > 420) { this.terrain.add(x, 20, volume); return; }
    const count = clamp(Math.round(volume / size), 3, 60);
    const shares = Array.from({ length: count }, () => 0.25 + this.rng() ** 2 * 2);
    const total = shares.reduce((a, b) => a + b, 0);
    for (const share of shares) {
      const v = (volume * share) / total;
      const side = this.rng() * 2 - 1;
      const light = 1.25 - Math.min(0.7, share * 0.3);
      this.grains.push({
        x: x + side * width,
        y: y + this.rng() * 3,
        vx: (drift * (0.4 + this.rng()) + (side * 0.75 + (this.rng() - 0.5) * 0.5) * power * 0.8) * light,
        vy: power * (0.35 + this.rng() * 0.85) * light,
        r: Math.sqrt(v / Math.PI),
        volume: v,
        bounced: false,
      });
    }
  }

  // ---- 동작 ----

  private pose(f: Fighter, pose: Pose): void {
    f.pose = pose;
    f.time = 0;
  }

  private charge(f: Fighter): void {
    f.power = 0;
    this.pose(f, 'charge');
    this.events.push({ type: 'charge', side: f.side });
  }

  private relax(f: Fighter): void {
    f.power = 0;
    this.pose(f, 'rest');
    this.events.push({ type: 'relax', side: f.side });
  }

  private launch(f: Fighter, v: { vx: number; vy: number }): void {
    const [x, y] = this.hand(f);
    // 눈뭉치에 쓴 눈은 발 뒤에서 퍼낸다.
    const want = snowIn(f.ball);
    const width = 30 + f.ball * 4;
    const got = this.terrain.dig(f.x - f.dir * (14 + width), width, want / width);
    this.balls.push({ x, y, ...v, r: Math.sqrt(got / Math.PI), side: f.side, damage: f.damage, age: 0 });
    this.pose(f, 'throw');
    this.events.push({ type: 'throw', side: f.side });
  }

  /** 뒤쪽 눈을 퍼서 벽 위로 던져 올린다. */
  private pat(f: Fighter): void {
    if (f.pose !== 'rest' || f.time < 0.12 || this.winner) return;
    f.time = 0;
    const x = f.x - f.dir * (38 + this.rng() * 26);
    const y = this.terrain.height(x) + 4;
    const high = this.terrain.peak(f.wall, 20);
    // 높이 쌓을수록 덜 얹힌다.
    const volume = this.terrain.dig(x, 24, high > 78 ? 1 : high > 60 ? 4 : 8);
    const count = 7;
    for (let i = 0; i < count; i++) {
      const to = f.wall + (this.rng() - 0.5) * 24;
      const v = solve(to - x, high + 4 - y, (62 + this.rng() * 8) * RAD);
      const share = volume / count;
      if (v) this.grains.push({ x, y, ...v, r: Math.sqrt(share / Math.PI), volume: share, bounced: true });
      else this.terrain.add(to, 8, share);
    }
    this.events.push({ type: 'pat', side: f.side });
  }

  private build(x: number, height: number): void {
    const radius = 20 + height * 0.5;
    // (1 - d²)²의 넓이는 반지름의 16/15배다.
    this.terrain.add(x, radius, height * radius * (16 / 15));
  }

  // ---- 상대 ----

  private think(dt: number): void {
    const f = this.foe;
    const r = this.rival;
    const plan = this.plan;
    if (f.pose === 'rest') {
      const move = plan.goal - f.x;
      if (Math.abs(move) > 1) f.x += Math.sign(move) * Math.min(Math.abs(move), dt * 62);
      if (this.clock < plan.next) return;
      if (plan.pats > 0) {
        plan.pats--;
        this.pat(f);
        plan.next = this.clock + 0.24;
        return;
      }
      this.takeAim();
      this.charge(f);
      plan.shots = r.shots;
    } else if (f.pose === 'charge' && f.time > r.charge) {
      const [x, y] = this.hand(f);
      const tilt = (this.rng() + this.rng() + this.rng() - 1.5) * 2;
      const v = this.solveWind(plan.aimX + tilt * this.error - x, 24 - y, plan.angle * RAD);
      this.launch(f, v);
      plan.shots--;
      if (plan.shots <= 0) this.rest();
    } else if (f.pose === 'throw' && plan.shots > 0 && f.time > 0.2) {
      this.charge(f);
      f.time = r.charge - 0.12;
    }
  }

  /** 상대가 옮겨 다닐 수 있는 폭. 벽에 묻히거나 화면 밖으로 나가지 않는다. */
  private get room(): { front: number; back: number } {
    return { front: -14, back: 62 - 30 * this.rival.scale + (this.gap > 400 ? 22 : 0) };
  }

  private rest(): void {
    const r = this.rival;
    const plan = this.plan;
    plan.next = this.clock + this.between(r.rest);
    plan.goal = this.foe.home + clamp((this.rng() - 0.35) * r.roam * 2, this.room.front, this.room.back);
    const low = this.terrain.peak(this.foe.wall, 20) < r.wall * 0.7;
    plan.pats = low && this.rng() < r.mend ? 4 : 0;
  }

  /** 벽에 걸리지 않는 가장 낮은 각도를 고르고, 가끔 더 높이 던진다. */
  private takeAim(): void {
    const plan = this.plan;
    plan.aimX = this.me.x;
    const [x, y] = this.hand(this.foe);
    const angles = [24, 32, 40, 48, 56, 63];
    const open = angles.findIndex((a) => this.clears(x, y, this.solveWind(plan.aimX - x, 24 - y, a * RAD)));
    const low = open < 0 ? angles.length - 1 : open;
    // 낮게 던지면 내 벽을 허물고, 높이 던지면 벽을 넘긴다.
    plan.angle = angles[this.rng() < this.rival.lob ? low : Math.max(0, low - 2)];
  }

  private clears(x: number, y: number, v: { vx: number; vy: number }): boolean {
    for (let t = 0; t < 2.5; t += 1 / 60) {
      const px = x + v.vx * t + (this.wind * t * t) / 2;
      const py = y + v.vy * t - (GRAVITY * t * t) / 2;
      if (Math.abs(px - this.me.x) < 22) return true;
      if (py < this.terrain.height(px) + 4) return false;
    }
    return false;
  }

  private solveWind(dx: number, dy: number, angle: number): { vx: number; vy: number } {
    let v = solve(dx, dy, angle);
    for (let i = 0; i < 4 && v; i++) {
      const time = dx / v.vx;
      v = solve(dx - (this.wind * time * time) / 2, dy, angle);
    }
    return v ?? { vx: Math.sign(dx) * 260, vy: 320 };
  }

  private between([a, b]: [number, number]): number { return lerp(a, b, this.rng()); }

  private makeFighter(side: Side, dir: 1 | -1, hp: number, scale: number, ball: number, damage: number): Fighter {
    const home = (-dir * this.gap) / 2;
    return {
      side, dir, x: home, y: 0, home, wall: home + dir * WALL_GAP * (0.6 + scale * 0.4), scale, hp, max: hp, pose: 'rest', time: 1,
      power: 0, angle: 45, crouch: 0, safe: 0, ball, damage,
    };
  }
}

/** `angle`로 던져 (dx, dy)만큼 떨어진 곳을 지나는 속도 */
export function solve(dx: number, dy: number, angle: number): { vx: number; vy: number } | null {
  const far = Math.abs(dx);
  const cos = Math.cos(angle);
  const drop = far * Math.tan(angle) - dy;
  if (far < 1 || drop <= 0) return null;
  const v = Math.sqrt((GRAVITY * far * far) / (2 * cos * cos * drop));
  return { vx: Math.sign(dx) * v * cos, vy: v * Math.sin(angle) };
}

/** 0 → 1 → 0으로 오가는 힘 */
export function sway(t: number): number { return t <= 1 ? t : 2 - t; }

/** 웅크리면 키가 줄어든다. 그림도 같은 비율로 그린다. */
export function squat(f: Fighter): number { return 1 - 0.34 * f.crouch; }

function touches(b: Ball, f: Fighter): boolean {
  const s = f.scale;
  const k = squat(f);
  return near(b, f.x, f.y + 20 * s * k, 23 * s) || near(b, f.x, f.y + 52 * s * k, 19 * s);
}

function near(b: Ball, x: number, y: number, r: number): boolean {
  return (b.x - x) ** 2 + (b.y - y) ** 2 < (r + b.r * 0.8) ** 2;
}

