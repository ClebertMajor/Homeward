// Web dev preview only (never shipped): react-native-web's Alert.alert does nothing, so
// confirmations ("Cancel plan?", "Leave this night?") and action menus never appeared.
// This maps them onto the browser's own dialogs.
import { Alert, type AlertButton } from 'react-native';

declare const window: {
  alert: (text: string) => void;
  confirm: (text: string) => boolean;
  prompt: (text: string) => string | null;
};

Alert.alert = (title: string, message?: string, buttons?: AlertButton[]) => {
  const text = message ? `${title}\n\n${message}` : title;
  const list = buttons ?? [];
  const cancel = list.find((b) => b.style === 'cancel');
  const actions = list.filter((b) => b !== cancel);

  if (actions.length <= 1 && !cancel) {
    window.alert(text);
    actions[0]?.onPress?.();
    return;
  }
  if (actions.length === 1) {
    if (window.confirm(text)) actions[0]?.onPress?.();
    else cancel?.onPress?.();
    return;
  }
  if (actions.length === 0) {
    window.alert(text);
    cancel?.onPress?.();
    return;
  }
  const menu = actions.map((b, i) => `${i + 1}. ${b.text ?? ''}`).join('\n');
  const answer = window.prompt(`${text}\n\n${menu}\n\nType a number (or Cancel):`);
  const picked = answer ? actions[Number(answer.trim()) - 1] : undefined;
  if (picked) picked.onPress?.();
  else cancel?.onPress?.();
};
