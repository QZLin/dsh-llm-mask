// Responsive settings layout adapted from the dsh-custom-header UI (MIT).
// Copyright (c) 2026 Asaiuta. See THIRD_PARTY_NOTICES.md.
const CSS = `.llmMask-panel{height:100%;box-sizing:border-box;overflow:auto;padding:24px}
.llmMask-panel>h1{font-size:22px;margin:0 0 24px}.llmMask-root{container-type:inline-size;container-name:llm-mask;max-width:1200px;color:var(--dsw-alias-label-primary)}
.llmMask-gateways,.llmMask-masks{margin:0 0 28px;border:1px solid var(--dsw-alias-border-l2);border-radius:12px;overflow:hidden;background:var(--dsw-alias-bg-layer-1)}
.llmMask-section-head{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:18px 20px;border-bottom:1px solid var(--dsw-alias-border-l2)}
.llmMask-section-head h2{display:flex;align-items:center;gap:8px;margin:0;font-size:16px}.llmMask-section-head p,.llmMask-hint{margin:6px 0 0;font-size:12px;color:var(--dsw-alias-label-tertiary);line-height:1.5}
.llmMask-count{display:inline-flex;align-items:center;justify-content:center;min-width:22px;height:22px;padding:0 5px;box-sizing:border-box;border-radius:6px;background:var(--dsw-alias-bg-layer-3);font-size:12px;font-weight:400}
.llmMask-root label{display:flex;flex-direction:column;gap:6px;font-size:12px;min-width:0}.llmMask-root input,.llmMask-root select,.llmMask-root textarea{width:100%;min-width:0;padding:8px 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:6px;background:var(--dsw-alias-bg-layer-3);color:inherit;box-sizing:border-box;font:inherit;font-size:13px}
.llmMask-root textarea{resize:vertical}.llmMask-root input[type=checkbox]{width:16px;height:16px;margin:0;flex:none;accent-color:var(--dsw-alias-label-primary)}
.llmMask-root button{padding:7px 11px;border:1px solid var(--dsw-alias-border-l2);border-radius:6px;background:var(--dsw-alias-bg-layer-3);color:inherit;font:inherit;font-size:12px;cursor:pointer;white-space:nowrap;align-self:center}
.llmMask-root button:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2)}.llmMask-root :disabled{opacity:.55;cursor:default}.llmMask-root button.llmMask-remove{background:transparent;color:var(--dsw-alias-label-tertiary)}
.llmMask-root :is(input,select,textarea,button,summary):focus-visible{outline:2px solid var(--dsw-alias-label-primary);outline-offset:2px}
.llmMask-table-wrap{overflow-x:auto}.llmMask-table{width:100%;min-width:800px;border-collapse:collapse;table-layout:fixed;text-align:left}
.llmMask-table th,.llmMask-table td{box-sizing:border-box}.llmMask-table th{padding:11px 16px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-tertiary);font-size:12px;font-weight:500}.llmMask-table td{padding:14px 16px;border-top:1px solid var(--dsw-alias-border-l2);vertical-align:top}
.llmMask-table th:nth-child(1){width:19%}.llmMask-table th:nth-child(2){width:30%}.llmMask-table th:nth-child(3){width:20%}.llmMask-table th:nth-child(4){width:13%}.llmMask-table th:nth-child(5){width:18%}
.llmMask-gateways .llmMask-label{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
.llmMask-origin-hint{font-size:11px;line-height:1.5;color:var(--dsw-alias-label-tertiary);margin-top:6px;overflow-wrap:anywhere}.llmMask-origin-hint code{font-size:inherit}.llmMask-provider-hints{padding:12px;margin:12px 0;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;font-size:12px}.llmMask-provider-hints p{margin:0 0 8px}.llmMask-provider-hints code{display:block;overflow-wrap:anywhere}
.llmMask-virtual-host{display:block;margin-top:6px;font-size:11px;color:var(--dsw-alias-label-tertiary);overflow-wrap:anywhere}.llmMask-root label.llmMask-check{flex-direction:row;align-items:center;gap:8px;min-height:34px;font-size:12px}
.llmMask-empty{padding:24px!important;text-align:center;color:var(--dsw-alias-label-tertiary);font-size:13px}.llmMask-masks>.llmMask-empty{margin:0}
.llmMask-mask-list{list-style:none;margin:0;padding:0}.llmMask-mask-item+.llmMask-mask-item{border-top:1px solid var(--dsw-alias-border-l2)}
.llmMask-mask-head{display:grid;grid-template-columns:minmax(140px,1fr) minmax(190px,1.3fr) minmax(120px,1fr) auto;align-items:center;gap:18px;padding:16px 20px}
.llmMask-rule-counts{display:flex;flex-wrap:wrap;gap:6px}.llmMask-rule-counts span{padding:3px 6px;border-radius:4px;background:var(--dsw-alias-bg-layer-2);font-size:11px;color:var(--dsw-alias-label-tertiary)}
.llmMask-profile-options{border-top:1px dashed var(--dsw-alias-border-l2);padding:0 20px 14px}.llmMask-root summary{cursor:pointer;font-size:12px;font-weight:500;padding:10px 0;color:var(--dsw-alias-label-tertiary)}
.llmMask-identity-fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));align-items:start;gap:12px;margin:4px 0 20px}.llmMask-identity-fields>p{grid-column:1/-1;margin:0;font-size:12px;color:var(--dsw-alias-label-tertiary)}
.llmMask-root h4{margin:18px 0 10px;font-size:13px}.llmMask-header-row,.llmMask-fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));align-items:end;gap:12px;margin:12px 0;padding:12px;background:var(--dsw-alias-bg-layer-2);border-radius:8px}
.llmMask-header-row{grid-template-columns:minmax(160px,1fr) minmax(180px,2fr) auto}.llmMask-header-row button,.llmMask-fields button{justify-self:end;align-self:end}
.llmMask-removals{max-width:640px;margin:18px 0}.llmMask-advanced{padding:4px 14px;background:var(--dsw-alias-bg-layer-2);border-radius:8px}
@container llm-mask (max-width:900px){.llmMask-mask-head{grid-template-columns:minmax(130px,1fr) minmax(170px,1.3fr) auto}.llmMask-rule-counts{grid-column:1/3;grid-row:2}.llmMask-mask-head>button{grid-column:3;grid-row:1}}
@media(max-width:640px){.llmMask-panel{padding:14px}}
@container llm-mask (max-width:640px){.llmMask-section-head{padding:14px;align-items:flex-start}.llmMask-section-head p{max-width:220px}.llmMask-table{display:block;min-width:0;table-layout:auto}.llmMask-table thead{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}.llmMask-table tbody,.llmMask-table tr{display:block}.llmMask-table tr{padding:8px 14px;border-bottom:1px solid var(--dsw-alias-border-l2)}.llmMask-table td{display:block;padding:7px 0;border:0}.llmMask-table td::before{content:attr(data-label);display:block;font-size:12px;color:var(--dsw-alias-label-tertiary);margin-bottom:6px}.llmMask-table td.llmMask-empty::before{display:none}.llmMask-mask-head{padding:14px;gap:12px;grid-template-columns:1fr}.llmMask-mask-head>button,.llmMask-rule-counts{grid-column:auto;grid-row:auto}.llmMask-mask-head>button{justify-self:start}.llmMask-profile-options{padding:0 14px 14px}.llmMask-header-row,.llmMask-fields,.llmMask-identity-fields{grid-template-columns:1fr}.llmMask-header-row button,.llmMask-fields button{justify-self:start}}`
export function mountStyles() {
  if (typeof document === 'undefined') return () => {}
  const id = 'llm-mask-settings-css'
  if (document.getElementById(id)) return () => {}
  const style = document.createElement('style'); style.id = id; style.textContent = CSS; document.head.append(style)
  return () => style.remove()
}
