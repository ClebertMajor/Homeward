// One-tap 911 and campus security. 911 is always shown, whatever the campus.
import { Alert, Linking, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { AppInfo } from '@/config/app-info';
import { Spacing } from '@/constants/theme';
import type { Campus } from '@/services';

import { telUrl } from './format';

function call(phone: string) {
  void Linking.openURL(telUrl(phone)).catch(() =>
    Alert.alert('Couldn’t start the call', `Dial ${phone} from your phone app.`),
  );
}

export function EmergencyCalls({ campus }: { campus: Campus | null }) {
  return (
    <View style={styles.wrap}>
      <Button label="Call 911" icon="phone.fill" variant="danger" onPress={() => call('911')} />
      {campus ? (
        <Button
          label={`Call ${campus.security_phone_label}`}
          icon="phone"
          variant="dangerQuiet"
          onPress={() => call(campus.security_phone)}
        />
      ) : null}
      <ThemedText type="small" themeColor="textSecondary">
        {AppInfo.displayName} lets your friends know you need them. It doesn’t contact 911 for you. If you’re in danger, call 911.
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: Spacing.two },
});
