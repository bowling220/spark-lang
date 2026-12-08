# Spark v0.4.0 Platform Compatibility Matrix

Legend:
- **Supported**: Implemented and verified by automated tests on this platform.
- **Unsupported (Honest Error)**: Intentionally throws `SparkCapabilityError` (`UNSUPPORTED`) rather than faking hardware access or downgrading security.
- **Simulator CI**: Generated cleanly and verified by macOS Xcode iOS Simulator CI (`.github/workflows/ios-verify.yml`); physical-device testing is required for real camera, Face ID, CoreMotion, and Taptic Engine hardware.
- **Partial**: Core behavior supported with documented platform differences.

| Feature | Headless SparkRuntime | Standalone Web / PWA | MobileForge Studio (Forge 3.5) | MobileForge Go (iOS SwiftUI) | Generated SwiftUI (`--target ios`) |
| --- | --- | --- | --- | --- | --- |
| Variables (`var`, `save`) & Persistence | Supported | Supported (`localStorage`) | Supported (`localStorage`) | Supported (`UserDefaults`) | Generated (`UserDefaults`) |
| Expressions, Operators & Interpolation | Supported | Supported | Supported | Supported | Generated |
| Standard Library (39 built-ins) | Supported | Supported | Supported (all 39) | Partial (22 core built-ins) | Partial (core built-ins) |
| Multi-file `.spark` Imports (`all`, `named`, `* as`) | Supported | Supported | Supported (via Spark Core) | Supported (via `/app.json` AST) | Generated |
| Reusable `component` & `use` | Supported | Supported | Supported | Supported | Generated (`@ViewBuilder`) |
| Reusable `action` & `call` | Supported | Supported | Supported | Supported | Generated (`@MainActor`) |
| Pure `function` & `return` | Supported | Supported | Partial (inlined/evaluated) | Partial | Generated |
| Async `fetch` + `try`/`catch` + Timeouts | Supported | Supported | Supported (`executeAsync`) | Supported (`URLSession`) | Generated (`sparkFetch` + `SparkValue`) |
| Host Permissions & Redirect Blocking | Supported | Supported | Supported | Partial (ATS local/HTTPS) | Partial (ATS) |
| Bottom `tabs:` Navigation | Supported | Supported | Supported (tab row) | Supported (tab row) | Generated (`TabView`) |
| Modal `sheet ... when` | Supported | Supported | Supported (conditional card) | Supported (conditional card) | Generated (`.sheet`) |
| `confirm` & `alert` | Supported | Supported (`window.confirm/alert`) | Partial (toast fallback) | Partial (toast fallback) | Generated (`.confirmationDialog`) |
| `search`, `loading`, `empty`, `for ... by` | Supported | Supported | Supported | Supported | Generated |
| Lifecycle (`launch`, `appear`, `disappear`, `foreground`, `background`) | Supported | Supported (`visibilitychange`) | Partial | Partial | Generated (`onAppear`/`scenePhase`) |
| Accessibility Labels (`aria-label` / `.accessibilityLabel`) | N/A | Supported | Supported | Supported | Generated |
| Permissions (`permission <type> "<reason>"`, `check capability`, `request permission`) | Supported | Supported | Supported | Partial | Simulator CI (`Info.plist` keys) |
| Camera & Photo Library (`capture photo`, `pick photo`, `capture video`) | Unsupported (Honest Error) | Partial (`<input capture>`) | Partial | Planned | Simulator CI (`UIImagePickerController`) |
| Location & GPS (`get location`, `watch location`, `stop location`, `distanceKm`) | Unsupported (Honest Error) | Supported (`navigator.geolocation`) | Partial | Planned | Simulator CI (`CoreLocation`) |
| Local Notifications (`notify`, `schedule notification`, `cancel notifications`) | Unsupported (Honest Error) | Partial (`Notification` API) | Partial | Planned | Simulator CI (`UserNotifications`) |
| Haptics (`vibrate light\|medium\|heavy\|success\|warning\|error\|selection`) | Unsupported (Honest Error) | Partial (`navigator.vibrate`) | Partial | Planned | Simulator CI (`UIKit` feedback generators) |
| Biometrics & Keychain (`authenticate`, `secure save/read/delete`) | Unsupported (Honest Error) | Unsupported (Honest Error) | Unsupported | Planned | Simulator CI (`LocalAuthentication` + `Security`) |
| Audio (`record audio`, `play/pause/resume/stop audio`) | Unsupported (Honest Error) | Partial (`MediaRecorder`) | Partial | Planned | Simulator CI (`AVFoundation`) |
| Sandboxed Files (`write/read/delete/list file`) | Supported | Supported (`localStorage`) | Supported | Planned | Simulator CI (`FileManager` Documents) |
| Device Info & Motion (`get device`, `watch motion`, `stop motion`) | `get device` Supported / Motion Unsupported | Supported (`DeviceMotionEvent`) | Partial | Planned | Simulator CI (`UIDevice` + `CoreMotion`) |
| Share, Clipboard, External URL & Deep Links (`on deeplink`) | Unsupported (Honest Error) | Supported | Partial | Planned | Simulator CI (`UIKit` + `.onOpenURL`) |
