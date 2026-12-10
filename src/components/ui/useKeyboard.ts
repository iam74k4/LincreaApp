// キーボードが出ているあいだも、選んだ入力欄と、下に固定したボタンが隠れないようにする（src/components/ui/kit.tsx の Screen・CardList）。
// キーボードの出入りの知らせ方は、端末で違うので src/platform/keyboard.ts にまとめてある。
import { useEffect, useRef, useState, type ComponentRef, type RefObject } from 'react';
import { Keyboard, TextInput, type HostInstance, type View } from 'react-native';

import { watchKeyboard } from '../../platform/keyboard';

/** 選んだ欄を見せるときに、欄の下にあける間 */
const MARGIN = 16;

/**
 * root（画面の地）の下を、キーボードが覆っている高さ（出ていなければ 0）。
 * 変わるときは、キーボードと同じ動きで画面を動かす（iPhone。Android は、キーボードが出終えてから一度に動かす）
 */
export function useKeyboardOverlap(root: RefObject<ComponentRef<typeof View> | null>): number {
  const [overlap, setOverlap] = useState(0);
  const current = useRef(0);
  useEffect(
    () =>
      watchKeyboard((top, event) => {
        const apply = (next: number) => {
          if (Math.abs(next - current.current) < 1) return;
          current.current = next;
          Keyboard.scheduleLayoutAnimation(event);
          setOverlap(next);
        };
        if (top === null) apply(0);
        else root.current?.measureInWindow((_x, y, _width, height) => apply(Math.max(0, Math.round(y + height - top))));
      }),
    [root],
  );
  return overlap;
}

/** キーボードが出ているか */
export function useKeyboardShown(): boolean {
  const [shown, setShown] = useState(false);
  useEffect(() => watchKeyboard((top) => setShown(top !== null)), []);
  return shown;
}

/** 選んだ欄を見せるために、一覧（ScrollView・FlatList）を動かす口 */
export type Scroller = {
  /** 一覧の中身（欄の位置を、中身の上からの位置で測る） */
  content: HostInstance | null | undefined;
  /** 一覧の枠（いま見えている所） */
  frame: HostInstance | null | undefined;
  /** 中身の y の位置が、枠の上に来るまで動かす */
  scrollTo: (y: number) => void;
};

/**
 * 選んでいる入力欄が、一覧の見えている所より下（キーボードやボタンの陰）にあれば、欄の下が見える所まで動かす。
 * この一覧の中の欄でなければ、何もしない
 */
export function revealFocusedInput({ content, frame, scrollTo }: Scroller): void {
  const input = TextInput.State.currentlyFocusedInput();
  if (!input || !content || !frame) return;
  input.measureLayout(
    content,
    (_x, top, _width, height) => {
      input.measureInWindow((_x2, inputY) => {
        frame.measureInWindow((_x3, frameY, _width3, frameHeight) => {
          if (inputY + height > frameY + frameHeight - MARGIN) scrollTo(top + height + MARGIN - frameHeight);
        });
      });
    },
    () => {}, // この一覧の中の欄ではない
  );
}
