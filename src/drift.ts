import { clamp, lerp, type Rng } from './math.ts';

const STEP = 2;

export interface DriftShape {
  width: number;
  radiusLeft: number;
  radiusRight: number;
  /** 눈이 다 쌓였을 때 가장 두꺼운 곳의 높이(px) */
  depth: number;
}

/**
 * 요소 윗변에 쌓인 눈을 2px 간격의 높이 배열로 다룬다.
 * x는 요소 왼쪽 끝이 0, y는 윗변이 0이고 아래로 갈수록 커진다.
 */
export class Drift {
  shape: DriftShape;
  heights: Float32Array;
  private cap: Float32Array;
  private slope: Float32Array;
  private readonly phase: number[];

  constructor(shape: DriftShape, rng: Rng, fill = 0.85) {
    this.phase = Array.from({ length: 6 }, () => rng() * 100);
    this.shape = shape;
    this.cap = this.buildCap();
    this.slope = this.buildSlope();
    this.heights = this.cap.map((c) => c * fill);
  }

  /** 눈이 시작하는 x. 모서리가 둥글면 14px 넘게 내려간 곳에는 쌓지 않는다. */
  inset(radius: number): number {
    if (radius <= 14) return 0;
    return radius - Math.sqrt(radius ** 2 - (radius - 14) ** 2);
  }

  get start(): number { return this.inset(this.shape.radiusLeft); }
  get end(): number { return this.shape.width - this.inset(this.shape.radiusRight); }

  /** 둥근 모서리를 따라가는 바닥선 */
  base(x: number): number {
    const { width, radiusLeft: l, radiusRight: r } = this.shape;
    if (x < l) return l - Math.sqrt(Math.max(0, l * l - (l - x) ** 2));
    if (x > width - r) return r - Math.sqrt(Math.max(0, r * r - (x - width + r) ** 2));
    return 0;
  }

  /** 윗변 아래로 살짝 늘어진 눈 */
  lip(x: number): number {
    const p = this.phase;
    return (2.6 + 1.7 * Math.sin(x * 0.047 + p[4]) + 1.1 * Math.sin(x * 0.121 + p[5])) * this.taper(x);
  }

  height(x: number): number {
    const i = clamp(x / STEP, 0, this.heights.length - 1);
    const a = Math.floor(i);
    return lerp(this.heights[a], this.heights[Math.min(a + 1, this.heights.length - 1)], i - a);
  }

  surface(x: number): number { return this.base(x) - this.height(x); }

  contains(x: number): boolean { return x >= this.start && x <= this.end; }

  volume(): number {
    let sum = 0;
    for (const h of this.heights) sum += h * STEP;
    return sum;
  }

  /** 넓이 `volume`(px²)만큼 눈을 완만한 언덕 모양으로 더한다. */
  add(x: number, radius: number, volume: number): void {
    this.spread(x, radius, (i, share) => { this.heights[i] += (volume * share) / STEP; });
  }

  /** 가운데를 최대 `depth`만큼 파내고, 파낸 넓이를 돌려준다. */
  dig(x: number, radius: number, depth: number): number {
    let removed = 0;
    this.each(x, radius, (i, w) => {
      const cut = Math.min(this.heights[i], depth * w);
      this.heights[i] -= cut;
      removed += cut * STEP;
    });
    return removed;
  }

  /** 눈뭉치가 떨어진 자리를 파고, 튀어 오를 눈의 넓이를 돌려준다. 바닥에는 얇게 한 겹을 남긴다. */
  crater(x: number, size: number): number {
    return this.dig(x, 20 * size, Math.min(14 * size, Math.max(0, this.height(x) - 1.5)));
  }

  /** 하늘에서 내린 눈. 정해 둔 두께보다 낮은 곳만 메운다. */
  snow(x: number, radius: number, volume: number): void {
    const cap = this.cap[clamp(Math.round(x / STEP), 0, this.cap.length - 1)];
    this.add(x, radius, volume * clamp((cap - this.height(x)) / 3, 0, 1));
  }

