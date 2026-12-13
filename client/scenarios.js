// Adapted from dsh-custom-header (MIT), Copyright (c) 2026 Asaiuta.
// See THIRD_PARTY_NOTICES.md.
export const PRESETS = ['off', 'auto', 'codex',
  'codex_claude_plugin', 'pi_agent', 'claude_code_messages', 'opencode_zen']
export function scenarioOf(preset) {
  if (!preset) return 'Custom application headers'
  if (preset === 'off') return 'Profile transformations disabled'
  if (preset === 'auto') return 'Claude Messages by path; Codex fallback otherwise'
  if (preset === 'codex' || ['codex_official', 'codex_tui', 'codex_desktop'].includes(preset)) return 'Codex client identity'
  if (preset === 'codex_claude_plugin') return 'Claude Code Codex plugin identity'
  if (preset === 'claude_code_messages') return 'Claude Code identity and Messages compatibility'
  if (preset === 'opencode_zen') return 'opencode client identity and optional Zen compatibility'
  return 'pi agent identity'
}
