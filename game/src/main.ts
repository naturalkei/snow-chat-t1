import { clamp } from '../../src/math.ts';
import { Duel, MAX_ANGLE, MIN_ANGLE } from './duel.ts';
import { RIVALS } from './rivals.ts';
import { Sound } from './sound.ts';
import { fitGap, View } from './view.ts';

interface Save { stage: number; time: number; best: number; muted: boolean }
type Screen = 'title' | 'intro' | 'play' | 'over' | 'pause' | 'result';

const KEY = 'snowbrim-game';
const ORDER = ['첫째', '둘째', '셋째', '넷째', '마지막'];
const HIGHER = {
  mouse: '포인터를 높이 두면 더 높이 날아가요', touch: '누른 채 위로 밀면 더 높이 날아가요', key: '위 방향키를 누르면 더 높이 날아가요',
};
const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

const save = load();
const sound = new Sound(save.muted);
const canvas = $<HTMLCanvasElement>('stage');
const view = new View(canvas);
const still = matchMedia('(prefers-reduced-motion: reduce)');

let screen: Screen = 'title';
let duel: Duel;
let wait = 0;
let last = 0;
let hand: 'mouse' | 'touch' | 'key' = matchMedia('(pointer: coarse)').matches ? 'touch' : 'mouse';
let grab: { id: number; y: number; angle: number } | null = null;
let tilt = 0;
let losses = 0;
let ended = 0;
let throws = 0;
let highest = 0;
let patted = false;
let shown = '';

function load(): Save {
  const base = { stage: 0, time: 0, best: 0, muted: false };
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return {
      stage: clamp(Math.floor(Number(raw.stage) || 0), 0, RIVALS.length - 1),
      time: Math.max(0, Number(raw.time) || 0), best: Math.max(0, Number(raw.best) || 0), muted: raw.muted === true,
    };
  } catch { return base; }
}

function store(): void {
  try { localStorage.setItem(KEY, JSON.stringify(save)); } catch { /* 저장을 막아 둔 브라우저에서는 이번에만 기억한다. */ }
}

// ---- 화면 ----

function deal(): void {
  const gap = fitGap(canvas.clientWidth, canvas.clientHeight);
  duel = new Duel(RIVALS[save.stage], gap, gap / 2 + 700, Math.random, losses);
  duel.waiting = true;
  view.calm = still.matches;
  view.show(duel);
  document.documentElement.style.setProperty('--on-sky', view.hue.text);
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', view.hue.sky[0]);
  $('foe-name').textContent = duel.rival.name;
  drawPips();
}

function go(next: Screen): void {
  screen = next;
  document.body.dataset.screen = next;
  if (next !== 'play') letGo();
  hint('');
}

function title(): void {
  deal();
  go('title');
  const back = save.stage > 0;
  $('start').textContent = back ? `${duel.rival.name}부터 이어서` : '시작';
  $('restart').hidden = !back;
  $('best').textContent = save.best ? `최고 기록 ${clock(save.best)}` : '';
  drawRow($('title-row'), save.stage);
  $('start').focus({ preventScroll: true });
}

function begin(): void {
  sound.unlock();
  deal();
  go('intro');
  wait = 1.7;
  $('order').textContent = `${ORDER[save.stage]} 상대`;
  $('intro-name').textContent = duel.rival.name;
  $('intro-line').textContent = duel.rival.line;
}

function finish(): void {
  const won = duel.winner === 'me';
  const beaten = duel.rival.name;
  save.time += duel.clock;
  losses = won ? 0 : losses + 1;
  const all = won && save.stage === RIVALS.length - 1;
  let text = '';
  if (all) {
    const record = !save.best || save.time < save.best;
    text = `걸린 시간 ${clock(save.time)}` + (record ? ', 최고 기록이에요' : ` · 최고 기록 ${clock(save.best)}`);
    if (record) save.best = save.time;
    save.time = 0;
    save.stage = 0;
  } else if (won) {
    save.stage++;
    text = `다음은 ${RIVALS[save.stage].name}, ${RIVALS[save.stage].line}`;
  } else {
    text = tip();
  }
  store();
  $('result-title').textContent = all ? '다섯 눈사람을 모두 이겼어요' : won ? `${beaten}${object(beaten)} 이겼어요` : `${beaten}에게 졌어요`;
  $('result-text').textContent = text;
  $('next').textContent = all ? '처음부터 다시' : won ? '다음 상대' : '다시 겨루기';
  drawRow($('result-row'), all ? RIVALS.length : save.stage);
  ended = performance.now();
  go('result');
  $('next').focus({ preventScroll: true });
}

