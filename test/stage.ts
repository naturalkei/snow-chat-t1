import { createCanvas, Path2D } from '@napi-rs/canvas';
import { JSDOM } from 'jsdom';

/** 브라우저 없이 실제 픽셀까지 그려 보는 무대. 시간은 `run`으로만 흐른다. */
export function createStage({ width = 640, height = 56, radius = 18, reduced = false, background = 'rgb(24, 28, 40)' } = {}) {
  const dom = new JSDOM(
    `<body style="background-color:${background}"><form id="box" style="border-top-left-radius:${radius}px;border-top-right-radius:${radius}px"><textarea style="font-size:16px"></textarea><button>send</button></form><p id="page">page</p></body>`,
    { pretendToBeVisual: false, url: 'https://example.test/' },
  );
  const { window } = dom;
  const { document } = window;
  const media = new Set<() => void>();
  const query = { matches: reduced, addEventListener: (_: string, fn: () => void) => media.add(fn) };
  let time = 0;
  let id = 0;
  let queue = new Map<number, (t: number) => void>();

  const box = document.querySelector<HTMLElement>('#box')!;
  const rect = { left: 40, top: 200, width, height };
  const toRect = (r: typeof rect) => ({ ...r, x: r.left, y: r.top, right: r.left + r.width, bottom: r.top + r.height });
  box.getBoundingClientRect = () => toRect(rect) as DOMRect;
  box.querySelector('textarea')!.getBoundingClientRect = () => toRect(rect) as DOMRect;
  Object.defineProperty(document.documentElement, 'clientWidth', { value: 1000 });

  const real = new WeakMap<object, ReturnType<typeof createCanvas>>();
  const proto = window.HTMLCanvasElement.prototype;
  const backing = (el: object) => {
    if (!real.has(el)) real.set(el, createCanvas(300, 150));
    return real.get(el)!;
  };
  for (const key of ['width', 'height'] as const) {
    Object.defineProperty(proto, key, {
      get() { return backing(this)[key]; },
      set(v: number) { backing(this)[key] = v; },
    });
  }
  proto.getContext = function (this: object) { return backing(this).getContext('2d'); } as never;
  proto.getBoundingClientRect = function (this: HTMLCanvasElement) {
    const m = /translate\((-?[\d.]+)px,\s*(-?[\d.]+)px\)/.exec(this.style.transform);
    return toRect({ left: Number(m?.[1] ?? 0), top: Number(m?.[2] ?? 0), width: parseFloat(this.style.width), height: parseFloat(this.style.height) }) as DOMRect;
  };

  Object.assign(globalThis, {
    window, document, localStorage: window.localStorage, Element: window.Element, HTMLElement: window.HTMLElement,
    HTMLInputElement: window.HTMLInputElement, HTMLTextAreaElement: window.HTMLTextAreaElement, CustomEvent: window.CustomEvent,
    getComputedStyle: window.getComputedStyle.bind(window), getSelection: window.getSelection.bind(window),
    AbortController: window.AbortController, innerWidth: 1000, devicePixelRatio: 2, Path2D,
    addEventListener: window.addEventListener.bind(window), matchMedia: () => query,
    requestAnimationFrame: (fn: (t: number) => void) => { queue.set(++id, fn); return id; },
    cancelAnimationFrame: (n: number) => { queue.delete(n); },
  });

  return {
    window, document, box, rect,
    setReduced(v: boolean) { query.matches = v; for (const fn of media) fn(); },
    get waiting() { return queue.size; },
    run(seconds: number) {
      const end = time + seconds * 1000;
      while (time < end) {
        time += 1000 / 60;
        const now = queue;
        queue = new Map();
        for (const fn of now.values()) fn(time);
      }
    },
    /** 화면 좌표에 포인터 이벤트를 보낸다. */
    pointer(type: string, x: number, y: number, target: Element = document.querySelector('#page')!, pointerType = 'mouse') {
      const e = new window.MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 });
      Object.assign(e, { pointerType, isPrimary: true, pointerId: 1 });
      target.dispatchEvent(e);
      return e;
    },
    canvas() { return document.querySelector<HTMLCanvasElement>('[data-snowbrim] canvas')!; },
    png() { return backing(this.canvas()).toBuffer('image/png'); },
    backing() { return backing(this.canvas()); },
  };
}
