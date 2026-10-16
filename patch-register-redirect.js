const fs = require('fs');
const p = 'app/(auth)/register.tsx';
let s = fs.readFileSync(p, 'utf8');

s = s.replace(
  `  const hasRedirected = useRef(false);
  useEffect(() => {
    if (hasRedirected.current) return;
    if (session && step === 'form') {
      hasRedirected.current = true;
      router.replace('/(tabs)' as any);
    }
  }, [session, step, router]);`,
  `  const hasRedirected = useRef(false);
  useEffect(() => {
    if (hasRedirected.current) return;
    if (vendor && session && step === 'form') {
      hasRedirected.current = true;
      router.replace('/(tabs)' as any);
    }
  }, [vendor, session, step, router]);`
);

s = s.replace(
  "const { signUp, verifyOtp, resendOtp, session } = useAuth();",
  "const { signUp, verifyOtp, resendOtp, session, vendor } = useAuth();"
);

fs.writeFileSync(p, s);
console.log('register redirect patched');
