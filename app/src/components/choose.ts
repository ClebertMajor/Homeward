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

/** Yes/no confirmation for anything destructive. */
export function confirm(title: string, message: string, actionLabel: string, onConfirm: () => void): void {
  Alert.alert(title, message, [
    { text: 'Cancel', style: 'cancel' },
    { text: actionLabel, style: 'destructive', onPress: onConfirm },
  ]);
}
