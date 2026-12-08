# Spark v0.4.0 Native Mobile APIs

Spark v0.4.0 introduces a standardized **Platform Capability Interface** (`src/capabilities.js`) completely separated from the language parser. Every platform runtime — Headless Node, Standalone Web/PWA, MobileForge Studio, and generated Native iOS SwiftUI — implements the same capability contract.

> **Core Safety Principle:** Spark **never simulates successful hardware access** on unsupported platforms, and **never falls back** to insecure browser storage (`localStorage`) for biometrics or hardware Keychain secrets. Unsupported capabilities always throw a structured `SparkCapabilityError` with `code: "UNSUPPORTED"` that your app can handle cleanly with `try:` / `catch error:`.

---

## 1. Permission Declarations & Capability Detection

Declare required permissions at the top of your `.spark` app. On iOS, `spark build --target ios` automatically maps these to the corresponding `Info.plist` usage description keys (`NSCameraUsageDescription`, `NSLocationWhenInUseUsageDescription`, `NSMicrophoneUsageDescription`, `NSPhotoLibraryUsageDescription`, `NSFaceIDUsageDescription`, `NSMotionUsageDescription`).

```spark
permission camera "Capture photos for your journal."
permission location "Record your GPS coordinates."
permission notifications "Send scheduled reminders."
permission biometrics "Unlock your encrypted notes with Face ID."
permission microphone "Record voice memos."
permission photos "Import images from your photo library."
permission motion "Read device tilt for gameplay."
```

Check capabilities and request permissions at runtime:

```spark
check capability biometrics -> hasBio
request permission notifications -> permStatus
```

---

## 2. Native API Reference

### Camera & Photo Library
```spark
capture photo -> picture
capture photo front -> selfie
capture photo rear -> picture
pick photo -> selectedPhoto
capture video rear -> recording
```
Returns `{ uri, width?, height?, size?, mimeType }`.

### Location & GPS
```spark
get location -> pos
watch location -> pos
stop location
```
Returns `{ latitude, longitude, altitude, accuracy, timestamp }`.
Includes the built-in Haversine helper `distanceKm(lat1, lon1, lat2, lon2)`.
Active `watch location` subscriptions are automatically cancelled when the app enters the background (`rt.background()`) or is disposed (`rt.dispose()`).

### Local Notifications
```spark
notify "Reminder" message "Time to exercise"
schedule notification "Daily Standup" at meetingTime repeat daily
cancel notifications
```
Supported repeat intervals: `hourly`, `daily`, `weekly`.
Handle notification taps with:
```spark
on notification(note):
  toast "Opened {note.title}"
```

#### Remote Push Notification Infrastructure Requirements (Separate from Local Notifications)
Local notifications run entirely on-device with zero backend servers. **Remote push notifications** (Apple Push Notification service / APNs and Firebase Cloud Messaging / FCM) are **not** included in Spark's zero-dependency local runtime because they require external server infrastructure:
1. An **Apple Developer Program** account and APNs `.p8` authentication key (or FCM service account for Android).
2. The **Push Notifications** entitlement (`aps-environment`) enabled on your App ID and provisioning profile.
3. A **backend server** that stores device push tokens securely and signs/dispatches HTTP/2 push payloads to APNs/FCM.
4. A physical iOS device (or Xcode 14+ simulator with `.apns` test payload) to receive remote pushes.

### Haptics & Vibration
```spark
vibrate light
vibrate medium
vibrate heavy
vibrate success
vibrate warning
vibrate error
vibrate selection
```
Maps to `UIImpactFeedbackGenerator`, `UINotificationFeedbackGenerator`, and `UISelectionFeedbackGenerator` on iOS, and `navigator.vibrate(...)` where supported on mobile browsers.

### Biometrics & Hardware Keychain
```spark
authenticate "Unlock Secure Notes" -> isUnlocked
secure save "vault.key" = secretText
secure read "vault.key" -> loadedSecret
secure delete "vault.key"
```
- **iOS:** Backed by `LocalAuthentication` (`LAContext`) and Apple `Security` Keychain (`kSecAttrAccessibleWhenUnlockedThisDeviceOnly`).
- **Web & Headless:** Intentionally throws `SparkCapabilityError` (`code: "UNSUPPORTED"`). Never downgrades to `localStorage`.

### Audio & Microphone
```spark
record audio -> clip
stop recording
play audio clip.uri
pause audio
resume audio
stop audio
```
Backed by `AVFoundation` (`AVAudioRecorder` / `AVAudioPlayer`) on iOS and `MediaRecorder` / `HTMLAudioElement` in supported browsers.

### Sandboxed File System
```spark
write file "notes/daily.txt" = body
read file "notes/daily.txt" -> content
delete file "notes/daily.txt"
list files -> docList
```
- Strictly sandboxed to the app's Documents directory (iOS) or namespaced storage (Web/Headless).
- Rejects absolute paths (`/etc/passwd`, `C:\...`), null bytes, and parent directory traversal (`..`) with `INVALID_PATH`.
- Enforces a 5 MB per-file size limit (`FILE_TOO_LARGE`).

### Device Info & Motion Sensors
```spark
get device -> info
watch motion rate 80 -> accel
stop motion
```
- `info` exposes `{ platform, osVersion, screenWidth, screenHeight, batteryLevel, charging, online, orientation }`.
- `accel` exposes `{ x, y, z }` from `CoreMotion` (`CMMotionManager`) on iOS or `DeviceMotionEvent` on mobile web.
- Active `watch motion` subscriptions are automatically stopped on background/dispose.

### Native Sharing, Clipboard, External URLs & Deep Links
```spark
share "Check out my Spark app!"
copy "Copied text"
read clipboard -> clipText
open url "https://github.com/bowling220/spark-lang"

on deeplink(link):
  set lastLink to link
```
- `open url` only allows `http:` and `https:` schemes.
- On iOS, `on deeplink(link):` compiles to SwiftUI `.onOpenURL`.

---

## 3. Platform Verification Honesty

| Verification Level | What It Proves |
| --- | --- |
| **Headless & Web Unit Tests (`npm test`)** | Parser, analyzer, capability interface, mock hardware flows, sandbox security, and browser/iOS code generation. |
| **macOS Xcode iOS Simulator CI (`ios-verify.yml`)** | Generated SwiftUI + `SparkNativeBridge.swift` + `Info.plist` keys compile cleanly against Apple's real iOS SDK. |
| **Physical iOS Device Testing** | Required to validate real Camera capture, Face ID / Touch ID prompts, CoreMotion accelerometer readings, and Taptic Engine haptics. Simulator compilation does **not** substitute for physical-device testing. |
