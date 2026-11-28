import * as Notifications from 'expo-notifications';
import { DarkTheme, DefaultTheme, router, Stack, ThemeProvider, type Theme as NavTheme } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useMemo } from 'react';
import { Appearance, StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import '@/components/alert-polyfill';
import { Colors } from '@/constants/theme';
import { AuthProvider, useAuth } from '@/features/auth/auth-provider';
import { registerForPush } from '@/features/checkins/push';
import { configureReminderDisplay, sessionIdFrom } from '@/features/checkins/reminders';
import { LocationSharingProvider } from '@/features/location/location-sharing-provider';
import { sosIdFromData } from '@/features/sos/format';
import { SosAlarm } from '@/features/sos/sos-alarm';
import { SosProvider } from '@/features/sos/sos-provider';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useTheme } from '@/hooks/use-theme';
import { api } from '@/services';

void SplashScreen.preventAutoHideAsync();
configureReminderDisplay();

function RootNavigator() {
  const { status } = useAuth();
  const theme = useTheme();

  useEffect(() => {
    if (status !== 'loading') void SplashScreen.hideAsync();
  }, [status]);

  // Once signed in, tell the server where to push alerts (only if notifications are allowed).
  useEffect(() => {
    if (status === 'ready') void registerForPush(api);
  }, [status]);

  // Tapping an SOS alert opens the SOS; a check-in reminder or alert opens its night.
  useEffect(() => {
    if (status !== 'ready') return;
    const open = (response: Notifications.NotificationResponse | null) => {
      const sosId = response ? sosIdFromData(response.notification.request.content.data) : null;
      if (sosId) {
        router.push({ pathname: '/sos/[id]', params: { id: sosId } });
        return;
      }
      const sessionId = response ? sessionIdFrom(response) : null;
      if (sessionId) router.push({ pathname: '/sessions/[id]', params: { id: sessionId } });
    };
    let sub: { remove: () => void } | null = null;
    try {
      void Notifications.getLastNotificationResponseAsync().then(open, () => undefined);
      sub = Notifications.addNotificationResponseReceivedListener(open);
    } catch {
      // Not available in the web preview.
    }
    return () => sub?.remove();
  }, [status]);

  // Each screen is reachable only in the matching auth state; Expo Router
  // redirects automatically when the state changes.
  return (
    <>
      <Stack
        screenOptions={{
          headerShown: false,
          headerStyle: { backgroundColor: theme.background },
          headerTintColor: theme.primaryText,
          headerTitleStyle: { color: theme.text },
          headerLargeTitleStyle: { color: theme.text },
          headerShadowVisible: false,
          headerBackButtonDisplayMode: 'minimal',
          contentStyle: { backgroundColor: theme.background },
        }}>
        <Stack.Protected guard={status === 'signedOut'}>
          <Stack.Screen name="sign-in" />
        </Stack.Protected>
        <Stack.Protected guard={status === 'needsProfile'}>
          <Stack.Screen name="onboarding" />
        </Stack.Protected>
        <Stack.Protected guard={status === 'profileError'}>
          <Stack.Screen name="retry" />
        </Stack.Protected>
        <Stack.Protected guard={status === 'needsPassword'}>
          <Stack.Screen name="set-password" />
        </Stack.Protected>
        <Stack.Protected guard={status === 'ready'}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="join" options={{ headerShown: true, title: 'Join with a code', presentation: 'modal' }} />
          <Stack.Screen name="invite/[id]" options={{ headerShown: true, title: 'Invite people', presentation: 'modal' }} />
          <Stack.Screen name="change-password" options={{ headerShown: true, title: 'Change password' }} />
          <Stack.Screen name="sessions/[id]" options={{ headerShown: true, title: '' }} />
          <Stack.Screen name="sos/index" options={{ headerShown: true, title: 'Emergency' }} />
          <Stack.Screen name="sos/[id]" options={{ headerShown: true, title: 'SOS' }} />
          <Stack.Screen name="contacts/index" options={{ headerShown: true, title: 'Emergency contacts' }} />
          <Stack.Screen name="contacts/new" options={{ headerShown: true, title: 'Add a contact', presentation: 'modal' }} />
          <Stack.Screen name="contacts/[id]" options={{ headerShown: true, title: '' }} />
          <Stack.Screen name="home-place" options={{ headerShown: true, title: 'Your Home' }} />
          <Stack.Screen name="my-phone" options={{ headerShown: true, title: 'Your phone number' }} />
          <Stack.Screen
            name="plans/new"
            options={{ headerShown: true, title: 'Plan a night', presentation: 'modal' }}
          />
        </Stack.Protected>
        {/* An emergency contact's SOS link works signed in or out (the token is the key).
            Not while loading: then it would be the only screen allowed, and the app would
            open on it at launch instead of waiting for sign-in to load. Declared last so it's
            never the first choice for signed-in or signed-out people either. */}
        <Stack.Protected guard={status !== 'loading'}>
          <Stack.Screen name="track/[token]" options={{ headerShown: true, title: 'SOS' }} />
        </Stack.Protected>
      </Stack>
      {/* An SOS arriving while the app is open takes over the screen until you open it. */}
      {status === 'ready' ? <SosAlarm /> : null}
    </>
  );
}

export default function RootLayout() {
  const scheme = useColorScheme();
  const navTheme = useMemo<NavTheme>(() => {
    const base = scheme === 'dark' ? DarkTheme : DefaultTheme;
    const c = scheme === 'dark' ? Colors.dark : Colors.light;
    return {
      ...base,
      colors: {
        ...base.colors,
        primary: c.primaryText,
        background: c.background,
        card: c.background,
        text: c.text,
        border: c.border,
        notification: c.danger,
      },
    };
  }, [scheme]);

  // Native pieces (alerts, action sheets, keyboards) follow the same day/night look as the app.
  useEffect(() => {
    try {
      Appearance.setColorScheme(scheme);
    } catch {
      // Not supported in the web preview.
    }
  }, [scheme]);

  return (
    // Gesture root is needed by the night screen's bottom sheet.
    <GestureHandlerRootView style={styles.root}>
      <ThemeProvider value={navTheme}>
        <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
        <AuthProvider>
          <LocationSharingProvider>
            <SosProvider>
              <RootNavigator />
            </SosProvider>
          </LocationSharingProvider>
        </AuthProvider>
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});
