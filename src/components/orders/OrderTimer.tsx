// Live timers and hints on the order screen:
//  - E-Chop new order: "Accept within 11:42" (the order is cancelled when it reaches 0).
//  - E-Chop preparing: "Preparing for 12 min · target 40 min".
//  - E-Wash accepted: Hemera's rider is bringing the laundry.
//  - Timed out: why the order was cancelled.
// The time limits come from the admin Pricing settings.
import { useEffect, useState, type ReactNode } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Feather } from '@expo/vector-icons';

import { supabase } from '../../lib/supabase';
import { foodColors } from '../../constants/foodColors';
import { fonts } from '../../constants/typography';
import { ms } from '../../utils/responsive';
import { toStage } from './statusFlow';

let cachedLimits: { accept: number; prep: number } | null = null;

function useLimits() {
  const [limits, setLimits] = useState(cachedLimits ?? { accept: 12, prep: 40 });
  useEffect(() => {
    if (cachedLimits) return;
    supabase
      .from('pricing_settings')
      .select('key, value')
      .in('key', ['echop_accept_minutes', 'echop_prep_minutes'])
      .then(({ data }: { data: unknown }) => {
        const map = new Map(((data ?? []) as { key: string; value: unknown }[]).map((r) => [r.key, Number(r.value)]));
        const next = {
          accept: Number.isFinite(map.get('echop_accept_minutes')) ? (map.get('echop_accept_minutes') as number) : 12,
          prep: Number.isFinite(map.get('echop_prep_minutes')) ? (map.get('echop_prep_minutes') as number) : 40,
        };
        cachedLimits = next;
        setLimits(next);
      });
  }, []);
  return limits;
}

function useNow(active: boolean) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active]);
  return now;
}

const mmss = (ms_: number) => {
  const s = Math.max(0, Math.floor(ms_ / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

type Props = {
  orderType?: string | null;
  status?: string | null;
  createdAt?: string | null;
  acceptedAt?: string | null;
  preparingAt?: string | null;
};

export function OrderTimer({ orderType, status, createdAt, acceptedAt, preparingAt }: Props) {
  const limits = useLimits();
  const raw = String(status ?? '').toLowerCase();
  const stage = toStage(status);
  const isEchop = orderType === 'echop';
  const counting = isEchop && (stage === 'new' || stage === 'accepted' || stage === 'preparing');
  const now = useNow(counting);

  if (raw === 'timed_out') {
    return (
      <Banner tone="error" icon="clock">
        This order was not accepted within {limits.accept} minutes, so it was cancelled and the customer refunded.
      </Banner>
    );
  }

  if (isEchop && stage === 'new' && createdAt) {
    const left = new Date(createdAt).getTime() + limits.accept * 60_000 - now;
    return left > 0 ? (
      <Banner tone={left < 5 * 60_000 ? 'warn' : 'info'} icon="clock">
        Accept within <Text style={styles.strong}>{mmss(left)}</Text> or the order will be cancelled.
      </Banner>
    ) : (
      <Banner tone="error" icon="clock">Time is up. This order is being cancelled.</Banner>
    );
  }

  if (isEchop && (stage === 'accepted' || stage === 'preparing')) {
    const start = preparingAt ?? acceptedAt;
    if (!start) return null;
    const mins = Math.floor((now - new Date(start).getTime()) / 60_000);
    const late = mins >= limits.prep;
    return (
      <Banner tone={late ? 'warn' : 'info'} icon="activity">
        {stage === 'preparing' ? 'Preparing' : 'Accepted'} {Math.max(0, mins)} min ago · aim to be ready within {limits.prep} min
        {late ? '. Hemera has been told it is running late.' : '.'}
      </Banner>
    );
  }

  if (!isEchop && stage === 'accepted') {
    return (
      <Banner tone="info" icon="truck">
        Hemera's rider is collecting the laundry from the customer and will bring it to you. You can start once it arrives.
      </Banner>
    );
  }

  return null;
}

function Banner({
  tone,
  icon,
  children,
}: {
  tone: 'info' | 'warn' | 'error';
  icon: keyof typeof Feather.glyphMap;
  children: ReactNode;
}) {
  const colors = {
    info: { bg: 'rgba(52,199,89,0.10)', fg: foodColors.success },
    warn: { bg: 'rgba(255,149,0,0.12)', fg: '#B86E00' },
    error: { bg: 'rgba(255,59,48,0.10)', fg: '#D7261C' },
  }[tone];
  return (
    <View style={[styles.banner, { backgroundColor: colors.bg }]}>
      <Feather name={icon} size={ms(15)} color={colors.fg} />
      <Text style={styles.text}>{children}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: ms(8),
    padding: ms(12),
    borderRadius: ms(12),
    marginBottom: ms(12),
  },
  text: { flex: 1, fontSize: ms(12.5), fontFamily: fonts.poppins.medium, color: foodColors.textPrimary },
  strong: { fontFamily: fonts.poppins.bold },
});
