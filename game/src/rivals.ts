export type Prop = 'scarf' | 'beanie' | 'stripes' | 'cape' | 'hat';
export type Hour = 'morning' | 'noon' | 'sunset' | 'evening' | 'night';

export interface Rival {
  name: string;
  /** 겨루기 전에 보여 주는 한 줄 */
  line: string;
  accent: string;
  prop: Prop;
  hour: Hour;
  hp: number;
  scale: number;
  /** 상대 벽의 높이(px) */
  wall: number;
  /** 웅크리고 있는 시간(초)의 범위 */
  rest: [number, number];
  /** 힘을 모으는 시간(초). 이때 몸이 드러난다. */
  charge: number;
  /** 겨냥이 빗나가는 정도(px, 표준편차) */
  error: number;
  /** 벽을 넘겨 높이 던지는 비율(0~1) */
  lob: number;
  /** 던질 때마다 옮겨 다니는 폭(px) */
  roam: number;
  /** 잇달아 던지는 눈뭉치 수 */
  shots: number;
  ball: number;
  damage: number;
  /** 벽이 낮아졌을 때 다시 쌓을 확률(0~1) */
  mend: number;
  /** 바람의 세기(px/s²) */
  wind: number;
}

export const RIVALS: readonly Rival[] = [
  {
    name: '가랑', line: '조금씩 잘게 내리는 눈', accent: '#e98fa5', prop: 'scarf', hour: 'morning',
    hp: 3, scale: 1, wall: 16, rest: [1.5, 2.3], charge: 1.2, error: 130, lob: 0.3, roam: 16, shots: 1, ball: 8, damage: 1, mend: 0, wind: 0,
  },
  {
    name: '숫눈', line: '아무도 밟지 않은 눈', accent: '#2f8f83', prop: 'beanie', hour: 'noon',
    hp: 3, scale: 1, wall: 72, rest: [1.1, 1.9], charge: 1, error: 110, lob: 0.5, roam: 22, shots: 1, ball: 8.5, damage: 1, mend: 0.6, wind: 0,
  },
  {
    name: '싸락', line: '작고 단단한 눈', accent: '#f2b134', prop: 'stripes', hour: 'sunset',
    hp: 3, scale: 0.92, wall: 36, rest: [1.4, 2.2], charge: 0.8, error: 185, lob: 0.35, roam: 46, shots: 3, ball: 5.5, damage: 1, mend: 0.25, wind: 0,
  },
  {
    name: '보라', line: '바람을 몰고 오는 눈', accent: '#8d6fd1', prop: 'cape', hour: 'evening',
    hp: 3, scale: 1, wall: 42, rest: [1, 1.7], charge: 0.9, error: 105, lob: 0.45, roam: 40, shots: 1, ball: 8.5, damage: 1, mend: 0.4, wind: 210,
  },
  {
    name: '함박', line: '굵고 탐스러운 눈', accent: '#c8443f', prop: 'hat', hour: 'night',
    hp: 5, scale: 1.45, wall: 34, rest: [0.8, 1.4], charge: 1.45, error: 125, lob: 0.4, roam: 26, shots: 1, ball: 19, damage: 2, mend: 0.3, wind: 0,
  },
];
