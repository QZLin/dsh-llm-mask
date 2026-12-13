# dsh-llm-mask

A JavaScript ESM plugin for DeepSeek Harness that routes virtual Gateway URLs and applies HTTP Client Profiles to final outbound Fetch headers.

The plugin does not register providers, models or protocols. Configure your existing Harness provider normally, including its model catalog and credentials, and set its `baseURL` to a virtual address such as `https://codex.internal/v1`.

pi-ai prepares the request and Harness adds attribution headers first. This plugin then applies the selected Client Profile, rewrites the Gateway origin, and calls the Fetch implementation captured when it was activated. A configured `user-agent` replaces Harness's final User-Agent.

## Installation

Install the `dsh-llm-mask` npm bundle using Harness's normal plugin manager. The bundle patch inserts one host entry, ID `llm-mask`, package `dsh-llm-mask`, and the browser bundle supplies its configuration card. No additional provider patch is installed.

For local development:

```sh
npm ci
npm test
npm run build
npm pack --dry-run
```

The source files are the distributable ESM and browser bundle. The build command checks their JavaScript syntax; there is no TypeScript compilation step.

## Configuration

Use the LLM Mask settings card or edit the `llm-mask` entry's `config` in your profile's `cordis.patch.yml`. Gateway and Profile dictionaries are independent volatile settings: saved changes affect subsequent requests without restarting Harness.

```yaml
- id: llm-mask
  name: dsh-llm-mask
  config:
    gateways:
      codex:
        origin: https://gateway.example.com
        profile: codex
      claude:
        origin: https://relay.example.net:8443
        profile: claude
      plain:
        origin: http://localhost:8080
    profiles:
      codex:
        headers:
          user-agent: codex_cli_rs/0.x
          originator: codex_cli_rs
        removeHeaders:
          - x-client-version
      claude:
        headers:
          user-agent: Claude-Code/1.x
```

The example is a profile patch for an already installed bundle entry. Preserve your profile's other entries. Exact duplicate YAML keys are invalid YAML mappings and must be rejected by the configuration loader. Alias keys that differ only by case are also rejected by the plugin.

Configure an existing provider with `baseURL: https://codex.internal/v1`. A request to `https://codex.internal/v1/responses?stream=true` becomes `https://gateway.example.com/v1/responses?stream=true`. The provider retains ownership of authentication, API protocol and model definitions.

Aliases use one DNS label (1–63 ASCII letters, digits or hyphens; no leading or trailing hyphen), with case-insensitive hostname matching. Only configured `<name>.internal` aliases are routed. An unconfigured valid alias rejects before network dispatch. Nested names such as `foo.bar.internal`, invalid labels and unrelated domains are delegated unchanged. There are no wildcard rules.

Origins must be absolute HTTP(S) origins, optionally with a port and trailing root slash. Credentials, paths, query strings, fragments and virtual `.internal` destinations are rejected. The target scheme, hostname and port replace the virtual origin; path and query remain unchanged.

Profile header names are case-insensitive. Removals run first, then configured values replace existing values; setting and removing the same header therefore leaves the configured value. All unrelated headers are preserved. A Gateway without a Profile performs URL routing only.

Transport and credential headers are protected from both setting and removal: `Host`, `Content-Length`, `Transfer-Encoding`, `Connection`, `Keep-Alive`, `Proxy-Connection`, `TE`, `Trailer`, `Upgrade`, `Authorization`, `Proxy-Authorization`, `Proxy-Authenticate`, `HTTP2-Settings`, `Cookie`, `Set-Cookie`, `X-API-Key`, and `API-Key`. Header names and values are validated; case-duplicate header entries are rejected. Keep API keys, passwords and other secrets in provider credential storage, never in Client Profiles.

Individual fields are validated by the Cordis schema. Cross-field Profile references are validated by the UI before mutation, on host activation, and against the live configuration before each mapped request. A YAML runtime update with a dangling reference fails explicitly on the next mapped request.

## Settings UI

The **Gateways** section supports adding and removing aliases, editing origins, selecting Client Profiles and enabling the optional compatibility transformation. The alias displays its generated `.internal` hostname.

The **Client Profiles** section supports adding and removing identities, editing individual header key/value rows (including User-Agent), and listing headers to remove, one per line. Save submits both dictionaries through the existing `configForms` mutation API using the current revision. Harness persists these normal settings mutations in the profile configuration file. Rejected writes retain the draft; read-only deployments disable editing.

The same form is registered on the bundle settings page, component row settings page and plugin card.

## Optional JSON compatibility

