import { caretX, findField } from './caret.ts';
import { Drift } from './drift.ts';
import { aim, clamp, createRng, GRAVITY, TAU, type Rng } from './math.ts';
import type { Snowbrim, SnowbrimOptions, SnowbrimState } from './options.ts';
import { Snowman } from './snowman.ts';
import { detectTheme, PALETTES, type Palette } from './theme.ts';

interface Flake { x: number; y: number; r: number; v: number; phase: number }
interface Bit { x: number; y: number; vx: number; vy: number; r: number; life: number; max: number }
/** 눈의 양(px²)을 가진 알갱이. 떨어진 자리에 그만큼 쌓인다. */
interface Grain { x: number; y: number; vx: number; vy: number; r: number; volume: number; bounced: boolean }
interface Ball { x: number; y: number; vx: number; vy: number; r: number; volume: number; mine: boolean; age: number; fuse: number }

const MARGIN = 30;
const BALL = 5.5;
/** 던진 눈뭉치가 캔버스 위로 사라지지 않게 두는 여유(px) */
const CEILING = 12;
/** 이 시간(초)보다 오래 누르면 힘을 모으기 시작한다. */
const HOLD_DELAY = 0.3;
/** 힘이 다 모일 때까지 걸리는 시간(초) */
const HOLD_FULL = 1.2;
/** 누른 채 이보다 많이 움직이면 글자 선택이나 끌기로 본다. */
const TAP_SLOP = 9;
const FRAME_IDLE = 1000 / 30;
const INTERACTIVE = 'a,button,input,textarea,select,label,summary,[contenteditable],[role="button"],[role="link"]';

export class Brim implements Snowbrim {
  private readonly target: HTMLElement;
  private opts: SnowbrimOptions;
  private readonly rng: Rng;
  private readonly layer = document.createElement('div');
  private readonly canvas = document.createElement('canvas');
  private readonly g: CanvasRenderingContext2D | null;
  private readonly button = document.createElement('button');
  private readonly ac = new AbortController();
  private readonly observers: { disconnect(): void }[] = [];
  private readonly motionQuery = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;

  private drift: Drift | null = null;
  private readonly man = new Snowman();
  private palette!: Palette;
  private flakes: Flake[] = [];
  private bits: Bit[] = [];
  private balls: Ball[] = [];
  private grains: Grain[] = [];
  private held: { x: number; y: number; vx: number; vy: number; at: number; moved: number; still: number; volume: number } | null = null;
  private press: { x: number; y: number; id: number; time: number; hold: boolean } | null = null;
  private pointer: { x: number; y: number } | null = null;

  /** 캔버스 안에서 요소의 왼쪽 위 꼭짓점 */
  private ox = MARGIN;
  private oy = 150;
  private width = 0;
  private cssW = 0;
  private cssH = 0;
  /** 크기를 바꾼 뒤 아직 그리지 않았으면 true */
  private blank = true;
  private raf = 0;
  private last = 0;
  private now = 0;
  private lastTyped = -10;
  private nextIdle = 5;
  private hits: number[] = [];

  private paused = false;
  private dismissed = false;
  private destroyed = false;
  private onScreen = true;

  constructor(target: HTMLElement, options: SnowbrimOptions) {
    this.target = target;
    this.opts = { ...options };
    this.rng = createRng(options.seed ?? Math.floor(Math.random() * 2 ** 32));
    this.g = this.canvas.getContext('2d');
    this.dismissed = this.readMemory();
    this.build();
    this.listen();
    this.refresh();
  }

  get state(): SnowbrimState {
    if (this.destroyed) return 'destroyed';
    if (this.dismissed) return 'dismissed';
    if (this.still) return 'still';
    return this.paused ? 'paused' : 'running';
  }

  throwAt(clientX: number, clientY: number): boolean {
    const p = this.toLocal(clientX, clientY);
    return this.throwTo(p.x, p.y, true);
  }

  shake(): void {
    if (this.state !== 'running' || !this.drift) return;
    const d = this.drift;
    for (let x = d.start + 4; x < d.end; x += 9) {
      const y = d.surface(x);
      this.scatter(this.ox + x, this.oy + y, d.dig(x, 9, d.height(x) * 0.45), 0, 190, 6);
    }
    this.man.poke();
    this.wake();
  }

  clear(): void {
    if (!this.drift || this.dismissed || this.destroyed) return;
    for (let x = this.drift.start; x < this.drift.end; x += 9) this.puff(this.ox + x, this.oy + this.drift.surface(x), 1, 150);
    this.grains = [];
    this.drift.scale(0);
    this.wake();
    this.renderOnce();
  }

  pause(): void { this.paused = true; this.stop(); }
  resume(): void { this.paused = false; this.refresh(); }

  dismiss(): void {
    if (this.dismissed || this.destroyed) return;
    this.dismissed = true;
    this.writeMemory(true);
    this.stop();
    this.reset();
    this.layer.hidden = true;
    this.emit('dismiss');
  }

