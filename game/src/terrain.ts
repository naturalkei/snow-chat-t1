import { clamp, lerp } from '../../src/math.ts';

const STEP = 2;
/** 눈이 버티는 가장 가파른 기울기 */
const SLOPE = 2.1;
/** 바닥까지의 깊이. 이보다 깊게는 파이지 않는다. */
const BEDROCK = -44;

/**
 * 옆에서 본 눈밭. 평평한 땅을 0으로 두고 2px 간격으로 높이를 잰다(위쪽이 +).
 * 파고 더하고 무너져도 눈의 전체 양은 그대로다.
 */
export class Terrain {
  readonly left: number;
  readonly right: number;
  readonly heights: Float64Array;
  private readonly plain: Float64Array;

  constructor(left: number, right: number) {
    this.left = left;
    this.right = right;
    this.heights = new Float64Array(Math.ceil((right - left) / STEP) + 1);
    for (let i = 0; i < this.heights.length; i++) {
      const x = left + i * STEP;
      this.heights[i] = 2 * Math.sin(x * 0.021 + 1) + 1.2 * Math.sin(x * 0.058);
    }
    this.plain = this.heights.slice();
  }

  height(x: number): number {
    const i = clamp((x - this.left) / STEP, 0, this.heights.length - 1);
    const a = Math.floor(i);
    return lerp(this.heights[a], this.heights[Math.min(a + 1, this.heights.length - 1)], i - a);
  }

  /** `x`를 가운데로 하는 폭 28px의 평균 높이. 눈사람이 서는 높이다. */
  stand(x: number): number {
    let sum = 0;
    for (let d = -14; d <= 14; d += 4) sum += this.height(x + d);
    return sum / 8;
  }

  /** `x` 둘레에서 가장 높은 곳 */
  peak(x: number, radius: number): number {
    let top = -Infinity;
    for (let d = -radius; d <= radius; d += STEP) top = Math.max(top, this.height(x + d));
    return top;
  }

  volume(): number {
    let sum = 0;
    for (const h of this.heights) sum += (h - BEDROCK) * STEP;
    return sum;
  }

  add(x: number, radius: number, volume: number): void {
    const at = clamp(x, this.left + radius, this.right - radius);
    let total = 0;
    this.each(at, radius, (_, w) => { total += w; });
    this.each(at, radius, (i, w) => { this.heights[i] += (volume * w) / total / STEP; });
  }

  /** 가운데를 최대 `depth`만큼 파내고, 파낸 눈의 양을 돌려준다. */
  dig(x: number, radius: number, depth: number): number {
    let removed = 0;
    this.each(x, radius, (i, w) => {
      const cut = Math.min(this.heights[i] - BEDROCK, depth * w);
      this.heights[i] -= cut;
      removed += cut * STEP;
    });
    return removed;
  }

  /** 너무 가파른 곳을 조금씩 무너뜨린다. */
  settle(): void {
    const h = this.heights;
    const limit = SLOPE * STEP;
    for (let i = 0; i < h.length - 1; i++) {
      const diff = h[i] - h[i + 1];
      const extra = Math.abs(diff) - limit;
      if (extra <= 0) continue;
      const move = extra * 0.4 * Math.sign(diff);
      h[i] -= move;
      h[i + 1] += move;
    }
  }

  /**
   * 바람에 눈이 쓸리듯 파인 곳과 솟은 곳을 천천히 고른다. 전체 양은 그대로다.
   * `walls` 둘레는 훨씬 느리게 고른다.
   */
  level(dt: number, walls: readonly number[]): void {
    const h = this.heights;
    let moved = 0;
    for (let i = 0; i < h.length; i++) {
      const x = this.left + i * STEP;
      const near = walls.some((w) => Math.abs(x - w) < 34);
      const change = (this.plain[i] - h[i]) * (near ? 0.008 : 0.13) * dt;
      h[i] += change;
      moved += change;
    }
    const share = moved / h.length;
    for (let i = 0; i < h.length; i++) h[i] -= share;
  }

  private each(x: number, radius: number, fn: (i: number, weight: number) => void): void {
    const from = Math.max(0, Math.ceil((x - radius - this.left) / STEP));
    const to = Math.min(this.heights.length - 1, Math.floor((x + radius - this.left) / STEP));
    for (let i = from; i <= to; i++) {
      const d = (this.left + i * STEP - x) / radius;
      fn(i, (1 - d * d) ** 2);
    }
  }
}
