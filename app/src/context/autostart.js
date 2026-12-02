import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { log } from "./log"
import { findBinary, isMac, isWindows } from "./platform"
import { stateDir } from "./paths"

// ---------------------------------------------------------------------------
// Start Agent Code in the background (`acode --background <folder>`) with the user's session:
//   Linux    a systemd --user service  (agent-code-remote.service)
//   macOS    a launch agent            (~/Library/LaunchAgents/com.agentcode.remote.plist)
//   Windows  a .cmd in the Startup folder
// An acode-box gets its own name (a short hash of the box folder is added), so a box and the main acode both run.
// Only the one named service / agent / file is ever started, stopped or removed: never a pattern.
// ---------------------------------------------------------------------------

const boxDir = process.env.ACODE_BOX_DIR ? path.resolve(process.env.ACODE_BOX_DIR) : undefined
const suffix = boxDir ? createHash("sha1").update(boxDir).digest("hex").slice(0, 8) : ""

export const serviceName = `agent-code-remote${suffix ? "-" + suffix : ""}`
export const unitName = `${serviceName}.service`
export const agentLabel = `com.agentcode.remote${suffix ? "." + suffix : ""}`

const home = os.homedir()
const configHome = () => process.env.XDG_CONFIG_HOME || path.join(home, ".config")
export const unitFile = () => path.join(configHome(), "systemd", "user", unitName)
export const plistFile = () => path.join(home, "Library", "LaunchAgents", `${agentLabel}.plist`)
export const startupFile = () =>
  path.join(process.env.APPDATA || path.join(home, "AppData", "Roaming"), "Microsoft", "Windows", "Start Menu", "Programs", "Startup", `${serviceName}.cmd`)

/** The Agent Code folder (the one with bin/acode): the build sits in dist/, this file in src/context/ when not built. */
function appRoot() {
  let dir = path.dirname(fileURLToPath(import.meta.url))
  for (let i = 0; i < 4; i++) {
    if (existsSync(path.join(dir, "bin", "acode"))) return dir
    dir = path.dirname(dir)
  }
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
}

/** The command that starts the background Agent Code for this folder: [program, ...arguments] and extra environment. */
function command(folder) {
  const root = appRoot()
  const env = {}
  // A box has its own launcher (it sets the box's settings, sessions and paths up, then runs acode on the box folder).
  const boxScript = boxDir ? path.join(boxDir, "box", "scripts", "acode-box.sh") : undefined
  if (boxScript && existsSync(boxScript) && !isWindows) return { argv: [findBinary("bash") || "/bin/bash", boxScript, "run", "--", "--background"], env }
  if (boxDir) env.ACODE_BOX_DIR = boxDir
  const bin = path.join(root, "bin", isWindows ? "acode.cmd" : "acode")
  return { argv: [bin, "--background", folder], env }
}

// --- systemd -----------------------------------------------------------------

/** One ExecStart word: double quotes, with \ " % (specifier) and $ (variable) escaped. */
const sdQuote = (value) =>
  '"' + String(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/%/g, "%%").replace(/\$/g, () => "$$") + '"'
/** A path setting: no quotes (spaces are fine), only % is special. */
const sdPath = (value) => String(value).replace(/%/g, "%%")
const oneLine = (value) => String(value).replace(/[\r\n]+/g, " ")

export function unitText(folder) {
  const { argv, env } = command(folder)
  const environment = { ...env }
  for (const key of ["PATH", "ACODE_NODE"]) if (process.env[key]) environment[key] = process.env[key]
  const lines = [
    "[Unit]",
    `Description=Agent Code in the background (Remote server) - ${oneLine(folder)}`,
    "After=network-online.target",
    "Wants=network-online.target",
    "",
    "[Service]",
    "Type=simple",
    `WorkingDirectory=${sdPath(folder)}`,
    `ExecStart=${argv.map(sdQuote).join(" ")}`,
    ...Object.entries(environment).map(([key, value]) => `Environment=${sdQuote(`${key}=${value}`)}`),
    "Restart=on-failure",
    "RestartSec=5",
    "",
    "[Install]",
    "WantedBy=default.target",
    "",
  ]
  return lines.join("\n")
}

