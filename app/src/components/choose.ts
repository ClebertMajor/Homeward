import { ActionSheetIOS, Alert, Platform } from 'react-native';

export type Choice = { label: string; destructive?: boolean; onPress: () => void };

/** Native iOS action sheet (Alert fallback for the web preview). Always includes Cancel. */
export function choose(title: string, choices: Choice[], message?: string): void {
  if (Platform.OS === 'ios') {
    const labels = [...choices.map((c) => c.label), 'Cancel'];
    const destructiveButtonIndex = choices.flatMap((c, i) => (c.destructive ? [i] : []));
    ActionSheetIOS.showActionSheetWithOptions(
      { title, message, options: labels, cancelButtonIndex: choices.length, destructiveButtonIndex },
      (index) => choices[index]?.onPress(),
    );
    return;
  }
  Alert.alert(title, message, [
    ...choices.map((c) => ({ text: c.label, style: c.destructive ? ('destructive' as const) : undefined, onPress: c.onPress })),
    { text: 'Cancel', style: 'cancel' as const },
  ]);
}

/** Like choose(), as a promise: the picked index, or null for Cancel. */
export function pick(title: string, labels: string[], message?: string): Promise<number | null> {
  return new Promise((resolve) => {
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions(
        { title, message, options: [...labels, 'Cancel'], cancelButtonIndex: labels.length },
        (index) => resolve(index < labels.length ? index : null),
      );
      return;
    }
    Alert.alert(
      title,
      message,
      [
        ...labels.map((text, i) => ({ text, onPress: () => resolve(i) })),
        { text: 'Cancel', style: 'cancel' as const, onPress: () => resolve(null) },
      ],
      { cancelable: true, onDismiss: () => resolve(null) },
    );
  });
}

/** Yes/no confirmation for anything destructive. */
export function confirm(title: string, message: string, actionLabel: string, onConfirm: () => void): void {
  Alert.alert(title, message, [
    { text: 'Cancel', style: 'cancel' },
    { text: actionLabel, style: 'destructive', onPress: onConfirm },
  ]);
}
