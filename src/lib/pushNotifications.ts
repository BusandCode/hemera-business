// Phone push for Hemera Business (partners).
// After sign-in the phone's push address is saved for this partner, so new orders, reminders
// and timeouts reach the phone even when the app is closed. Order alerts play the "new order" sound.
import { Platform } from 'react-native';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Notifications from 'expo-notifications';

import { supabase } from './supabase';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: true,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

function isPushSupported(): boolean {
  if (Platform.OS !== 'ios' && Platform.OS !== 'android') return false;
  // Expo Go on Android can't receive remote push.
  if (Platform.OS === 'android' && Constants.executionEnvironment === ExecutionEnvironment.StoreClient) return false;
  return true;
}

function getProjectId(): string | undefined {
  return (Constants.expoConfig as any)?.extra?.eas?.projectId ?? (Constants as any).easConfig?.projectId;
}

// Order alerts use this channel. Its sound is fixed when the phone first creates it, so it is only
// created by an app BUILD that contains the sound (first launch of a new build, before any update),
// or kept if it already exists. Until then alerts use the phone's normal notification sound.
const ORDER_CHANNEL = 'new_orders_v2';

function isFreshBuildLaunch(): boolean {
  try {
    const Updates = require('expo-updates');
    return Updates?.isEmbeddedLaunch !== false;
  } catch {
    return true;
  }
}

async function setUpChannels() {
  if (Platform.OS !== 'android') return;
  const existing = await Notifications.getNotificationChannelAsync(ORDER_CHANNEL).catch(() => null);
  if (existing || isFreshBuildLaunch()) await Notifications.setNotificationChannelAsync(ORDER_CHANNEL, {
    name: 'New orders',
    description: 'New orders, reminders to accept, and timeouts',
    importance: Notifications.AndroidImportance.MAX,
    sound: 'new_order.wav',
    vibrationPattern: [0, 500, 250, 500, 250, 500],
    enableVibrate: true,
    lightColor: '#E23A2E',
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
    bypassDnd: true,
  });
  // Older order channel (made by builds without the sound) is removed so there's one "New orders".
  if (existing || isFreshBuildLaunch()) await Notifications.deleteNotificationChannelAsync('new_orders').catch(() => {});
  await Notifications.setNotificationChannelAsync('default', {
    name: 'Hemera Business',
    importance: Notifications.AndroidImportance.HIGH,
    sound: 'default',
    vibrationPattern: [0, 250, 250, 250],
    lightColor: '#E23A2E',
  });
}

async function currentToken(askPermission: boolean): Promise<string | null> {
  if (!isPushSupported()) return null;
  let { status } = await Notifications.getPermissionsAsync();
  if (status !== 'granted' && askPermission) status = (await Notifications.requestPermissionsAsync()).status;
  if (status !== 'granted') return null;
  const projectId = getProjectId();
  if (!projectId) throw new Error('Expo project ID is missing from the app configuration.');
  return (await Notifications.getExpoPushTokenAsync({ projectId })).data;
}

export async function registerPartnerPush(): Promise<'registered' | 'permission-denied' | 'unsupported'> {
  if (!isPushSupported()) return 'unsupported';
  await setUpChannels();
  const token = await currentToken(true);
  if (!token) return 'permission-denied';
  const { error } = await supabase.rpc('hemera_register_partner_push', { p_token: token, p_platform: Platform.OS });
  if (error) throw new Error(`Could not save the push token: ${error.message}`);
  return 'registered';
}

/** Call before signing out, while the session is still valid. */
export async function unregisterPartnerPush(): Promise<void> {
  try {
    const token = await currentToken(false);
    if (!token) return;
    await supabase.rpc('hemera_unregister_partner_push', { p_token: token });
  } catch (e) {
    console.warn('[Push] could not remove the push token:', e);
  }
}