  restore(): void {
    if (this.destroyed) return;
    this.dismissed = false;
    this.writeMemory(false);
    this.refresh();
  }

  update(options: Partial<SnowbrimOptions>): void {
    if (this.destroyed) return;
    const man = this.opts.snowman;
    const next = options.snowman;
    this.opts = { ...this.opts, ...options };
    if (man && next) this.opts.snowman = { ...man, ...next };
    this.width = 0; // 눈밭을 새 설정으로 다시 잰다.
    this.refresh();
  }

  destroy(): void {
    if (this.destroyed) return;
    this.stop();
    this.reset();
    this.destroyed = true;
    this.ac.abort();
    for (const o of this.observers) o.disconnect();
    this.layer.remove();
  }

  // ── 준비 ────────────────────────────────────────────

  private build(): void {
    const { layer, canvas, button } = this;
    layer.dataset.snowbrim = '';
    const pinned = !this.opts.container && isPinned(this.target);
    layer.style.cssText = `position:${pinned ? 'fixed' : 'absolute'};left:0;top:0;width:0;height:0;pointer-events:none;z-index:${this.opts.zIndex ?? 10}`;
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none;max-width:none';
    button.type = 'button';
    button.style.cssText =
      'position:absolute;left:0;top:0;width:28px;height:28px;padding:0;margin:0;border:0;border-radius:9px;display:grid;place-items:center;cursor:pointer;pointer-events:auto;color:#fff;background:rgba(38,48,63,.72)';
    button.innerHTML =
      '<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M1.5 1.5l9 9m0-9l-9 9" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
    layer.append(canvas, button);
    (this.opts.container ?? document.body).append(layer);
  }

