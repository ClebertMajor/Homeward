// "Your location" card on the session screen: state, who can see you, and controls.
// While sharing (and nothing's wrong) it's a slim bar: who can see you + one-tap Stop
// (CLAUDE.md: always show who can see you; stop sharing stays one tap). Tap it for the
// full card with Pause.
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Button } from '@/components/button';
import { Icon } from '@/components/icon';
import { ThemedText } from '@/components/themed-text';
import { Radius, Spacing, TapTarget } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { LocationSharingState } from '@/services';

import { useLocationSharing } from './location-sharing-provider';
import { formatAge, whoCanSeeYou } from './sharing';

type Props = {
  sessionId: string;
  /** Your state as the server last reported it. */
  state: LocationSharingState;
  /** Names of everyone else in tonight (they're who can see you). */
  viewerNames: string[];
  /** Called after any change so the screen can reload. */
  onChanged: () => void;
};

export function YourLocationCard({ sessionId, state, viewerNames, onChanged }: Props) {
  const theme = useTheme();
  const sharing = useLocationSharing();
  const [busy, setBusy] = useState<'start' | 'pause' | 'stop' | null>(null);
  const [expanded, setExpanded] = useState(false);

  // The phone's own view wins right after a tap, before the screen reloads.
  const phoneSharing = sharing.sharingSessionIds.includes(sessionId);
  const effective: LocationSharingState = state === 'sharing' && !phoneSharing ? 'paused' : state;

  async function act(key: 'start' | 'pause' | 'stop', action: () => Promise<unknown>) {
    setBusy(key);
    try {
      await action();
    } finally {
      setBusy(null);
      onChanged();
    }
  }

  const content = (() => {
    switch (effective) {
      case 'sharing':
        return {
          icon: 'location.fill' as const,
          color: 'success' as const,
          title: 'You’re sharing your location',
          lines: [
            whoCanSeeYou(viewerNames),
            sharing.problem ??
              (sharing.lastSentAt
                ? `Last sent ${formatAge(sharing.lastSentAt)}. Updates while the app is open.`
                : 'Getting your location… Updates while the app is open.'),
          ],
        };
      case 'paused':
        return {
          icon: 'pause.circle.fill' as const,
          color: 'textSecondary' as const,
          title: 'Sharing is paused',
          lines: ['Nobody can see where you are. The group can see that you paused.'],
        };
      default:
        return {
          icon: 'location.slash' as const,
          color: 'textSecondary' as const,
          title: 'Your location is off',
          lines: ['If you share, only people who joined tonight can see it. It’s deleted when the night ends.'],
        };
    }
  })();

  if (effective === 'sharing' && !expanded && !sharing.problem) {
    return (
      <View style={[styles.bar, { backgroundColor: theme.surface }]}>
        <Pressable
          onPress={() => setExpanded(true)}
          accessibilityRole="button"
          accessibilityLabel={`You’re sharing your location. ${whoCanSeeYou(viewerNames)}`}
          accessibilityHint="Shows more, including pause"
          style={styles.barText}>
          <Icon name="location.fill" size={20} color="success" />
          <ThemedText type="smallBold" numberOfLines={2} style={styles.flex}>
            {whoCanSeeYou(viewerNames)}
          </ThemedText>
        </Pressable>
        <Pressable
          onPress={() => void act('stop', () => sharing.stop(sessionId))}
          disabled={busy === 'stop'}
          accessibilityRole="button"
          accessibilityLabel="Stop sharing"
          hitSlop={8}
          style={({ pressed }) => [styles.stop, { backgroundColor: theme.surfaceRaised, opacity: pressed || busy === 'stop' ? 0.6 : 1 }]}>
          <ThemedText type="smallBold" themeColor="dangerText">
            Stop
          </ThemedText>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={[styles.card, { backgroundColor: theme.surface }]}>
      <View style={styles.header} accessible accessibilityLabel={[content.title, ...content.lines].join('. ')}>
        <Icon name={content.icon} size={28} color={content.color} />
        <View style={styles.text}>
          <ThemedText type="heading">{content.title}</ThemedText>
          {content.lines.map((line) => (
            <ThemedText key={line} themeColor={line === sharing.problem ? 'dangerText' : 'textSecondary'}>
              {line}
            </ThemedText>
          ))}
        </View>
      </View>

      {effective === 'sharing' ? (
        <View style={styles.actions}>
          <Button
            label="Pause"
            icon="pause.fill"
            variant="secondary"
            busy={busy === 'pause'}
            onPress={() => void act('pause', () => sharing.pause(sessionId))}
            accessibilityHint="Hides your location until you resume"
          />
          <Button
            label="Stop sharing"
            icon="location.slash.fill"
            variant="dangerQuiet"
            busy={busy === 'stop'}
            onPress={() => void act('stop', () => sharing.stop(sessionId))}
          />
        </View>
      ) : (
        <Button
          label={effective === 'paused' ? 'Resume sharing' : 'Share my location'}
          icon="location.fill"
          busy={busy === 'start'}
          onPress={() => void act('start', () => sharing.start(sessionId))}
          accessibilityHint="Only people who joined tonight can see it"
        />
      )}
      {effective === 'sharing' && expanded ? (
        <Button label="Show less" variant="secondary" onPress={() => setExpanded(false)} />
      ) : null}
      {effective === 'paused' ? (
        <Button
          label="Turn sharing off"
          variant="secondary"
          busy={busy === 'stop'}
          onPress={() => void act('stop', () => sharing.stop(sessionId))}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: Spacing.three, padding: Spacing.four, borderRadius: Radius.lg },
  header: { flexDirection: 'row', gap: Spacing.three, alignItems: 'flex-start' },
  text: { flex: 1, gap: Spacing.one },
  actions: { gap: Spacing.two },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.two,
    paddingLeft: Spacing.three,
    paddingRight: Spacing.two,
    paddingVertical: Spacing.two,
    borderRadius: Radius.lg,
    minHeight: TapTarget,
  },
  barText: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: Spacing.two, minHeight: TapTarget - 16 },
  flex: { flex: 1 },
  stop: { minHeight: TapTarget - 16, paddingHorizontal: Spacing.three, borderRadius: Radius.pill, justifyContent: 'center' },
});
