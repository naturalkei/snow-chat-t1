import { clamp } from './math.ts';

const FIELD = 'textarea,input,[contenteditable=""],[contenteditable="true"],[contenteditable="plaintext-only"]';
let ruler: CanvasRenderingContext2D | null = null;

export function findField(target: Element): HTMLElement | null {
  return (target.matches(FIELD) ? target : target.querySelector(FIELD)) as HTMLElement | null;
}

/** 커서의 화면 x좌표를 어림한다. 글자는 폭을 재는 데만 쓰고 어디에도 남기지 않는다. */
export function caretX(field: HTMLElement): number {
  const box = field.getBoundingClientRect();
  const middle = box.left + box.width / 2;

  if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) {
    const style = getComputedStyle(field);
    if (style.direction === 'rtl') return middle;
    // 이메일·숫자 입력창은 selectionStart를 주지 않아서 글 끝을 커서로 본다.
    const before = field.value.slice(0, field.selectionStart ?? field.value.length);
    const line = before.slice(before.lastIndexOf('\n') + 1);
    ruler ??= document.createElement('canvas').getContext('2d');
    if (!ruler) return middle;
    ruler.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const text = field.type === 'password' ? '•'.repeat(line.length) : line;
    const left = parseFloat(style.paddingLeft) || 0;
    const inner = Math.max(1, box.width - left - (parseFloat(style.paddingRight) || 0));
    const width = ruler.measureText(text).width;
    const wrapped = field instanceof HTMLTextAreaElement ? width % inner : Math.min(width, inner);
    return box.left + left + wrapped;
  }

  const selection = getSelection();
  if (selection?.rangeCount && field.contains(selection.anchorNode)) {
    const caret = selection.getRangeAt(0).getBoundingClientRect();
    if (caret.height > 0) return clamp(caret.left, box.left, box.right);
  }
  return middle;
}
