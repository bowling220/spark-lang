# Spark Language Specification (v0.2)

> **Status Legend:** Every section below clearly distinguishes **Implemented (v0.2)** features from **Proposed (Phase 3+)** features.

---

## 1. File Format & Project Layout (Implemented)

- Official source extension: **`.spark`** (UTF-8 encoded text).
- Standalone project structure:
  ```text
  MyApp/
    spark.json          # Versioned project manifest (manifestVersion: 1)
    src/
      main.spark        # Application entry point
    assets/             # Static project assets
    tests/              # Declarative headless test suites (*.test.json)
    build/              # Compiler outputs (web/, ios/)
  ```

## 2. Syntax & Indentation Rules (Implemented)

- Spark is **indentation-based** with **no curly braces** (`{}`) for blocks.
- Use **2 spaces** per indentation level. **Tabs are rejected** by the lexer (`SPARK_LEX_TAB`).
- Blocks open with a trailing colon (`:`) on `screen`, `card`, `stack`, `row`, `scroll`, `grid`, `button`, `ghost button`, `input ... -> var:`, `if`, `else`, and `for`.
- Blank lines are ignored.

## 3. Comments (Implemented)

- Line comments start with `#` or `//`.
- Inline comments starting with `//` outside quoted strings are stripped by the lexer.

## 4. App Declaration & Themes (Implemented)

Every `.spark` file begins with an `app` declaration:
```spark
app "My App"
theme dark ocean
```
- Built-in theme presets: `dark mint`, `dark ocean`, `dark sunset`, `dark violet`, `light`.
- Custom color overrides (3- or 6-digit hex): `accent "#..."`, `background "#..."`, `surface "#..."`, `text "#..."`.

## 5. Variables & Persistent Storage (Implemented)

- **`var name = expr`**: In-memory state; resets when the app restarts.
- **`save name = expr`**: Persisted state; saved automatically (`localStorage` on web, `UserDefaults` on iOS) and restored on relaunch.
- Variable names must start with a letter or `_`, cannot be reserved keywords, and cannot be duplicated.

## 6. Supported Data Types (Implemented)

| Type | Examples |
| --- | --- |
| Number | `0`, `42`, `3.14`, `-5` |
| Text (String) | `"Hello"`, `"Count: {count}"` |
| Boolean | `true`, `false` |
| Null | `null` |
| List (Array) | `["Milk", "Bread"]`, `[1, 2, 3]` |
| Record (Object) | `{title: "Walk", done: false}` |

String interpolation embeds any valid expression inside `{...}` within quoted text.

## 7. Expressions, Operators & Standard Library (Implemented)

- **Arithmetic:** `+`, `-`, `*`, `/`, `%` (division/modulo by zero produces a runtime error)
- **Comparisons:** `==`, `!=`, `>`, `<`, `>=`, `<=`
- **Logical:** `&&`, `||`, `!`
- **Grouping & Access:** `(expr)`, `obj.prop`, `list[index]`, `list.length`
- **Built-in Standard Library functions:**
  - `len(textOrList)` — length of text or list
  - `trim(text)` — strip leading/trailing whitespace
  - `upper(text)` / `lower(text)` — case conversion
  - `round(number, digits?)` — round to `0–10` decimal places
  - `min(a, b, ...)` / `max(a, b, ...)` — minimum / maximum
  - `contains(textOrList, item)` — substring or list membership test
  - `number(value)` — convert numeric text to number
  - `text(value)` — convert any value to text

## 8. Conditional Statements (Implemented)

Supported in both **UI layout blocks** and **Action blocks**:
```spark
if count > 0:
  text "Positive"
else:
  text "Zero or less"
```

## 9. Loops (Implemented)

Iterate over any list in UI blocks using `for item in list:`. Inside the loop, `item` holds the current entry and `index` holds its 0-based position:
```spark
for task in tasks:
  card:
    text "{index + 1}. {task}"
```

## 10. Screens & Navigation (Implemented)

- Declare one or more screens with `screen Name:`. The first declared screen is the initial screen.
- Navigate forward with `open ScreenName` (pushes current screen onto navigation history).
- Navigate backward with `back` (pops previous screen from history).

## 11. UI Components (Implemented)

