// Bottom tabs: Home (which becomes your night when you're in one), Friends, Activity, Profile.
// The tab bar puts a red SOS button in the exact middle (see GlassTabBar).
import type { SymbolViewProps } from 'expo-symbols';
import { Tabs } from 'expo-router';

import { AppHeader } from '@/components/app-header';
import { GlassTabBar } from '@/components/glass-tab-bar';
import { Icon } from '@/components/icon';
import { ActivityProvider, useActivity } from '@/features/activity/activity-provider';
import { badgeLabel } from '@/features/activity/format';
import { useTheme } from '@/hooks/use-theme';

/** Outline icon normally, filled when the tab is selected. */
function tabIcon(name: SymbolViewProps['name'], selected: SymbolViewProps['name']) {
  function TabIcon({ focused }: { focused: boolean }) {
    return <Icon name={focused ? selected : name} size={24} color={focused ? 'primaryText' : 'textSecondary'} />;
  }
  return TabIcon;
}

function TabsWithBadge() {
  const theme = useTheme();
  const { unseen } = useActivity();
  const badge = badgeLabel(unseen);
  return (
    <Tabs
      tabBar={(props) => <GlassTabBar {...props} />}
      screenOptions={{
        header: ({ options, route }) => <AppHeader title={options.title ?? route.name} />,
        // The sky behind each tab screen runs up behind the header (see Screen's `sky`).
        headerTransparent: true,
        sceneStyle: { backgroundColor: theme.background },
      }}>
      <Tabs.Screen name="index" options={{ title: 'Home', tabBarIcon: tabIcon('house', 'house.fill') }} />
      <Tabs.Screen name="friends" options={{ title: 'Friends', tabBarIcon: tabIcon('person.2', 'person.2.fill') }} />
      <Tabs.Screen
        name="activity"
        options={{
          title: 'Activity',
          tabBarIcon: tabIcon('bell', 'bell.fill'),
          tabBarBadge: badge,
          tabBarAccessibilityLabel: badge ? `Activity, ${unseen} new` : 'Activity',
        }}
      />
      <Tabs.Screen name="settings" options={{ title: 'Profile', tabBarIcon: tabIcon('person.crop.circle', 'person.crop.circle.fill') }} />
    </Tabs>
  );
}

export default function TabsLayout() {
  return (
    <ActivityProvider>
      <TabsWithBadge />
    </ActivityProvider>
  );
}
