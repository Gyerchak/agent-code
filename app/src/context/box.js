import { constants, copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readlinkSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { exit } from "./app"
import { flushConfig } from "./config"
import { log } from "./log"

// ---------------------------------------------------------------------------
// acode-box: when Agent Code runs inside a box (launched by box/scripts/acode-box.sh, which sets ACODE_BOX_DIR), the box
// uses Agent Code's own settings by default. "Own settings" gives the box its own copy (cfg/agent-code,
// switched on by the cfg/own-settings marker); "Reset to factory default" goes back to Agent Code's settings.
// Changing either restarts Agent Code: exit code 75 tells the launcher to start it again.
// ---------------------------------------------------------------------------

export const boxDir = process.env.ACODE_BOX_DIR || undefined
export const BOX_RESTART = 75

const marker = () => path.join(boxDir , "cfg", "own-settings")
const boxConfig = () => path.join(boxDir , "cfg", "agent-code", "config.json")
const boxDefaults = () => path.join(boxDir , "box", "settings.json")
const mainConfig = () => process.env.ACODE_MAIN_CONFIG || path.join(os.homedir(), ".config", "agent-code", "config.json")

/** True when this box keeps its own settings (false: Agent Code's shared settings). */
export function ownSettings() {
  return !!boxDir && existsSync(marker())
}

const read = (file        ) => {
  try {
    return JSON.parse(readFileSync(file, "utf8"))
  } catch {
    return undefined
  }
}

/**
 * A box's own settings start from its defaults (box/settings.json, written by `acode-box` from
 * ~/.config/agent-code/acode-box/settings.json), plus Agent Code's providers so its models stay available.
 */
function initialOwnSettings() {
  const main = read(mainConfig()) ?? {}
  const defaults = read(boxDefaults())
  const out                          = defaults ?? { ...main }
  if (!defaults) for (const key of Object.keys(out)) {
    if (key.startsWith("session") || ["tabs", "promptHistory", "recentModels", "stash", "codeModeSessions", "harnessTitles"].includes(key)) delete out[key]
  }
  if (out.model === undefined && main.model !== undefined) out.model = main.model
  for (const key of ["providers", "providersImported", "mcpImported"]) if (main[key] !== undefined) out[key] = main[key]
  return out
}

/** Switch the box to its own settings (its defaults, or the copy it had) or back to Agent Code's. */
export function setOwnSettings(on         ) {
  if (!boxDir) return
  flushConfig()
  if (on) {
    if (!existsSync(boxConfig())) {
      mkdirSync(path.dirname(boxConfig()), { recursive: true })
      writeFileSync(boxConfig(), JSON.stringify(initialOwnSettings(), null, 2) + "\n")
    }
    writeFileSync(marker(), "This box uses its own Agent Code settings (cfg/agent-code). Remove this file to use Agent Code's settings.\n")
  } else rmSync(marker(), { force: true })
}

/** Factory default: the box uses Agent Code's settings again; its own copy is kept as a dated backup. */
export function resetBox() {
  if (!boxDir) return
  flushConfig()
  rmSync(marker(), { force: true })
  if (existsSync(boxConfig())) renameSync(boxConfig(), `${boxConfig()}.bak-${new Date().toISOString().replace(/[:.]/g, "-")}`)
}

// A new box starts with AGENTS.md only. Create the Claude-specific files
// on first use, leaving existing boxes and Claude's trust decision alone.
export function prepareClaudeBox(cwd) {
  if (!boxDir || path.resolve(cwd) !== path.resolve(boxDir)) return
  const instructions = path.join(boxDir, "CLAUDE.md")
  if (existsSync(path.join(boxDir, "AGENTS.md")) && !existsSync(instructions)) {
    const dir = path.join(boxDir, ".claude")
    for (const folder of [dir, path.join(dir, "hooks")]) {
      mkdirSync(folder, { recursive: true })
      if (!lstatSync(folder).isDirectory()) throw new Error(`Expected a local folder at ${folder}`)
    }
    for (const name of ["hooks/boundary.sh", "settings.json"]) {
      try {
        copyFileSync(new URL("../box-template/.claude/" + name, import.meta.url), path.join(dir, name), constants.COPYFILE_EXCL)
      } catch (error) {
        if (error.code !== "EEXIST") throw error
      }
    }
    try { writeFileSync(instructions, "@AGENTS.md\n", { flag: "wx" }) }
    catch (error) { if (error.code !== "EEXIST") throw error }
  }
  // The link is for browsing local history. A real sessions/claude
  // directory (e.g. a manually restored backup) always takes precedence.
  try {
    const link = path.join(boxDir, "sessions", "claude")
    const target = path.resolve(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude"), "projects", path.resolve(boxDir).replace(/[^a-zA-Z0-9]/g, "-"))
    const current = lstatSync(link, { throwIfNoEntry: false })
    if (current && (!current.isSymbolicLink() || readlinkSync(link) === target)) return
    mkdirSync(path.dirname(link), { recursive: true })
    if (current) rmSync(link)
    symlinkSync(target, link, "dir")
  } catch (error) {
    log("could not link Claude sessions", error)
  }
}

/** Restart Agent Code inside the box (the launcher starts it again with the new settings). */
export function restartBox() {
  exit(BOX_RESTART)
}
