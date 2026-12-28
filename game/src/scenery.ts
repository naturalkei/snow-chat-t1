import { createRng, lerp, TAU } from '../../src/math.ts';
import type { Hour } from './rivals.ts';

export interface Hue {
  sky: [string, string];
  far: string;
  near: string;
  tree: string;
  wall: string;
  window: string;
  snow: string;
  shade: string;
  line: string;
  flake: string;
  /** 하늘 위에 놓는 글자색 */
  text: string;
  /** 해나 달의 색과 자리(가로, 세로 비율). 위쪽 가운데는 제목 자리라 비워 둔다. */
  orb: [string, number, number];
  stars: number;
}

export const HUES: Record<Hour, Hue> = {
  morning: {
    sky: ['#79b4d6', '#e3f0f2'], far: '#b3d0de', near: '#8db6cc', tree: '#4b7f95', wall: '#a86a58', window: '#5d4a52',
    snow: '#ffffff', shade: '#a9c8e0', line: '#5f8fb3', flake: '#ffffff', text: '#173553', orb: ['#fff6d8', 0.2, 0.5], stars: 0,
  },
  noon: {
    sky: ['#5fb0e2', '#d5effa'], far: '#a8d3e8', near: '#7dbad6', tree: '#33788a', wall: '#b5654d', window: '#54505e',
    snow: '#ffffff', shade: '#9fcbe8', line: '#4b8ab4', flake: '#ffffff', text: '#123552', orb: ['#fffbe6', 0.86, 0.5], stars: 0,
  },
  sunset: {
    sky: ['#5a639f', '#f6ae85'], far: '#b487a0', near: '#865f8a', tree: '#4a3c64', wall: '#5e3550', window: '#ffd27a',
    snow: '#fff6f0', shade: '#d9a9b4', line: '#8d5f82', flake: '#fff0e6', text: '#ffffff', orb: ['#ffd9a0', 0.74, 0.62], stars: 0,
  },
  evening: {
    sky: ['#232c5c', '#8176ab'], far: '#5c5a92', near: '#423f77', tree: '#272552', wall: '#2f2650', window: '#ffcf70',
    snow: '#eef0ff', shade: '#99a0d6', line: '#4c4f8f', flake: '#e6e8ff', text: '#ffffff', orb: ['#f3e9d2', 0.14, 0.52], stars: 26,
  },
  night: {
    sky: ['#0c1533', '#2f4a7c'], far: '#263d69', near: '#1b2d54', tree: '#101d3c', wall: '#1a2140', window: '#ffc861',
    snow: '#e4edfd', shade: '#7f9acb', line: '#2c4573', flake: '#dce8ff', text: '#ffffff', orb: ['#fdf4d6', 0.85, 0.5], stars: 70,
  },
};

type Ctx = CanvasRenderingContext2D;

/** 움직이지 않는 배경. 크기나 상대가 바뀔 때만 다시 그린다. `ground`는 땅의 y, `unit`은 월드 1px의 크기다. */
export function paintScenery(g: Ctx, w: number, h: number, ground: number, unit: number, hour: Hour): void {
  const hue = HUES[hour];
  const rng = createRng(hour.length * 97 + 11);
  const sky = g.createLinearGradient(0, 0, 0, ground);
  sky.addColorStop(0, hue.sky[0]);
  sky.addColorStop(1, hue.sky[1]);
  g.fillStyle = sky;
  g.fillRect(0, 0, w, h);

  g.fillStyle = '#ffffff';
  for (let i = 0; i < hue.stars; i++) {
    g.globalAlpha = 0.35 + rng() * 0.6;
    g.beginPath();
    g.arc(rng() * w, rng() * ground * 0.75, (0.6 + rng()) * Math.max(1, unit), 0, TAU);
    g.fill();
  }
  g.globalAlpha = 1;

  const [color, ox, oy] = hue.orb;
  const r = 24 * unit;
  g.fillStyle = color;
  g.globalAlpha = 0.18;
  disc(g, ox * w, oy * ground, r * 1.7);
  g.globalAlpha = 1;
  disc(g, ox * w, oy * ground, r);

  const ridge = (base: number, tall: number, wave: number, seed: number) => (x: number): number =>
    ground - unit * (base + tall * (0.5 + 0.32 * Math.sin((x / unit) / wave + seed) + 0.18 * Math.sin((x / unit) / (wave * 0.43) + seed * 2)));
  const hill = (top: (x: number) => number, fill: string): void => {
    g.fillStyle = fill;
    g.beginPath();
    g.moveTo(0, h);
    for (let x = 0; x <= w + 6; x += 6) g.lineTo(x, top(x));
    g.lineTo(w, h);
    g.fill();
  };

  const far = ridge(70, 86, 118, 2.2 + rng() * 3);
  const near = ridge(16, 60, 90, 1 + rng() * 5);
  hill(far, hue.far);
  hill(near, hue.near);

  // 집은 가까운 언덕에 걸쳐 놓는다.
  const homes = Math.max(2, Math.round(w / unit / 230));
  for (let i = 0; i < homes; i++) {
    const x = ((i + 0.25 + rng() * 0.5) / homes) * w;
    house(g, x, near(x) + 8 * unit, unit * (0.8 + rng() * 0.35), hue);
  }
  const trees = Math.round(w / unit / 34);
  for (let i = 0; i < trees; i++) {
    const x = ((i + rng()) / trees) * w;
    fir(g, x, lerp(near(x), ground, 0.35 + rng() * 0.65) + 4 * unit, unit * (0.65 + rng() * 0.75), hue);
  }
}

