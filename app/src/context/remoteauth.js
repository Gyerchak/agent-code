import { createHash, randomBytes, randomInt, scrypt, scryptSync, timingSafeEqual } from "node:crypto"
import { mkdirSync, readFileSync, renameSync, rmdirSync, statSync, writeFileSync } from "node:fs"
import path from "node:path"
import { config } from "./config"
import { log } from "./log"
import { stateDir } from "./paths"

// ---------------------------------------------------------------------------
// Who may use the Remote server. Three ways in (config.remote.auth):
//   "code"   a 6-digit pairing code shown in Agent Code (10 minutes, single use, renewable)
//   "users"  a list of login names; a name's first sign-in sets its password
//   "single" one login + password set on the server; a new sign-in logs every other device out
// A signed-in device gets a random token; only its sha256 is kept. Passwords are scrypt hashes.
// Devices and passwords live in their own file (not config.json): every Agent Code window runs its own server and
// must see a sign-in, a new password or a revoked device made in another window at once, and config.json is merged
// per key from each window's memory, which would bring revoked devices back or lose a password set elsewhere.
// ---------------------------------------------------------------------------

const FILE = path.join(stateDir, "remote-auth.json")
const LOCK = `${FILE}.lock`
const DAY = 86_400_000
const REMEMBER_MS = 90 * DAY
const SESSION_MS = 12 * 3_600_000
const CODE_MS = 10 * 60_000
const MODES = ["code", "users", "single"]
const LABEL = { code: "a pairing code", users: "a login and password", single: "the server's login and password" }

export const authMode = () => (MODES.includes(config.remote?.auth) ? config.remote.auth : "code")

export const sha256 = (text) => createHash("sha256").update(String(text)).digest("hex")

/** Compares two strings in constant time (for the same length; a length mismatch is not secret). */
export function safeEqual(a, b) {
  const x = Buffer.from(String(a ?? ""))
  const y = Buffer.from(String(b ?? ""))
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y)
}

// -- The store file -------------------------------------------------------------------------------------------------

const empty = () => ({ users: [], single: undefined, devices: [], revoked: [] })
let cache = { mtime: -1, size: -1, data: empty() }

function read() {
  try {
    const stat = statSync(FILE)
    if (stat.mtimeMs === cache.mtime && stat.size === cache.size) return cache.data
    const data = { ...empty(), ...JSON.parse(readFileSync(FILE, "utf8")) }
    cache = { mtime: stat.mtimeMs, size: stat.size, data }
    return data
  } catch (error) {
    if (error?.code === "ENOENT") {
      cache = { mtime: -1, size: -1, data: empty() }
      return cache.data
    }
    // Unreadable for a moment (should not happen: writes are renames): keep what was read last.
    log("remote auth read", String(error?.message ?? error))
    return cache.data
  }
}

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)

/** Read, change and write the store under a lock, so two windows signing devices in at once don't lose one. */
function update(change) {
  mkdirSync(stateDir, { recursive: true })
  let held = false
  const until = Date.now() + 3000
  while (!held) {
    try {
      mkdirSync(LOCK)
      held = true
    } catch (error) {
      if (error?.code !== "EEXIST") throw error
      try {
        // A window that died holding the lock.
        if (Date.now() - statSync(LOCK).mtimeMs > 10_000) rmdirSync(LOCK)
      } catch {}
      if (Date.now() > until) break
      sleep(15)
    }
  }
  try {
    cache.mtime = -1
    const data = structuredClone(read())
    const result = change(data)
    prune(data)
    const tmp = `${FILE}.${process.pid}.tmp`
    writeFileSync(tmp, JSON.stringify(data, null, 1), { mode: 0o600 })
    renameSync(tmp, FILE)
    const stat = statSync(FILE)
    cache = { mtime: stat.mtimeMs, size: stat.size, data }
    return result
  } finally {
    if (held)
      try {
        rmdirSync(LOCK)
      } catch {}
  }
}

const expiresAt = (device) => (device.remember ? device.lastSeen + REMEMBER_MS : device.created + SESSION_MS)

