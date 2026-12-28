export interface SnowbrimOptions {
  /** 눈이 가장 두껍게 쌓이는 높이(px). 기본값 26 */
  depth?: number;
  /** 처음 쌓여 있는 정도(0~1). 기본값 0.85 */
  fill?: number;
  /** 내리는 눈의 양(0~3). 0이면 내리지 않는다. 기본값 1 */
  density?: number;
  /** 눈사람 설정. false면 눈만 쌓인다. */
  snowman?: false | {
    /** 기본값 'right' */
    side?: 'left' | 'right';
    /** 가까운 쪽 끝에서 눈사람까지의 거리(px). 기본값 84 */
    offset?: number;
    /** 크기 배율. 기본값 1 */
    scale?: number;
    /** 귀마개와 장갑 색. 기본값 '#d8405f' */
    accent?: string;
    /** 가만히 두면 가끔 혼자 던진다. 기본값 true */
    idle?: boolean;
  };
  /** 요소 위로 효과가 차지하는 높이(px). 기본값 150 */
  headroom?: number;
  /** 배경 밝기. 'auto'는 요소 뒤의 배경색을 읽는다. 기본값 'auto' */
  theme?: 'auto' | 'light' | 'dark';
  /** 'still'은 멈춘 그림만 그린다. 'auto'는 운영체제의 동작 줄이기 설정을 따른다. 기본값 'auto' */
  motion?: 'auto' | 'still';
  /** 끄기 버튼을 보인다. 기본값 true */
  dismissible?: boolean;
  /** 끄기 버튼의 접근성 이름. 기본값 'Turn off snow' */
  dismissLabel?: string;
  /** 끈 상태를 localStorage에 기억할 때 쓰는 키. 비우면 기억하지 않는다. */
  rememberKey?: string;
  /** 효과를 넣을 부모. 기본값 document.body. 최상위 레이어인 dialog 안에서는 그 dialog를 넣는다. */
  container?: HTMLElement;
  /** 효과의 z-index. 기본값 10 */
  zIndex?: number;
  /** 눈밭 모양을 고정하는 시드 */
  seed?: number;
  /** 한 프레임을 계산하고 그리는 데 든 시간(ms)을 받는다. */
  onFrame?: (cost: number) => void;
}

export type SnowbrimState = 'running' | 'still' | 'paused' | 'dismissed' | 'destroyed';

export interface Snowbrim {
  readonly state: SnowbrimState;
  /** 화면 좌표로 눈뭉치를 던진다. 눈사람이 바쁘거나 효과가 멈춰 있으면 false를 돌려준다. */
  throwAt(clientX: number, clientY: number): boolean;
  /** 쌓인 눈을 흔들어 흩뿌린다. 흩어진 눈은 다시 쌓인다. */
  shake(): void;
  /** 쌓인 눈을 모두 치운다. 눈은 다시 쌓인다. */
  clear(): void;
  pause(): void;
  resume(): void;
  /** 끄기 버튼과 같다. */
  dismiss(): void;
  /** 끈 효과를 다시 켜고 기억한 상태를 지운다. */
  restore(): void;
  update(options: Partial<SnowbrimOptions>): void;
  /** 화면에서 지우고 모든 이벤트 연결을 끊는다. */
  destroy(): void;
}
