# Test demo: workarounds for features that need the paid Apple account

The demo runs in **Expo Go** on iPhone. These features need our own app build (paid Apple
Developer account), so the demo uses a workaround. Each one notes what the real build does.

| Feature | Demo (Expo Go) | Real build |
| --- | --- | --- |
| Push alerts (check-ins, SOS) | Expo's push service through Expo Go's own Apple credentials (`docs/decisions.md`, 2026-11-16) | Same code; upload our APNs key to Expo |
| Time Sensitive alerts (break through Focus) | Probably shown as normal alerts | Time Sensitive entitlement |
| Check in from a notification button | Tapping the alert opens the night, where **I'm OK** is | Notification action, no app open |
| Background location / SOS location with the app closed | Updates while the app is open; screens say how old it is | "Always" location + background updates |
| SOS from a locked phone (Siri, Control Center, Action Button) | **SOS** button on Home and the night's map; optional iOS Shortcut below | App Intents + Control Center control (M8) |
| Sign in with Apple | Email + password (code as fallback) | Sign in with Apple |
| Tappable invite links | Invite codes | Universal links |

## iOS Shortcut that opens the Emergency screen (demo only)

Works only while the dev server is running (`npx expo start --go`), because the link points at it.

1. Start the dev server. Under the QR code it prints a URL like `exp://192.168.1.20:8081`
   (with `--tunnel`, something like `exp://abcd-anonymous-8081.exp.direct`).
2. On the iPhone, open **Shortcuts** → **+** → **Add Action** → **Open URLs**.
3. Enter that URL followed by `/--/sos`, e.g. `exp://192.168.1.20:8081/--/sos`.
4. Name it "SOS". Optional: Settings → Accessibility → Touch → **Back Tap** → Double Tap → SOS,
   or assign it to the Action Button (iPhone 15 Pro and later).

Running it opens Expo Go on the Emergency screen: hold the SOS button, or call 911 / campus police.
The URL changes when the computer's IP changes; update the Shortcut if it stops working.
