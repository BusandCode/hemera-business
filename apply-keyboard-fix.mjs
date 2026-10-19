// Hemera Business: keep text boxes above the keyboard on every screen (iPhone and Android).
// Run from the ROOT of hemera-vendor (the folder with package.json):
//   node apply-keyboard-fix.mjs
// It edits only the keyboard lines inside each screen (your other changes are kept),
// skips anything it doesn't recognise, and backs up every file it changes.
import { mkdirSync, writeFileSync, existsSync, readFileSync, copyFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

if (!existsSync('package.json') || !existsSync(join('app', 'products'))) {
  console.error('Run this from the root of hemera-vendor (the folder with package.json and app/products).');
  process.exit(1);
}

const COMPONENT_PATH = 'src/components/KeyboardAwareScrollView.tsx';
const COMPONENT = "// A ScrollView that keeps the text box you are typing in above the keyboard.\n//\n// Use it inside <KeyboardAvoidingView behavior=\"padding\"> (which shrinks the screen by the\n// part the keyboard covers, on both iPhone and Android). This component then scrolls the\n// focused input into view when the keyboard opens and when you move to another field.\n// Screens import it as `ScrollView`, so their existing <ScrollView> tags use it automatically.\nimport { forwardRef, useCallback, useEffect, useImperativeHandle, useRef } from 'react';\nimport {\n  Keyboard,\n  ScrollView,\n  TextInput,\n  type NativeScrollEvent,\n  type NativeSyntheticEvent,\n  type ScrollViewProps,\n} from 'react-native';\n\nconst GAP = 24; // space left between the input and the top of the keyboard\n\n/** Same instance type as ScrollView, so `useRef<ScrollView>()` keeps working after the swap. */\nexport type KeyboardAwareScrollView = ScrollView;\n\nexport const KeyboardAwareScrollView = forwardRef<ScrollView, ScrollViewProps>(\n  function KeyboardAwareScrollView({ onScroll, scrollEventThrottle, ...props }, ref) {\n    const scrollRef = useRef<ScrollView>(null);\n    useImperativeHandle(ref, () => scrollRef.current as ScrollView);\n\n    const offsetY = useRef(0);\n    const keyboardTop = useRef<number | null>(null);\n    const lastFocused = useRef<unknown>(null);\n\n    const reveal = useCallback(() => {\n      const kbTop = keyboardTop.current;\n      const input = TextInput.State.currentlyFocusedInput?.() as any;\n      if (kbTop == null || !input?.measureInWindow) return;\n      input.measureInWindow((_x: number, y: number, _w: number, h: number) => {\n        const overlap = y + h + GAP - kbTop;\n        if (overlap > 0) {\n          scrollRef.current?.scrollTo({ y: offsetY.current + overlap, animated: true });\n        } else if (y < GAP * 2) {\n          // Field is hidden above the visible area (e.g. after scrolling down): bring it back.\n          scrollRef.current?.scrollTo({ y: Math.max(0, offsetY.current + y - GAP * 3), animated: true });\n        }\n      });\n    }, []);\n\n    useEffect(() => {\n      let poll: ReturnType<typeof setInterval> | null = null;\n\n      const show = Keyboard.addListener('keyboardDidShow', (e) => {\n        keyboardTop.current = e.endCoordinates.screenY;\n        lastFocused.current = TextInput.State.currentlyFocusedInput?.() ?? null;\n        // Wait for the screen to finish shrinking before measuring.\n        setTimeout(reveal, 80);\n        // Moving to the next field keeps the keyboard open, so watch for focus changes.\n        if (poll) clearInterval(poll);\n        poll = setInterval(() => {\n          const now = TextInput.State.currentlyFocusedInput?.() ?? null;\n          if (now && now !== lastFocused.current) {\n            lastFocused.current = now;\n            setTimeout(reveal, 60);\n          }\n        }, 250);\n      });\n      const change = Keyboard.addListener('keyboardDidChangeFrame', (e) => {\n        if (keyboardTop.current == null) return;\n        keyboardTop.current = e.endCoordinates.screenY;\n        setTimeout(reveal, 60);\n      });\n      const hide = Keyboard.addListener('keyboardDidHide', () => {\n        keyboardTop.current = null;\n        lastFocused.current = null;\n        if (poll) { clearInterval(poll); poll = null; }\n      });\n\n      return () => {\n        show.remove();\n        change.remove();\n        hide.remove();\n        if (poll) clearInterval(poll);\n      };\n    }, [reveal]);\n\n    const handleScroll = useCallback(\n      (e: NativeSyntheticEvent<NativeScrollEvent>) => {\n        offsetY.current = e.nativeEvent.contentOffset.y;\n        onScroll?.(e);\n      },\n      [onScroll],\n    );\n\n    return (\n      <ScrollView\n        ref={scrollRef}\n        keyboardShouldPersistTaps=\"handled\"\n        {...props}\n        onScroll={handleScroll}\n        scrollEventThrottle={scrollEventThrottle ?? 16}\n      />\n    );\n  },\n);\n";
const SCROLL_SCREENS = {
 "app/request-payout.tsx": "../src/components/KeyboardAwareScrollView",
 "app/(auth)/register.tsx": "../../src/components/KeyboardAwareScrollView",
 "app/(auth)/sign-in.tsx": "../../src/components/KeyboardAwareScrollView",
 "app/edit-business.tsx": "../src/components/KeyboardAwareScrollView",
 "app/store/index.tsx": "../../src/components/KeyboardAwareScrollView",
 "app/products/new.tsx": "../../src/components/KeyboardAwareScrollView",
 "app/security.tsx": "../src/components/KeyboardAwareScrollView",
 "app/add-bank-account.tsx": "../src/components/KeyboardAwareScrollView",
 "src/components/LockScreen.tsx": "./KeyboardAwareScrollView"
};
const BEHAVIOR_ONLY = ["app/live-chat.tsx", "src/components/ResetPinFlow.tsx"];

const backupDir = join('.update-backup', new Date().toISOString().replace(/[:.]/g, '-'));
const backup = (path) => {
  const b = join(backupDir, path);
  mkdirSync(dirname(b), { recursive: true });
  copyFileSync(path, b);
};
let changed = 0;

// 1) The shared scroll view
if (!existsSync(COMPONENT_PATH) || readFileSync(COMPONENT_PATH, 'utf8') !== COMPONENT) {
  if (existsSync(COMPONENT_PATH)) backup(COMPONENT_PATH);
  mkdirSync(dirname(COMPONENT_PATH), { recursive: true });
  writeFileSync(COMPONENT_PATH, COMPONENT);
  console.log('  saved    ' + COMPONENT_PATH);
  changed++;
} else console.log('  same     ' + COMPONENT_PATH);

// Make KeyboardAvoidingView push content up on Android as well as iPhone.
const fixBehavior = (src) =>
  src
    .replace(/behavior=\{\s*Platform\.OS\s*===\s*['"]ios['"]\s*\?\s*['"]padding['"]\s*:\s*(?:undefined|['"]height['"]|['"]position['"])\s*\}/g, 'behavior="padding"')
    .replace(/behavior=\{\s*Platform\.OS\s*===\s*['"]android['"]\s*\?\s*(?:undefined|['"]height['"])\s*:\s*['"]padding['"]\s*\}/g, 'behavior="padding"');

function patch(path, importPath) {
  if (!existsSync(path)) { console.log('  missing  ' + path + ' (skipped)'); return; }
  const before = readFileSync(path, 'utf8');
  let src = fixBehavior(before);

  if (importPath && !src.includes('KeyboardAwareScrollView')) {
    // Take ScrollView from our keyboard-aware component instead of react-native.
    // Every <ScrollView> on the screen then keeps the focused input above the keyboard.
    const rn = src.match(/import\s*\{([^}]*)\}\s*from\s*['"]react-native['"];?/);
    const names = rn ? rn[1].split(',').map((n) => n.trim()).filter(Boolean) : [];
    if (!rn || !names.includes('ScrollView')) {
      console.log('  note     ' + path + ' (no ScrollView import found; keyboard padding fixed only)');
    } else {
      const rest = names.filter((n) => n !== 'ScrollView');
      const rebuilt =
        `import {\n  ${rest.join(', ')},\n} from 'react-native';\n` +
        `import { KeyboardAwareScrollView as ScrollView } from '${importPath}';`;
      src = src.replace(rn[0], rebuilt);
    }
  }

  if (src === before) { console.log('  same     ' + path); return; }
  backup(path);
  writeFileSync(path, src);
  console.log('  updated  ' + path);
  changed++;
}

for (const [path, importPath] of Object.entries(SCROLL_SCREENS)) patch(path, importPath);
for (const path of BEHAVIOR_ONLY) patch(path, null);

console.log(`\nDone: ${changed} file(s) changed.`);
if (changed) console.log(`Old versions are saved in ${backupDir}`);