function prune(data) {
  const now = Date.now()
  for (const device of data.devices) if (expiresAt(device) <= now) data.revoked.push({ tokenHash: device.tokenHash, reason: "This device's sign-in expired", at: now })
  data.devices = data.devices.filter((device) => expiresAt(device) > now)
  // A revoked token's reason is kept an hour, so a device that comes back hears why it was signed out.
  data.revoked = data.revoked.filter((item) => now - item.at < 3_600_000).slice(-200)
}

// -- Passwords ------------------------------------------------------------------------------------------------------

const SCRYPT = { N: 16384, r: 8, p: 1 }
const scryptAsync = (password, salt, N, r, p) =>
  new Promise((resolve, reject) => scrypt(password, salt, 64, { N, r, p, maxmem: 64 * 1024 * 1024 }, (error, key) => (error ? reject(error) : resolve(key))))

export async function hashPassword(password) {
  const salt = randomBytes(16)
  const key = await scryptAsync(String(password), salt, SCRYPT.N, SCRYPT.r, SCRYPT.p)
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString("base64")}$${key.toString("base64")}`
}

function hashPasswordSync(password) {
  const salt = randomBytes(16)
  const key = scryptSync(String(password), salt, 64, { ...SCRYPT, maxmem: 64 * 1024 * 1024 })
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString("base64")}$${key.toString("base64")}`
}

export async function verifyPassword(password, stored) {
  const parts = String(stored ?? "").split("$")
  if (parts.length !== 6 || parts[0] !== "scrypt") {
    // No such login: spend the same time, so a wrong name and a wrong password look alike.
    await hashPassword(password)
    return false
  }
  const key = await scryptAsync(String(password), Buffer.from(parts[4], "base64"), Number(parts[1]), Number(parts[2]), Number(parts[3]))
  const want = Buffer.from(parts[5], "base64")
  return want.length === key.length && timingSafeEqual(want, key)
}

// -- Failed attempts per address ------------------------------------------------------------------------------------

// Within 10 minutes: 20 wrong tokens or 10 wrong sign-ins block that address for the rest of those 10 minutes.
const WINDOW = 10 * 60_000
const LIMITS = { token: 20, login: 10 }
const failures = new Map()

export function failed(ip, kind = "token") {
  const now = Date.now()
  const key = `${kind}:${ip}`
  const entry = failures.get(key)
  failures.set(key, entry && now - entry.since < WINDOW ? { count: entry.count + 1, since: entry.since } : { count: 1, since: now })
  if (failures.size > 5000) for (const [name, item] of failures) if (now - item.since > WINDOW) failures.delete(name)
}

/** Seconds this address must still wait, or 0. */
export function blockedFor(ip, kind = "token") {
  const key = `${kind}:${ip}`
  const entry = failures.get(key)
  if (!entry) return 0
  const left = entry.since + WINDOW - Date.now()
  if (left <= 0) {
    failures.delete(key)
    return 0
  }
  return entry.count >= LIMITS[kind] ? Math.ceil(left / 1000) : 0
}

export function clearFailures(ip, kind = "token") {
  failures.delete(`${kind}:${ip}`)
}

// -- Pairing code (this window only: the code pairs with the server whose QR showed it) -------------------------------

let pairing

/** The current pairing code (a new one when asked, or when the old one was used, expired or guessed at too often). */
export function pairingCode(renew = false) {
  const now = Date.now()
  if (renew || !pairing || pairing.used || pairing.expires <= now || pairing.misses >= 20)
    pairing = { code: String(randomInt(0, 1_000_000)).padStart(6, "0"), expires: now + CODE_MS, misses: 0, used: false }
  return { code: pairing.code, expires: pairing.expires }
}

function usePairingCode(code) {
  if (!pairing || pairing.used || pairing.expires <= Date.now() || pairing.misses >= 20) return false
  if (!/^\d{6}$/.test(code) || !safeEqual(code, pairing.code)) {
    pairing.misses++
    return false
  }
  pairing.used = true
  return true
}

// -- Devices --------------------------------------------------------------------------------------------------------

let kickHook = () => {}
/** Called with (device ids, reason) when this window signs devices out (the server ends their live connections). */
export function onKick(fn) {
  kickHook = fn
}

