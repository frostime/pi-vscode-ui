---
title: Provider Usage Contract
description: Read-only credential resolution, Pi-divergence policies, endpoint/proxy safety, and output redaction red lines.
scope:
  - packages/provider-usage/**
updated: 2026-12-10
---

# Provider Usage Contract

## Package boundary & non-responsibilities

- **Read-only, host-agnostic package:** Resolves Pi file/environment credentials and queries predefined provider usage APIs on explicit `ProviderResolutionInput`. Never makes network requests during credential resolution, refreshes OAuth, logs in, executes credential commands, writes config, or imports `vscode`, Pi SDK/TUI, session state, RPC, or webview code. No automatic retries or polling.
- **Trusted Node vs browser surface:** `resolveProviderCredentials` and optional injected `fetch` are trusted Node-only hooks; `@frostime/provider-usage/types` stays serializable-only with no Node/credential/fs dependency. Browser consumers receive only safe descriptors/reports—never credentials, full env var names, file contents, raw error bodies, raw exceptions, or proxy URLs. Official usage-page links come solely from maintained provider metadata, never responses or user config.

## Deliberate divergences from Pi runtime resolution

1. **No silent source substitution:** An explicitly configured credential (`auth.json` entry or provider-level `models.json` `apiKey`) that is keyless, unresolvable, empty, a `!` command, or has an explicitly empty `Authorization` header returns an explicit unavailable result under its own source category and never falls back to another account or ambient env vars. Ambient env vars apply only when no explicit source exists.
2. **No local-clock expiry check or OAuth refresh:** Never compare stored token expiry against local time or refresh/repair stored tokens—let provider requests reject expired credentials. Copilot usage sends the saved long-lived `refresh` credential, so short-lived `access` expiry is irrelevant.
3. **Fail closed across all providers on unreliable files:** A malformed or unreadable `auth.json` or `models.json` produces a fixed safe file-error for **every** supported provider (a broken `models.json` intentionally degrades `auth.json`-only providers because endpoint/header overrides cannot be verified). Absent files simply mean absent config.
4. **Never execute `!` command values:** Treat leading `!` credential values as explicitly unavailable under the same source.
5. **Authoritative environment map:** When an `environment` map is supplied, consult only that map—never fall back to `process.env`.

## Endpoint, proxy & account red lines

- **Official-origin gate (`providerDefinitions.ts` `clientOriginIsOfficial`, `http.ts` `assertOfficialUsageOrigin`):** Validate configured `models.json` `baseUrl` and final request URLs against official origins before attaching credentials (for Copilot, `https://api.<region>.githubcopilot.com`; `github.com` only classifies public `enterpriseUrl`, never a client endpoint). Reject all HTTP redirects and bound response/error bodies.
- **Header & account integrity (`resolveCredentials.ts`):** Validate `[models].headers` and `authHeader` all-or-nothing; reject duplicate case-insensitive `Authorization` headers as unavailable. Send only the final authorization value plus provider-pinned headers (e.g. Copilot API version). Copilot usage requires saved OAuth (not API key); Copilot/xAI authorization overrides must match the saved OAuth `access` value so they cannot silently switch accounts.
- **Fail closed on unsupported proxies (`http.ts`):** Each HTTP flow owns an isolated dispatcher honoring explicit HTTP(S) proxy env vars and `NO_PROXY` without mutating globals or falling back to `process.env`. Unsupported proxy schemes (including SOCKS) or all-protocol-only proxies fail before sending—never silently bypass direct.

## Domain semantics & output security

- **Provider semantics:** Fireworks selects only a sole visible account (`selection-required` when multiple exist, never choosing or aggregating). Native OpenAI OAuth returns local grant status plus fixed usage link only (not numeric quota or remote auth check); OpenAI API-key usage is unsupported. Keep provider quotas, credits, and currencies separate—never sum across providers/currencies or infer subscription quota from spend. Codex reset availability is read-only.
- **Masking & redaction (`masking.ts`, `types.ts`):** Sanitize provider display text and redact known credentials (`ReadyProviderCredential.secrets`, internal-only) and predefined env names before returning reports. Masking uses a fixed mask word (never leaking secret length) and hides short values completely; `ambientVarName` is inspector-only and must be masked before display.
