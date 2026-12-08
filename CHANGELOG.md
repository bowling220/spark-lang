# Changelog

## 0.4.0 — 2026-12-08
- **Standardized Platform Capability Interface (`src/capabilities.js`):** Separated native hardware & OS integrations from the parser (`CAPABILITIES`, `PERMISSION_TYPES`, `IOS_PERMISSION_PLIST_KEYS`, `SparkCapabilityError`, `validateSandboxPath`, `createDefaultCapabilityAdapter`). Never simulates hardware access on unsupported platforms and never downgrades biometrics/Keychain to insecure browser storage.
- **Native Mobile API Syntax & Runtime (`astVersion: 3`):** Added `permission <type> "<reason>"`, `check capability`, `request permission`, Camera & Photo Library (`capture photo`, `pick photo`, `capture video`), Location & GPS (`get location`, `watch location`, `stop location`, `distanceKm`), Local Notifications (`notify ... message ...`, `schedule notification ... at ... repeat ...`, `cancel notifications`, `on notification(note):`), Haptics (`vibrate light|medium|heavy|success|warning|error|selection`), Biometrics & Keychain (`authenticate`, `secure save/read/delete`), Audio (`record audio`, `stop recording`, `play/pause/resume/stop audio`), Sandboxed Files (`write/read/delete/list file`), Device Info & Sensors (`get device`, `watch motion`, `stop motion`), Sharing/Clipboard/URLs (`share`, `copy`, `read clipboard`, `open url`), and Deep Links (`on deeplink(link):`), with automatic subscription cleanup on `background()`/`dispose()`.
- **Web & Native iOS SwiftUI Bridges:** Upgraded `exporters/web.js` with `createBrowserCapabilityAdapter()` (real Geolocation, Notification, Vibration, Web Share, Clipboard, MediaRecorder, DeviceMotion, sandboxed files; explicit `UNSUPPORTED` for biometrics/Keychain) and upgraded `exporters/ios.js` with `Sources/SparkNativeBridge.swift` (`AVFoundation`, `CoreLocation`, `UserNotifications`, `LocalAuthentication`, `Security` Keychain, `CoreMotion`, `UIKit`), `.onOpenURL`, and automatic `Info.plist` usage description generation in `project.yml`.
- **9 New Native Example Apps (21 total):** Photo Journal, GPS Location Tracker, Reminder Manager, Secure Notes, Voice Recorder, Device Diagnostics, Motion Balance Game, Document Manager, and Native API Showcase.
- **Documentation & Tests:** Added `docs/NATIVE_APIS.md` (including separate remote push notification infrastructure requirements), `tests/native-apis.test.mjs`, and expanded `ios-verify.yml` to compile native v0.4 examples on macOS Xcode Simulator CI.

## 0.3.6-alpha.1 — 2026-12-08
- **Security Hardening:** Pre-redirect host validation on every hop (`redirect: 'manual'`, max 5 hops), cross-origin stripping of sensitive headers (`Authorization`, `Cookie`, `Proxy-Authorization`, `X-Api-Key`), streaming 5 MB response-size enforcement (`ReadableStream` reader abort), equivalent Swift `URLSessionTaskDelegate` redirect guard in both SwiftUI exporter and MobileForge Go, and `realpath` symlink-escape protection in the module resolver.
- **Public Repository & Distribution Readiness:** Added `SECURITY.md`, `.gitignore`, GitHub issue/PR templates, GitHub Pages static documentation site (`website/index.html` + `pages.yml`), polished Alpha `README.md`, and verified `npm pack` standalone installation.

## 0.3.5 — 2026-12-08
- **Unified Async Forge 3.5 Runtime:** Upgraded MobileForge's `language.js` and `runtime.js` with `executeAsync`, `try`/`catch`, `fetch` (with `AbortController` timeouts, lifecycle-aware request cancellation, host permission checks, redirect host validation, and 5 MB response cap), plus all 39 Spark v0.3 standard library built-ins.
- **Unified Spark → Forge Compiler:** Removed `SPARK_FORGE_UNSUPPORTED` blocker — Spark `fetch` and `try`/`catch` now compile directly to Forge 3.5 async IR.
- **MobileForge Go Async Networking:** Upgraded `ios-go/` (`ForgeValue.swift`, `ForgeEngine.swift`) with `async` `URLSession` networking, `try`/`catch`, dynamic JSON decoding into `ForgeValue`, and expanded built-ins.
- **Production SwiftUI Exporter:** Added embedded `SparkValue` (`Codable` JSON), `sparkFetch` (`URLSession`), native `.confirmationDialog`, `.onAppear`/`.onDisappear`/`scenePhase` lifecycle hooks, and `.accessibilityLabel`.
- **Verification & Security:** Added cross-platform conformance suite (`tests/conformance.test.mjs`), security regression suite (`tests/security.test.mjs`), macOS iOS Simulator CI workflow (`.github/workflows/ios-verify.yml`), real performance benchmarks (`scripts/bench.mjs`), and `docs/COMPATIBILITY.md`.

## 0.3.0 — 2026-12-08
- **Multi-file `.spark` modules:** `import "./file.spark"`, named `import { A, B } from "./file.spark"`, namespace `import * as NS from "./file.spark"`, `export` definitions, circular dependency detection, duplicate import deduplication, and strict project-root security boundaries.
- **Reusable components, actions, and pure functions:** `component Name(a, b = default):` + `use Name(...)` with recursion detection; `action name(p = 1):` + `call name(...)` with lexical local `var` scope; `function name(x, y = 1):` with `return` callable in any expression.
- **Optional type annotations:** `var count: number = 0`, `save name: text = ""` (`number`, `text`, `bool`, `list`, `record`).
- **Expanded Standard Library (39 functions):** `filterBy`, `searchBy`, `sortBy`, `mapField`, `sumBy`, `first`, `last`, `slice`, `join`, `setField`, `merge`, `keys`, `split`, `replace`, `startsWith`, `endsWith`, `abs`, `floor`, `ceil`, `clamp`, `now`, `today`, `formatDate`, `jsonEncode`, `jsonDecode`, `uuid`, `isEmail`, `isUrl`, `isEmpty`.
- **Async networking & error handling:** `fetch [GET|POST|PUT|PATCH|DELETE] "url" [body ...] [headers ...] [timeout ms] -> target` with `try:` / `catch error:`, `AbortController` timeouts/cancellation, `spark.json` host permissions, and secret-key scanning.
- **Advanced mobile UI & lifecycle:** `tabs:` bottom navigation, `sheet "Title" when flag:`, `confirm`, `alert`, `search`, `loading`, `empty`, `for item in list by item.id:`, `required` inputs, and `on launch` / `on appear` / `on disappear` / `on foreground` / `on background`.
- **Developer experience:** `spark doctor` command, LSP-ready `getCompletionMetadata(ast)`, and 6 new multi-file example apps.

## 0.2.0 — 2026-12-08
- Promoted Spark from an embedded MobileForge syntax into an independent, standalone programming language package (`spark-lang`).
- Added modular compiler architecture: lexer, parser, versioned AST, semantic analyzer, standard library, compiler, headless runtime, and beginner-friendly diagnostics.
- Introduced `.spark` project format with `spark.json` manifest (`manifestVersion: 1`).
- Added standalone `spark` CLI (`--version`, `--help`, `new`, `run`, `check`, `build --target web|ios`, `format`, `test`).
- Added official language specification (`docs/SPECIFICATION.md`) and 6 standalone example apps.
- Integrated MobileForge Studio & MobileForge Go to consume Spark Core directly with zero parser duplication.