function fir(g: Ctx, x: number, y: number, s: number, hue: Hue): void {
  for (const [fill, lift] of [[hue.tree, 0], [hue.snow, 1]] as const) {
    g.fillStyle = fill;
    g.globalAlpha = lift ? 0.72 : 1;
    for (const [top, half, tall] of [[-46, 9, 18], [-36, 13, 20], [-23, 17, 23]]) {
      // 눈은 가지 끝까지 덮지 않고 왼쪽에만 얹는다.
      g.beginPath();
      g.moveTo(x, y + top * s);
      if (lift) {
        g.quadraticCurveTo(x - half * 0.45 * s, y + (top + tall * 0.55) * s, x - half * 0.82 * s, y + (top + tall * 0.84) * s);
        g.quadraticCurveTo(x - half * 0.3 * s, y + (top + tall * 0.62) * s, x, y + (top + tall * 0.3) * s);
      } else {
        g.quadraticCurveTo(x + half * 0.4 * s, y + (top + tall * 0.7) * s, x + half * s, y + (top + tall) * s);
        g.quadraticCurveTo(x, y + (top + tall + 3) * s, x - half * s, y + (top + tall) * s);
        g.quadraticCurveTo(x - half * 0.4 * s, y + (top + tall * 0.7) * s, x, y + top * s);
      }
      g.fill();
    }
  }
  g.globalAlpha = 1;
}

function house(g: Ctx, x: number, y: number, s: number, hue: Hue): void {
  g.fillStyle = hue.wall;
  g.fillRect(x - 15 * s, y - 24 * s, 30 * s, 26 * s);
  g.fillRect(x + 6 * s, y - 44 * s, 6 * s, 14 * s);
  g.fillStyle = hue.window;
  g.fillRect(x - 9 * s, y - 17 * s, 7 * s, 8 * s);
  g.fillRect(x + 3 * s, y - 17 * s, 7 * s, 8 * s);
  g.fillStyle = hue.snow;
  g.beginPath();
  g.moveTo(x - 20 * s, y - 21 * s);
  g.quadraticCurveTo(x - 7 * s, y - 32 * s, x, y - 41 * s);
  g.quadraticCurveTo(x + 7 * s, y - 32 * s, x + 20 * s, y - 21 * s);
  g.quadraticCurveTo(x + 10 * s, y - 25 * s, x, y - 25 * s);
  g.quadraticCurveTo(x - 10 * s, y - 25 * s, x - 20 * s, y - 21 * s);
  g.fill();
  g.beginPath();
  g.roundRect(x + 4.5 * s, y - 47 * s, 9 * s, 4.5 * s, 2 * s);
  g.fill();
}

export function disc(g: Ctx, x: number, y: number, r: number): void {
  g.beginPath();
  g.arc(x, y, r, 0, TAU);
  g.fill();
}