  private listen(): void {
    const { signal } = this.ac;
    const passive = { signal, passive: true, capture: true } as const;
    // 크기가 바뀌면 캔버스가 비워지므로, 다음 프레임을 기다리지 않고 바로 다시 그린다.
    const moved = (): void => { if (!this.raf) this.renderOnce(); else if (!this.dismissed && this.place() && this.blank) this.draw(); };
    addEventListener('scroll', moved, passive);
    addEventListener('resize', moved, passive);
    addEventListener('pointerdown', (e) => this.onDown(e), passive);
    addEventListener('pointermove', (e) => this.onMove(e), passive);
    addEventListener('pointerup', (e) => this.onUp(e), passive);
    addEventListener('pointercancel', () => this.drop(), passive);
    addEventListener('blur', () => this.drop(), { signal });
    // 눈뭉치를 끄는 동안에만 글자 선택을 막는다.
    addEventListener('selectstart', (e) => { if (this.held) e.preventDefault(); }, { signal, capture: true });
    this.target.addEventListener('input', () => this.onType(), { signal });
    this.target.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) this.celebrate();
    }, { signal });
    this.target.addEventListener('submit', () => this.celebrate(), { signal });
    this.button.addEventListener('click', () => this.dismiss(), { signal });
    this.motionQuery?.addEventListener?.('change', () => this.refresh(), { signal });
    if (typeof matchMedia === 'function') {
      matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => this.refresh(), { signal });
    }
    if (typeof ResizeObserver === 'function') {
      const ro = new ResizeObserver(moved);
      ro.observe(this.target);
      ro.observe(document.body);
      this.observers.push(ro);
    }
    if (typeof IntersectionObserver === 'function') {
      const io = new IntersectionObserver((entries) => {
        this.onScreen = entries[entries.length - 1].isIntersecting;
        if (this.onScreen) this.wake(); else this.stop();
      }, { rootMargin: '160px 0px 40px' });
      io.observe(this.target);
      this.observers.push(io);
    }
  }

  private get still(): boolean { return this.opts.motion === 'still' || !!this.motionQuery?.matches; }

  private get depth(): number { return this.opts.depth ?? 26; }

  private get manOptions(): { side: 'left' | 'right'; offset: number; scale: number; accent: string; idle: boolean } | null {
    if (this.opts.snowman === false) return null;
    return { side: 'right', offset: 84, scale: 1, accent: '#d8405f', idle: true, ...this.opts.snowman };
  }

  private refresh(): void {
    if (this.destroyed || this.dismissed) { this.layer.hidden = true; return; }
    this.layer.hidden = false;
    this.button.hidden = this.opts.dismissible === false;
    this.button.style.display = this.button.hidden ? 'none' : 'grid';
    this.button.setAttribute('aria-label', this.opts.dismissLabel ?? 'Turn off snow');
    this.button.title = this.opts.dismissLabel ?? 'Turn off snow';
    const theme = !this.opts.theme || this.opts.theme === 'auto' ? detectTheme(this.target) : this.opts.theme;
    this.palette = { ...PALETTES[theme], accent: this.manOptions?.accent ?? '#d8405f' };
    if (this.still) { this.stop(); this.reset(); }
    this.renderOnce();
    this.wake();
  }

  private reset(): void {
    this.balls = [];
    this.bits = [];
    this.grains = [];
    this.held = null;
    this.press = null;
  }

  /** 요소의 위치와 크기를 읽어 캔버스를 맞춘다. 요소가 보이지 않으면 false */
  private place(): boolean {
    const box = this.target.getBoundingClientRect();
    if (box.width < 40 || !this.target.isConnected) {
      this.layer.style.visibility = 'hidden';
      return false;
    }
    this.layer.style.visibility = '';
    const page = document.documentElement.clientWidth || innerWidth;
    // 여백이 화면 밖으로 나가면 가로 스크롤이 생기므로 화면 안쪽까지만 쓴다.
    const left = clamp(Math.floor(box.left), 0, MARGIN);
    const right = clamp(Math.floor(page - box.right), 0, MARGIN);
    const head = this.opts.headroom ?? 150;
    const cssW = Math.ceil(box.width + left + right);
    const cssH = head + 26;
    const dpr = Math.min(2, globalThis.devicePixelRatio || 1);

    if (this.canvas.width !== Math.round(cssW * dpr) || this.canvas.height !== Math.round(cssH * dpr) || this.width !== box.width) {
      this.canvas.width = Math.round(cssW * dpr);
      this.canvas.height = Math.round(cssH * dpr);
      this.canvas.style.width = `${cssW}px`;
      this.canvas.style.height = `${cssH}px`;
      this.width = box.width;
      this.cssW = cssW;
      this.cssH = cssH;
      this.blank = true;
      const style = getComputedStyle(this.target);
      const limit = Math.min(box.width, box.height) / 2;
      const radius = (v: string): number => clamp(parseFloat(v) * (v.includes('%') ? box.height / 100 : 1) || 0, 0, limit);
      const shape = {
        width: box.width,
        radiusLeft: radius(style.borderTopLeftRadius),
        radiusRight: radius(style.borderTopRightRadius),
        depth: clamp(this.depth, 4, head * 0.5),
      };
      if (this.drift) this.drift.reshape(shape);
      else this.drift = new Drift(shape, this.rng, clamp(this.opts.fill ?? 0.85, 0, 1));
      this.seedFlakes();
    }
    this.ox = left;
    this.oy = head;

    const origin = this.layer.getBoundingClientRect();
    const x = box.left - origin.left - left;
    const y = box.top - origin.top - head;
    this.canvas.style.transform = `translate(${x}px,${y}px)`;
    const nearLeft = this.manOptions?.side === 'left';
    const bx = nearLeft ? box.left + 6 : box.right - 34;
    const lift = Math.min(head - 4, this.depth + 48);
    this.button.style.transform = `translate(${bx - origin.left}px,${box.top - origin.top - lift}px)`;
    return true;
  }

  private seedFlakes(): void {
    const count = Math.round((this.cssW / 24) * clamp(this.opts.density ?? 1, 0, 3));
    this.flakes = Array.from({ length: count }, () => this.flake(this.rng() * this.oy || this.rng() * 150));
  }

  private flake(y: number): Flake {
    const r = 0.9 + this.rng() ** 2 * 1.9;
    return { x: this.rng() * this.cssW, y, r, v: 16 + r * 9, phase: this.rng() * TAU };
  }

  // ── 입력 ────────────────────────────────────────────

  private toLocal(clientX: number, clientY: number): { x: number; y: number } {
    const box = this.canvas.getBoundingClientRect();
    return { x: clientX - box.left, y: clientY - box.top };
  }

  private zone(x: number, y: number): 'man' | 'snow' | 'air' | null {
    if (!this.drift || x < 0 || x > this.cssW || y < 0) return null;
    const feet = this.feet();
    const m = this.manOptions;
    if (m && feet && Math.abs(x - feet.x) < 26 * m.scale && y > feet.y - 76 * m.scale && y < feet.y + 2) return 'man';
    const dx = x - this.ox;
    if (this.drift.contains(dx)) {
      // 눈이 파인 자리도 눈으로 본다.
      const deep = Math.max(this.drift.height(dx), this.depth * 0.5);
      const top = this.oy + this.drift.base(dx) - deep;
      if (y > top - 7 && y < this.oy + this.drift.base(dx) + 4) return 'snow';
    }
    return y < this.oy ? 'air' : null;
  }

  private onDown(e: PointerEvent): void {
    if (this.state !== 'running' || e.button !== 0 || !e.isPrimary) return;
    if (e.target instanceof Element && e.target.closest(INTERACTIVE)) return;
    const p = this.toLocal(e.clientX, e.clientY);
    const zone = this.zone(p.x, p.y);
    if (!zone) return;
    // 손가락으로는 화면을 스크롤하거나 글자를 골라야 하므로, 오래 누르기와 눈 집기는 마우스와 펜만 받는다.
    const mouse = e.pointerType !== 'touch';
    this.press = { ...p, id: e.pointerId, time: 0, hold: mouse && zone !== 'snow' };
    if (zone === 'snow' && mouse) {
      const volume = this.drift!.dig(p.x - this.ox, 13, 9);
      this.puff(p.x, p.y, 4, 60);
      this.held = { ...p, vx: 0, vy: 0, at: performance.now(), moved: 0, still: 0, volume };
      this.wake();
    }
  }

  private onMove(e: PointerEvent): void {
    if (this.state !== 'running') return;
    const p = this.toLocal(e.clientX, e.clientY);
    const near = p.x > -60 && p.x < this.cssW + 60 && p.y > -60 && p.y < this.cssH + 40;
    this.pointer = near ? p : null;
    const press = this.press;
    if (press?.hold && press.id === e.pointerId && Math.hypot(p.x - press.x, p.y - press.y) >= TAP_SLOP) press.hold = false;
    const h = this.held;
    if (!h) return;
    const at = performance.now();
    const dt = Math.max(0.008, (at - h.at) / 1000);
    const x = clamp(p.x, BALL, this.cssW - BALL);
    const y = clamp(p.y, BALL, this.cssH - BALL);
    h.vx = h.vx * 0.4 + ((x - h.x) / dt) * 0.6;
    h.vy = h.vy * 0.4 + ((y - h.y) / dt) * 0.6;
    h.moved += Math.hypot(x - h.x, y - h.y);
    h.x = x; h.y = y; h.at = at;
  }

  private onUp(e: PointerEvent): void {
    const { press, held } = this;
    this.press = null;
    this.held = null;
    if (!press || press.id !== e.pointerId || this.state !== 'running') return;
    const p = this.toLocal(e.clientX, e.clientY);
    const tapped = Math.hypot(p.x - press.x, p.y - press.y) < TAP_SLOP;
    const power = held ? charged(held.still) : 0;

    if (held && !tapped) {
      const idle = performance.now() - held.at > 90;
      const vx = idle ? 0 : clamp(held.vx, -900, 900) * (1 + power * 0.7);
      const vy = idle ? 0 : clamp(held.vy, -620, 620) * (1 + power * 0.15);
      this.balls.push({ x: held.x, y: held.y, vx, vy, r: BALL * (1 + power * 0.7), volume: held.volume, mine: true, age: 0, fuse: Infinity });
      this.emit('throw', { by: 'visitor', power });
    } else if (this.man.mood === 'charge') {
      this.flingFar();
    } else if (tapped) {
      const zone = this.zone(press.x, press.y);
      if (held || zone === 'snow') this.lob(press.x, press.y, power, held ? held.volume : this.drift!.dig(press.x - this.ox, 13, 9));
      else if (zone === 'man') { this.man.poke(); this.throwTo(press.x + (press.x > this.cssW / 2 ? -120 : 120), this.oy - 50, false); }
      else if (zone === 'air') this.throwTo(press.x, press.y, true);
    }
    this.wake();
  }

  /** 끌던 손을 놓치면 들고 있던 눈은 그 자리에서 떨어진다. */
  private drop(): void {
    const h = this.held;
    if (h) this.balls.push({ x: h.x, y: h.y, vx: 0, vy: 0, r: BALL, volume: h.volume, mine: true, age: 0, fuse: Infinity });
    this.held = null;
    this.press = null;
  }

  private onType(): void {
    const field = findField(this.target);
    if (!field || !this.drift || this.state !== 'running') return;
    this.lastTyped = this.now;
    const x = clamp(caretX(field) - this.target.getBoundingClientRect().left, this.drift.start + 6, this.drift.end - 6);
    const y = this.oy + this.drift.surface(x);
    this.scatter(this.ox + x, y, this.drift.dig(x, 12, 3), 0, 150, 8);
    const feet = this.feet();
    if (feet && this.man.canThrow) this.man.look(this.ox + x - feet.x, 20);
    this.wake();
  }

  /** 메시지를 보내면 눈사람이 입력창 가운데로 눈뭉치를 던진다. */
  private celebrate(): void {
    const feet = this.feet();
    if (!feet || !this.drift) return;
    const x = this.ox + this.width * (feet.x > this.cssW / 2 ? 0.3 : 0.7);
    this.throwTo(x, this.oy + this.drift.surface(x - this.ox), false);
  }

  // ── 던지기 ──────────────────────────────────────────

  private feet(): { x: number; y: number } | null {
    const m = this.manOptions;
    if (!m || !this.drift || this.width < 180) return null;
    const x = m.side === 'left' ? m.offset : this.width - m.offset;
    return { x: this.ox + x, y: this.oy + this.drift.surface(x) + 3 };
  }

  /** `glass`가 true면 목표 지점에서 화면에 부딪힌 것처럼 터지고, 아니면 눈밭까지 날아간다. */
  private throwTo(x: number, y: number, glass: boolean): boolean {
    const feet = this.feet();
    const m = this.manOptions;
    if (this.state !== 'running' || !feet || !m) return false;
    const tx = clamp(x, 8, this.cssW - 8);
    const ty = clamp(y, 8, this.oy);
    const ok = this.man.windUp(tx - feet.x, ty - feet.y, () => {
      const [hx, hy] = this.man.hand();
      const sx = feet.x + hx * m.scale;
      const sy = feet.y + hy * m.scale;
      const shot = aim(sx, sy, tx, ty, CEILING);
      this.balls.push({ x: sx, y: sy, vx: shot.vx, vy: shot.vy, r: BALL, volume: snowIn(BALL), mine: false, age: 0, fuse: glass ? shot.time : Infinity });
      this.emit('throw', { by: 'snowman', power: 0 });
    });
    if (ok) this.wake();
    return ok;
  }

  /** 모은 힘에 비례해 눈사람에게서 멀어지는 착지점. 다 모으면 눈밭 끝에 닿는다. */
  private landing(): { x: number; y: number } {
    const feet = this.feet()!;
    const d = this.drift!;
    const left = this.man.facing < 0;
    const reach = left ? feet.x - this.ox - d.start - 14 : this.ox + d.end - 14 - feet.x;
    const near = Math.min(50, reach);
    const x = feet.x + (left ? -1 : 1) * (near + (reach - near) * this.man.power);
    return { x, y: this.oy + d.surface(x - this.ox) };
  }

  private flingFar(): void {
    const feet = this.feet();
    const m = this.manOptions;
    if (!feet || !m) return;
    const { power } = this.man;
    const to = this.landing();
    const from = this.handAt(feet, m.scale);
    const shot = aim(from.x, from.y, to.x, to.y, CEILING);
    this.man.fling(() => {
      this.balls.push({ ...from, vx: shot.vx, vy: shot.vy, r: BALL * (1 + power * 0.7), volume: snowIn(BALL * (1 + power * 0.7)), mine: false, age: 0, fuse: Infinity });
      this.emit('throw', { by: 'snowman', power, distance: Math.round(Math.abs(to.x - feet.x)) });
    });
  }

  /** 던지려고 든 눈뭉치의 가운데 */
  private handAt(feet: { x: number; y: number }, scale: number): { x: number; y: number } {
    const [hx, hy] = this.man.hand();
    return { x: feet.x + hx * scale, y: feet.y + (hy - 6) * scale };
  }

  /** 눌린 자리의 눈을 뭉쳐 눈사람에게 던진다. */
  private lob(x: number, y: number, power: number, volume: number): void {
    const feet = this.feet();
    const m = this.manOptions;
    this.puff(x, y, 5, 80);
    if (!feet || !m) { this.scatter(x, y, volume, 0, 190); return; }
    const shot = aim(x, y - 6, feet.x, feet.y - 46 * m.scale, CEILING);
    this.balls.push({ x, y: y - 6, vx: shot.vx, vy: shot.vy, r: BALL * (1 + power * 0.7), volume, mine: true, age: 0, fuse: Infinity });
    this.emit('throw', { by: 'visitor', power });
  }

  private hitMan(ball: Ball): void {
    const feet = this.feet();
    this.puff(ball.x, ball.y, 8, 150);
    this.scatter(ball.x, ball.y, ball.volume, -ball.vx * 0.12, 130);
    this.hits = [...this.hits.filter((t) => this.now - t < 7), this.now];
    const down = this.hits.length >= 3;
    if (down) {
      this.hits = [];
      this.man.collapse();
      if (feet) {
        this.drift!.add(feet.x - this.ox, 40, 260);
        this.puff(feet.x, feet.y - 30, 26, 170);
      }
    } else {
      this.man.hit(ball.vx > 0);
    }
    this.emit('hit', { down });
  }

  /**
   * `volume`만큼의 눈을 알갱이로 나눠 흩뿌린다. 알갱이가 떨어지면 그 자리에 다시 쌓인다.
   * `drift`는 눈뭉치가 날아온 쪽의 힘, `power`는 튀어 오르는 세기(px/s), `size`는 알갱이 하나의 평균 넓이다.
   */
  private scatter(x: number, y: number, volume: number, drift: number, power: number, size = 14, width = 6): void {
    if (volume < 0.5) return;
    if (this.grains.length > 500) { this.drift!.add(x - this.ox, 20, volume); return; }
    const count = clamp(Math.round(volume / size), 3, 80);
    const shares = Array.from({ length: count }, () => 0.25 + this.rng() ** 2 * 2);
    const total = shares.reduce((a, b) => a + b, 0);
    for (const share of shares) {
      const v = (volume * share) / total;
      const side = this.rng() * 2 - 1;
      // 작은 알갱이일수록 멀리 튄다.
      const light = 1.25 - Math.min(0.7, share * 0.3);
      this.grains.push({
        x: x + side * width,
        y: y - this.rng() * 3,
        vx: (drift * (0.4 + this.rng()) + (side * 0.75 + (this.rng() - 0.5) * 0.5) * power * 0.8) * light,
        vy: -power * (0.35 + this.rng() * 0.85) * light,
        r: Math.sqrt(v / Math.PI),
        volume: v,
        bounced: false,
      });
    }
  }

  private puff(x: number, y: number, count: number, power: number): void {
    for (let i = 0; i < count && this.bits.length < 260; i++) {
      const a = -Math.PI / 2 + (this.rng() - 0.5) * 2.4;
      const v = power * (0.35 + this.rng() * 0.75);
      const max = 0.35 + this.rng() * 0.45;
      this.bits.push({ x: x + (this.rng() - 0.5) * 8, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: 0.9 + this.rng() * 1.9, life: max, max });
    }
  }

  private emit(name: string, detail: object = {}): void {
    this.target.dispatchEvent(new CustomEvent(`snowbrim:${name}`, { bubbles: true, detail }));
  }

  // ── 프레임 ──────────────────────────────────────────

  private wake(): void {
    if (this.raf || this.state !== 'running' || !this.onScreen || !this.g) return;
    this.last = 0;
    this.raf = requestAnimationFrame(this.tick);
  }

  private stop(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  private readonly tick = (time: number): void => {
    this.raf = requestAnimationFrame(this.tick);
    const busy = this.balls.length + this.bits.length + this.grains.length > 0 || !!this.held || !!this.press || this.man.busy;
    const elapsed = time - this.last;
    // 눈만 내릴 때는 초당 30번, 무언가 움직일 때는 화면 주사율에 맞춰 그린다.
    if (this.last && !busy && elapsed < FRAME_IDLE - 4) return;
    const dt = this.last ? clamp(elapsed / 1000, 0, 0.05) : 1 / 60;
    this.last = time;
    const from = performance.now();
    if (this.place()) {
      this.step(dt);
      this.draw();
    }
    this.opts.onFrame?.(performance.now() - from);
  };

  private renderOnce(): void {
    if (this.destroyed || this.dismissed || !this.g) return;
    if (this.place()) this.draw();
  }

  private step(dt: number): void {
    const d = this.drift!;
    this.now += dt;
    const wind = Math.sin(this.now * 0.23) * 7;

    for (const f of this.flakes) {
      f.y += f.v * dt;
      f.x += (wind + Math.sin(this.now * 1.3 + f.phase) * 9) * dt;
      if (f.x < 0) f.x += this.cssW;
      if (f.x > this.cssW) f.x -= this.cssW;
      const x = f.x - this.ox;
      const landed = d.contains(x) && f.y > this.oy + d.surface(x);
      if (landed) d.snow(x, 9, 5 + f.r * 5);
      if (landed || f.y > this.oy + 10) Object.assign(f, this.flake(-4));
    }
    d.settle(dt);

    for (const b of this.bits) {
      b.life -= dt;
      b.vy += GRAVITY * 0.55 * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
    }
    this.bits = this.bits.filter((b) => b.life > 0);
    this.stepGrains(dt);

    this.stepBalls(dt);
    this.stepMan(dt);
  }

  private stepGrains(dt: number): void {
    const d = this.drift!;
    this.grains = this.grains.filter((p) => {
      p.vy += GRAVITY * dt;
      p.vx *= 1 - Math.min(1, dt * 0.7);
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const x = p.x - this.ox;
      if (!d.contains(x)) return p.y < this.cssH + 8;
      const top = this.oy + d.surface(x);
      if (p.vy < 0 || p.y < top) return true;
      const slope = (d.surface(x + 5) - d.surface(x - 5)) / 10;
      // 덩어리는 한 번 낮게 튀며 비탈 아래로 구르고, 나머지는 닿은 자리에 쌓인다.
      if (!p.bounced && p.r > 1.9 && p.vy > 110) {
        p.bounced = true;
        p.y = top;
        p.vx = p.vx * 0.45 + slope * p.vy * 0.4;
        p.vy *= -0.24;
        return true;
      }
      d.add(x, 5 + p.r * 1.6, p.volume);
      return false;
    });
  }

  private stepBalls(dt: number): void {
    const d = this.drift!;
    const feet = this.feet();
    const scale = this.manOptions?.scale ?? 1;
    this.balls = this.balls.filter((b) => {
      b.age += dt;
      b.vy += GRAVITY * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      if (b.age >= b.fuse) {
        // 공중에서 터진 눈도 아래로 떨어져 쌓인다.
        this.scatter(b.x, b.y, b.volume, b.vx * 0.15, 120, 7);
        this.puff(b.x, b.y, 8, 120);
        return false;
      }
      const up = this.man.mood !== 'heap' && this.man.mood !== 'rise';
      if (b.mine && feet && up && Math.abs(b.x - feet.x) < 23 * scale && b.y > feet.y - 74 * scale && b.y < feet.y) {
        this.hitMan(b);
        return false;
      }
      const x = b.x - this.ox;
      if (d.contains(x) && b.y > this.oy + d.surface(x)) {
        const size = b.r / BALL;
        const speed = Math.hypot(b.vx, b.vy);
        const dug = d.crater(x, size);
        this.scatter(b.x, this.oy + d.base(x) - d.height(x) - 6, dug + b.volume, b.vx * 0.16, clamp(speed * 0.42, 130, 300), 14, 12 * size);
        this.puff(b.x, b.y, Math.round(7 * size), 130 * size);
        return false;
      }
      return b.y < this.cssH + 10 && b.x > -40 && b.x < this.cssW + 40;
    });
  }

  private stepMan(dt: number): void {
    const feet = this.feet();
    const m = this.manOptions;
    if (!feet || !m) return;
    const watch = this.held ?? this.balls.find((b) => b.mine) ?? (this.now - this.lastTyped > 1.2 ? this.pointer : null);
    if (watch && this.man.canThrow) this.man.look(watch.x - feet.x, watch.y - feet.y);
    this.stepHold(dt, feet);
    const before = this.man.mood;
    this.man.update(dt);

    // 맞고 정신을 차리면 맞은 만큼 되갚는다.
    if (before === 'dizzy' && this.man.mood === 'idle') {
      const to = this.pointer ?? { x: feet.x + (feet.x > this.cssW / 2 ? -130 : 130), y: this.oy - 60 };
      this.throwTo(to.x, to.y, true);
    }
    if (m.idle && this.now > this.nextIdle) {
      this.nextIdle = this.now + 8 + this.rng() * 8;
      if (this.now - this.lastTyped > 3 && !this.held && !this.balls.length) {
        const x = this.width * (0.08 + this.rng() * 0.84);
        if (Math.abs(this.ox + x - feet.x) > 70) this.throwTo(this.ox + x, this.oy + this.drift!.surface(x), false);
      }
    }
  }

  /** 누르고 있는 시간을 힘으로 바꾼다. */
  private stepHold(dt: number, feet: { x: number; y: number }): void {
    if (this.held && this.held.moved < TAP_SLOP) {
      // 누르고 있는 동안 둘레의 눈을 조금씩 더 모은다.
      if (this.held.still > HOLD_DELAY && charged(this.held.still) < 1) {
        this.held.volume += this.drift!.dig(this.held.x - this.ox, 22, dt * 7);
      }
      this.held.still += dt;
    }
    const press = this.press;
    if (press?.hold) {
      press.time += dt;
      if (press.time > HOLD_DELAY && this.man.canThrow) {
        // 눈사람을 누르고 있으면 넓은 쪽으로 던진다.
        const onMan = Math.abs(press.x - feet.x) < 26;
        this.man.charge(onMan ? this.cssW / 2 - feet.x : press.x - feet.x, press.y - feet.y);
        press.time = HOLD_DELAY;
      }
      if (this.man.mood === 'charge') this.man.power = charged(press.time);
    } else {
      this.man.relax();
    }
  }

  // ── 그리기 ──────────────────────────────────────────

  private draw(): void {
    const g = this.g!;
    const p = this.palette;
    this.blank = false;
    const dpr = this.canvas.width / this.cssW;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, this.cssW, this.cssH);

    g.fillStyle = p.flake;
    if (!this.still) {
      for (const f of this.flakes) {
        g.globalAlpha = clamp(f.y / 34, 0, 1) * clamp((this.oy + 8 - f.y) / 16, 0, 1) * 0.85;
        disc(g, f.x, f.y, f.r);
      }
      g.globalAlpha = 1;
    }

    const feet = this.feet();
    const m = this.manOptions;
    this.drawDrift(true);
    if (feet && m) {
      this.man.draw(g, feet.x, feet.y, m.scale, p);
      if (this.man.mood === 'windup' || this.man.mood === 'charge') {
        const hand = this.handAt(feet, m.scale);
        this.drawBall(hand.x, hand.y - this.man.power * 3, BALL * (0.95 + this.man.power * 0.75));
      }
    }
    this.drawDrift(false);
    if (feet && m && this.man.mood === 'charge') this.drawAim(this.handAt(feet, m.scale));

    for (const b of this.balls) this.drawBall(b.x, b.y, b.r);
    if (this.held) this.drawBall(this.held.x, this.held.y, BALL * (1.15 + charged(this.held.still) * 0.6));

    // 테두리를 먼저 깔아서 밝은 배경에서도 알갱이가 보이게 한다.
    for (const [color, grow] of [[p.line, 0.7], [p.snow, 0]] as const) {
      g.fillStyle = color;
      for (const q of this.grains) disc(g, q.x, q.y, q.r + grow);
    }
    g.fillStyle = p.flake;
    for (const b of this.bits) {
      g.globalAlpha = clamp((b.life / b.max) * 1.4, 0, 1);
      disc(g, b.x, b.y, b.r);
    }
    g.globalAlpha = 1;
  }

  /** 힘을 모으는 동안 날아갈 길을 점선으로, 떨어질 자리를 화살표로 보인다. */
  private drawAim(from: { x: number; y: number }): void {
    const g = this.g!;
    const to = this.landing();
    const shot = aim(from.x, from.y, to.x, to.y, CEILING);
    const steps = 24;
    g.save();
    g.strokeStyle = this.palette.flake;
    g.globalAlpha = 0.9;
    g.lineWidth = 2;
    g.lineCap = 'round';
    g.setLineDash([7, 8]);
    g.beginPath();
    for (let i = 2; i < steps; i++) {
      const t = (shot.time * i) / steps;
      g.lineTo(from.x + shot.vx * t, from.y + shot.vy * t + (GRAVITY * t * t) / 2);
    }
    g.stroke();
    g.restore();
    g.fillStyle = this.palette.accent;
    g.strokeStyle = this.palette.snow;
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(to.x, to.y - 3);
    g.lineTo(to.x - 6.5, to.y - 13);
    g.lineTo(to.x + 6.5, to.y - 13);
    g.closePath();
    g.stroke();
    g.fill();
  }

  private drawBall(x: number, y: number, r: number): void {
    const g = this.g!;
    g.fillStyle = this.palette.snow;
    disc(g, x, y, r);
    g.fillStyle = this.palette.shade;
    g.globalAlpha = 0.55;
    g.beginPath();
    g.arc(x, y, r, -0.5, 2.2);
    g.quadraticCurveTo(x + r * 0.35, y + r * 0.35, x + r * Math.cos(-0.5), y + r * Math.sin(-0.5));
    g.fill();
    g.globalAlpha = 1;
    g.strokeStyle = this.palette.line;
    g.lineWidth = 1;
    g.beginPath();
    g.arc(x, y, r, 0, TAU);
    g.stroke();
  }

  /** 뒤쪽 눈더미를 먼저, 눈사람 앞을 덮는 앞쪽 눈더미를 나중에 그린다. */
  private drawDrift(back: boolean): void {
    const g = this.g!;
    const d = this.drift!;
    const from = d.start;
    const to = d.end;
    if (to - from < 20) return;
    const n = Math.max(8, Math.round((to - from) / 5));
    const x = (i: number): number => from + ((to - from) * i) / n;
    const top = (i: number): number => {
      const at = x(i);
      // 뒤쪽 눈더미는 덜 파이게 그려서, 파인 자리에 안쪽 벽이 보이게 한다.
      const h = back ? Math.max(d.height(at), (d.height(at - 18) + d.height(at + 18)) * 0.42) : d.height(at);
      return d.base(at) - (back ? h + Math.min(5, h * 0.3) * (0.5 + 0.5 * Math.sin(at * 0.034 + 1.7)) : h * 0.94);
    };

    g.save();
    g.translate(this.ox, this.oy);
    g.beginPath();
    // 눈이 얇은 곳은 아래로 늘어진 눈도 줄인다.
    const under = (at: number): number => d.base(at) + d.lip(at) * Math.min(1, d.height(at) / 4);
    g.moveTo(from, under(from));
    for (let i = 0; i < n; i++) g.quadraticCurveTo(x(i), top(i), (x(i) + x(i + 1)) / 2, (top(i) + top(i + 1)) / 2);
    g.lineTo(to, top(n));
    for (let i = n; i > 0; i--) {
      const a = x(i);
      const b = (x(i) + x(i - 1)) / 2;
      g.quadraticCurveTo(a, under(a), b, under(b));
    }
    g.closePath();

    const p = this.palette;
    if (back) {
      g.fillStyle = p.back;
      g.fill();
    } else {
      const fill = g.createLinearGradient(0, -this.depth, 0, 7);
      fill.addColorStop(0, p.snow);
      fill.addColorStop(0.62, p.snow);
      fill.addColorStop(1, p.shade);
      g.fillStyle = fill;
      g.fill();
      g.strokeStyle = p.line;
      g.lineWidth = 0.8;
      g.stroke();
      g.fillStyle = p.shade;
      for (let i = 0; i < (to - from) / 13; i++) {
        const sx = from + ((i * 13 + ((i * 37) % 11)) % (to - from));
        const h = d.height(sx);
        if (h > 7) disc(g, sx, d.base(sx) - h * (0.2 + ((i * 53) % 60) / 100), 0.7 + (i % 3) * 0.25);
      }
    }
    g.restore();
  }

  // ── 기억 ────────────────────────────────────────────

  private readMemory(): boolean {
    try { return !!this.opts.rememberKey && localStorage.getItem(this.opts.rememberKey) === 'off'; } catch { return false; }
  }

  private writeMemory(off: boolean): void {
    if (!this.opts.rememberKey) return;
    try {
      if (off) localStorage.setItem(this.opts.rememberKey, 'off');
      else localStorage.removeItem(this.opts.rememberKey);
    } catch { /* 저장소를 막은 브라우저에서는 이번 화면에서만 끈다. */ }
  }
}

/** 반지름 `r`인 눈뭉치에 든 눈의 양(px²) */
function snowIn(r: number): number {
  return Math.PI * r * r;
}

/** 누른 시간(초)을 힘(0~1)으로 바꾼다. */
function charged(seconds: number): number {
  return clamp((seconds - HOLD_DELAY) / HOLD_FULL, 0, 1);
}

function disc(g: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  g.beginPath();
  g.arc(x, y, Math.max(0, r), 0, TAU);
  g.fill();
}

function isPinned(el: Element): boolean {
  for (let node: Element | null = el; node; node = node.parentElement) {
    const { position } = getComputedStyle(node);
    if (position === 'fixed' || position === 'sticky') return true;
  }
  return false;
}

