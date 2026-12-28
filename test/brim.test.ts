import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { createStage } from './stage.ts';
import type { Snowbrim, SnowbrimOptions } from '../src/index.ts';

let snow: Snowbrim | null = null;
afterEach(() => { snow?.destroy(); snow = null; });

async function setup(options: SnowbrimOptions = {}, stageOptions = {}) {
  const stage = createStage(stageOptions);
  const { snowbrim } = await import('../src/index.ts');
  const events: string[] = [];
  for (const name of ['throw', 'hit', 'dismiss']) stage.box.addEventListener(`snowbrim:${name}`, (e) => events.push(name + ((e as CustomEvent).detail?.down ? ':down' : '')));
  snow = snowbrim(stage.box, { seed: 3, ...options });
  return { ...stage, stage, snow, events, snowbrim };
}
const inkAt = (stage: ReturnType<typeof createStage>, x: number, y: number) => stage.backing().getContext('2d').getImageData(x * 2, y * 2, 1, 1).data[3];

test('캔버스는 클릭을 받지 않고 보조 기술에 숨긴다', async () => {
  const { stage, document } = await setup();
  assert.equal(stage.canvas().style.pointerEvents, 'none');
  assert.equal(stage.canvas().getAttribute('aria-hidden'), 'true');
  const button = document.querySelector('[data-snowbrim] button')!;
  assert.equal(button.getAttribute('aria-label'), 'Turn off snow');
});

test('윗변 위에 눈을 그린다', async () => {
  const { stage } = await setup();
  stage.run(0.5);
  assert.ok(inkAt(stage, 200, 148) > 240);
});

test('빈 곳을 누르면 눈사람이 던지고, 페이지의 클릭은 막지 않는다', async () => {
  const { stage, events } = await setup({ snowman: { idle: false } });
  stage.run(0.2);
  const down = stage.pointer('pointerdown', 200, 110);
  stage.pointer('pointerup', 200, 110);
  stage.run(1);
  assert.deepEqual(events, ['throw']);
  assert.equal(down.defaultPrevented, false);
});

async function hold(seconds: number, pointerType = 'mouse') {
  const ctx = await setup({ density: 0, snowman: { idle: false } });
  const throws: { by: string; power: number; distance: number }[] = [];
  ctx.stage.box.addEventListener('snowbrim:throw', (e) => throws.push((e as CustomEvent).detail));
  ctx.stage.run(0.2);
  ctx.stage.pointer('pointerdown', 200, 110, undefined, pointerType);
  ctx.stage.run(seconds);
  return { ...ctx, throws, release: () => ctx.stage.pointer('pointerup', 200, 110, undefined, pointerType) };
}

test('오래 누를수록 멀리 던지고, 다 모으면 더 늘지 않는다', async () => {
  const far: number[] = [];
  for (const seconds of [0.5, 0.9, 1.3, 2, 4]) {
    const { release, throws, stage } = await hold(seconds);
    release();
    assert.equal(throws.length, 1);
    far.push(throws[0].distance);
    const before = snow;
    stage.run(1.5);
    before!.destroy();
  }
  assert.ok(far[0] < far[1] && far[1] < far[2] && far[2] < far[3], far.join());
  assert.equal(far[3], far[4]);
  assert.ok(far[4] > 500, far.join());
});

/** 쌓인 눈, 날아다니는 알갱이, 눈뭉치를 모두 더한 눈의 양 */
function totalSnow(brim: Snowbrim): number {
  const b = brim as unknown as { drift: { volume(): number }; grains: { volume: number }[]; balls: { volume: number }[] };
  return b.drift.volume() + [...b.grains, ...b.balls].reduce((sum, p) => sum + p.volume, 0);
}

test('떨어진 눈뭉치와 파인 눈은 흩어졌다가 다시 쌓인다', async () => {
  const { release, stage, snow } = await hold(0.8);
  release();
  const inner = snow as unknown as { drift: { volume(): number }; grains: unknown[]; balls: unknown[] };
  const before = totalSnow(snow);
  while (inner.balls.length) stage.run(1 / 60);
  assert.ok(inner.grains.length > 10, `알갱이 ${inner.grains.length}`);
  const dip = inner.drift.volume();
  stage.run(2);
  assert.equal(inner.grains.length, 0);
  assert.ok(inner.drift.volume() > dip + 100, '알갱이가 다시 쌓인다');
  assert.ok(Math.abs(totalSnow(snow) - before) < before * 0.02, `${before} → ${totalSnow(snow)}`);
});

test('짧게 누르면 누른 자리로 던진다', async () => {
  const { release, throws, stage } = await hold(0.2);
  release();
  stage.run(1);
  assert.deepEqual(throws.map((t) => [t.by, t.power, t.distance]), [['snowman', 0, undefined]]);
});

test('누른 채 움직이면 글자 선택으로 보고 던지지 않는다', async () => {
  const { release, throws, stage, snow } = await hold(1);
  stage.pointer('pointermove', 240, 110);
  stage.run(0.1);
  stage.pointer('pointerup', 240, 110);
  stage.run(1);
  assert.deepEqual(throws, []);
  assert.equal(snow.throwAt(200, 110), true);
  release();
});