/** 졌을 때 그 상대에게 통하는 방법 하나를 알려 준다. */
function tip(): string {
  return [
    '던진 뒤에는 벽 뒤에 웅크려요',
    '벽이 높으면 더 높이 던져서 넘겨요',
    '세 번 던지고 나면 쉬어요. 그때 던져요',
    '눈발이 눕는 쪽으로 눈뭉치도 밀려요',
    '눈뭉치를 들고 있을 때 맞히면 놓쳐요',
  ][save.stage];
}

function pause(): void {
  if (screen !== 'play') return;
  duel.cancel();
  go('pause');
  $('resume').focus({ preventScroll: true });
}

function drawPips(): void {
  for (const [id, f, name] of [['my-pips', duel.me, '내'], ['foe-pips', duel.foe, '상대']] as const) {
    const box = $(id);
    box.setAttribute('aria-label', `${name} 눈송이 ${f.max}개 중 ${f.hp}개`);
    box.replaceChildren(...Array.from({ length: f.max }, (_, i) => {
      const pip = document.createElement('i');
      if (i >= f.hp) pip.className = 'gone';
      return pip;
    }));
  }
}

/** 상대 다섯을 얼굴로 보여 준다. 이긴 상대는 색이 있다. */
function drawRow(box: HTMLElement, beaten: number): void {
  box.setAttribute('aria-label', `상대 ${RIVALS.length}명 중 ${beaten}명을 이겼어요`);
  box.replaceChildren(...RIVALS.map((r, i) => {
    const face = document.createElement('span');
    face.className = i < beaten ? 'beaten' : i === beaten ? 'now' : '';
    face.style.setProperty('--muff', r.accent);
    face.append(document.createElement('b'));
    if (i <= beaten) face.append(r.name);
    return face;
  }));
}

function hint(text: string): void {
  if (text === shown) return;
  shown = text;
  $('hint').textContent = text;
}

/** 필요한 순간에 하나씩 알려 주고, 해 보면 지운다. */
function guide(): void {
  if (save.stage > 1 || duel.winner) { hint(''); return; }
  if (!throws) hint(hand === 'touch' ? '꾹 눌렀다가 놓으면 던져요' : '꾹 눌렀다가 놓으면 던져요. 스페이스도 돼요');
  else if (save.stage === 0 && duel.foe.safe > 0.3) hint('맞은 상대는 꼭 되던져요. 손을 떼고 숨어요');
  else if (highest < 50 && throws < 5) hint(HIGHER[hand]);
  else if (!patted && duel.terrain.peak(duel.me.wall, 16) < 34) hint('톡톡 누르면 벽을 다시 쌓아요');
  else hint('');
}

const clock = (s: number): string => (s >= 60 ? `${Math.floor(s / 60)}분 ` : '') + `${Math.floor(s % 60)}초`;
const object = (word: string): string => ((word.charCodeAt(word.length - 1) - 0xac00) % 28 ? '을' : '를');

// ---- 입력 ----

function letGo(): void {
  grab = null;
  tilt = 0;
}

function aimAt(x: number, y: number): void {
  const [wx, wy] = view.toWorld(x, y);
  const me = duel.me;
  duel.me.angle = clamp((Math.atan2(wy - me.y - 58, Math.max(1, wx - me.x - 27)) * 180) / Math.PI, MIN_ANGLE, MAX_ANGLE);
}

