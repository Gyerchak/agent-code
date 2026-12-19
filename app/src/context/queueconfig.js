import { watchFile } from "node:fs"
import path from "node:path"
import { config, configDir, configRevision, flushConfig, saveConfig, syncQueuePreference } from "./config"
import { followupMode } from "./followups"

// Boxes with private settings watch their own file. Shared boxes and web
// windows follow the same preference even during long, otherwise idle turns.
watchFile(path.join(configDir, "config.json"), { interval: 500, persistent: false }, syncQueuePreference)

export function currentFollowupMode() {
  configRevision()
  return followupMode(config.codexQueue).value
}

export function setFollowupMode(value, session) {
  syncQueuePreference()
  const mode = followupMode(value).value
  if (config.codexQueue !== mode) {
    config.codexQueue = mode
    saveConfig()
    flushConfig()
  }
  // Only release a confirmed hold on the tab where Queue was explicitly
  // selected. Merely receiving the setting from a sibling never sends a note.
  const released = mode === "queue" ? session?.queueHeld?.() ?? 0 : 0
  return { mode, released }
}
