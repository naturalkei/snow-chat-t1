import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Drift } from '../src/drift.ts';
import { aim, createRng, GRAVITY } from '../src/math.ts';

const make = (over = {}, fill = 0.8) => new Drift({ width: 600, radiusLeft: 18, radiusRight: 18, depth: 26, ...over }, createRng(1), fill);

test('눈은 정한 두께를 넘지 않고, 양 끝에서 0이 된다', () => {
  const d = make({}, 1);
  assert.ok(Math.max(...d.heights) <= 26);
  assert.ok(Math.max(...d.heights) > 15);
  assert.equal(d.height(0), 0);
  assert.equal(d.height(600), 0);
});

test('더한 눈의 넓이만큼 부피가 늘어난다', () => {
  const d = make();
  const before = d.volume();
  d.add(300, 20, 100);
  assert.ok(Math.abs(d.volume() - before - 100) < 0.5);
});

test('파낸 넓이를 돌려주고 높이는 음수가 되지 않는다', () => {
  const d = make();
  const before = d.volume();
  const cut = d.dig(300, 15, 999);
  assert.ok(Math.abs(before - d.volume() - cut) < 0.5);
  assert.ok(Math.min(...d.heights) >= 0);
});

test('눈뭉치가 떨어진 자리는 파이고 가장자리는 솟는다', () => {
  const d = make();
  const flat = make();
  d.crater(300, 1);
  assert.ok(d.height(300) < flat.height(300) * 0.4, `깊이 ${d.height(300)}`);
  assert.ok(d.height(300) > 0);
  assert.ok(d.height(326) > flat.height(326));
  assert.ok(d.volume() < flat.volume());
});

test('큰 눈뭉치는 더 넓게 파고, 파인 자리는 한동안 남았다가 눈이 메운다', () => {
  const width = (size: number): number => {
    const d = make();
    const flat = make();
    d.crater(300, size);
    return d.heights.filter((h, i) => h < flat.heights[i] - 1).length;
  };
  assert.ok(width(1.7) > width(1));

  const d = make();
  const before = d.height(300);
  d.crater(300, 1);
  for (let i = 0; i < 60 * 5; i++) d.settle(1 / 60);
  assert.ok(d.height(300) < before * 0.6, `5초 뒤 ${d.height(300)} / ${before}`);
  for (let i = 0; i < 60; i++) { d.add(300 + ((i * 7) % 40) - 20, 9, 14); d.settle(1 / 60); }
  assert.ok(d.height(300) > before * 0.8, `메운 뒤 ${d.height(300)} / ${before}`);
});

test('넘친 눈은 다져져서 오래 내려도 한없이 높아지지 않는다', () => {
  const d = make();
  for (let i = 0; i < 6000; i++) {
    d.add((i * 37) % 600, 9, 14);
    d.settle(1 / 60);
  }
  assert.ok(Math.max(...d.heights) < 26 * 2.5, `높이 ${Math.max(...d.heights)}`);
});

test('폭이 바뀌어도 쌓인 정도를 이어 간다', () => {
  const d = make();
  d.scale(0);
  d.reshape({ ...d.shape, width: 320 });
  assert.equal(d.volume(), 0);
  assert.equal(d.heights.length, 161);
});

test('알약 모양에서는 모서리 안쪽부터 쌓는다', () => {
  const d = make({ radiusLeft: 28, radiusRight: 28 });
  assert.ok(d.start > 0 && d.start < 28);
  assert.ok(d.base(d.start) <= 14.01);
});

test('천장을 정하면 그 위로 뜨지 않으면서 목표에 닿는다', () => {
  for (const [x, y] of [[-900, 80], [600, 60], [200, -20]]) {
    const s = aim(0, 70, x, 70 + y, 12);
    const top = 70 - (Math.min(0, s.vy) ** 2) / (2 * GRAVITY);
    assert.ok(top >= 12 - 1e-6, `가장 높은 곳 ${top}`);
    assert.ok(Math.abs(s.vy * s.time + (GRAVITY * s.time ** 2) / 2 - y) < 1e-6);
  }
});

test('포물선은 목표 지점에 닿는다', () => {
  for (const [x, y] of [[-300, -40], [5, -90], [420, 20]]) {
    const s = aim(0, 0, x, y);
    assert.ok(Math.abs(s.vx * s.time - x) < 1e-6);
    assert.ok(Math.abs(s.vy * s.time + (GRAVITY * s.time ** 2) / 2 - y) < 1e-6);
  }
});
