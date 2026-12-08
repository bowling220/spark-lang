# Security Policy

## Supported Versions

| Version | Supported |
| --- | --- |
| 0.3.x Alpha | Yes |
| < 0.3.0 | No |

## Security Model

Spark is designed as a sandboxed, mobile-first language with zero `eval` / `Function` execution:
- **Network requests:** Every redirect hop is validated against `spark.json` `permissions.network.allowedHosts` **before** following. Sensitive headers (`Authorization`, `Cookie`, `Proxy-Authorization`, `X-Api-Key`) are stripped on cross-origin redirects. Response bodies are capped at 5 MB while streaming.
- **Module imports:** Relative `.spark` imports are strictly confined to the project root, including resolved symbolic link targets (`realpath`).
- **Prototype safety:** `__proto__`, `prototype`, and `constructor` are blocked in expressions, record helpers, and `jsonDecode`.
- **Client secrets:** The semantic analyzer rejects obvious hardcoded private API keys (`sk_live_`, `ghp_`, `AKIA`).

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities.
Instead, use GitHub Security Advisories ("Report a vulnerability" in the repository's **Security** tab) or contact the maintainers privately. Include reproduction steps and affected version.