const systemctl = (...args) => spawnSync("systemctl", ["--user", ...args], { encoding: "utf8", timeout: 20_000 })

let lingerCache
function linger() {
  if (lingerCache && Date.now() - lingerCache.at < 30_000) return lingerCache.value
  let value
  try {
    const result = spawnSync("loginctl", ["show-user", os.userInfo().username, "-p", "Linger", "--value"], { encoding: "utf8", timeout: 5000 })
    if (result.status === 0) value = result.stdout.trim() === "yes"
  } catch {}
  lingerCache = { at: Date.now(), value }
  return value
}

// --- macOS -------------------------------------------------------------------

const xml = (value) => String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")

export function plistText(folder) {
  const { argv, env } = command(folder)
  const environment = { ...env }
  for (const key of ["PATH", "ACODE_NODE"]) if (process.env[key]) environment[key] = process.env[key]
  const logFile = path.join(stateDir, `${serviceName}.log`)
  const entries = Object.entries(environment).map(([key, value]) => `    <key>${xml(key)}</key>\n    <string>${xml(value)}</string>`)
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
    "<dict>",
    "  <key>Label</key>",
    `  <string>${xml(agentLabel)}</string>`,
    "  <key>ProgramArguments</key>",
    "  <array>",
    ...argv.map((arg) => `    <string>${xml(arg)}</string>`),
    "  </array>",
    "  <key>WorkingDirectory</key>",
    `  <string>${xml(folder)}</string>`,
    "  <key>RunAtLoad</key>",
    "  <true/>",
    "  <key>KeepAlive</key>",
    "  <dict>",
    "    <key>SuccessfulExit</key>",
    "    <false/>",
    "  </dict>",
    "  <key>StandardOutPath</key>",
    `  <string>${xml(logFile)}</string>`,
    "  <key>StandardErrorPath</key>",
    `  <string>${xml(logFile)}</string>`,
    ...(entries.length ? ["  <key>EnvironmentVariables</key>", "  <dict>", ...entries, "  </dict>"] : []),
    "</dict>",
    "</plist>",
    "",
  ].join("\n")
}

// --- Windows -----------------------------------------------------------------

/** Inside a .cmd file: % is doubled; the words are in double quotes. */
const cmdQuote = (value) => `"${String(value).replace(/%/g, "%%")}"`

export function startupText(folder) {
  const { argv, env } = command(folder)
  const [program, ...rest] = argv
  return [
    "@echo off",
    "rem Agent Code in the background (Remote server). Made by Agent Code: remove it in the Remote settings.",
    ...Object.entries(env).map(([key, value]) => `set "${key}=${String(value).replace(/%/g, "%%")}"`),
    `cd /d ${cmdQuote(folder)}`,
    `start "" /min ${cmdQuote(program)} ${rest.map(cmdQuote).join(" ")}`,
    "",
  ].join("\r\n")
}

// --- the public functions ----------------------------------------------------

/** The service file's folder (the WorkingDirectory it was installed with), when there is one. */
function installedFolder() {
  try {
    if (isWindows) return /^cd \/d "(.*)"\s*$/m.exec(readFileSync(startupFile(), "utf8"))?.[1]?.replace(/%%/g, "%")
    if (isMac) return /<key>WorkingDirectory<\/key>\s*<string>(.*?)<\/string>/.exec(readFileSync(plistFile(), "utf8"))?.[1]
    return /^WorkingDirectory=(.*)$/m.exec(readFileSync(unitFile(), "utf8"))?.[1]?.replace(/%%/g, "%")
  } catch {}
}

