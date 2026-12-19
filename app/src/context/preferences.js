import { config, configRevision } from "./config"
import { memoryEnabled } from "./conversations"

// Both the picker and the generated Markdown get their meaning from this table.
export const preferenceModes = [
  { id: "aware", title: "Be aware", text: "These details are background information. They imply no action or restriction." },
  { id: "best", title: "When best", text: "Follow a preference when it is the best fit for the task." },
  { id: "necessary", title: "When necessary", text: "Apply a preference only when the task requires it." },
  { id: "possible", title: "Whenever possible", text: "Follow applicable preferences whenever feasible." },
  { id: "only", title: "Only", text: "For choices covered here, use only the listed options. If none fits, explain the conflict." },
]

export const preferenceMode = (mix) => preferenceModes.find((mode) => mode.id === mix?.preferenceIntensity) ?? preferenceModes[0]

const available = (id) => (config.plugin_enabled?.["acode-" + id] ?? config.plugin_enabled?.["occ-" + id]) !== false

export function preferenceControl(s) {
  configRevision()
  const shared = config.agentMixFile && config.agentMixFile !== "prompt"
  const mix = (!shared && config.sessionAgentMix?.[s?.sessionID]) || config.agentMix
  const on = !mix?.preferencesPaused
  const label = on ? preferenceMode(mix).title : "off"
  return {
    id: "preferences", available: available("agents"), icon: on ? "◉" : "○", on, color: "success",
    label: "Preferences · " + label, extra: shared ? " · shared" : "",
    click: "preferences.toggle", right: "preferences.settings", ctrl: "preferences.list",
    action: on ? "Left off · Right level" : "Left on · Right level",
    hint: "right click for strength",
  }
}

export function memoryControl(s) {
  const on = memoryEnabled(s?.sessionID)
  return {
    id: "memory", available: available("memory"), icon: on ? "◉" : "○", on, color: "success",
    label: "Memory · " + (on ? "on" : config.memoryUse === false ? "off globally" : "paused"),
    action: !s?.sessionID || config.memoryUse === false ? "Right click for notes"
      : on ? "Left pause · Right notes" : "Left on · Right notes",
    click: "memory.toggle", right: "memory.list", hint: "right click for notes",
  }
}
