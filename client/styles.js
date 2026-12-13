// Responsive settings layout adapted from the dsh-custom-header UI (MIT).
// Copyright (c) 2026 Asaiuta. See THIRD_PARTY_NOTICES.md.
const CSS = `.llmMask-panel{height:100%;box-sizing:border-box;overflow:auto;padding:24px}.llmMask-panel>h1{font-size:22px;margin:0 0 20px}
.llmMask-root{max-width:960px;color:var(--dsw-alias-label-primary)}
.llmMask-root fieldset{display:grid;gap:12px;margin:16px 0;padding:16px;border:1px solid var(--dsw-alias-border-l2);border-radius:10px}
.llmMask-root label{display:flex;flex-direction:column;gap:5px;font-size:13px}
.llmMask-root input,.llmMask-root select,.llmMask-root textarea{padding:7px;border:1px solid var(--dsw-alias-border-l2);border-radius:6px;background:var(--dsw-alias-bg-layer-3);color:inherit;max-width:100%;box-sizing:border-box}
.llmMask-root input[type=checkbox]{align-self:flex-start}.llmMask-fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px}
.llmMask-root details{padding:12px;background:var(--dsw-alias-bg-layer-2);border-radius:8px}.llmMask-root summary{cursor:pointer;font-weight:600}
.llmMask-root button{padding:6px 12px;justify-self:start;cursor:pointer}.llmMask-root :disabled{opacity:.55;cursor:default}
@media(max-width:600px){.llmMask-fields{grid-template-columns:1fr}.llmMask-root fieldset{padding:10px}}`
export function mountStyles() {
  if (typeof document === 'undefined') return () => {}
  const id = 'llm-mask-settings-css'
  if (document.getElementById(id)) return () => {}
  const style = document.createElement('style'); style.id = id; style.textContent = CSS; document.head.append(style)
  return () => style.remove()
}
