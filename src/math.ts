export type Rng = () => number;

/** mulberry32: 같은 시드는 항상 같은 눈밭을 만든다. */
export function createRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const TAU = Math.PI * 2;

export const GRAVITY = 900;

export interface Launch { vx: number; vy: number; time: number }

/**
 * (x0, y0)에서 던져 `time`초 뒤 (x1, y1)에 닿는 포물선의 첫 속도를 구한다.
 * 가장 높이 뜰 때도 y가 `ceiling` 위로 나가지 않게 낮춰 던진다.
 */
export function aim(x0: number, y0: number, x1: number, y1: number, ceiling = -Infinity): Launch {
  let time = clamp(Math.hypot(x1 - x0, y1 - y0) / 520, 0.34, 0.78);
  const up = (GRAVITY * time) / 2 - (y1 - y0) / time;
  const room = Math.max(y0 - ceiling, y0 - y1 + 1, 1);
  if (up > 0 && (up * up) / (2 * GRAVITY) > room) {
    const lift = Math.sqrt(2 * GRAVITY * room);
    time = (lift + Math.sqrt(lift * lift + 2 * GRAVITY * (y1 - y0))) / GRAVITY;
  }
  return { vx: (x1 - x0) / time, vy: (y1 - y0) / time - (GRAVITY * time) / 2, time };
}
