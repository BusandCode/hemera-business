// Saves this phone for push once the partner is signed in, and opens the notice when a
// push is tapped (also when the tap started the app).
import { useEffect } from 'react';
import { useRouter } from 'expo-router';
import * as Notifications from 'expo-notifications';

import { useAuth } from '../context/AuthContext';
import { registerPartnerPush } from '../lib/pushNotifications';

let lastOpened = '';   // the same tap is never opened twice

export function PushRegistrar() {
  const { session, vendor } = useAuth();
  const router = useRouter();
  const userId = session?.user.id;
  const vendorId = vendor?.id;

  useEffect(() => {
    if (!userId || !vendorId) return;
    registerPartnerPush().catch((e: unknown) => console.warn('[Push] registration failed:', e));
  }, [userId, vendorId]);

  useEffect(() => {
    if (!userId) return;
    const open = (response: Notifications.NotificationResponse | null) => {
      if (!response) return;
      const key = response.notification.request.identifier;
      if (key && key === lastOpened) return;
      lastOpened = key;
      const data: any = response.notification.request.content.data ?? {};
      const id = data.notification_id ? String(data.notification_id) : '';
      setTimeout(() => {
        if (id) router.push({ pathname: '/notification-details', params: { id } } as any);
        else router.push('/notifications' as any);
      }, 300);
    };
    Notifications.getLastNotificationResponseAsync().then(open).catch(() => {});
    const sub = Notifications.addNotificationResponseReceivedListener(open);
    return () => sub.remove();
  }, [userId, router]);

  return null;
}