/** { supported, installed, how, folder?, linger?, note? }: what the settings page shows. */
export function autostartState() {
  if (isWindows) {
    const installed = existsSync(startupFile())
    return { supported: true, installed, how: `Startup folder (${path.basename(startupFile())})`, folder: installed ? installedFolder() : undefined }
  }
  if (isMac) {
    const installed = existsSync(plistFile())
    return { supported: true, installed, how: `launch agent ${agentLabel}`, folder: installed ? installedFolder() : undefined }
  }
  if (process.platform === "linux") {
    const supported = !!findBinary("systemctl")
    if (!supported) return { supported: false, installed: false, how: "needs systemd (systemctl)" }
    const installed = existsSync(unitFile())
    const lingering = linger()
    return {
      supported: true,
      installed,
      how: `systemd user service ${unitName}`,
      folder: installed ? installedFolder() : undefined,
      linger: lingering,
      // Without lingering, a user service runs from login to logout only.
      note:
        lingering === false
          ? `It starts when you log in. To start it without a login, run once: loginctl enable-linger ${os.userInfo().username}`
          : undefined,
    }
  }
  return { supported: false, installed: false, how: "not available on this system" }
}

const fail = (message) => ({ ok: false, error: message, ...autostartState() })

/** Start `acode --background <folder>` with the computer / login. Returns { ok, error?, ...autostartState() }. */
export function installAutostart(folder = process.cwd()) {
  try {
    const where = path.resolve(String(folder || process.cwd()).replace(/^~(?=$|[\\/])/, home))
    if (!statSync(where).isDirectory()) return fail(`${where} is not a folder`)
    const state = autostartState()
    if (!state.supported) return fail(state.how)
    if (isWindows) {
      mkdirSync(path.dirname(startupFile()), { recursive: true })
      writeFileSync(startupFile(), startupText(where))
    } else if (isMac) {
      mkdirSync(path.dirname(plistFile()), { recursive: true })
      mkdirSync(stateDir, { recursive: true })
      // A loaded agent is replaced: unload the old one first (its error, "not loaded", does not matter).
      if (existsSync(plistFile())) spawnSync("launchctl", ["unload", "-w", plistFile()], { stdio: "ignore", timeout: 15_000 })
      writeFileSync(plistFile(), plistText(where))
      const result = spawnSync("launchctl", ["load", "-w", plistFile()], { encoding: "utf8", timeout: 15_000 })
      if (result.status !== 0) return fail(result.stderr?.trim() || "launchctl load failed")
    } else {
      mkdirSync(path.dirname(unitFile()), { recursive: true })
      writeFileSync(unitFile(), unitText(where))
      const steps = [["daemon-reload"], ["enable", unitName], ["restart", unitName]]
      for (const step of steps) {
        const result = systemctl(...step)
        if (result.status !== 0) return fail(`systemctl ${step[0]}: ${(result.stderr || result.error?.message || "failed").trim()}`)
      }
    }
    log("autostart installed", serviceName, where)
    return { ok: true, ...autostartState() }
  } catch (error) {
    log("autostart install", error)
    return fail(error?.message || String(error))
  }
}

/** Take the autostart away again (stops and removes only this one service / agent / file). */
export function removeAutostart() {
  try {
    if (isWindows) {
      rmSync(startupFile(), { force: true })
    } else if (isMac) {
      if (existsSync(plistFile())) spawnSync("launchctl", ["unload", "-w", plistFile()], { stdio: "ignore", timeout: 15_000 })
      rmSync(plistFile(), { force: true })
    } else {
      if (findBinary("systemctl")) systemctl("disable", "--now", unitName)
      rmSync(unitFile(), { force: true })
      if (findBinary("systemctl")) systemctl("daemon-reload")
    }
    log("autostart removed", serviceName)
    return { ok: true, ...autostartState() }
  } catch (error) {
    log("autostart remove", error)
    return fail(error?.message || String(error))
  }
}