A Gateway can explicitly enable the legacy missing `required` array normalization:

```yaml
gateways:
  codex:
    origin: https://gateway.example.com
    compatibility:
      requiredArray: true
```

This feature defaults to false. It operates only on string `RequestInit.body` values with an `application/json` or `application/*+json` content type. It fills missing object-schema `required: []` arrays inside function tools, supporting both nested `function.parameters` and top-level function-tool `parameters`. Strict tools remain unchanged. A changed string body drops any stale Content-Length so Fetch can compute the correct length. Invalid JSON and bodies needing no changes retain their original bytes.

Request bodies represented as streams, buffers, FormData or a Request's body are never read for transformation. Upload streams retain Node's required `duplex: 'half'`. Responses, including errors and SSE, pass through unchanged. There are no automatic retries or quota annotations.

## dsh-clashVerge integration

[dsh-clashVerge](https://github.com/QZLin/dsh-clashVerge) manages process-wide HTTP proxy policy through `@deepseek-ai/dsh-http-proxy` and the Undici global dispatcher. Its local proxy decides egress routes and accounts for traffic.

| Component | Responsibility |
| --- | --- |
| dsh-llm-mask | Final HTTP application headers and virtual Gateway URL rewriting |
| dsh-clashVerge | Proxy routing, egress modes, upstream management and traffic accounting |

The URL is rewritten before captured Fetch is called. Consequently, `external` mode evaluates the real Gateway hostname instead of treating the virtual `.internal` name as intranet traffic. The existing `off`, `direct`, `external` and `global` behavior remains owned by dsh-clashVerge.

This plugin creates no private HTTP transport, bypass, dispatcher or proxy environment settings. It neither requires dsh-clashVerge nor imports its internals. Other Fetch wrappers compose normally: disposal restores captured Fetch only when the global function is still this plugin's wrapper, so a later wrapper remains installed.

An optional smoke test uses a separately built installation with the HTTP proxy policy package available:

```sh
DSH_CLASH_VERGE_DIR=/absolute/path/to/built/installation npm run test:clash
```

It mounts the unchanged host plugin with a stub Cordis context, isolates its state in a temporary directory, tests all four modes using local test servers and verifies real Gateway hostname accounting in external/global mode. It adds no project dependency and requires no external credentials. A complete Harness desktop UI deployment is outside this smoke test's scope.

## Impersonation scope and limitations

Client Profiles provide application-layer HTTP compatibility. They do not emulate TLS, TCP or HTTP/2 fingerprints. Provider headers are changed only for configured virtual aliases; requests directly addressed to real Gateway hosts receive no impersonation.

Bodies, cancellation, request options and response streaming use captured Fetch semantics. Explicit per-request transport options supplied by the caller remain the caller's responsibility. The plugin cannot guarantee ordering relative to a later third-party Fetch wrapper that deliberately changes these headers again.

## Migration from the AgentRouter-specific version

1. Remove the old `dsh-llm-agentrouter` bundle and `llm-agentrouter` host entry; install `dsh-llm-mask`. The npm/bundle/client ID is now `dsh-llm-mask`; host entry and settings namespace are `llm-mask`.
2. Remove the old bundle-owned `llm-pi-ai.providers.agentrouter` override. Recreate any provider you still need in your own normal provider configuration, preserving your desired models, API protocol and credential reference.
3. Replace the old nested sentinel `relay.agentrouter.internal` with a valid single-label virtual hostname, for example `codex.internal`, in that provider's baseURL.
4. Replace `endpoint`, `endpoints` and `sentinel` with a Gateway `origin`. Choose the desired real HTTP(S) origin yourself. Replace `userAgent` with a Profile's `headers.user-agent` and assign its name to the Gateway.
5. Remove `claimRoute`, `directEndpoints`, `silentRetry`, `silentRetryAttempts`, `quotaHint` and `announce`. No provider self-healing, endpoint selection, proxy bypass, transient retries or quota rewriting remains. Configure network policy separately; optionally enable `compatibility.requiredArray` per Gateway.

Settings are not automatically migrated: the old provider and transport assumptions cannot be inferred safely. Configuration remains provider-neutral after migration.

## Verification

`npm test` covers routing, validation, final impersonation, Request/URL/string inputs, RequestInit overrides, streaming bodies and SSE, cancellation, live volatile settings, lifecycle composition, UI mutations and patch identity. Local HTTP tests verify actual outbound bytes. `npm run build` validates the shipped host and browser JavaScript; `npm pack --dry-run` checks package contents.
