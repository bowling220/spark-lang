# Spark v0.3.5 Platform Compatibility Matrix

Legend:
- **Supported**: Implemented and verified by automated tests on this platform.
- **Generated / Pending Mac CI**: Generated cleanly on Windows; native Xcode simulator compilation workflow (`.github/workflows/ios-verify.yml`) is prepared and pending remote macOS execution.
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
