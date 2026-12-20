# dsh-llm-mask v3.0.0

A provider-agnostic DeepSeek Harness plugin for virtual Gateway routing, final HTTP client identity presets and request compatibility. It integrates the client impersonation functionality of [dsh-custom-header](https://github.com/Asaiuta/dsh-custom-header); users install only **dsh-llm-mask**.

The plugin registers no providers, models or API protocols. Your existing Harness provider retains its model catalog, credentials and request preparation. Configure its baseURL with a virtual hostname such as `https://codex.internal/v1`.

pi-ai prepares the request and Harness adds attribution headers first. LLM Mask then applies the selected Client Profile at the final Fetch boundary, including overwriting User-Agent, performs configured compatibility transformations, rewrites the virtual origin, and calls the captured Fetch implementation.

## Installation and development

Install the `dsh-llm-mask` package bundle through Harness's plugin manager. The bundle inserts one host entry: package/bundle/browser module `dsh-llm-mask`, host entry and settings namespace `llm-mask`. It installs no provider override.

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm run build
pnpm test
pnpm pack --dry-run
```

The project uses TypeScript 7 for its server modules and browser UI. Server sources live under `src/` and compile to JavaScript ESM in `lib/`; the React/TSX UI is bundled into `lib/client.js` with esbuild. The published package contains generated JavaScript only, so DSH loads it with the existing Node.js ESM entry points and no runtime TypeScript loader. `pnpm typecheck` checks the server source with strict compiler settings, and the build checks every generated JavaScript module.

## Provider and Gateway configuration

Keep your existing provider configuration, including its authentication and model declarations, and change only its baseURL, for example:

```yaml
baseURL: https://codex.internal/v1
```

Use the LLM Mask configuration form or edit the `llm-mask` entry in your profile's `cordis.patch.yml`. The following is a profile patch for an already installed bundle; preserve your other profile entries.

```yaml
- id: llm-mask
  name: dsh-llm-mask
  config:
    gateways:
      codex:
        origin: https://gateway.example.com
        profile: codex
        compatibility:
          requiredArray: true
      claude:
        origin: https://relay.example.net:8443
        profile: claude
      open-code:
        origin: https://open.example.net
        profile: opencode
      plain:
        origin: http://localhost:8080
    profiles:
      codex:
        preset: codex
        codexVariant: cli
        codexCliVersion: "0.147.0"
        headers: {}
        removeHeaders: []
        extraHeaders: {}
      claude:
        preset: claude_code_messages
        claudeCliVersion: "2.1.220"
        claudeSystemBlock: identity
        headers: {}
        removeHeaders: []
      opencode:
        preset: opencode_zen
        opencodeZenFree: true
```

`https://codex.internal/v1/responses?stream=true` becomes `https://gateway.example.com/v1/responses?stream=true`. The target scheme, hostname and port replace the virtual origin. Original path/query, method, authentication, credentials and Fetch options are preserved unless an explicitly selected compatibility transformation changes the path or body.

Aliases must be one valid ASCII DNS label, 1–63 characters, with letters, digits or hyphens and no leading/trailing hyphen. Hostname matching and alias lookup are case-insensitive. Case-duplicate configuration aliases are rejected; exact duplicate YAML keys must be rejected by the configuration loader. An unconfigured valid `<name>.internal` alias rejects before network dispatch. Nested names such as `foo.bar.internal`, invalid labels and unrelated domains are delegated with their original Fetch arguments.

Gateway origins in YAML must be absolute HTTP(S) origins with optional port and trailing root slash. In the UI, you may paste a hostname or API base URL, for example `ps.air-outer.com/v1`: the editor previews and saves `https://ps.air-outer.com` and shows `https://agentrouter.internal/v1` as the Provider baseURL when the alias is `agentrouter`. Missing schemes default to HTTPS. API paths are kept in that Provider hint, never silently added to the Gateway origin or injected into another provider. Credentials, query strings and fragments are rejected even when pasting an API address. Credentials, non-root paths, queries, fragments and `.internal` destinations are rejected. There are no wildcard hostname rules. A Gateway without a Profile performs URL routing only, including when compatibility settings are present.

Both top-level dictionaries are Cordis volatile settings. UI writes use normal `configForms` mutations and the current revision; Harness persists them in the profile configuration. Subsequent requests read the updated dictionaries without a restart. The schema uses portable declarative field rules so Harness can serialize and validate it in the browser. UI validation checks complete origins and cross-references before saving; activation/request-time validation enforces all Gateway/Profile rules, including dangling references from YAML updates.

## Built-in Client Profiles

A named Profile may omit `preset` for custom-only transformations, or choose one of these presets. Each Gateway selects its own named Profile; several Gateways may share one.

| Preset | Built-in identity and behavior |
| --- | --- |
| `off` | Disables all Profile transformations; Gateway routing remains active |
| `auto` | Detects Anthropic Messages paths after custom path rewrites; uses Claude Code there and `codexFallback` elsewhere |
| `codex` | Native Codex identity selected by `codexVariant` |
| `codex_claude_plugin` | `Claude Code/0.5.0 (Macos 15.5; arm64) iTerm2.app`, Originator `Claude Code` |
| `pi_agent` | `pi-coding-agent/1.0`, Originator `pi` |
| `claude_code_messages` | Full Claude CLI, Anthropic beta/version and measured Stainless headers, conversation-scoped `X-Claude-Code-Session-Id`, Messages body compatibility |
| `opencode_zen` | Full opencode User-Agent, client/project/session/request headers, SDK fingerprint stripping, optional free-tier compatibility |

The builders and recorded defaults are adapted from dsh-custom-header v0.4.1, rather than reconstructed as generic User-Agent placeholders. Defaults and override fields are:

| `codexVariant` | User-Agent prefix | Originator | Version setting |
| --- | --- | --- | --- |
| `cli` (default) | `codex_cli_rs/` | `codex_cli_rs` | `codexCliVersion` |
| `tui` | `codex-tui/` | `codex-tui` | `codexCliVersion` |
| `desktop` | `codex_app/` | `codex_app` | `codexDesktopVersion` |

The `auto` preset defaults to `codexFallback: codex` and `codexFallbackVariant: cli`. `codexFallback` accepts `codex` or the separate `codex_claude_plugin` legacy-compatible identity. When `codex` is selected, `codexFallbackVariant` accepts `cli`, `tui` or `desktop`. Anthropic Messages paths continue to select `claude_code_messages` regardless of fallback settings.

An example `auto` Profile is:

```yaml
profiles:
  automatic:
    preset: auto
    codexFallback: codex
    codexFallbackVariant: tui
    codexCliVersion: "0.147.0"
```

Defaults and override fields are:

| Option | Default |
| --- | --- |
| `codexCliVersion` | `0.147.0` |
| `codexDesktopVersion` | `1.2026.0628` |
| `claudeCliVersion` | `2.1.220` |
| `claudeSystemBlock` | `identity` (`billing` is also supported) |
| `codexVariant` | `cli` (also `tui`, `desktop`) |
| `codexFallback` | `codex` (also `codex_claude_plugin`) |
| `codexFallbackVariant` | `cli` (also `tui`, `desktop`) |
| `opencodeVersion` | `1.19.0` |
| `opencodeClient` / `opencodeProject` | `cli` / `global` |
| `opencodeZenFree` | `false` |

`anthropicBeta` overrides the complete default comma-separated list:

```text
claude-code-20250219,interleaved-thinking-2025-05-14,thinking-token-count-2026-05-13,context-management-2025-06-27,prompt-caching-scope-2026-01-05,mid-conversation-system-2026-04-07,effort-2025-11-24,fallback-credit-2026-06-01
```

Claude Code sends `claude-cli/<version> (external, sdk-cli)`, `Accept: application/json`, `X-App: cli`, `anthropic-version: 2023-06-01`, and the upstream measured Windows/Node/Stainless identity fields. opencode sends `opencode/<version> ai-sdk/provider-utils/4.0.23 runtime/bun/1.3.14`; its `msg_` request IDs use ascending timestamp/counter encoding and its stable `ses_` IDs use descending encoding, matching the upstream builders.

These presets supply application-layer compatibility only. They do not emulate TLS, TCP or HTTP/2 fingerprints, execute the represented clients, or guarantee acceptance by any remote Gateway.

The `codex` preset keeps native client identities selectable: `cli` uses `codex_cli_rs/<version>` with Originator `codex_cli_rs`, `tui` uses `codex-tui/<version>` with Originator `codex-tui`, and `desktop` uses `codex_app/<version>` with Originator `codex_app`. CLI and TUI share `codexCliVersion`; Desktop uses `codexDesktopVersion`.

Existing `codex_official`, `codex_tui` and `codex_desktop` preset values, and the corresponding legacy `codexFallback` values, are recognized automatically and normalized to `codex` with the matching variant. Custom headers, removals, URL rewrites and version overrides are preserved, and saving through the UI writes the canonical form.

## Custom headers and URL rules

Custom-only Profiles remain supported:

```yaml
profiles:
  custom:
    headers:
      user-agent: MyClient/1.0
      originator: MyClient
    removeHeaders:
      - x-client-version
    extraHeaders:
      x-client-feature: enabled
    urlRewrites:
      /legacy/messages:
        path: /v1/messages
        appendQuery: beta=true
      /old/responses: /v1/responses
```

Header operations are case-insensitive and use replacement semantics. Preset fingerprint stripping and configured removals execute first, followed by built-in headers, `extraHeaders`, and finally `headers`. Explicit custom `headers` therefore win, even if the same name was removed. Case-duplicate keys within either header dictionary are rejected; using the same header in both dictionaries is an intentional override. All unrelated headers remain intact.

Transport and credential headers are protected from both configuration setting and removal: `Host`, `Content-Length`, `Transfer-Encoding`, `Connection`, `Keep-Alive`, `Proxy-Connection`, `TE`, `Trailer`, `Upgrade`, `Authorization`, `Proxy-Authorization`, `Proxy-Authenticate`, `HTTP2-Settings`, `Cookie`, `Set-Cookie`, `X-API-Key`, and `API-Key`. Header names and values are validated. Keep API keys, passwords and other credentials in provider credential storage, never in Profiles.

URL rules use first-match insertion order. A pattern matches an exact path or path suffix; a trailing `*` matches a prefix. Targets are absolute paths or objects with optional `path` / raw `appendQuery`. Rules cannot replace an origin. Existing query parameters are preserved before appending the configured query. Path rewriting occurs on the virtual URL before `auto` detection. `off` disables these rules; custom-only Profiles can use them.

opencode stripping removes the upstream known Stainless runtime fingerprint set, `anthropic-dangerous-direct-browser-access`, `sec-fetch-mode` and `accept-language`. It does not globally strip headers from unrelated requests.

## Session identities

An AsyncLocalStorage-backed `llm/stream` waterfall wrapper scopes stream creation and every `next`, `return` and `throw` iteration to `GenerateOptions.sessionId`. Concurrent conversations keep distinct Claude UUIDs and opencode `ses_` IDs; repeated requests within a conversation retain those IDs. Each opencode HTTP request receives a new `msg_` ID.

Claude's generated `metadata.user_id` is a JSON string with the upstream fixed 64-hex device ID, empty `account_uuid` and the same conversation UUID as its session header. An explicitly supplied nonempty `metadata.user_id` is preserved, matching upstream behavior. Profile header overrides remain authoritative if you intentionally replace a generated session header.

Calls outside an LLM stream use a stable fallback session. Session identities are in-memory, are retained for the process lifetime and are regenerated after a process restart; they are not written to the profile file.

## Body compatibility

**Claude Code:** Only the Claude Messages preset (including `auto` when detected) on actual Messages paths and a JSON body containing a string model plus a messages array is eligible. It injects `You are a Claude agent, built on Anthropic's Claude Agent SDK.` or the upstream billing block, preserves existing system content, and supplies `metadata.user_id` when missing. Existing identity/billing signals prevent duplicate system injection. OpenAI-family paths and payloads are not converted into Anthropic structures.

**opencode Zen:** With `opencodeZenFree: true`, free model IDs ending in `-free`, or the known `big-pickle` / `grok-code` IDs, enable Chat Completions compatibility. `/zen` becomes `/inference`; `/zen/go` retains its special path. The body enables streaming and appends upstream `bash` / `read` stubs with nonempty schemas, preserving existing tools and skipping names already offered. These stubs are compatibility declarations, not implemented Harness tools; their descriptions tell the model never to call them. Paid models, other Profiles and Responses payloads remain unchanged.

Preset body transformations support JSON string, ArrayBuffer and typed-array RequestInit bodies with an `application/json` or `application/*+json` content type. Array views respect byte offset and length. Streams, FormData, URLSearchParams and a Request's body stream are never consumed for inspection. Invalid JSON/UTF-8 passes through unchanged.

**Optional legacy schema normalization:** `gateways.<alias>.compatibility.requiredArray: true` fills missing object-schema `required: []` arrays in function tools, including nested Chat Completions and top-level Responses shapes. Strict tools remain unchanged. It defaults to false, requires an assigned Profile, and operates only on original string RequestInit JSON bodies. It composes after preset body changes. A Gateway's explicit schema compatibility may still run when its assigned Profile uses `off`.

Bodies retain original bytes when no transformation changes them. Changed bodies drop stale Content-Length so Fetch can compute the correct length. Upload streams retain Node's `duplex: 'half'`; RequestInit overrides, authentication, cancellation and other options retain Fetch semantics.

## Configuration UI

Open **LLM Mask** directly from the left sidebar, or choose it in the Settings panel navigation. The same form remains available on the bundle settings page and component row configuration. English and Chinese locale dictionaries and a responsive layout are included.

**Gateways** uses a compact table with alias, origin, Client Profile, compatibility and action columns. Each alias shows its generated `.internal` hostname. The table adapts to stacked rows in narrow viewports, keeping the Settings panel layout consistent with the left sidebar panel.

**Client Profiles** uses a separate list of client masks. Each row exposes the name, preset, rule counts and removal action. Expand **Profile options** to edit versions, Claude system mode, auto fallback, opencode options and custom headers. **Advanced compatibility** contains additional overrides and path/query rules. Both sections have their own add controls and empty states.

All changes are drafts until Save submits both dictionaries with the current configuration revision. Rejected writes keep the draft. Read-only deployments disable editing and saving. Direct YAML edits have the same validation and runtime semantics.

## Shared Fetch Pipeline and migration from dsh-custom-header

The plugin uses the existing `Symbol.for("dsh-custom-header.fetch.pipeline.v1")` shared contract. Stable middleware names and ascending priorities provide this order:

1. Capture the configured virtual Gateway and live Profile snapshot.
2. Rewrite path/query and resolve the built-in preset.
3. Strip preset/configured headers.
4. Apply built-in identity and custom headers.
5. Apply preset body compatibility.
6. Apply optional JSON schema compatibility.
7. Rewrite the Gateway origin before captured Fetch dispatch.

The Pipeline exposes the captured underlying Fetch, replaces duplicate middleware registrations by name, and uses token-aware disposers so old plugin instances cannot remove newer registrations. An accessor adopts later Fetch assignments; snapshot composition and request-scoped reentry tracking avoid recursively invoking a captured Pipeline or applying identity twice. Disposal preserves later wrappers. A later `defineProperty` replacement is left intact on disposal and can be adopted on a subsequent registration.

While LLM Mask is active, legacy `dsh-custom-header-*` middleware in the shared Pipeline is suspended to prevent duplicate/global identity processing. **Uninstall standalone dsh-custom-header after migration.** If both remain installed, its legacy middleware resumes when LLM Mask is disposed.

To migrate the standalone plugin, move its global `profile` into a named Profile's `preset`; move versions, `claudeSystemBlock`, `anthropicBeta`, opencode options, `codexFallback`, `extraHeaders` and `urlRewrites` into that Profile. Replace `gatewayHosts` with explicit Gateway alias/origin mappings and use those aliases in your existing providers. No runtime dependency or standalone service/API is imported; the old programmatic `dshCustomHeader.setProfile()` service is not reproduced.

## dsh-traffic-accounting compatibility

[dsh-traffic-accounting](https://github.com/QZLin/dsh-traffic-accounting) owns process-wide proxy/egress policy, upstream management and traffic accounting. LLM Mask owns URL and application-header/body transformations. The plugins are independent.

Routing replaces the virtual origin before captured Fetch is invoked, so network policy and accounting see the real Gateway hostname. LLM Mask creates no private HTTP transport, direct-fetch bypass, dispatcher or proxy environment settings. It does not depend on the accounting plugin or import its APIs. Existing `off`, `direct`, `external` and `global` transport behavior remains owned by the accounting plugin.

Tests exercise the active native global dispatcher with a local mock and verify that it receives the real Gateway hostname. An optional smoke test can mount a separately built accounting installation with its HTTP proxy policy package available:

```sh
DSH_TRAFFIC_ACCOUNTING_DIR=/absolute/path/to/built/installation pnpm run test:accounting
```

The fixture uses local servers and a stub Cordis context; a full Harness desktop deployment and live external Gateway acceptance require deployment-level validation.

## Response diagnostics and limits

The LLM stream observer logs useful 403 hints when a mapped Gateway request was used: it distinguishes Cloudflare HTML edge blocks from JSON client-restriction messages surfaced in the adapter's failure text. Diagnostics do not read or replace Fetch response bodies. Responses, error bodies and SSE pass through unchanged. There are no automatic retries, quota annotations or response normalization.

A later third-party wrapper can still deliberately change headers or network policy. Replacing Fetch with `defineProperty` without retaining the Pipeline can bypass its interception until another registration adopts that replacement. Profile compatibility does not enable new API protocols or execute stub tools.

## Migration from the AgentRouter-specific version

1. Remove `dsh-llm-agentrouter` / `llm-agentrouter`, install `dsh-llm-mask`, and remove the old bundle-owned `llm-pi-ai.providers.agentrouter` override.
2. Recreate any provider you need in your own provider configuration, preserving its credentials, models and API protocol.
3. Replace nested `relay.agentrouter.internal` with a valid single-label virtual baseURL such as `https://codex.internal/v1`.
4. Replace `endpoint`, `endpoints` and `sentinel` with a Gateway origin. Move `userAgent` to a named Profile's `headers.user-agent`, or select an appropriate built-in preset and version.
5. Remove `claimRoute`, `directEndpoints`, `silentRetry`, `silentRetryAttempts`, `quotaHint` and `announce`. No provider self-healing, domestic/international selection, direct transport, retry or quota rewriting remains. Enable `requiredArray` explicitly only where needed.

Migration is explicit; credentials, provider choices and network assumptions are not inferred or injected automatically.

## Special thanks

- aqiu817 dsh-llm-agentrouter <https://github.com/aqiu817/dsh-llm-agentrouter>
- Asaiuta dsh-custom-header <https://github.com/Asaiuta/dsh-custom-header>
- aizigao pi-fetch-pipeline <https://github.com/aizigao/pi-fetch-pipeline>