  scale(factor: number): void {
    for (let i = 0; i < this.heights.length; i++) this.heights[i] *= factor;
  }

  /**
   * 가파른 곳은 낮은 쪽으로 무너지고, 울퉁불퉁한 곳은 조금씩 고르게 퍼진다. 둘 다 눈의 양은 그대로다.
   * 정해 둔 두께를 넘은 눈만 아주 천천히 다져져서, 오래 던져도 한없이 높아지지 않는다.
   */
  settle(dt: number): void {
    const h = this.heights;
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < h.length - 1; i++) {
        const diff = h[i] - h[i + 1];
        const extra = Math.abs(diff) - this.slope[i];
        if (extra > 0) {
          const move = (extra / 2) * Math.sign(diff) * 0.8;
          h[i] -= move;
          h[i + 1] += move;
        }
      }
    }
    const first = Math.ceil(this.start / STEP) + 6;
    const last = Math.floor(this.end / STEP) - 6;
    let flow = 0;
    for (let i = first; i < last; i++) {
      const next = (h[i] - h[i + 1]) * Math.min(0.2, dt * 0.8);
      h[i] += flow - next;
      flow = next;
    }
    if (last > first) h[last] += flow;

    const slow = 1 - Math.exp(-dt * 0.012);
    const fast = 1 - Math.exp(-dt * 0.35);
    for (let i = 0; i < h.length; i++) {
      const over = h[i] - this.cap[i];
      if (over > 0) h[i] -= over * (over > this.shape.depth ? fast : slow);
    }
  }

  reshape(shape: DriftShape): void {
    const before = this.heights;
    const beforeCap = this.cap;
    this.shape = shape;
    this.cap = this.buildCap();
    this.slope = this.buildSlope();
    // 폭이 달라져도 쌓인 정도는 이어지도록, 두께가 아니라 채워진 비율을 옮긴다.
    this.heights = this.cap.map((c, i) => {
      const j = Math.round((i / Math.max(1, this.cap.length - 1)) * (before.length - 1));
      return c * (beforeCap[j] > 0.01 ? Math.min(1.4, before[j] / beforeCap[j]) : 0);
    });
  }

  private taper(x: number): number {
    const edge = (d: number, r: number): number => {
      const t = clamp(d / Math.max(20, r * 0.8), 0, 1);
      return Math.sqrt(1 - (1 - t) ** 2);
    };
    return edge(x - this.start, this.shape.radiusLeft) * edge(this.end - x, this.shape.radiusRight);
  }

  private buildCap(): Float32Array {
    const p = this.phase;
    const cap = new Float32Array(Math.max(2, Math.ceil(this.shape.width / STEP) + 1));
    for (let i = 0; i < cap.length; i++) {
      const x = i * STEP;
      const wave =
        0.48 + 0.26 * Math.sin(x * 0.0135 + p[0]) + 0.24 * Math.sin(x * 0.034 + p[1]) + 0.1 * Math.sin(x * 0.079 + p[2]);
      cap[i] = this.shape.depth * (0.3 + 0.7 * clamp(wave, 0, 1)) * this.taper(x);
    }
    return cap;
  }

  private buildSlope(): Float32Array {
    return this.cap.map((c, i) => Math.max(1.05, Math.abs(c - (this.cap[i + 1] ?? c)) * 1.1));
  }

  private each(x: number, radius: number, fn: (i: number, weight: number) => void): void {
    const from = Math.max(0, Math.ceil(Math.max(this.start, x - radius) / STEP));
    const to = Math.min(this.heights.length - 1, Math.floor(Math.min(this.end, x + radius) / STEP));
    for (let i = from; i <= to; i++) {
      const d = (i * STEP - x) / radius;
      fn(i, (1 - d * d) ** 2);
    }
  }

  private spread(x: number, radius: number, fn: (i: number, share: number) => void): void {
    let total = 0;
    this.each(x, radius, (_, w) => { total += w; });
    if (total > 0) this.each(x, radius, (i, w) => fn(i, w / total));
  }
}
