# Spark (`v0.4.0`)

> **Status: Experimental / v0.4.0 Native Mobile APIs.** Headless, Web/PWA, and cross-platform conformance suites are verified in automated tests. Native iOS SwiftUI apps (including `SparkNativeBridge.swift` and `Info.plist` permissions) are verified via macOS Xcode Simulator CI; physical iPhone testing is required for real camera, Face ID, CoreMotion, and Taptic Engine validation.

**Spark** is an experimental, plain-English, indentation-based, mobile-first programming language with **zero external runtime dependencies** and **no structural curly braces**.

- **Spark** is the open-source language, compiler, headless runtime, exporters, and CLI.
- **MobileForge** is an optional visual IDE and iOS companion ecosystem built on top of Spark Core (similar to Swift and Xcode).

---

## Design Philosophy

1. **Readable like plain English** — `add 1 to count`, `open Settings`, `toast "Saved!"`, 2-space indentation.
2. **Beginner-first diagnostics** — Every syntax or semantic error points to the exact file, line, column, source caret, and a concrete `Tip:`.
3. **Safe by default** — No `eval`, strict project-root module boundaries (including symlink checks), streaming response caps, and redirect host validation before following redirects.
4. **Zero paid dependencies** — Runs on plain Node.js 20+ and standard browsers.

---

## Example Spark Application (`src/main.spark`)

```spark
app "Quick Counter"
theme dark ocean

save count: number = 0

action bump(amount = 1):
  add amount to count
  toast "Count is {count}"

screen Home:
  badge "SPARK ALPHA"
  title "Count: {count}"
  row:
    ghost button "- 1":
      subtract 1 from count
    button "+ 1":
      call bump(1)
```

---

## Installation & Quick Start

Requires **Node.js 20+**.

```bash
# Install locally from source (free, no registry required):
git clone https://github.com/bowling220/spark-lang.git
cd spark-lang
npm link

# Verify installation:
spark --version
spark doctor
```

Create and run your first app:

```bash
spark new MyApp
cd MyApp
spark check
spark test
spark run
```

---

## CLI Commands

| Command | Description |
| --- | --- |
| `spark --version` / `--help` | Version and usage |
| `spark new <AppName>` | Scaffold a project (`spark.json`, `src/main.spark`, `tests/`) |
| `spark check [path]` | Resolve imports, parse, and run semantic analysis |
| `spark run [path] [--port 4190]` | Launch a local live-reload dev server |
| `spark build --target web` | Build standalone HTML + PWA output |
| `spark build --target ios` | Export SwiftUI + XcodeGen `project.yml` |
| `spark format [path] [--check]` | Format `.spark` files consistently |
| `spark test [path]` | Run headless tests in `tests/*.test.json` |
| `spark doctor [path]` | Check Node.js, project config, and available targets |

---

## Supported Platforms & Current Limitations

| Platform | Status | Notes |
| --- | --- | --- |
| Headless Runtime (Node.js 20+) | **Verified** | Full v0.4.0 support (imports, components, functions, async `fetch`, capability adapter, sandboxed files, lifecycle) |
| Standalone Web / PWA (`--target web`) | **Verified** | Self-contained HTML5 + manifest + browser capability adapter (Geolocation, Notifications, Share, Clipboard, Audio, Motion; honestly rejects Biometrics/Keychain) |
| Native iOS SwiftUI (`--target ios`) | **Simulator CI Verified** | Generates SwiftUI + `SparkNativeBridge.swift` (`AVFoundation`, `CoreLocation`, `UserNotifications`, `LocalAuthentication`, `Security` Keychain, `CoreMotion`, `UIKit`) + auto `Info.plist` usage descriptions. Physical-device testing is separate from simulator compilation. |
| Android | **Not Implemented** | Planned for a future phase |

See the full [Platform Compatibility Matrix](docs/COMPATIBILITY.md).

---

## Architecture Overview

- `src/lexer.js` — Indentation-aware tokenizer (`INDENT`/`DEDENT`/`LINE`)
- `src/ast.js` & `src/parser.js` — Formal versioned AST (`astVersion: 3`) & recursive-descent parser
- `src/capabilities.js` — Standardized Platform Capability Interface, permission model & sandboxed file validation
- `src/modules.js` — Multi-file `.spark` resolver (named/namespace imports, cycle & symlink escape detection)
- `src/analyzer.js` — Cross-file semantic analyzer, optional type checks, secret scanning
- `src/stdlib.js` — 39 deterministic built-ins & sandboxed expression evaluator
- `src/network.js` — Hardened HTTP fetch (pre-redirect validation, cross-origin header stripping, 5 MB streaming cap)
- `src/runtime.js` — Independent headless `SparkRuntime`
- `src/exporters/web.js` & `src/exporters/ios.js` — Standalone Web & SwiftUI exporters
- `src/lsp.js` — LSP-ready completion metadata

---

## Documentation & Examples

- [Language Specification](docs/SPECIFICATION.md)
- [Native Mobile APIs Guide](docs/NATIVE_APIS.md)
- [Platform Compatibility Matrix](docs/COMPATIBILITY.md)
- [21 Standalone Example Apps](examples/) (12 Core/Multi-file + 9 Native Mobile API apps: Photo Journal, GPS Tracker, Reminder Manager, Secure Notes, Voice Recorder, Device Diagnostics, Motion Game, Document Manager, Native Showcase)
- [Static Docs Website](website/index.html) (GitHub Pages ready)
- [Security Policy](SECURITY.md) · [Contributing](CONTRIBUTING.md) · [Changelog](CHANGELOG.md)

## Roadmap
- **v0.3.x Alpha:** macOS iOS Simulator CI verification, full stdlib parity in SwiftUI
- **Phase 4:** Standalone `spark-lsp` + VS Code extension, hardware APIs, Android (Jetpack Compose) target

## License
[MIT](LICENSE)
