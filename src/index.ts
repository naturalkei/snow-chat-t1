import { Brim } from './brim.ts';
import type { Snowbrim, SnowbrimOptions } from './options.ts';

export type { Snowbrim, SnowbrimOptions, SnowbrimState } from './options.ts';

/** 요소 윗변에 눈을 쌓고 눈사람을 세운다. */
export function snowbrim(target: string | HTMLElement, options: SnowbrimOptions = {}): Snowbrim {
  const el = typeof target === 'string' ? document.querySelector<HTMLElement>(target) : target;
  if (!el) throw new Error(`snowbrim: "${String(target)}" 요소를 찾지 못했습니다.`);
  return new Brim(el, options);
}

export default snowbrim;