test('손가락으로는 오래 눌러도 짧게 누른 것과 같다', async () => {
  const { release, throws, stage } = await hold(1.5, 'touch');
  release();
  stage.run(1);
  assert.deepEqual(throws.map((t) => t.power), [0]);
});

test('버튼과 입력창을 누르면 반응하지 않는다', async () => {
  const { stage, events, document } = await setup({ snowman: { idle: false } });
  stage.run(0.2);
  for (const el of document.querySelectorAll('textarea,button')) {
    stage.pointer('pointerdown', 200, 150, el);
    stage.pointer('pointerup', 200, 150, el);
  }
  stage.run(1);
  assert.deepEqual(events, []);
});

test('연달아 세 번 맞으면 무너졌다가 다시 던질 수 있다', async () => {
  const { stage, events, snow } = await setup({ snowman: { idle: false } });
  stage.run(0.2);
  for (let i = 0; i < 3; i++) {
    stage.pointer('pointerdown', 300, 194);
    stage.pointer('pointerup', 300, 194);
    stage.run(0.8);
  }
  assert.ok(events.includes('hit:down'), events.join());
  assert.equal(snow.throwAt(200, 110), false);
  stage.run(3);
  assert.equal(snow.throwAt(200, 110), true);
});

test('눈을 끌어서 놓으면 그 방향으로 던지고, 끄는 동안만 글자 선택을 막는다', async () => {
  const { stage, events, window } = await setup({ snowman: { idle: false } });
  stage.run(0.2);
  const select = () => {
    const e = new window.Event('selectstart', { bubbles: true, cancelable: true });
    window.document.querySelector('#page')!.dispatchEvent(e);
    return e.defaultPrevented;
  };
  assert.equal(select(), false);
  stage.pointer('pointerdown', 300, 194);
  assert.equal(select(), true);
  stage.pointer('pointermove', 340, 150);
  stage.pointer('pointerup', 340, 150);
  assert.equal(select(), false);
  assert.deepEqual(events, ['throw']);
});

test('글을 쓰면 눈이 튀고, 입력 값은 그대로 둔다', async () => {
  const { stage, document, window } = await setup({ snowman: false, density: 0 });
  stage.run(0.2);
  const field = document.querySelector('textarea')!;
  field.value = '안녕하세요';
  field.dispatchEvent(new window.Event('input', { bubbles: true }));
  assert.equal(field.value, '안녕하세요');
});

test('동작 줄이기에서는 프레임을 요청하지 않고 멈춘 그림을 그린다', async () => {
  const { stage, snow } = await setup({}, { reduced: true });
  assert.equal(snow.state, 'still');
  assert.equal(stage.waiting, 0);
  assert.ok(inkAt(stage, 200, 148) > 240);
  stage.setReduced(false);
  assert.equal(snow.state, 'running');
  assert.equal(stage.waiting, 1);
  stage.setReduced(true);
  assert.equal(stage.waiting, 0);
});

test('끄면 멈추고, 기억하고, 다시 켤 수 있다', async () => {
  const { stage, snow, events, document } = await setup({ rememberKey: 'k' });
  document.querySelector<HTMLButtonElement>('[data-snowbrim] button')!.click();
  assert.equal(snow.state, 'dismissed');
  assert.equal(stage.waiting, 0);
  assert.equal(localStorage.getItem('k'), 'off');
  assert.deepEqual(events, ['dismiss']);
  snow.restore();
  assert.equal(snow.state, 'running');
  assert.equal(localStorage.getItem('k'), null);
});

test('destroy는 요소와 프레임, 이벤트를 모두 정리한다', async () => {
  const { stage, snow, document } = await setup();
  snow.destroy();
  assert.equal(document.querySelector('[data-snowbrim]'), null);
  assert.equal(stage.waiting, 0);
  stage.pointer('pointerdown', 200, 110);
  stage.pointer('pointerup', 200, 110);
  assert.equal(stage.waiting, 0);
  assert.equal(snow.state, 'destroyed');
});

test('여백은 화면 밖으로 나가지 않는다', async () => {
  const stage = createStage({ width: 980 });
  stage.rect.left = 10;
  const { snowbrim } = await import('../src/index.ts');
  snow = snowbrim(stage.box, { seed: 1 });
  assert.equal(parseFloat(stage.canvas().style.width), 1000);
});

test('폭이 바뀌면 다음 프레임을 기다리지 않고 바로 다시 그린다', async () => {
  const { stage, window } = await setup();
  stage.run(0.5);
  stage.rect.width = 500;
  window.dispatchEvent(new window.Event('resize'));
  assert.ok(inkAt(stage, 200, 148) > 240);
});

test('없는 요소를 넘기면 이유를 알려 준다', async () => {
  const { snowbrim } = await setup();
  assert.throws(() => snowbrim('#nope'), /#nope/);
});
