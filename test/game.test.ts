import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Duel, FULL, solve, sway, TAP } from '../game/src/duel.ts';
import { RIVALS } from '../game/src/rivals.ts';
import { Terrain } from '../game/src/terrain.ts';
import { createRng, GRAVITY } from '../src/math.ts';

const make = (stage = 0, seed = 1, gap = 520) => new Duel(RIVALS[stage], gap, gap / 2 + 700, createRng(seed));
const run = (d: Duel, seconds: number): void => { for (let t = 0; t < seconds; t += 1 / 60) d.update(1 / 60); };
const snow = (d: Duel): number =>
  d.terrain.volume() + d.grains.reduce((a, g) => a + g.volume, 0) + d.balls.reduce((a, b) => a + Math.PI * b.r ** 2, 0);
/** `power`만큼 모아서 던진다. */
const throwAt = (d: Duel, power: number, angle = 45): void => {
  d.me.angle = angle;
  d.press();
  run(d, TAP + FULL * power);
  d.release();
};

test('파고 더하고 무너지고 골라도 눈의 양은 그대로다', () => {
  const t = new Terrain(-400, 400);
  t.add(0, 40, 3000);
  const before = t.volume();
  const dug = t.dig(10, 30, 25);
  assert.ok(dug > 100);
  t.add(-120, 12, dug);
  for (let i = 0; i < 600; i++) { t.settle(); t.level(1 / 60, [0]); }
  assert.ok(Math.abs(t.volume() - before) < 0.01);
});

test('다섯 상대 모두 오래 겨뤄도 눈이 생기거나 사라지지 않는다', () => {
  for (let stage = 0; stage < RIVALS.length; stage++) {
    const d = make(stage, stage + 3);
    d.me.hp = d.foe.hp = 999;
    const before = snow(d);
    for (let i = 0; i < 14; i++) {
      throwAt(d, 0.4 + (i % 4) * 0.15, 30 + (i % 3) * 14);
      run(d, 0.4);
      d.press(); d.release();
      run(d, 0.3);
    }
    assert.ok(Math.abs(snow(d) - before) < 1, `${RIVALS[stage].name}: ${snow(d) - before}`);
  }
});

test('solve는 겨냥한 곳을 지나는 속도를 구한다', () => {
  const v = solve(-300, -40, 0.8)!;
  const time = -300 / v.vx;
  assert.ok(Math.abs(v.vy * time - (GRAVITY * time ** 2) / 2 + 40) < 0.01);
  assert.equal(solve(100, 500, 0.5), null);
});

test('짧게 누르면 벽이 높아지고, 오래 누르면 눈뭉치가 나간다', () => {
  const d = make();
  d.waiting = true;
  run(d, 0.5);
  const wall = d.terrain.peak(d.me.wall, 20);
  for (let i = 0; i < 4; i++) { d.press(); d.release(); run(d, 0.3); }
  run(d, 1);
  assert.equal(d.balls.length, 0);
  assert.ok(d.terrain.peak(d.me.wall, 20) > wall + 3, `${wall} → ${d.terrain.peak(d.me.wall, 20)}`);
  throwAt(d, 0.5);
  assert.equal(d.balls.length, 1);
});

test('힘은 다 모인 뒤에 다시 줄어든다', () => {
  assert.equal(sway(0.5), 0.5);
  assert.equal(sway(1.25), 0.75);
  const d = make();
  d.waiting = true;
  d.press();
  run(d, TAP + FULL * 1.5);
  assert.ok(Math.abs(d.me.power - 0.5) < 0.05);
});

test('거리에 맞춰 던지면 상대가 맞고, 눈송이가 없어지면 이긴다', () => {
  for (const gap of [270, 520]) {
    const d = make(0, 5, gap);
    d.waiting = true;
    run(d, 0.6);
    for (let i = 0; i < 12 && !d.winner; i++) { throwAt(d, 0.67); run(d, 2.4); }
    assert.equal(d.winner, 'me', `거리 ${gap}`);
    assert.equal(d.foe.pose, 'down');
  }
});

test('맞은 직후에는 다시 맞지 않고, 모으던 눈뭉치를 놓친다', () => {
  const d = make();
  d.waiting = true;
  run(d, 0.5);
  d.press();
  run(d, 0.6);
  assert.equal(d.me.pose, 'charge');
  const drop = () => d.balls.push({ x: d.me.x, y: d.me.y + 90, vx: 0, vy: -200, r: 8, side: 'foe', damage: 1, age: 0 });
  drop();
  run(d, 0.3);
  assert.equal(d.me.hp, 2);
  assert.equal(d.me.pose, 'dizzy');
  assert.ok(d.events.some((e) => e.type === 'hit' && e.dropped));
  drop();
  run(d, 0.3);
  assert.equal(d.me.hp, 2);
});

test('맞은 상대는 자리를 옮기고, 되던질 때까지 다시 맞지 않는다', () => {
  for (let stage = 0; stage < RIVALS.length; stage++) {
    const d = make(stage, 7);
    run(d, 0.3);
    const { x, y, scale } = d.foe;
    d.balls.push({ x, y: y + 95 * scale, vx: 0, vy: -200, r: 8, side: 'me', damage: 1, age: 0 });
    run(d, 0.5);
    assert.equal(d.foe.hp, RIVALS[stage].hp - 1, RIVALS[stage].name);
    let threw = false;
    for (let i = 0; i < 300 && d.foe.safe > 0; i++) { d.update(1 / 60); threw ||= d.events.some((e) => e.type === 'throw' && e.side === 'foe'); }
    assert.ok(threw, `${RIVALS[stage].name}이 되던지지 않음`);
    assert.ok(Math.abs(d.foe.x - x) > 4, `${RIVALS[stage].name}이 그대로 있음`);
  }
});

test('공중에서 부딪치면 작은 눈뭉치는 터지고 큰 눈뭉치는 작아진다', () => {
  const d = make();
  d.waiting = true;
  const base = { y: 300, vy: 0, damage: 2, age: 0 };
  d.balls.push({ ...base, x: -30, vx: 300, r: 8, side: 'me' }, { ...base, x: 30, vx: -300, r: 19, side: 'foe' });
  run(d, 0.12);
  assert.equal(d.balls.length, 1);
  assert.equal(d.balls[0].side, 'foe');
  assert.ok(d.balls[0].r < 19);
  assert.equal(d.balls[0].damage, 1);
});

test('첫 상대는 기다리는 동안 던지지 않는다', () => {
  const d = make();
  d.waiting = true;
  run(d, 8);
  assert.equal(d.me.hp, 3);
  assert.ok(!d.events.some((e) => e.type === 'throw'));
});
