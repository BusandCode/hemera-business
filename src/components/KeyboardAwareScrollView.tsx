// A ScrollView that keeps the text box you are typing in above the keyboard.
//
// Use it inside <KeyboardAvoidingView behavior="padding"> (which shrinks the screen by the
// part the keyboard covers, on both iPhone and Android). This component then scrolls the
// focused input into view when the keyboard opens and when you move to another field.
// Screens import it as `ScrollView`, so their existing <ScrollView> tags use it automatically.
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef } from 'react';
import {
  Keyboard,
  ScrollView,
  TextInput,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewProps,
} from 'react-native';

const GAP = 24; // space left between the input and the top of the keyboard

/** Same instance type as ScrollView, so `useRef<ScrollView>()` keeps working after the swap. */
export type KeyboardAwareScrollView = ScrollView;

export const KeyboardAwareScrollView = forwardRef<ScrollView, ScrollViewProps>(
  function KeyboardAwareScrollView({ onScroll, scrollEventThrottle, ...props }, ref) {
    const scrollRef = useRef<ScrollView>(null);
    useImperativeHandle(ref, () => scrollRef.current as ScrollView);

    const offsetY = useRef(0);
    const keyboardTop = useRef<number | null>(null);
    const lastFocused = useRef<unknown>(null);

    const reveal = useCallback(() => {
      const kbTop = keyboardTop.current;
      const input = TextInput.State.currentlyFocusedInput?.() as any;
      if (kbTop == null || !input?.measureInWindow) return;
      input.measureInWindow((_x: number, y: number, _w: number, h: number) => {
        const overlap = y + h + GAP - kbTop;
        if (overlap > 0) {
          scrollRef.current?.scrollTo({ y: offsetY.current + overlap, animated: true });
        } else if (y < GAP * 2) {
          // Field is hidden above the visible area (e.g. after scrolling down): bring it back.
          scrollRef.current?.scrollTo({ y: Math.max(0, offsetY.current + y - GAP * 3), animated: true });
        }
      });
    }, []);

    useEffect(() => {
      let poll: ReturnType<typeof setInterval> | null = null;

      const show = Keyboard.addListener('keyboardDidShow', (e) => {
        keyboardTop.current = e.endCoordinates.screenY;
        lastFocused.current = TextInput.State.currentlyFocusedInput?.() ?? null;
        // Wait for the screen to finish shrinking before measuring.
        setTimeout(reveal, 80);
        // Moving to the next field keeps the keyboard open, so watch for focus changes.
        if (poll) clearInterval(poll);
        poll = setInterval(() => {
          const now = TextInput.State.currentlyFocusedInput?.() ?? null;
          if (now && now !== lastFocused.current) {
            lastFocused.current = now;
            setTimeout(reveal, 60);
          }
        }, 250);
      });
      const change = Keyboard.addListener('keyboardDidChangeFrame', (e) => {
        if (keyboardTop.current == null) return;
        keyboardTop.current = e.endCoordinates.screenY;
        setTimeout(reveal, 60);
      });
      const hide = Keyboard.addListener('keyboardDidHide', () => {
        keyboardTop.current = null;
        lastFocused.current = null;
        if (poll) { clearInterval(poll); poll = null; }
      });

      return () => {
        show.remove();
        change.remove();
        hide.remove();
        if (poll) clearInterval(poll);
      };
    }, [reveal]);

    const handleScroll = useCallback(
      (e: NativeSyntheticEvent<NativeScrollEvent>) => {
        offsetY.current = e.nativeEvent.contentOffset.y;
        onScroll?.(e);
      },
      [onScroll],
    );

    return (
      <ScrollView
        ref={scrollRef}
        keyboardShouldPersistTaps="handled"
        {...props}
        onScroll={handleScroll}
        scrollEventThrottle={scrollEventThrottle ?? 16}
      />
    );
  },
);
