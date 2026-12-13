// Adapted from dsh-custom-header (MIT), Copyright (c) 2026 Asaiuta.
// See THIRD_PARTY_NOTICES.md.
const PROFILE_IDS = [
    "auto",
    "off",
    "codex",
    "codex_official",
    "codex_tui",
    "codex_desktop",
    "codex_claude_plugin",
    "pi_agent",
    "claude_code_messages",
    "opencode_zen",
];
export function isGatewayClientProfileId(value) {
    return PROFILE_IDS.includes(value);
}
/** The subset of profiles the `auto` path may select for OpenAI-family requests. */
export function isCodexFallbackId(value) {
    return (value === "codex" ||
        value === "codex_official" ||
        value === "codex_tui" ||
        value === "codex_desktop" ||
        value === "codex_claude_plugin");
}
