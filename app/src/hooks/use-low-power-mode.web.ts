// Web dev preview only (never shipped): expo-battery's Low Power Mode listener doesn't exist
// in browsers and crashes the app at startup, so the preview always reports "off".
export function useLowPowerMode(): boolean {
  return false;
}