| Component | Syntax | Notes |
| --- | --- | --- |
| Title / Subtitle / Text / Note | `title "..."`, `subtitle "..."`, `text "..."`, `note "..."` | Styled typography hierarchy |
| Badge / Icon | `badge "..."`, `icon "★"` | Pill badge and large icon glyph |
| Image | `image "https://..."` | Remote image URL (`fit: cover`) |
| Divider / Spacer | `divider`, `space` | Horizontal rule / vertical spacing |
| Containers | `card:`, `stack:`, `row:`, `scroll:`, `grid N:` | `grid` supports `1–6` columns; optional `spacing N` |
| Button | `button "Label":` / `ghost button "Label":` | Indented action block on press |
| Input | `input "Placeholder" -> varName` | Optional `:` + indented `on submit` action block |
| Multiline Notes | `notes "Placeholder" -> varName` | Multiline text editor |
| Toggle | `toggle "Label" -> boolVar` | Boolean switch |
| Slider | `slider 0 to 100 step 5 -> numVar` | `step` is optional (default `1`) |
| Picker | `picker "Label" ["A", "B"] -> varName` | Dropdown / native iOS Picker |
| Progress | `progress value / max` | Horizontal progress bar |

## 12. Events & Actions (Implemented)

Actions run atomically inside `button` presses and `input ...:` submit blocks:
- `set x to expr` (or `x = expr`)
- `add expr to x` (or `x += expr`)
- `subtract expr from x` (or `x -= expr`)
- `push expr to list`
- `remove index from list`
- `open ScreenName`
- `back`
- `toast "Message"`
- `if cond:` / `else:`

## 13. Error Handling & Diagnostics (Implemented)

- **Compile-time errors** (`SparkDiagnosticError`) report filename, line, column, source snippet with caret (`^`), plain-English explanation, and a concrete `Tip:` suggestion.
- **Runtime errors** inside action blocks roll back all state changes atomically so partial mutations never corrupt state.

## 14. Reserved Keywords (Implemented)

`app`, `theme`, `accent`, `background`, `surface`, `text`, `save`, `var`, `screen`, `if`, `else`, `for`, `in`, `card`, `stack`, `row`, `scroll`, `grid`, `title`, `subtitle`, `note`, `badge`, `icon`, `image`, `divider`, `space`, `spacer`, `button`, `ghost`, `input`, `notes`, `toggle`, `slider`, `picker`, `progress`, `set`, `to`, `add`, `subtract`, `from`, `push`, `remove`, `open`, `back`, `toast`, `true`, `false`, `null`.

## 15. Version Compatibility (Implemented)

- `spark.json` carries `"manifestVersion": 1`.
- Spark AST carries `"astVersion": 1`.
- Spark v0.2 follows SemVer (`0.x` minor releases may add features while keeping v0.2 `.spark` source backward compatible).

---

## 16. Implemented in v0.3.0

- **Multi-file imports & exports:** `import "./path.spark"`, `import { A, B } from "./path.spark"`, `import * as NS from "./path.spark"`, `export component|function|action`, circular dependency detection, and project-root security boundaries.
- **Reusable components:** `component Name(param, opt = default):` and `use Name(param: value)` with compile-time cycle detection and argument validation.
- **Reusable actions & pure functions:** `action name(p = 1):`, `call name(arg)`, `function total(a, b = 1):` with `return`, local `var` lexical scope, and deterministic execution.
- **Optional type annotations:** `var x: number = 0`, `save s: text = ""` (`number`, `text`, `bool`, `list`, `record`).
- **Expanded Standard Library (39 built-ins):** list filtering/sorting/searching/mapping/summing, record updates/merging, text splitting/replacing, math helpers, dates (`now`, `today`, `formatDate`), JSON (`jsonEncode`, `jsonDecode`), `uuid()`, and validators (`isEmail`, `isUrl`, `isEmpty`).
- **Async networking & error handling:** `try:` / `catch error:` with `fetch [METHOD] "URL" [body ...] [headers ...] [timeout ms] -> target`, `AbortController` cancellation, and `spark.json` `permissions.network.allowedHosts`.
- **Advanced mobile UI:** `tabs:` bottom navigation, `sheet "Title" when flag:`, `search`, `loading`, `empty`, `confirm`, `alert`, `for item in list by item.id:`, and `required` input flag.
- **Lifecycle events:** app-level `on launch:`, `on foreground:`, `on background:` and screen-level `on appear:`, `on disappear:`.
- **CLI & LSP readiness:** `spark doctor` and `getCompletionMetadata(ast)`.

---

## 17. Proposed Features (Phase 4+ — Not Yet Implemented)

The following features are **planned** and explicitly **not** implemented in v0.3.0:
- Full Language Server Protocol (`spark-lsp`) process & VS Code extension
- Android (Jetpack Compose / Kotlin) exporter target (`--target android`)
- Device hardware APIs (camera capture, GPS, local push notifications)
- Package registry & dependency resolution for `spark.json` `dependencies`