canvas.addEventListener('pointerdown', (e) => {
  if (screen !== 'play' || grab || !e.isPrimary || e.button !== 0) return;
  e.preventDefault();
  hand = e.pointerType === 'touch' ? 'touch' : 'mouse';
  sound.unlock();
  canvas.setPointerCapture(e.pointerId);
  grab = { id: e.pointerId, y: e.clientY, angle: duel.me.angle };
  if (hand === 'mouse') aimAt(e.clientX, e.clientY);
  duel.press();
});
canvas.addEventListener('pointermove', (e) => {
  if (screen !== 'play') return;
  if (e.pointerType !== 'touch') { if (!tilt) aimAt(e.clientX, e.clientY); return; }
  if (grab?.id === e.pointerId) duel.me.angle = clamp(grab.angle + (grab.y - e.clientY) * 0.35, MIN_ANGLE, MAX_ANGLE);
});
canvas.addEventListener('pointerup', (e) => {
  if (grab?.id !== e.pointerId) return;
  grab = null;
  duel.release();
});
canvas.addEventListener('pointercancel', (e) => {
  if (grab?.id !== e.pointerId) return;
  grab = null;
  duel.cancel();
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (screen === 'play') pause();
    else if (screen === 'pause') go('play');
    return;
  }
  if (screen !== 'play') return;
  if (e.key === ' ' || e.key === 'ArrowUp' || e.key === 'ArrowDown') e.preventDefault();
  if (e.key === 'ArrowUp') tilt = 1;
  if (e.key === 'ArrowDown') tilt = -1;
  if (e.key === ' ' && !e.repeat) { hand = 'key'; sound.unlock(); duel.press(); }
});
addEventListener('keyup', (e) => {
  if (e.key === 'ArrowUp' || e.key === 'ArrowDown') tilt = 0;
  if (screen === 'play' && e.key === ' ') { e.preventDefault(); duel.release(); }
});
addEventListener('blur', pause);
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
addEventListener('resize', () => { view.fit(); view.draw(0); });

$('start').onclick = begin;
$('restart').onclick = () => { save.stage = losses = 0; save.time = 0; store(); begin(); };
// 연달아 누르다가 결과를 못 보고 넘기지 않게 한다.
$('next').onclick = () => { if (performance.now() - ended > 500) begin(); };
$('quit').onclick = title;
$('home').onclick = title;
$('pause').onclick = pause;
$('resume').onclick = () => { sound.unlock(); go('play'); };
for (const b of document.querySelectorAll<HTMLButtonElement>('.mute')) {
  b.onclick = () => { sound.muted = save.muted = !save.muted; store(); sound.unlock(); drawMute(); };
}
function drawMute(): void {
  for (const b of document.querySelectorAll<HTMLButtonElement>('.mute')) b.textContent = save.muted ? '소리 켜기' : '소리 끄기';
}

// ---- 시간 ----

function frame(now: number): void {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000 || 0);
  last = now;
  if (screen === 'pause') return;

  // 승부가 난 순간은 잠깐 느리게 보여 준다.
  const slow = screen === 'over' && wait > 1.5 && !still.matches ? 0.3 : 1;
  const step = dt * slow;
  if (tilt) duel.me.angle = clamp(duel.me.angle + tilt * 55 * dt, MIN_ANGLE, MAX_ANGLE);
  duel.update(step);
  for (const e of duel.events) {
    view.react(e);
    if (e.type === 'throw' && e.side === 'me') {
      throws++;
      highest = Math.max(highest, duel.me.angle);
      duel.waiting = false;
    }
    if (e.type === 'pat' && e.side === 'me') patted = true;
    if (e.type === 'hit') drawPips();
    if (e.type === 'clash') sound.play('burst');
    else if (e.type === 'throw' || e.type === 'burst' || e.type === 'hit' || e.type === 'pat') sound.play(e.type);
  }
  duel.events.length = 0;
  view.draw(step);

  if (screen === 'intro' && (wait -= dt) <= 0) {
    // 첫 상대는 처음 던질 때까지 기다린다.
    duel.waiting = save.stage === 0 && !throws;
    duel.clock = 0;
    go('play');
  } else if (screen === 'play') {
    guide();
    if (duel.winner) { go('over'); wait = 2.1; sound.play(duel.winner === 'me' ? 'win' : 'lose'); }
  } else if (screen === 'over' && (wait -= dt) <= 0) finish();
}

drawMute();
title();
requestAnimationFrame(frame);
