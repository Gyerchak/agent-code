import { createMemo, createSignal } from "solid-js"
import { codexContext, modelMeta } from "../context/catalog"
import { configRevision } from "../context/config"
import { effectiveLimit, formatLimit, limitChoice, limitMode, limitPresets, setLimitChoice } from "../context/contextlimit"
import { harnessModel } from "../context/providers"
import { active, tabs } from "../context/tabs"
import { dialog, DialogPrompt, DialogSelect } from "../ui/dialog"
import { toast } from "../ui/toast"

export function limitSummary(s) {
  configRevision()
  const { value } = limitChoice(s.model, s.sessionID)
  const mode = limitMode(harnessModel(s.model)?.harness.id)
  const n = effectiveLimit(mode, value, mode === "window" ? modelMeta(s.model).context : s.context?.max)
  return n ? formatLimit(n) + (mode === "window" ? " window" : mode === "compact" ? " compact" : " warning") : "native"
}

export function openContextLimit(model, onClose) {
  const tab = active()
  const value = model ?? tab.store.model
  if (!value || value.endsWith("/@current")) return toast.show({ variant: "info", message: "Wait for the model to load." })
  dialog.push(() => <ContextLimit tab={tab} model={value} defaults={!!model} />, onClose, "large")
}

function ContextLimit(props) {
  const { tab, model } = props
  const s = tab.store
  const id = s.sessionID
  const via = harnessModel(model)
  const mode = limitMode(via?.harness.id)
  const native = mode === "window"
  const metadata = modelMeta(model, s.models.find((m) => m.value === model)?.resolvedModel)
  const canOverride = !!id && model === s.model
  const max = native ? metadata.context : (canOverride && s.context?.max) || metadata.context
  const [defaults, setDefaults] = createSignal(props.defaults || !canOverride)
  const choices = () => (configRevision(), limitChoice(model, id))
  const current = () => defaults() ? choices().normal : choices().own
  const label = (n) => n ? formatLimit(n) : "Native"
  const min = native ? 32_000 : 1000
  const presets = limitPresets(max).filter((n) => n >= min)
  const options = createMemo(() => {
    const rows = []
    const inherited = effectiveLimit(mode, choices().normal, max)
    const group = native ? "Codex window · applies when idle" : mode === "compact" ? "Compact after a turn · uses tokens" : "Warn only · harness manages compaction"
    if (!defaults()) rows.push({ title: "Use model default", value: "inherit", category: group, footer: label(inherited) })
    if (defaults() && mode === "compact") rows.push({ title: "Follow Small sessions", value: "inherit", category: group, footer: label(effectiveLimit(mode, undefined, max)) })
    rows.push({
      title: native ? "Full window" : mode === "compact" ? "Native compaction only" : "No warning",
      value: "native", category: group, footer: native && max ? formatLimit(max) : undefined,
      description: native && !max ? "Waiting for Codex to publish the maximum" : undefined,
    })
    if (!native || max) {
      for (const n of presets) {
        const usable = native && codexContext(via.model, n).effectiveContext
        rows.push({ title: formatLimit(n) + " tokens", value: String(n), category: group,
          description: usable && usable < n ? "~" + usable.toLocaleString() + " usable" : undefined })
      }
      if (!max || max >= min) rows.push({ title: "Custom…", value: "custom", category: group,
        footer: typeof current() === "number" && !presets.includes(current()) ? formatLimit(current()) : undefined })
    }
    return rows
  })
  const selected = () => current() === undefined ? (defaults() && mode !== "compact" ? "native" : "inherit")
    : typeof current() === "number" && !presets.includes(current()) ? "custom" : String(current())
  const apply = (value) => {
    if (!defaults() && (tab.disposed || id !== s.sessionID || model !== s.model))
      return toast.show({ variant: "warning", message: "The active session changed. Reopen Context limit." })
    const next = value === "native" && defaults() && mode !== "compact" ? undefined : value
    setLimitChoice(model, defaults() ? undefined : id, next)
    let pending = false
    for (const target of tabs()) {
      if (target.store.model !== model || (!defaults() && target !== tab)) continue
      target.refreshContextLimit()
      if (target.store.pendingContextWindow) pending = true
    }
    const overridden = defaults() && canOverride && choices().own !== undefined
    dialog.pop()
    toast.show({ variant: "success", message: overridden ? "Model default saved. This session keeps its override."
      : pending ? "Saved. Codex will reconnect when idle, after queued work and drafts clear."
      : defaults() ? "Model default saved" : "Session context setting saved" })
  }
  const pick = ({ value }) => {
    if (value === "custom") return dialog.push(() => (
      <DialogPrompt
        title={"Tokens · " + formatLimit(min) + (max ? " to " + formatLimit(max) : " or more")}
        placeholder="128000 or 128K"
        onConfirm={(text) => {
          const input = text.trim().match(/^(\d+)\s*(k|m)?$/i)
          const n = input && Number(input[1]) * ({ k: 1000, m: 1_000_000 }[input[2]?.toLowerCase()] ?? 1)
          if (!Number.isSafeInteger(n) || n < min || (max && n > max))
            return toast.show({ variant: "warning", message: "Enter a whole token count in the shown range." })
          dialog.pop()
          apply(n)
        }}
      />
    ))
    apply(value === "inherit" ? undefined : value === "native" ? value : Number(value))
  }
  return (
    <DialogSelect
      title={(canOverride ? "Context limit · " : "Default context limit · ") + tab.modelLabel(model)}
      tabs={canOverride ? [{ key: "session", title: "This session" }, { key: "model", title: "Model default" }] : undefined}
      tab={defaults() ? "model" : "session"}
      onTab={(key) => setDefaults(key === "model")}
      options={options()}
      current={selected()}
      onSelect={pick}
    />
  )
}
