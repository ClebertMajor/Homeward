import { StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { AppInfo } from '@/config/app-info';

export default function HomeScreen() {
  return (
    <SafeAreaView style={styles.container}>
      <ThemedText type="subtitle" accessibilityRole="header">
        {AppInfo.displayName}
      </ThemedText>
      <ThemedText>Setup is working. Features coming in M1.</ThemedText>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 24, gap: 12, justifyContent: 'center' },
});
