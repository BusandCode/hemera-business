import { useEffect } from 'react';
import { Stack } from 'expo-router';
import { View, StyleSheet } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import * as SplashScreen from 'expo-splash-screen';
import { useFonts } from 'expo-font';
import { Poppins_400Regular } from '@expo-google-fonts/poppins/400Regular';
import { Poppins_500Medium } from '@expo-google-fonts/poppins/500Medium';
import { Poppins_600SemiBold } from '@expo-google-fonts/poppins/600SemiBold';
import { Poppins_700Bold } from '@expo-google-fonts/poppins/700Bold';
import { Poppins_800ExtraBold } from '@expo-google-fonts/poppins/800ExtraBold';

import { AuthProvider } from '../src/context/AuthContext';
import { LockProvider } from '../src/context/LockContext';
import { LockOverlay } from '../src/components/LockOverlay';
import { AvailabilityProvider } from '../src/context/AvailabilityContext';
import { SplashScreenView, SplashOverlay } from '../src/components/SplashScreenView';
import { OrderAlarm } from '../src/components/OrderAlarm';
import { NavLoading } from '../src/components/NavLoading';
import { PushRegistrar } from '../src/components/PushRegistrar';
import { AccountSuspendedOverlay } from '../src/components/AccountSuspendedOverlay';

SplashScreen.preventAutoHideAsync().catch(() => {});

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    Poppins_400Regular,
    Poppins_500Medium,
    Poppins_600SemiBold,
    Poppins_700Bold,
    Poppins_800ExtraBold,
  });

  useEffect(() => {
    SplashScreen.hideAsync().catch(() => {});
  }, []);

  const fontsReady = fontsLoaded || !!fontError;

  if (!fontsReady) {
    return (
      <View style={styles.root}>
        <SplashScreenView />
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <GestureHandlerRootView style={{ flex: 1 }}>
        <SafeAreaProvider>
          <AuthProvider>
            <LockProvider>
            <AvailabilityProvider>
              <StatusBar style="dark" />
              <Stack
                screenOptions={{
                  headerShown: false,
                  presentation: 'card',
                  animation: 'slide_from_right',
                }}
              >
                <Stack.Screen name="(auth)" />
                <Stack.Screen name="(tabs)" />
              </Stack>
            </AvailabilityProvider>
            <OrderAlarm />
            <NavLoading />
            <LockOverlay />
            <AccountSuspendedOverlay />
            <PushRegistrar />
            </LockProvider>
          </AuthProvider>
        </SafeAreaProvider>
      </GestureHandlerRootView>

      {/* Opening screen: stays for 5 seconds when the app starts, then fades out. */}
      <SplashOverlay minMs={5000} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0B1020' },
});
