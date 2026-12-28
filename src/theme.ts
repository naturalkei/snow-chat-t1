import type { SnowmanPalette } from './snowman.ts';

export interface Palette extends SnowmanPalette {
  flake: string;
  back: string;
}

export const PALETTES: Record<'light' | 'dark', Omit<Palette, 'accent'>> = {
  dark: { snow: '#fbfdff', shade: '#b4c8de', back: '#c9d8e8', line: 'rgba(92,118,150,.35)', flake: '#ffffff' },
  light: { snow: '#ffffff', shade: '#a9c4de', back: '#c3d7ea', line: 'rgba(76,112,150,.6)', flake: '#9dbad6' },
};

/** 요소 뒤에 보이는 배경의 밝기를 읽는다. 배경 이미지는 읽지 못해서, 그 경우 theme으로 정한다. */
export function detectTheme(el: Element): 'light' | 'dark' {
  for (let node = el.parentElement; node; node = node.parentElement) {
    const rgba = parseColor(getComputedStyle(node).backgroundColor);
    if (rgba && rgba[3] > 0.5) {
      return 0.2126 * rgba[0] + 0.7152 * rgba[1] + 0.0722 * rgba[2] > 165 ? 'light' : 'dark';
    }
  }
  return getComputedStyle(document.documentElement).colorScheme.includes('dark') && matches('(prefers-color-scheme: dark)')
    ? 'dark'
    : 'light';
}

export function matches(query: string): boolean {
  return typeof matchMedia === 'function' && matchMedia(query).matches;
}

let probe: CanvasRenderingContext2D | null = null;

function parseColor(color: string): [number, number, number, number] | null {
  const m = /^rgba?\(([^)]+)\)$/.exec(color);
  if (m) {
    const [r, g, b, a = 1] = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
    return [r, g, b, a];
  }
  if (!color || color === 'transparent') return null;
  // oklch(), color() 같은 값은 1px을 칠해서 RGB로 바꾼다.
  probe ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  if (!probe) return null;
  probe.clearRect(0, 0, 1, 1);
  probe.fillStyle = color;
  probe.fillRect(0, 0, 1, 1);
  const d = probe.getImageData(0, 0, 1, 1).data;
  return [d[0], d[1], d[2], d[3] / 255];
}
