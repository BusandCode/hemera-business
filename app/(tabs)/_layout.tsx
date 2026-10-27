import { Redirect, Tabs } from 'expo-router';
import { View, ActivityIndicator, StyleSheet } from 'react-native';
import { useAuth } from '../../src/context/AuthContext';
import { SplashScreenView } from '../../src/components/SplashScreenView';
import { VendorTabBar } from '../../src/components/VendorTabBar';

export default function TabsLayout() {
  const { session, vendor, loading, vendorLoading, accountSuspended } = useAuth();

  if (loading) return <SplashScreenView />;
  if (!session) return <Redirect href={'/(auth)/sign-in' as any} />;

  if (vendorLoading && !vendor) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color="#E23A2E" />
      </View>
    );
  }

  // Suspended / deleted by Hemera: the "Account suspended" screen covers the app.
  if (accountSuspended) return <View style={styles.center} />;

  if (session && !vendor && !vendorLoading) {
    return <Redirect href={'/(auth)/register' as any} />;
  }

  // Pending vendors land on the tabs. Individual screens disable actions.
  return (
    <Tabs
      screenOptions={{ headerShown: false }}
      tabBar={() => <VendorTabBar />}
    >
      <Tabs.Screen name="index" />
      <Tabs.Screen name="orders" />
      <Tabs.Screen name="services" />
      <Tabs.Screen name="earnings" />
      <Tabs.Screen name="profile" />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F5F3EE' },
});
