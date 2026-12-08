# Contributing to Spark

Thank you for helping grow **Spark**!

## Design Principles
1. **Zero external runtime dependencies** — Spark Core, runtime, exporters, and CLI run on plain Node.js 20+ and modern browsers.
2. **Beginner-first diagnostics** — Every syntax or semantic error should point to the exact line/column and suggest a concrete fix.
3. **Single source of truth** — Language changes belong in `src/` and are consumed by both the standalone CLI and MobileForge.
4. **Honest documentation** — Only advertise implemented features and targets; clearly label future proposals.

## Development Workflow
```bash
npm test
```

## Pull Request Checklist
- [ ] Add or update tests in `tests/` for any parser, analyzer, runtime, exporter, or CLI change.
- [ ] Update `docs/SPECIFICATION.md` if syntax or semantics changed.
- [ ] Keep all example apps in `examples/` passing `spark check` and `spark test`.