function revokeIn(data, ids, reason) {
  const now = Date.now()
  const gone = data.devices.filter((device) => ids.includes(device.id))
  for (const device of gone) data.revoked.push({ tokenHash: device.tokenHash, reason, at: now })
  data.devices = data.devices.filter((device) => !ids.includes(device.id))
  return gone.map((device) => device.id)
}

function kick(ids, reason) {
  if (!ids.length) return
  try {
    kickHook(ids, reason)
  } catch (error) {
    log("remote kick", error)
  }
}

const cleanDevice = (value) => String(value ?? "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, 60) || "A device"
const cleanName = (value) => String(value ?? "").replace(/[\u0000-\u001f]/g, "").trim().slice(0, 60)
const sameName = (a, b) => String(a ?? "").toLowerCase() === String(b ?? "").toLowerCase()

/** The device a token belongs to (renewing a remembered one), or undefined. */
export function checkToken(token) {
  if (!token || token.length > 200) return undefined
  const hash = sha256(token)
  let found
  // Every entry compared, so the time taken doesn't tell where in the list a token is.
  for (const device of read().devices) if (safeEqual(device.tokenHash, hash)) found = device
  if (!found) return undefined
  const now = Date.now()
  if (expiresAt(found) <= now) {
    update(() => {})
    return undefined
  }
  // Renewed on use, written at most every 10 minutes.
  if (now - found.lastSeen > 10 * 60_000)
    update((data) => {
      const device = data.devices.find((item) => item.id === found.id)
      if (device) device.lastSeen = now
    })
  return found
}

/** Why a token stopped working (revoked, taken over, expired), if it did lately. */
export function revokedReason(token) {
  if (!token || token.length > 200) return undefined
  const hash = sha256(token)
  return read().revoked.find((item) => safeEqual(item.tokenHash, hash))?.reason
}

/** Whether a device is still signed in (another window may have revoked it). */
export function deviceAlive(id) {
  const now = Date.now()
  return read().devices.some((device) => device.id === id && expiresAt(device) > now)
}

export function listDevices() {
  return read().devices.map(({ tokenHash, ...device }) => ({ ...device, expires: expiresAt(device) }))
}

export function revokeDevice(id, reason = "This device was signed out on the server") {
  const ids = update((data) => revokeIn(data, [id], reason))
  kick(ids, reason)
  return ids.length > 0
}

export function revokeAll(reason = "Every device was signed out on the server") {
  const ids = update((data) => revokeIn(data, data.devices.map((device) => device.id), reason))
  kick(ids, reason)
  return ids.length
}

/** Sign out the given device (the one whose token this is). */
export function logout(token) {
  const device = checkToken(token)
  if (!device) return false
  update((data) => revokeIn(data, [device.id], "Signed out"))
  kick([device.id], "Signed out")
  return true
}

function issue(fields, ip, revokeOthers) {
  const token = randomBytes(32).toString("base64url")
  const now = Date.now()
  const device = { id: randomBytes(9).toString("base64url"), name: fields.name, user: fields.user, tokenHash: sha256(token), created: now, lastSeen: now, remember: !!fields.remember }
  const revoked = update((data) => {
    const others = revokeOthers ? revokeIn(data, data.devices.map((item) => item.id), revokeOthers) : []
    data.devices.push(device)
    return others
  })
  kick(revoked, revokeOthers)
  clearFailures(ip, "login")
  const { tokenHash, ...shown } = device
  return { status: 200, body: { token, user: device.user, expires: expiresAt(device) }, device: shown }
}

/** A sign-in (POST /api/remote/login): { status, body, device? }. Wrong ones count against the address. */
export async function login(body, ip) {
  const wait = blockedFor(ip, "login")
  if (wait) return { status: 429, body: { error: `Too many failed sign-ins: try again in ${Math.ceil(wait / 60)} min`, retryAfter: wait } }
  const kind = authMode()
  const name = cleanDevice(body?.device)
  const fail = (error) => {
    failed(ip, "login")
    return { status: 401, body: { error } }
  }
  if (String(body?.mode ?? "") !== kind) return { status: 400, body: { error: `This Agent Code signs in with ${LABEL[kind]}`, auth: kind } }
  if (kind === "code") {
    if (!usePairingCode(String(body.code ?? "").trim())) return fail("Wrong or expired pairing code: get a new one in Agent Code (Remote server → Pair a device)")
    // A paired phone or computer is meant to stay paired.
    return issue({ name, user: "paired", remember: body.remember !== false }, ip)
  }
  const user = cleanName(body.user)
  const password = String(body.password ?? "")
  if (!user || !password || password.length > 256) return fail("Wrong login or password")
  if (kind === "users") {
    const entry = read().users.find((item) => sameName(item.name, user))
    if (!entry) {
      await verifyPassword(password, undefined)
      return fail("Wrong login or password")
    }
    if (!entry.passwordHash) {
      if (password.length < 8) return { status: 400, body: { error: "This first sign-in sets your password: choose one of at least 8 characters" } }
      const hash = await hashPassword(password)
      // Only if no other window set it meanwhile.
      const set = update((data) => {
        const item = data.users.find((u) => sameName(u.name, entry.name))
        if (!item || item.passwordHash) return false
        item.passwordHash = hash
        return true
      })
      if (!set) return fail("Wrong login or password")
      log("remote: password set at first sign-in for", entry.name)
    } else if (!(await verifyPassword(password, entry.passwordHash))) return fail("Wrong login or password")
    return issue({ name, user: entry.name, remember: !!body.remember }, ip)
  }
  const single = read().single
  if (!single?.passwordHash) return { status: 403, body: { error: "No login is set up on the server yet (Remote server → Single account)" } }
  const passOk = await verifyPassword(password, single.passwordHash)
  if (!sameName(user, single.user) || !passOk) return fail("Wrong login or password")
  return issue({ name, user: single.user, remember: !!body.remember }, ip, "Signed in on another device")
}

// -- Users and the single account ---------------------------------------------------------------------------------

/** The "users" list: names and whether each has set its password. */
export function authUsers() {
  return read().users.map((item) => ({ name: item.name, hasPassword: !!item.passwordHash }))
}

/** The "single" account: its login and whether a password is set. */
export function singleAccount() {
  const single = read().single
  return single ? { user: single.user, hasPassword: !!single.passwordHash } : undefined
}

/** Set the allowed login names (kept passwords stay; devices of removed names are signed out). */
export function setRemoteUsers(names) {
  const wanted = []
  for (const raw of names ?? []) {
    const name = cleanName(raw)
    if (name && !wanted.some((item) => sameName(item, name))) wanted.push(name)
  }
  const reason = "Your login was removed on the server"
  const ids = update((data) => {
    const removed = data.users.filter((item) => !wanted.some((name) => sameName(name, item.name)))
    data.users = wanted.map((name) => data.users.find((item) => sameName(item.name, name)) ?? { name })
    return revokeIn(data, data.devices.filter((device) => removed.some((item) => sameName(item.name, device.user))).map((device) => device.id), reason)
  })
  kick(ids, reason)
  return authUsers()
}

/** Forget a user's password (the next sign-in sets a new one) and sign out its devices. */
export function resetRemoteUserPassword(name) {
  const reason = "Your password was reset on the server"
  const ids = update((data) => {
    const item = data.users.find((u) => sameName(u.name, name))
    if (item) delete item.passwordHash
    return revokeIn(data, data.devices.filter((device) => sameName(device.user, name)).map((device) => device.id), reason)
  })
  kick(ids, reason)
}

/** Set the single account's login and password (devices signed in with the old one are signed out). */
export function setSinglePassword(user, password) {
  const name = cleanName(user)
  if (!name) throw new Error("A login name is needed")
  if (String(password ?? "").length < 8) throw new Error("The password needs at least 8 characters")
  const passwordHash = hashPasswordSync(password)
  const reason = "The login or password was changed on the server"
  const ids = update((data) => {
    const old = data.single?.user
    data.single = { user: name, passwordHash }
    return revokeIn(data, data.devices.filter((device) => old && sameName(device.user, old)).map((device) => device.id), reason)
  })
  kick(ids, reason)
  return true
}
