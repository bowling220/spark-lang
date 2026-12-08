# Spark (`v0.3.6-alpha.1`)

> **Status: Alpha / Experimental.** Spark is under active development. Web and headless runtimes are verified in automated tests; native iOS SwiftUI compilation is prepared for macOS Simulator CI and is not yet marked production-ready.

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
| Headless Runtime (Node.js 20+) | **Verified** | Full v0.3.6 support (imports, components, functions, async `fetch`, lifecycle) |
| Standalone Web / PWA (`--target web`) | **Verified** | Self-contained HTML5 + manifest + mobile safe-area layout |
| Native iOS SwiftUI (`--target ios`) | **Experimental / Pending Mac CI** | Generates SwiftUI + `SparkValue` JSON + `URLSession` + XcodeGen `project.yml`. Compiling `.ipa`/simulator binaries requires macOS Xcode (see `.github/workflows/ios-verify.yml`). |
| Android | **Not Implemented** | Planned for a future phase |

See the full [Platform Compatibility Matrix](docs/COMPATIBILITY.md).

---

## Architecture Overview

- `src/lexer.js` — Indentation-aware tokenizer (`INDENT`/`DEDENT`/`LINE`)
- `src/ast.js` & `src/parser.js` — Formal versioned AST (`astVersion: 2`) & recursive-descent parser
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
- [Platform Compatibility Matrix](docs/COMPATIBILITY.md)
- [12 Standalone Example Apps](examples/) (Counter, Calculator, To-Do, Expense Tracker, Habit Tracker, Multi-Screen, Weather API, Shopping List, Personal Budget, Product Catalog, Notes, Multi-Tab Dashboard)
- [Static Docs Website](website/index.html) (GitHub Pages ready)
- [Security Policy](SECURITY.md) · [Contributing](CONTRIBUTING.md) · [Changelog](CHANGELOG.md)

## Roadmap
- **v0.3.x Alpha:** macOS iOS Simulator CI verification, full stdlib parity in SwiftUI
- **Phase 4:** Standalone `spark-lsp` + VS Code extension, hardware APIs, Android (Jetpack Compose) target

## License
[MIT](LICENSE)
