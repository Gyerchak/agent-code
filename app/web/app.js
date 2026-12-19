// Agent Code web app: the browser side. It talks to an Agent Code window: the one on this computer (acode-web's
// server on 127.0.0.1, with the launcher's one-time code in the address, #c=…), or any window's Remote server from
// another device (signed in with a pairing code or a login; #pair=… / #user=… fill the sign-in in). Chats live in
// Agent Code; this page shows them and sends what you type. The "terminal view" shows Agent Code's own screen.
const $ = (id) => document.getElementById(id)
const REMOTE_KEY = "acode.remote.token"
const hashArgs = new URLSearchParams(location.hash.slice(1))
// "web": the launcher's key (this window only); "remote": a device's sign-in to a Remote server.
let token = sessionStorage.getItem("acode.web.t") || ""
let tokenKind = token ? "web" : ""
if (!token) {
  token = localStorage.getItem(REMOTE_KEY) || sessionStorage.getItem(REMOTE_KEY) || ""
  if (token) tokenKind = "remote"
}
const onThisComputer = ["127.0.0.1", "localhost", "[::1]", "::1"].includes(location.hostname)
// What /api/remote/info says about the server (its name, folder, how devices sign in, its certificate).
let info

async function claimKey() {
  // A pairing code from the QR is kept for this tab until it is used (a reload must not lose it).
  if (hashArgs.get("pair")) sessionStorage.setItem("acode.remote.pair", hashArgs.get("pair"))
  if (hashArgs.get("user")) sessionStorage.setItem("acode.remote.user", hashArgs.get("user"))
  history.replaceState(null, "", location.pathname)
  // The address carries a one-time code (other users can see a browser's command line); the page swaps it for the
  // key once and keeps the key for this window only.
  if (hashArgs.get("t")) {
    token = hashArgs.get("t")
    tokenKind = "web"
  } else if (hashArgs.get("c")) {
    const answer = await fetch("api/web/claim", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: hashArgs.get("c") }) })
    const data = await answer.json().catch(() => ({}))
    if (data.token) {
      token = data.token
      tokenKind = "web"
    } else if (!token) throw new Error(data.error || "This link was used already: start acode-web again.")
  }
  if (tokenKind === "web") sessionStorage.setItem("acode.web.t", token)
}

// ---------------------------------------------------------------------------------------------------- signing in
/** "Firefox on Android": the name this device gets in the server's device list. */
function deviceName() {
  const agent = navigator.userAgent
  const browser = /Edg\//.test(agent) ? "Edge" : /Firefox\//.test(agent) ? "Firefox" : /Chrome\//.test(agent) ? "Chrome" : /Safari\//.test(agent) ? "Safari" : "Browser"
  const system = /Android/.test(agent) ? "Android" : /iPhone|iPad|iPod/.test(agent) ? "iOS" : /Mac OS X/.test(agent) ? "macOS" : /Windows/.test(agent) ? "Windows" : /Linux/.test(agent) ? "Linux" : "a device"
  return `${browser} on ${system}`
}

let leaving = false
/** This device's sign-in stopped working (revoked, another device took the single account, expired): back to sign-in. */
function signedOut(reason) {
  if (tokenKind === "web") throw new Error("This page's key is old: open Agent Code again from acode-web.")
  if (leaving) return
  leaving = true
  localStorage.removeItem(REMOTE_KEY)
  sessionStorage.removeItem(REMOTE_KEY)
  sessionStorage.setItem("acode.remote.reason", reason || "Please sign in again.")
  location.reload()
}

async function loadInfo() {
  const response = await fetch("api/remote/info")
  if (!response.ok) throw new Error(`This Agent Code can't be reached (HTTP ${response.status}).`)
  info = await response.json()
}

/** The sign-in screen; resolves once this device has a token. */
function showLogin() {
  return new Promise((resolve) => {
    const box = $("login")
    box.classList.remove("hidden")
    $("login-server").textContent = info ? `${info.name}${info.window === "box" ? " · box" : ""} · ${info.folder}` : ""
    const reason = sessionStorage.getItem("acode.remote.reason")
    sessionStorage.removeItem("acode.remote.reason")
    $("login-reason").textContent = reason ?? ""
    $("login-reason").classList.toggle("hidden", !reason)
    const mode = info?.auth ?? "code"
    $("login-code").classList.toggle("hidden", mode !== "code")
    $("login-user").classList.toggle("hidden", mode === "code")
    $("login-note").textContent = mode === "users" ? "Your first sign-in sets your password." : mode === "single" ? "Signing in here signs every other device out." : ""
    $("login-fp").textContent = info?.tls ? `Certificate ${info.tls.slice(0, 23)}…` : location.protocol === "http:" && !onThisComputer ? "Not encrypted (http): use it on a network you trust." : ""
    $("login-fp").title = info?.tls ? `SHA-256 fingerprint of the server's certificate: ${info.tls}` : ""
    $("code-input").value = sessionStorage.getItem("acode.remote.pair") ?? ""
    $("user-input").value = sessionStorage.getItem("acode.remote.user") ?? ""
    $("remember-input").checked = localStorage.getItem("acode.remote.remember") === "1"
    const first = mode === "code" ? ($("code-input").value ? $("login-submit") : $("code-input")) : $("user-input").value ? $("password-input") : $("user-input")
    setTimeout(() => first.focus(), 0)
    $("login-form").onsubmit = async (event) => {
      event.preventDefault()
      const error = $("login-error")
      error.textContent = ""
      const remember = mode === "code" || $("remember-input").checked
      const body = mode === "code" ? { mode, code: $("code-input").value.replace(/\D/g, ""), device: deviceName() } : { mode, user: $("user-input").value.trim(), password: $("password-input").value, device: deviceName(), remember }
      $("login-submit").disabled = true
      try {
        const response = await fetch("api/remote/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
        const data = await response.json().catch(() => ({}))
        if (response.ok && data.token) {
          token = data.token
          tokenKind = "remote"
          if (mode !== "code") localStorage.setItem("acode.remote.remember", remember ? "1" : "0")
          ;(remember ? localStorage : sessionStorage).setItem(REMOTE_KEY, token)
          sessionStorage.removeItem("acode.remote.pair")
          $("password-input").value = ""
          box.classList.add("hidden")
          return resolve()
        }
        // The server signs in another way now: show that one.
        if (data.auth && data.auth !== mode) {
          await loadInfo().catch(() => {})
          return resolve(showLogin())
        }
        if (response.status === 401 && mode === "code") sessionStorage.removeItem("acode.remote.pair")
        error.textContent = data.error || `Sign-in failed (HTTP ${response.status})`
      } catch {
        error.textContent = "The server can't be reached."
      } finally {
        $("login-submit").disabled = false
      }
    }
  })
}

/** "⇄ remote · host" in the header's free top strip, when this page is not on this computer. */
function showRemoteBadge() {
  if (onThisComputer || !info) return
  const badge = $("remote-badge")
  badge.textContent = `⇄ remote · ${info.name}`
  badge.title = `Agent Code on ${info.name} (${info.folder})${info.tls ? `\nCertificate SHA-256 ${info.tls}` : ""}`
  badge.classList.remove("hidden")
  $("hint").textContent = `Agent Code runs on ${info.name} · Enter sends · Shift+Enter new line`
}

// composingNew: "New chat" was clicked; the next message makes a new tab (nothing may switch the page back meanwhile).
const state = { boot: undefined, active: undefined, tab: undefined, sessions: [], files: [], openParts: new Map(), sending: false, composingNew: false }

// ---------------------------------------------------------------------------------------------------- the server
async function api(method, url, body) {
  const response = await fetch(url, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  if (response.status === 401) {
    const data = await response.json().catch(() => ({}))
    signedOut(data.kicked || data.error)
    throw new Error("Signed out")
  }
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`)
  return data
}
const get = (path) => api("GET", `api/${path}`)
const post = (path, body = {}) => api("POST", `api/${path}`, body)

function toast(text, ms = 3200) {
  const box = $("toast")
  box.textContent = text
  box.classList.remove("hidden")
  clearTimeout(toast.timer)
  toast.timer = setTimeout(() => box.classList.add("hidden"), ms)
}

// ---------------------------------------------------------------------------------------------------- markdown
const escape = (text) => String(text ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c])
function inline(text) {
  // Code spans first, kept aside: emphasis and links apply only outside them (`*args, **kwargs` stays as typed).
  const spans = []
  const marked = escape(text).replace(/`([^`]+)`/g, (_, code) => `\u0000${spans.push(code) - 1}\u0000`)
  return marked
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer">$1</a>')
    .replace(/\u0000(\d+)\u0000/g, (_, index) => `<code>${spans[Number(index)]}</code>`)
}
function markdown(source) {
  const out = []
  const lines = String(source ?? "").replace(/\r/g, "").split("\n")
  let i = 0
  let list
  const closeList = () => {
    if (list) out.push(`</${list}>`)
    list = undefined
  }
  while (i < lines.length) {
    const line = lines[i]
    const fence = line.match(/^```(\w*)/)
    if (fence) {
      closeList()
      const code = []
      i++
      while (i < lines.length && !/^```/.test(lines[i])) code.push(lines[i++])
      i++
      out.push(`<pre><button class="copy">copy</button><code data-lang="${escape(fence[1])}">${escape(code.join("\n"))}</code></pre>`)
      continue
    }
    const heading = line.match(/^(#{1,4})\s+(.*)/)
    if (heading) {
      closeList()
      out.push(`<h${heading[1].length}>${inline(heading[2])}</h${heading[1].length}>`)
    } else if (/^\s*[-*]\s+/.test(line) || /^\s*\d+[.)]\s+/.test(line)) {
      const kind = /^\s*\d/.test(line) ? "ol" : "ul"
      if (list !== kind) {
        closeList()
        out.push(`<${kind}>`)
        list = kind
      }
      out.push(`<li>${inline(line.replace(/^\s*([-*]|\d+[.)])\s+/, ""))}</li>`)
    } else if (/^>\s?/.test(line)) {
      closeList()
      out.push(`<blockquote>${inline(line.replace(/^>\s?/, ""))}</blockquote>`)
    } else if (/^\|.*\|\s*$/.test(line)) {
      closeList()
      const rows = []
      while (i < lines.length && /^\|.*\|\s*$/.test(lines[i])) rows.push(lines[i++])
      const cells = (row) => row.trim().replace(/^\||\|$/g, "").split("|").map((cell) => cell.trim())
      const body = rows.filter((row) => !/^\|[\s:|-]+\|$/.test(row.trim()))
      out.push(`<table>${body.map((row, index) => `<tr>${cells(row).map((cell) => (index ? `<td>${inline(cell)}</td>` : `<th>${inline(cell)}</th>`)).join("")}</tr>`).join("")}</table>`)
      continue
    } else if (!line.trim()) closeList()
    else {
      closeList()
      const para = [line]
      while (i + 1 < lines.length && lines[i + 1].trim() && !/^(```|#{1,4}\s|\s*[-*]\s|\s*\d+[.)]\s|>|\|)/.test(lines[i + 1])) para.push(lines[++i])
      out.push(`<p>${inline(para.join("\n")).replace(/\n/g, "<br>")}</p>`)
    }
    i++
  }
  closeList()
  return out.join("")
}

// ---------------------------------------------------------------------------------------------------- sidebar
const ago = (ms) => {
  const minutes = Math.round((Date.now() - ms) / 60000)
  if (minutes < 60) return `${Math.max(1, minutes)}m`
  if (minutes < 1440) return `${Math.round(minutes / 60)}h`
  return `${Math.round(minutes / 1440)}d`
}
const dayOf = (ms) => {
  const days = Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(ms).setHours(0, 0, 0, 0)) / 86400000)
  return days <= 0 ? "Today" : days === 1 ? "Yesterday" : days < 7 ? "Previous 7 days" : days < 30 ? "Previous 30 days" : "Older"
}

function renderTabs() {
  const box = $("tabs")
  const signature = JSON.stringify([state.active, state.boot?.tabs?.map(({ key, title, agent, permissions, status }) => [key, title, agent, permissions, status])])
  if (box.signature === signature) return
  box.signature = signature
  box.innerHTML = ""
  for (const tab of state.boot?.tabs ?? []) {
    const item = document.createElement("div")
    item.className = `item${tab.key === state.active ? " active" : ""}`
    item.tabIndex = 0
    item.onkeydown = (event) => { if (event.key === "Enter" && event.target === item) item.click() }
    const status = tab.permissions ? "attention" : tab.status === "running" ? "running" : ""
    item.innerHTML = `<span class="dot ${status}"></span><span class="label">${escape(tab.title)}</span><span class="meta">${escape(tab.agent ?? "")}</span><button class="x" title="Close tab">✕</button>`
    item.onclick = (event) => {
      if (event.target.classList.contains("x")) return void closeTab(tab.key)
      void selectTab(tab.key)
    }
    box.append(item)
  }
}

function renderSessions() {
  const box = $("sessions")
  const filter = $("search").value.trim().toLowerCase()
  const signature = JSON.stringify([state.active, filter, Math.floor(Date.now() / 60000)])
  if (box.signature === signature && box.sessions === state.sessions) return
  box.signature = signature
  box.sessions = state.sessions
  box.innerHTML = ""
  let day
  for (const item of state.sessions) {
    const source = ({ claude: "Claude", codex: "Codex", dsh: "DeepSeek", opencode: "opencode" })[item.engine] ?? item.engine ?? ""
    if (filter && !`${item.title} ${source} ${item.id}`.toLowerCase().includes(filter)) continue
    const label = dayOf(item.time)
    if (label !== day) {
      day = label
      const title = document.createElement("div")
      title.className = "day"
      title.textContent = label
      box.append(title)
    }
    const row = document.createElement("div")
    row.className = `item history-row${item.open && item.open === state.active ? " active" : ""}`
    row.tabIndex = 0
    row.onkeydown = (event) => { if (event.key === "Enter") void row.onclick(event) }
    row.innerHTML = `<span class="label">${escape(item.title)}</span><span class="source">${escape(source)}</span><span class="meta">${item.cost ? `$${item.cost.toFixed(2)} · ` : ""}${ago(item.time)}</span>`
    row.title = item.title + "\nShift+click to continue with the current model"
    row.onclick = async (event) => {
      if (item.open && !event.shiftKey) return void selectTab(item.open)
      const opened = await post("web/open", { id: item.id, key: state.active, useCurrentModel: event.shiftKey })
      await refreshBoot()
      if (opened.key) await selectTab(opened.key)
    }
    box.append(row)
  }
  if (!box.childElementCount) box.textContent = filter ? "No matching chats" : "No saved chats"
}

// ---------------------------------------------------------------------------------------------------- the chat
function stepLine(parts) {
  const counts = Object.create(null)
  for (const part of parts) if (part.type === "tool") counts[part.name] = (counts[part.name] ?? 0) + 1
  return Object.entries(counts)
    .map(([name, count]) => (count > 1 ? `${name} ×${count}` : name))
    .join(" · ")
}

/** Preserve explicit opens and closes as the message streams. */
function keepOpen(box, key, expanded = false) {
  box.open = state.openParts.get(key) ?? expanded
  box.addEventListener("toggle", () => {
    if (!box.isConnected) return
    if (box.open === expanded) state.openParts.delete(key)
    else state.openParts.set(key, box.open)
  })
  return box
}

function renderPart(part, key, level) {
  if (part.type === "text") {
    const div = document.createElement("div")
    div.className = "md"
    div.innerHTML = (part.plan ? '<div class="foot">Proposed plan</div>' : "") + markdown(part.text)
    if (part.progress === true) {
      const box = document.createElement("details")
      box.className = "thought update"
      const summary = document.createElement("summary")
      summary.textContent = "Progress"
      box.append(summary, div)
      return keepOpen(box, key, level !== "low")
    }
    return div
  }
  if (part.type === "reasoning") {
    const box = document.createElement("details")
    box.className = "thought"
    const labelText = part.done ? `Thought${part.at ? " " + messageTime(part.at) : ""}${part.ms ? " · " + span(part.ms) : ""}` : "Thinking…"
    const heading = part.reasoningTokens ? labelText + " · " + Number(part.reasoningTokens).toLocaleString() + " tokens" : labelText
    if (!part.text.trim()) {
      const label = document.createElement("span")
      label.className = "foot"
      label.textContent = part.done ? heading + " · No summary provided" : heading
      return label
    }
    box.innerHTML = `<summary>${heading}</summary><pre>${escape(part.text)}</pre>`
    return keepOpen(box, key, level === "high")
  }
  const box = document.createElement("details")
  const failed = part.status === "error" || !!part.exit
  box.className = `tool${failed ? " error" : ""}`
  const live = part.status === "running" || part.status === "pending"
  const mark = live ? "…" : failed ? "✗" : "✓"
  const result = Number.isInteger(part.exit) ? "exit " + part.exit + " · " + mark : mark
  const preview = level === "high" && (part.progress || (live && part.name === "Bash" ? part.output?.trim().split("\n").at(-1) : ""))
  const title = [part.title, part.count ? part.count + (part.count === 1 ? " tool" : " tools") : ""].filter(Boolean).join(" · ")
  const body = [part.input && part.input !== "{}" ? part.input : part.title, part.progress, part.truncated ? "… output shortened" : "", part.output].filter(Boolean).join("\n") || (live ? "Waiting for output…" : "No output")
  box.innerHTML = `<summary><span class="name">${escape(part.name.replace(/^mcp__(.+?)__/, "$1."))}</span><span class="what">${escape(title)}</span><span class="state">${result}</span>${preview ? `<span class="progress">↳ ${escape(preview.slice(-300))}</span>` : ""}</summary><pre>${escape(body)}</pre>`
  if (live) requestAnimationFrame(() => {
    const pre = box.querySelector("pre")
    if (box.open) pre.scrollTop = pre.scrollHeight
  })
  return keepOpen(box, key)
}

function renderParts(message, worker) {
  const level = state.tab?.transcriptDetail ?? "low"
  const rows = []
  let run = []
  function flush() {
    if (!run.length) return
    if (run.length === 1) rows.push(renderPart(run[0].part, run[0].key, level))
    else {
      const items = run
      const group = keepOpen(document.createElement("details"), "steps:" + items[0].key)
      group.className = "steps"
      const summary = document.createElement("summary")
      summary.textContent = `${items.length} steps · ${stepLine(items.map((item) => item.part))}`
      group.append(summary)
      // Long runs may contain hundreds of calls. Build their bodies on demand.
      const fill = () => {
        if (group.open && group.childElementCount === 1)
          for (const { part, key } of items) group.append(renderPart(part, key, level))
      }
      if (group.open) fill()
      else group.addEventListener("toggle", fill)
      rows.push(group)
    }
    run = []
  }
  for (const [index, part] of message.parts.entries()) {
    if (part.type === "text" && !part.text.trim()) continue
    const key = JSON.stringify([state.active, state.tab?.sessionId, worker, message.id, level, part.type, part.id ?? index])
    if (level === "low" && part.type === "tool" && part.status === "completed" && !part.worker && !part.exit)
      run.push({ part, key })
    else {
      flush()
      rows.push(renderPart(part, key, level))
    }
  }
  flush()
  return rows
}

/** When a message was sent: "14:32" today, "Wed 14:32" this week, "19 Nov 14:32" before. */
function messageTime(ms) {
  const date = new Date(ms)
  const now = new Date()
  const clock = date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
  if (date.toDateString() === now.toDateString()) return clock
  if (now - date < 6 * 86_400_000) return `${date.toLocaleDateString([], { weekday: "short" })} ${clock}`
  return `${date.toLocaleDateString([], { day: "numeric", month: "short" })} ${clock}`
}

function renderMessages() {
  const tab = state.tab
  const box = $("messages")
  const chat = $("chat")
  const switched = box.tabKey !== state.active
  const atBottom = switched || chat.scrollTop + chat.clientHeight >= chat.scrollHeight - 40
  box.tabKey = state.active
  const messages = (tab?.messages ?? []).filter((m) => m.type === "assistant" || m.type === "user" || m.text?.trim())
  const empty = !messages.length
  $("app").classList.toggle("fresh", empty)
  $("empty").classList.toggle("hidden", !empty)
  // Keep the unchanged prefix in the DOM while the final answer streams.
  const keys = messages.map((message) => JSON.stringify([tab.sessionId, tab.transcriptDetail, message]))
  let first = 0
  if (!switched) while (first < keys.length && keys[first] === box.keys?.[first]) first++
  if (!switched && first === keys.length && first === box.keys?.length) return
  box.keys = keys
  while (box.childElementCount > first) box.lastElementChild.remove()
  for (const message of messages.slice(first)) {
    if (message.type === "user") {
      const div = document.createElement("div")
      div.className = `msg-user${message.unsent && !message.followup ? " unsent" : ""}`
      div.textContent = message.text
      for (const file of message.attachments ?? []) {
        const label = document.createElement("span")
        label.className = "msg-file"
        label.textContent = file.name
        div.append(label)
      }
      if (message.time) {
        const when = document.createElement("span")
        when.className = "time"
        when.textContent = messageTime(message.time)
        div.append(when)
      }
      if (message.unsent || message.queued || message.followup) {
        const tag = document.createElement("span")
        tag.className = "tag"
        tag.textContent = message.followup ?? (message.unsent ? "not sent yet · goes out when the engine is up" : "queued")
        div.append(tag)
      }
      box.append(div)
    } else if (message.type === "assistant") {
      const div = document.createElement("div")
      div.className = "msg-assistant"
      div.append(...renderParts(message))
      if (message.error) {
        const error = document.createElement("div")
        error.className = "error-line"
        error.textContent = `Error: ${message.error}`
        div.append(error)
      }
      if (message.done) {
        const foot = document.createElement("div")
        foot.className = "foot"
        foot.innerHTML = `<b>${escape(agentName(message.agent))}</b> · ${escape(prettyModel(message.model))}${message.ms ? ` · ${(message.ms / 1000).toFixed(1)}s` : ""}${message.time ? ` · ${messageTime(message.time)}` : ""}`
        const copy = document.createElement("button")
        copy.className = "copy-answer"
        copy.textContent = "Copy reply"
        copy.onclick = async () => {
          const text = message.parts.filter((p) => p.type === "text").map((p) => p.text).join("\n")
          try { await navigator.clipboard.writeText(text); toast("Reply copied") }
          catch { toast("Clipboard unavailable") }
        }
        foot.append(copy)
        div.append(foot)
      } else if (!message.parts.length) {
        const wait = document.createElement("div")
        wait.className = "foot"
        wait.textContent = "…"
        div.append(wait)
      }
      div.hidden = !div.childNodes.length
      box.append(div)
    } else {
      const div = document.createElement("div")
      div.className = `msg-notice ${message.variant ?? ""}`
      div.hidden = !message.text?.trim()
      div.textContent = message.text ?? ""
      box.append(div)
    }
  }
  // On this computer a link opens in its browser through Agent Code; a remote device opens it itself.
  if (tokenKind === "web") {
    for (const link of box.querySelectorAll("a[href^='http']"))
      link.onclick = (event) => {
        event.preventDefault()
        void post("web/openurl", { url: link.href }).catch((error) => toast(error.message))
      }
  }
  for (const button of box.querySelectorAll(".copy"))
    button.onclick = () => {
      void navigator.clipboard.writeText(button.nextElementSibling.textContent)
      toast("Copied")
    }
  if (atBottom) chat.scrollTop = chat.scrollHeight
}

function renderPermissions() {
  const box = $("permissions")
  box.innerHTML = ""
  for (const request of state.tab?.permissions ?? []) {
    const card = document.createElement("div")
    card.className = "perm"
    card.innerHTML = `<div><b>${escape(request.title)}</b> wants to run</div><div class="what">${escape(request.detail)}</div><div class="row-buttons"><button data-d="once">Allow once</button><button data-d="always">Always allow</button><button data-d="reject" class="danger">Reject</button></div>`
    if (request.suppressOnce) card.querySelector('[data-d="once"]').remove()
    if (request.suppressAlways) card.querySelector('[data-d="always"]').remove()
    for (const button of card.querySelectorAll("button"))
      button.onclick = () => void post(`tabs/${state.active}/permission`, { id: request.id, decision: button.dataset.d }).then(refreshTab)
    box.append(card)
  }
}

/** "claude-haiku-5-5" → "Haiku 5.5"; a provider model by its label in the model list. */
function prettyModel(id) {
  if (!id) return ""
  const listed = state.boot?.models.find((item) => item.value === id || item.value.endsWith(`/${id}`))
  if (listed) return listed.label
  const claude = String(id).match(/^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?/)
  if (claude) return `${claude[1][0].toUpperCase()}${claude[1].slice(1)} ${claude[2]}${claude[3] ? `.${claude[3]}` : ""}`
  return String(id).split("/").pop()
}
const agentName = (id) => state.boot?.agents.find((agent) => agent.id === id)?.name ?? (id ? id[0].toUpperCase() + id.slice(1) : "Build")
const span = (ms) => {
  const s = Math.floor(ms / 1000)
  return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s` : `${Math.floor(s / 3600)}h ${String(Math.floor(s / 60) % 60).padStart(2, "0")}m`
}

function renderContext() {
  const tab = state.tab
  const context = []
  const codex = tab?.modelValue?.startsWith("codex/")
  document.querySelector('[data-command="queue"]')?.classList.toggle("hidden", !codex)
  if (tab?.context?.tokens || (codex && tab?.context?.max)) {
    const { tokens, max, percent, estimated, maxEstimated } = tab.context
    const mark = estimated ? "~" : ""
    const limit = codex && max ? " / " + (maxEstimated ? "~" : "") + max.toLocaleString() : ""
    context.push(mark + tokens.toLocaleString() + limit + " tokens")
    if (tokens && (max || percent != null)) context.push(mark + (max ? (100 * tokens / max).toFixed(2) : percent) + "% used")
  }
  if (tab?.spend) {
    const { total, current, others } = tab.spend
    const amount = (n, estimated = true) => (estimated ? "~" : "") + (n > 0 && n < 0.0001 ? "<$0.0001" : "$" + n.toFixed(n < 1 ? 4 : 2))
    const line = (label, data) => {
      const price = data.partial && !data.total ? "price unavailable" : amount(data.total, data.estimated) + (data.estimated ? " API equivalent" : " reported")
      return label + " · " + (data.streaming ? "~" : "") + data.tokens.toLocaleString() + " tokens · " + price + (data.partial ? " (partial)" : "")
    }
    context.push(line("Session", total))
    if (others.length) {
      context.push(line(current.label + " (current)", current))
      for (const item of others) context.push(line(item.label, item))
    }
    if (total.subTokens) context.push(line("Includes subagents", { tokens: total.subTokens, total: total.sub, estimated: true, partial: total.partial }))
    if (total.cached) context.push(total.cached.toLocaleString() + " cached input tokens")
    if (total.missing) context.push(total.missing.toLocaleString() + " tokens without rates or detail")
  }
  // Thinking, all agents together (two subagents thinking a minute each are two minutes).
  const thought = (tab?.thinkingMs ?? 0) + (tab?.subThinkingMs ?? 0)
  if (thought >= 1000 || tab?.thinkingNow) context.push(`${span(thought)} thinking${tab?.subThinkingMs >= 1000 ? ` · ${span(tab.subThinkingMs)} of it subagents` : ""}${tab?.thinkingNow ? " · now" : ""}`)
  $("context").innerHTML = context.map((line) => `<div>${escape(line)}</div>`).join("") || "<div>—</div>"
}

const workerStatus = (task) => task.running ? "Running" : task.failed ? "Failed" : task.saved ? "Saved" : "Finished"
function renderTasks() {
  const tasks = state.tab?.tasks ?? []
  const box = $("tasks")
  const group = (worker) => {
    const entries = tasks.filter((entry) => !!entry.worker === worker)
    return { total: entries.length, running: entries.filter((entry) => entry.running).length }
  }
  const { workers, tasks: other } = state.tab?.counts ?? { workers: group(true), tasks: group(false) }
  const label = "Subagents " + workers.running + "/" + workers.total + " · Tasks " + other.running + "/" + other.total
  $("tasks-title").textContent = workers.total || other.total ? label : "Work"
  $("worker-count").textContent = "Subagents " + workers.running + "/" + workers.total
  $("first-worker").classList.toggle("hidden", !workers.total)
  $("task-count").textContent = "Tasks " + other.running + "/" + other.total
  $("worker-count").classList.toggle("active", workers.running > 0)
  $("task-count").classList.toggle("active", other.running > 0)
  $("work-counts").classList.toggle("hidden", !workers.total && !other.total)
  const html = tasks.map((task) => {
    const detail = [task.detail?.startsWith(task.model) ? "" : task.model, task.detail].filter(Boolean).join(" · ")
    const mark = task.running ? "●" : task.failed ? "×" : task.saved ? "◇" : "✓"
    return `<button class="task ${workerStatus(task).toLowerCase()}" data-key="${escape(task.key)}"><b>${mark}</b> ${escape(task.title)} ›<small>${escape(detail)}</small></button>`
  }).join("") || "<div>none running</div>"
  if (box.dataset.view !== html) {
    box.dataset.view = html
    box.innerHTML = html
  }
}

let workerRequest
async function showWorker(key) {
  const dialog = $("worker-view")
  const tab = state.active
  const request = workerRequest = {}
  const body = $("worker-messages")
  if (!dialog.open) {
    $("worker-title").textContent = "Activity"
    $("worker-status").textContent = "Loading…"
    body.replaceChildren()
    dialog.showModal()
  }
  try {
    const worker = await get("web/worker?" + new URLSearchParams({ tab, key }))
    if (workerRequest !== request || !dialog.open || tab !== state.active) return
    $("worker-title").textContent = worker.command ? "Shell process" : worker.title
    $("worker-status").textContent = [workerStatus(worker), worker.detail].filter(Boolean).join(" · ")
    const follow = body.scrollHeight - body.scrollTop - body.clientHeight < 48
    const parts = worker.messages.flatMap((message) => message.parts ? renderParts(message, key) : [])
    if (worker.command || worker.output) {
      const detail = document.createElement("pre")
      detail.textContent = [worker.command && "$ " + worker.command, worker.truncated && "… earlier output omitted", worker.output].filter(Boolean).join("\n")
      parts.push(detail)
    }
    body.replaceChildren(...(parts.length ? parts : [worker.running ? "Waiting for output…" : "No recorded output"]))
    if (follow) body.scrollTop = body.scrollHeight
    if (worker.running) setTimeout(() => {
      if (workerRequest === request && dialog.open && tab === state.active) void showWorker(key)
    }, 1400)
  } catch (error) {
    if (workerRequest === request) $("worker-status").textContent = error.message
  }
}

function renderPanels() {
  const tab = state.tab
  renderControls()
  renderContext()
  renderUsage()
  renderTasks()
  const todos = tab?.todos ?? []
  $("checklist-panel").hidden = !todos.length
  $("checklist").innerHTML = todos.map((item) => {
    const mark = item.status === "completed" ? "✓" : item.status === "in_progress" ? "●" : "○"
    return `<div>${mark} ${escape(item.content)}</div>`
  }).join("")
}

/** Provider readings and local estimates use the same notation as the terminal. */
function renderUsage() {
  const limits = state.boot?.limits ?? {}
  const compact = []
  const box = $("usage")
  const button = $("status-limits")
  const quota = state.tab?.quota
  const claude = state.tab && !state.tab.modelValue?.includes("/")
  const bar = (label, window) => {
    if (!window) return ""
    const expired = window.resetsAt && window.resetsAt <= Date.now()
    const used = expired ? 0 : window.hit ? 100 : (window.utilization ?? 0)
    const value = Math.min(99.99, used).toFixed(2)
    const percent = used >= 100 ? "100" : !expired && window.estimated ? "~" + value : value.replace(/0$/, "")
    const color = used >= 90 ? "bad" : used >= 75 ? "warn" : ""
    if (compact.length < 2 && window.primary !== false) {
      const short = window.label || (label === "5-hour" ? "5h" : label === "Weekly" ? "wk" : label)
      compact.push(`<span class="${color}">${escape(short)} ${percent}%</span>`)
    }
    const learning = !expired && window.intervalTokens ? `~${Number(window.intervalTokens).toLocaleString()} tokens since last % change · ` : !expired && window.learningTokens ? `+${Number(window.learningTokens).toLocaleString()} tokens · calibrating · ` : ""
    const reset = window.resetsAt ? new Date(window.resetsAt).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" }) : ""
    return `<div>${escape(label)} ${percent}%</div><div class="bar"><i class="${color}" style="width:${Math.min(100, used)}%"></i></div><div class="small">${learning}${reset && !expired ? `resets ${escape(reset)}` : ""}</div>`
  }
  const meters = quota ?? (claude ? [
    limits.fiveHour && { ...limits.fiveHour, name: "5-hour" },
    limits.week && { ...limits.week, name: "Weekly" },
    ...(limits.scoped ?? []),
  ].filter(Boolean) : [])
  const html = meters.map((meter) => bar(meter.name, meter)).join("") || (quota || claude ? "<div>—</div>" : "No usage reported")
  const status = compact.join("")
  if (button.dataset.value !== status) {
    button.dataset.value = status
    button.innerHTML = status
    button.classList.toggle("hidden", !status)
  }
  if (quota) {
    const key = JSON.stringify([state.active, ...quota.map((meter) => [meter.name, meter.resetsAt])])
    if (box.dataset.meters !== key) {
      box.dataset.meters = key
      box.innerHTML = html
    } else {
      const next = document.createElement("template")
      next.innerHTML = html
      Array.from(next.content.children).forEach((item, index) => {
        const current = box.children[index]
        if (item.classList.contains("bar")) {
          current.firstChild.style.width = item.firstChild.style.width
          current.firstChild.className = item.firstChild.className
        } else if (current.textContent !== item.textContent) current.textContent = item.textContent
      })
    }
    return
  }
  delete box.dataset.meters
  box.innerHTML = html
}
// The engine can swap under the same port. CSS swaps independently, and
// the browser only reloads changed code once every local draft is clear.
let updatingStyle
let lastInteraction = Date.now()
let pendingPage
const viewKey = "acode.web.liveView"
for (const type of ["keydown", "pointerdown", "input", "wheel"]) {
  document.addEventListener(type, () => { lastInteraction = Date.now() }, { passive: true, capture: true })
}

function followBuild(release) {
  const { dataset } = document.documentElement
  if (!release || !dataset.page) return
  if (release.css !== dataset.css && !updatingStyle) {
    const old = document.querySelector('link[rel="stylesheet"]')
    const link = old.cloneNode()
    link.href = `style.css?v=${encodeURIComponent(release.css)}`
    updatingStyle = true
    link.onload = () => {
      old.remove()
      dataset.css = release.css
      updatingStyle = false
    }
    link.onerror = () => { link.remove(); updatingStyle = false }
    old.after(link)
  }
  if (release.page === dataset.page) { pendingPage = undefined; return }
  if (pendingPage !== release.page) {
    pendingPage = release.page
    toast("Web update ready. Waiting for an idle page.")
    lastInteraction = Date.now()
    return
  }
  if ((release.waiting && tokenKind === "web") || Date.now() - lastInteraction < 6000 || state.sending || state.uploads || state.dialog || term.open ||
      state.tab?.status === "running" || state.tab?.permissions?.length || $("input").value || state.files.length ||
      document.querySelector(".overlay:not(.hidden)") || window.getSelection()?.toString()) return
  for (const [key, draft] of drafts) if (key !== state.active && (draft.text || draft.files.length)) return
  const chat = $("chat")
  sessionStorage.setItem(viewKey, JSON.stringify({
    user: state.boot.users.current, key: state.active, fresh: state.composingNew, model: state.newModel,
    agent: state.newAgent, bottom: chat.scrollHeight - chat.clientHeight - chat.scrollTop,
  }))
  location.reload()
}

function restoreView() {
  const raw = sessionStorage.getItem(viewKey)
  if (!raw) return
  sessionStorage.removeItem(viewKey)
  try {
    const saved = JSON.parse(raw)
    if (saved.user !== state.boot.users.current) return
    if (saved.fresh) {
      state.composingNew = true
      state.newModel = saved.model
      state.newAgent = saved.agent
      activate(undefined)
    } else if (state.boot.tabs.some((item) => item.key === saved.key)) activate(saved.key)
    else return
    return saved
  } catch {}
}

// Only fetch the small local snapshot. Never overlap requests on slow links.
let readingLimits = false
let nextLimits = 0
let pendingLimits = false
async function refreshLimits() {
  if (readingLimits || !state.boot || document.visibilityState !== "visible") return
  if (state.tab?.status !== "running" && !state.tab?.thinkingNow && Date.now() < nextLimits) return
  const key = state.active
  readingLimits = true
  try {
    const limits = await get(`web/limits?tab=${encodeURIComponent(key ?? "")}`)
    if (key !== state.active) return
    state.boot.limits = limits
    if (state.tab && state.tab.key === key && limits.model === state.tab.modelValue) {
      state.tab.quota = limits.quota
      state.tab.context = limits.context
      state.tab.spend = limits.spend
      state.tab.counts = limits.counts
      state.tab.tasks = limits.tasks
      renderTasks()
      state.tab.thinkingMs = limits.thinkingMs
      state.tab.subThinkingMs = limits.subThinkingMs
      state.tab.thinkingNow = limits.thinkingNow
      renderContext()
    }
    renderUsage()
    followBuild(limits.release)
  } catch {} finally {
    readingLimits = false
    nextLimits = pendingLimits ? 0 : Date.now() + 1800
    pendingLimits = false
  }
}
setInterval(refreshLimits, 500)

/** The terminal sidebar's control rows: a click, a right click and ctrl+click run the same commands as there. */
function renderControls() {
  const box = $("controls")
  if (!box) return
  box.innerHTML = ""
  for (const row of state.tab?.controls ?? []) {
    const div = document.createElement("div")
    div.className = `ctl${row.on ? "" : " off"}${row.highlight ? " lit" : ""}`
    div.title = row.action || row.hint || row.label
    div.innerHTML = `<span class="icon">${escape(row.icon ?? "")}</span><span>${escape(row.label)}<span class="extra">${escape(row.extra ?? "")}</span></span>`
    div.onclick = (event) => void runCommandId(event.ctrlKey && row.ctrl ? row.ctrl : row.click)
    div.oncontextmenu = (event) => {
      event.preventDefault()
      void runCommandId(row.right ?? row.click)
    }
    if (row.right && row.right !== row.click) {
      const options = document.createElement("button")
      options.className = "ctl-options"
      options.textContent = "⋯"
      options.setAttribute("aria-label", row.label + " options")
      options.onclick = (event) => {
        event.stopPropagation()
        void runCommandId(row.right)
      }
      div.append(options)
    }
    box.append(div)
  }
}

async function runCommandId(id) {
  if (!id) return
  try {
    // The page's tab: the server focuses it first, so the command acts on the chat shown here.
    await post("web/command", { id, key: state.active })
  } catch (error) {
    toast(error.message)
  }
  // A command may open a dialog (the page draws it) or change the tab.
  await Promise.all([refreshDialog(), refreshTab()])
}

// --- The terminal's dialog, drawn here ----------------------------------------------------------------------------
// A filter typed here goes out after a short pause; it is kept so Enter can send it first.
let filterTimer
async function refreshDialog() {
  const before = state.dialog?.seq
  try {
    const { open, dialog } = await get("web/dialog")
    state.dialog = open ? (dialog ?? { kind: "other" }) : undefined
  } catch {
    state.dialog = undefined
  }
  // Another dialog now: a filter typed for the old one must not go to it.
  if (state.dialog?.seq !== before) {
    clearTimeout(filterTimer)
    filterTimer = undefined
  }
  renderDialog()
}
// Each op names the dialog it was meant for (seq): the server refuses it when another one is open by now.
const dialogAct = (op, args = {}) => {
  // Keep the list available behind the detail view. Selecting a worker in the
  // browser must not redirect a terminal tab into its child transcript.
  if (state.dialog?.workList && op === "select" && /^(agent|task|tool|shell):/.test(args.value))
    return showWorker(args.value)
  return post("web/dialog", { op, seq: state.dialog?.seq, ...args }).catch((error) => toast(error.message)).then(() => refreshDialog())
}

function renderDialog() {
  const box = $("dlg")
  const d = state.dialog
  // In the terminal view the same dialog is on its screen already.
  box.classList.toggle("hidden", !d || !$("terminal").classList.contains("hidden"))
  if (!d) return
  $("dlg-title").textContent = d.title || (d.kind === "other" ? "A dialog is open" : "")
  const list = $("dlg-list")
  const filter = $("dlg-filter")
  const tabsRow = $("dlg-tabs")
  list.innerHTML = ""
  tabsRow.innerHTML = ""
  filter.classList.toggle("hidden", d.kind !== "select")
  $("dlg-foot").textContent = d.footer ?? ""
  if (d.kind === "other") {
    list.innerHTML = `<div class="dlg-prompt">This dialog is only in the terminal view. <button id="dlg-term">Open the terminal view</button></div>`
    $("dlg-term").onclick = () => openTerminal?.()
    return
  }
  if (d.kind === "prompt" || d.kind === "confirm") {
    const row = document.createElement("div")
    row.className = "dlg-prompt"
    if (d.kind === "prompt") {
      row.innerHTML = `<input id="dlg-input" class="search" placeholder="${escape(d.placeholder ?? "")}" value="${escape(d.value ?? "")}" /><button id="dlg-ok">OK</button>`
      list.append(row)
      const input = $("dlg-input")
      const ok = () => void dialogAct("confirm", { text: input.value })
      $("dlg-ok").onclick = ok
      input.onkeydown = (event) => event.key === "Enter" && ok()
      setTimeout(() => input.focus(), 0)
    } else {
      row.innerHTML = `<span style="flex:1">${escape(d.message ?? "")}</span><button id="dlg-yes">Yes</button><button id="dlg-no">No</button>`
      list.append(row)
      $("dlg-yes").onclick = () => void dialogAct("confirm")
      $("dlg-no").onclick = () => void dialogAct("close")
    }
    return
  }
  for (const tab of d.tabs ?? []) {
    const button = document.createElement("button")
    button.textContent = tab.title
    button.className = tab.key === d.tab ? "on" : ""
    button.onclick = () => void dialogAct("tab", { key: tab.key })
    tabsRow.append(button)
  }
  for (const action of d.actions ?? []) {
    if (action.requiresSelection !== false) continue
    const button = document.createElement("button")
    button.textContent = action.label
    button.onclick = () => void dialogAct("action", { keybind: action.keybind })
    tabsRow.append(button)
  }
  if (document.activeElement !== filter) filter.value = d.filter ?? ""
  let category
  for (const option of d.options ?? []) {
    if (option.category !== category) {
      category = option.category
      if (category) {
        const head = document.createElement("div")
        head.className = "dlg-cat"
        head.textContent = category
        list.append(head)
      }
    }
    const row = document.createElement("div")
    row.className = `dlg-row${option.value === d.selected ? " sel" : ""}`
    row.innerHTML = `<span class="mark">${escape(option.mark ?? "")}</span><span>${escape(option.title)}</span><span class="desc">${escape(option.description ?? "")}</span><span class="chips"></span><span class="foot">${escape(option.footer ?? "")}</span>`
    const chips = row.querySelector(".chips")
    const chip = (label, run) => {
      const button = document.createElement("button")
      button.textContent = label
      button.onclick = (event) => {
        event.stopPropagation()
        run()
      }
      chips.append(button)
    }
    if (option.side) chip(option.side, () => void dialogAct("side", { value: option.value }))
    for (const action of d.actions ?? []) if (action.requiresSelection !== false) chip(action.label, () => void dialogAct("action", { value: option.value, keybind: action.keybind }))
    row.onclick = () => void dialogAct("select", { value: option.value })
    row.oncontextmenu = (event) => {
      event.preventDefault()
      if (d.rightClick) void dialogAct("right", { value: option.value })
    }
    list.append(row)
  }
}

// --- The command list (ctrl+p in the terminal) ----------------------------------------------------------------------
async function openCommands() {
  $("cmds").classList.remove("hidden")
  try {
    state.commands = (await get("web/commands")).commands
  } catch (error) {
    toast(error.message)
  }
  $("cmds-filter").value = ""
  renderCommands()
  setTimeout(() => $("cmds-filter").focus(), 0)
}
function renderCommands() {
  const needle = $("cmds-filter").value.trim().toLowerCase()
  const list = $("cmds-list")
  list.innerHTML = ""
  let category
  const shown = (state.commands ?? []).filter((item) => !needle || `${item.title} ${item.category} /${item.slash ?? ""}`.toLowerCase().includes(needle))
  for (const item of shown.sort((a, b) => a.category.localeCompare(b.category))) {
    if (item.category !== category) {
      category = item.category
      const head = document.createElement("div")
      head.className = "dlg-cat"
      head.textContent = category || "Other"
      list.append(head)
    }
    const row = document.createElement("div")
    row.className = "dlg-row"
    row.innerHTML = `<span>${escape(item.title)}</span><span class="desc"></span><span class="foot">${item.slash ? `/${escape(item.slash)}` : ""}</span>`
    row.onclick = () => {
      $("cmds").classList.add("hidden")
      void runCommandId(item.id)
    }
    list.append(row)
  }
}

function renderComposer() {
  const tab = state.tab
  const running = tab?.status === "running" && !$("input").value.trim() && !state.files.length
  const send = $("send")
  send.textContent = running ? "■" : "↑"
  send.classList.toggle("stop", running)
  send.title = running ? "Stop" : "Send (Enter to send, Shift+Enter for a new line)"
  send.setAttribute("aria-label", running ? "Stop" : "Send")
  const mode = $("mode")
  // Lists are rebuilt only when they change (a rebuild closes a list that is open, while a reply streams).
  const modes = (state.boot?.agents ?? []).map((agent) => `<option value="${escape(agent.id)}">${escape(agent.name)}</option>`).join("")
  if (mode.dataset.list !== modes) {
    mode.innerHTML = modes
    mode.dataset.list = modes
  }
  if (document.activeElement !== mode) mode.value = tab?.agent ?? state.newAgent ?? state.boot?.defaultAgent ?? "chat"
  mode.classList.toggle("mode-chat", mode.value === "chat")
  const model = $("model")
  const choices = JSON.stringify([state.boot?.models, tab?.modelValue])
  if (model.dataset.list !== choices && document.activeElement !== model) {
    const groups = Object.create(null)
    for (const item of state.boot?.models ?? []) (groups[item.group] ??= []).push(item)
    model.innerHTML = Object.entries(groups)
      .map(([group, items]) => `<optgroup label="${escape(group)}">${items.map((item) => `<option value="${escape(item.value)}">${escape(item.label)}${Number.isSafeInteger(item.maxContext) ? " · " + item.maxContext.toLocaleString() + " max" : ""}</option>`).join("")}</optgroup>`)
      .join("")
    // Keep an old conversation identifiable without offering its retired model.
    if (tab?.modelValue && ![...model.options].some((option) => option.value === tab.modelValue)) {
      const historical = new Option(tab.model ?? tab.modelValue, tab.modelValue)
      historical.disabled = true
      model.add(historical)
    }
    model.dataset.list = choices
  }
  if (document.activeElement !== model) {
    model.value = tab?.modelValue ?? state.newModel ?? state.boot?.defaultModel ?? ""
    // Never switch providers silently if a saved selection has been retired.
    if (!tab && !model.value && model.options.length) {
      if (!model.querySelector("option[value='']")) {
        const choose = new Option("Choose a model", "")
        choose.disabled = true
        model.prepend(choose)
      }
      model.value = ""
    }
  }
  const effort = $("effort")
  const levels = tab?.efforts ?? []
  const efforts = `<option value="">default</option>${levels.map((level) => `<option>${escape(level)}</option>`).join("")}`
  if (effort.dataset.list !== efforts) {
    effort.innerHTML = efforts
    effort.dataset.list = efforts
  }
  if (document.activeElement !== effort) effort.value = tab?.effort ?? ""
  effort.classList.toggle("hidden", !levels.length)
  $("title").textContent = tab?.title ?? "New chat"
  $("engine").textContent = tab ? `${tab.engine === "claude" ? "Claude Code" : tab.engine} · ${tab.model}${tab.fatal ? " · stopped" : tab.ready ? "" : " · starting"}` : ""
}

function render() {
  renderTabs()
  renderSessions()
  renderMessages()
  renderPermissions()
  renderPanels()
  renderComposer()
}

// ---------------------------------------------------------------------------------------------------- actions
let bootRequest = 0
async function refreshBoot() {
  // The access settings in it are for this page's tab.
  const request = ++bootRequest
  const boot = await get(`web/boot${state.active ? `?tab=${encodeURIComponent(state.active)}` : ""}`)
  if (request !== bootRequest && state.boot) return
  state.boot = boot
  if (state.composingNew) return finishBoot()
  if (!state.active || !state.boot.tabs.some((tab) => tab.key === state.active)) activate(state.boot.active ?? state.boot.tabs[0]?.key)
  finishBoot()
}
function finishBoot() {
  const folder = state.boot.cwd?.split(/[\\/]/).filter(Boolean).pop() || state.boot.host
  $("workspace-name").textContent = `${state.boot.box ? "Box · " : ""}${folder}`
  $("workspace-name").title = state.boot.cwd
  $("user-name").textContent = state.boot.users.current
  $("avatar").textContent = state.boot.users.current.slice(0, 1).toUpperCase()
  document.title = `Agent Code${state.boot.box ? " · box" : ""}`
}
let tabRequest = 0
async function refreshTab() {
  const key = state.active
  if (!key) return render()
  const request = ++tabRequest
  try {
    const tab = await get(`web/tab/${key}`)
    // Another tab was picked while this one loaded: its answer is stale.
    if (state.active !== key || request !== tabRequest) return
    state.tab = tab
  } catch {
    // A failed load keeps what is shown (a reconnect brings it up to date).
    if (state.active !== key) return
  }
  render()
}
async function refreshSessions() {
  try {
    state.sessions = await get("web/sessions")
  } catch {}
  renderSessions()
}
async function selectTab(key) {
  // On a phone the chat list closes over the chat it opened.
  if (narrow()) document.querySelector(".app").classList.add("left-hidden")
  state.composingNew = false
  activate(key)
  render()
  await post("web/focus", { key })
  // Access settings are the focused tab's harness's: the settings come again with the tab.
  await Promise.all([refreshTab(), refreshBoot().catch(() => {})])
  renderPanels?.()
  $("input").focus()
}
async function closeTab(key) {
  await post("web/close", { key })
  await refreshBoot()
  drafts.delete(key)
  await refreshTab()
  await refreshSessions()
}

/** The id of the terminal command a typed "/name" stands for (its name, then an alias), if it is one. */
async function slashCommandId(text) {
  const match = text.match(/^\/([^\s]+)$/)
  if (!match) return undefined
  const name = match[1].toLowerCase()
  if (!state.commands) state.commands = (await get("web/commands").catch(() => ({ commands: [] }))).commands
  const found = state.commands.find((item) => item.slash?.toLowerCase() === name) ?? state.commands.find((item) => item.aliases?.some((alias) => alias.toLowerCase() === name))
  return found?.id
}

async function sendMessage() {
  if (state.sending) return
  if (state.uploads) return toast("Wait for the attachments to finish loading")
  const input = $("input")
  const text = input.value.trim()
  if (state.tab?.status === "running" && !text && !state.files.length) return void post(`tabs/${state.active}/interrupt`)
  if (!text && !state.files.length) return
  state.sending = true
  let destination = state.active
  const options = { model: $("model").value, agent: state.newAgent }
  const original = input.value
  const attachments = state.files.map((file) => ({ name: file.name, data: file.data }))
  input.value = ""
  state.files = []
  renderFiles()
  autosize()
  try {
    const slash = !destination && !attachments.length ? await slashCommandId(text) : undefined
    if (slash) {
      // A terminal command typed in a new chat runs without making an empty tab first.
      await runCommandId(slash)
    } else if (!destination) {
      // A new chat: its tab first (with the model and mode picked here), then the message.
      if (!options.model) throw new Error("Choose a model for this chat")
      const made = await post("web/new", options)
      destination = made.key
      if (state.active === undefined) {
        state.newModel = state.newAgent = undefined
        state.composingNew = false
        activate(destination)
      }
      await post(`tabs/${destination}/send`, { text, attachments })
    } else await post(`tabs/${destination}/send`, { text, attachments })
  } catch (error) {
    toast(error.message)
    const current = state.active === destination
    const next = current ? { text: input.value, files: state.files } : drafts.get(destination)
    const saved = { text: [original, next?.text].filter(Boolean).join("\n"), files: [...attachments, ...(next?.files ?? [])] }
    if (current) {
      input.value = saved.text
      state.files = saved.files
      renderFiles()
      autosize()
    } else drafts.set(destination, saved)
  } finally {
    state.sending = false
  }
  await refreshBoot().catch(() => {})
  await refreshTab()
  // A slash command may have opened one of the terminal's dialogs: it is drawn here.
  if (text.startsWith("/")) void refreshDialog()
  setTimeout(refreshSessions, 1500)
}

function renderFiles() {
  const box = $("files")
  box.innerHTML = ""
  state.files.forEach((file, index) => {
    const chip = document.createElement("span")
    chip.className = "file"
    chip.innerHTML = `${escape(file.name)} <button title="Remove">✕</button>`
    chip.querySelector("button").onclick = () => {
      state.files.splice(index, 1)
      renderFiles()
    }
    box.append(chip)
  })
}
async function addFiles(list) {
  const key = state.active
  const user = state.boot?.users.current
  state.uploads = (state.uploads ?? 0) + 1
  try {
    for (const file of list) {
      const buffer = new Uint8Array(await file.arrayBuffer())
      if (user !== state.boot?.users.current) return
      let binary = ""
      for (let i = 0; i < buffer.length; i += 0x8000) binary += String.fromCharCode(...buffer.subarray(i, i + 0x8000))
      const attachment = { name: file.name, data: btoa(binary) }
      if (key === state.active) state.files.push(attachment)
      else {
        const draft = drafts.get(key) ?? { text: "", files: [] }
        draft.files.push(attachment)
        drafts.set(key, draft)
      }
    }
  } catch (error) {
    toast(error.message)
  } finally {
    state.uploads--
    renderFiles()
    renderComposer()
  }
}

function autosize() {
  const input = $("input")
  input.style.height = "auto"
  input.style.height = `${Math.min(input.scrollHeight, window.innerHeight * 0.4)}px`
}

// ---------------------------------------------------------------------------------------------------- terminal view
const term = { open: false, timer: undefined, frame: 0, cols: 0, rows: 0, escapes: 0 }
function cellSize() {
  // A row as the screen draws it (its height is the line spacing, not the font's box).
  const line = document.createElement("div")
  line.className = "line"
  line.style.visibility = "hidden"
  line.textContent = "M".repeat(10)
  $("screen").append(line)
  const range = document.createRange()
  range.selectNodeContents(line)
  const width = range.getBoundingClientRect().width
  const height = line.getBoundingClientRect().height
  line.remove()
  return { w: width / 10, h: height }
}
async function fitTerminal() {
  const screen = $("screen")
  const cell = cellSize()
  term.cell = cell
  const cols = Math.max(80, Math.floor((screen.clientWidth - 12) / cell.w))
  const rows = Math.max(24, Math.floor((screen.clientHeight - 12) / cell.h))
  if (cols !== term.cols || rows !== term.rows) {
    term.cols = cols
    term.rows = rows
    await post("web/resize", { cols, rows }).catch(() => {})
  }
}
window.addEventListener("resize", () => term.open && void fitTerminal())
async function openTerminal() {
  term.open = true
  $("terminal").classList.remove("hidden")
  // The terminal view shows the dialog itself: hide ours.
  renderDialog()
  $("screen").focus()
  // After a restart (another user) Agent Code is back at its own size: always send it.
  term.cols = term.rows = 0
  await fitTerminal()
  term.frame = 0
  pollScreen()
}
function closeTerminal() {
  term.open = false
  clearTimeout(term.timer)
  $("terminal").classList.add("hidden")
  // The dialog hidden while the terminal view was open is drawn again.
  renderDialog()
  // Tabs may have been switched in the terminal view: the page follows the app's tab.
  void refreshBoot()
    .then(() => {
      if (state.composingNew || !state.boot.active || state.boot.active === state.active) return
      activate(state.boot.active)
      return refreshBoot()
    })
    .then(refreshTab)
}
async function pollScreen() {
  if (!term.open) return
  try {
    const frame = await get(`web/screen?have=${term.frame}`)
    if (!frame.same) {
      term.frame = frame.id
      const html = frame.lines
        .map((line, y) => {
          let x = 0
          const spans = line
            .map(([text, fg, bg, attrs]) => {
              let style = ""
              if (fg) style += `color:#${fg};`
              if (bg) style += `background:#${bg};`
              if (attrs & 1) style += "font-weight:700;"
              if (attrs & 4) style += "text-decoration:underline;"
              const at = frame.cursor && frame.cursor[1] === y && frame.cursor[0] >= x && frame.cursor[0] < x + text.length ? frame.cursor[0] - x : -1
              x += text.length
              // The cursor marks one cell, not the whole run of text it sits in.
              if (at < 0) return `<span style="${style}">${escape(text)}</span>`
              return `<span style="${style}">${escape(text.slice(0, at))}<span class="cur">${escape(text[at])}</span>${escape(text.slice(at + 1))}</span>`
            })
            .join("")
          return `<div class="line">${spans || " "}</div>`
        })
        .join("")
      $("screen").innerHTML = html
    }
  } catch {}
  term.timer = setTimeout(pollScreen, 90)
}
const KEYS = { Enter: "RETURN", Backspace: "BACKSPACE", Tab: "TAB", Escape: "ESCAPE", ArrowUp: "ARROW_UP", ArrowDown: "ARROW_DOWN", ArrowLeft: "ARROW_LEFT", ArrowRight: "ARROW_RIGHT", Delete: "DELETE", Home: "HOME", End: "END", PageUp: "\u001b[5~", PageDown: "\u001b[6~", F1: "F1", F2: "F2", F3: "F3", F4: "F4", F5: "F5", F6: "F6", F7: "F7", F8: "F8", F9: "F9", F10: "F10", F11: "F11", F12: "F12" }
function screenKey(event) {
  if (!term.open) return
  // Esc twice quickly leaves the terminal view.
  if (event.key === "Escape") {
    if (Date.now() - term.escapes < 450) return closeTerminal()
    term.escapes = Date.now()
  }
  const named = KEYS[event.key]
  let body
  if (named) body = { key: named, ctrl: event.ctrlKey, shift: event.shiftKey, alt: event.altKey }
  else if (event.key.length === 1 && (event.ctrlKey || event.altKey)) body = { key: event.key.toLowerCase(), ctrl: event.ctrlKey, shift: event.shiftKey, alt: event.altKey }
  else if (event.key.length === 1) body = { text: event.key }
  if (!body) return
  event.preventDefault()
  void post("web/key", body)
}
function screenMouse(type, event) {
  if (!term.cell) return
  const box = $("screen").getBoundingClientRect()
  const x = Math.floor((event.clientX - box.left - 6) / term.cell.w)
  const y = Math.floor((event.clientY - box.top - 6) / term.cell.h)
  if (type === "scroll") return void post("web/mouse", { type, x, y, direction: event.deltaY < 0 ? "up" : "down" })
  void post("web/mouse", { type, x, y, button: event.button === 2 ? 2 : event.button === 1 ? 1 : 0 })
}

// ---------------------------------------------------------------------------------------------------- settings
function renderSettings() {
  const list = $("settings-list")
  list.innerHTML = ""
  const light = document.documentElement.classList.contains("light")
  const theme = document.createElement("div")
  theme.className = "setting"
  theme.innerHTML = `<span>Light theme (this window)</span><button class="switch${light ? " on" : ""}" aria-label="Light theme"></button>`
  theme.querySelector("button").onclick = () => {
    toggleTheme()
    renderSettings()
  }
  list.append(theme)
  for (const item of state.boot?.settings ?? []) {
    const row = document.createElement("div")
    row.className = "setting"
    row.innerHTML = `<span>${escape(item.title)}</span><button class="switch${item.value ? " on" : ""}" aria-label="${escape(item.title)}"></button>`
    row.querySelector("button").onclick = async () => {
      await post("web/setting", { name: item.key, value: !item.value, key: state.active })
      await refreshBoot()
      renderSettings()
    }
    list.append(row)
  }
  const users = $("users")
  users.innerHTML = ""
  for (const name of state.boot?.users.list ?? []) {
    const button = document.createElement("button")
    button.textContent = name
    button.className = name === state.boot.users.current ? "on" : ""
    button.onclick = () => name !== state.boot.users.current && switchUser(name)
    users.append(button)
  }
}
async function switchUser(name, create = false) {
  toast(`Switching to ${name}…`, 6000)
  await post("web/user", { name, action: create ? "new" : "switch" }).catch((error) => toast(error.message))
  setTimeout(waitForRestart, 1200)
}
async function waitForRestart() {
  for (let i = 0; i < 60; i++) {
    try {
      await refreshBoot()
      activate(undefined)
      drafts.clear()
      $("input").value = ""
      state.files = []
      state.composingNew = false
      renderFiles()
      await refreshBoot()
      await refreshTab()
      await refreshSessions()
      $("settings").classList.add("hidden")
      return toast(`User: ${state.boot.users.current}`)
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 700))
    }
  }
}

// ---------------------------------------------------------------------------------------------------- wiring
const narrow = () => window.matchMedia("(max-width: 900px)").matches
const icons = {
  left: "M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM9 4v16",
  right: "M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm10 0v16",
  new: "M12 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-7M17 3l4 4-10 10-5 1 1-5Z",
  clip: "m21 11-9 9a6 6 0 0 1-8-9l9-9a4 4 0 0 1 6 6l-9 9a2 2 0 0 1-3-3l8-8",
  theme: "M21 13A9 9 0 1 1 11 3a7.8 7.8 0 0 0 10 10Z",
  command: "M9 9V6a3 3 0 1 0-3 3h12a3 3 0 1 0-3-3v12a3 3 0 1 0 3-3H6a3 3 0 1 0 3 3V9",
  terminal: "M4 5h16v14H4zM7 9l3 3-3 3m6 0h4",
  settings: "M3 7h3m5 0h10M3 17h10m5 0h3M11 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0Zm7 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0Z",
  agents: "M13 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM2 20c0-7 14-7 14 0m0-16c5 0 5 8 0 8m2 3q4 1 4 5",
  lock: "M5 10h14v11H5ZM8 10V7a4 4 0 1 1 8 0v3m-4 5v2",
  plug: "m9 6 9 9m-8-8-4 4c-4 4 3 11 7 7l4-4M7 17l-5 5M14 7l4-4m-1 7 4-4",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6",
}

function wireWorkspace() {
  for (const el of document.querySelectorAll("[data-icon]")) {
    if (el.title) el.setAttribute("aria-label", el.title)
    el.innerHTML = `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${icons[el.dataset.icon]}"/></svg>`
  }
  $("choose-files").onclick = () => $("attach").click()
  $("theme-toggle").onclick = toggleTheme
  $("close-right").onclick = () => layout("right", true)
  $("scrim").onclick = () => { layout("left", true); layout("right", true) }
  $("all-options").onclick = () => {
    $("settings").classList.add("hidden")
    void openCommands()
  }
  for (const button of document.querySelectorAll("[data-command]")) {
    button.onclick = async () => {
      $("settings").classList.add("hidden")
      if (narrow()) $("scrim").click()
      try {
        const { commands } = await get("web/commands")
        const command = commands.find((item) => item.slash === button.dataset.command)
        if (!command) return void openCommands()
        await runCommandId(command.id)
      } catch (error) { toast(error.message) }
    }
  }
  const fit = () => {
    for (const part of ["left", "right"]) {
      const preference = localStorage.getItem(`acode.web.${part}`)
      const hidden = narrow() || (preference ? preference === "hidden" : part === "right")
      $("app").classList.toggle(`${part}-hidden`, hidden)
    }
  }
  window.matchMedia("(max-width: 900px)").addEventListener("change", fit)
  fit()
}

function toggleTheme() {
  const light = document.documentElement.classList.toggle("light")
  localStorage.setItem("acode.web.theme", light ? "light" : "dark")
}

// Drafts and pending uploads are local to this page and tab, never browser storage.
const drafts = new Map()
function activate(key) {
  if (state.active === key) return
  $("worker-view").close()
  const input = $("input")
  if (input.value || state.files.length) drafts.set(state.active, { text: input.value, files: state.files })
  else drafts.delete(state.active)
  const next = drafts.get(key)
  state.active = key
  state.tab = undefined
  state.commands = undefined
  state.files = next?.files ?? []
  input.value = next?.text ?? ""
  renderFiles()
  autosize()
  document.querySelector(".slash-box")?.classList.add("hidden")
}

function layout(part, hidden) {
  const app = document.querySelector(".app")
  if (narrow() && !hidden) app.classList.add(part === "left" ? "right-hidden" : "left-hidden")
  app.classList.toggle(`${part}-hidden`, hidden)
  // What a phone does is not what the computer's window should remember.
  if (!narrow()) localStorage.setItem(`acode.web.${part}`, hidden ? "hidden" : "shown")
}

function wire() {
  $("all-work").onclick = () => void runCommandId("tasks.all")
  $("first-worker").onclick = () => {
    const first = state.tab?.tasks?.find(t => t.worker)
    if (first) void showWorker(first.key)
  }
  $("status-limits").onclick = () => {
    layout("right", false)
    $("usage").scrollIntoView({ block: "center", inline: "nearest" })
  }
  $("tasks").onclick = (event) => {
    const button = event.target.closest("button.task")
    if (button) void showWorker(button.dataset.key)
  }
  $("worker-close").onclick = () => $("worker-view").close()
  // Closing queues this event. A quick reopen may already own a new request.
  $("worker-view").onclose = event => {
    if (!event.currentTarget.open) workerRequest = undefined
  }
  $("worker-view").onkeydown = (event) => event.stopPropagation()
  wireWorkspace()
  $("open-commands").onclick = () => void openCommands()
  $("cmds-close").onclick = () => $("cmds").classList.add("hidden")
  $("cmds-filter").oninput = renderCommands
  $("cmds-filter").onkeydown = (event) => {
    const rows = [...$("cmds-list").querySelectorAll(".dlg-row")]
    const selected = rows.findIndex((row) => row.classList.contains("sel"))
    if (event.key === "Enter") rows[Math.max(0, selected)]?.click()
    if (rows.length && ["ArrowDown", "ArrowUp"].includes(event.key)) {
      event.preventDefault()
      const direction = event.key === "ArrowDown" ? 1 : -1
      const index = selected < 0 ? (direction > 0 ? 0 : rows.length - 1) : (selected + direction + rows.length) % rows.length
      rows[selected]?.classList.remove("sel")
      rows[index].classList.add("sel")
      rows[index].scrollIntoView({ block: "nearest" })
    }
    if (event.key === "Escape") {
      // Handled here: it must not also close the dialog under the palette, or stop a running chat.
      event.preventDefault()
      $("cmds").classList.add("hidden")
    }
  }
  $("dlg-close").onclick = () => void dialogAct("close")
  $("dlg-filter").oninput = () => {
    clearTimeout(filterTimer)
    filterTimer = setTimeout(() => {
      filterTimer = undefined
      void dialogAct("filter", { text: $("dlg-filter").value })
    }, 150)
  }
  $("dlg-filter").onkeydown = async (event) => {
    if (event.key !== "Enter") return
    // A filter still waiting is sent now, and the choice is made on what it left.
    const pending = filterTimer !== undefined
    if (pending) {
      clearTimeout(filterTimer)
      filterTimer = undefined
      await dialogAct("filter", { text: $("dlg-filter").value })
    }
    const options = state.dialog?.options
    if (options?.length) void dialogAct("select", { value: pending ? options[0].value : (state.dialog.selected ?? options[0].value) })
  }
  document.addEventListener("keydown", (event) => {
    if (term.open) return
    if ((event.ctrlKey || event.metaKey) && ["k", "p"].includes(event.key.toLowerCase())) {
      event.preventDefault()
      $("settings").classList.add("hidden")
      void openCommands()
    }
    // Esc closes the palette, else the dialog drawn here (in the terminal view the keys go to the program itself). What
    // it closes it marks as handled: only an Esc that closed nothing interrupts the chat.
    if (event.key === "Escape" && !event.defaultPrevented) {
      if (!$("cmds").classList.contains("hidden")) {
        event.preventDefault()
        $("cmds").classList.add("hidden")
      } else if (!$("settings").classList.contains("hidden")) {
        event.preventDefault()
        $("settings").classList.add("hidden")
      } else if (narrow() && (!$("app").classList.contains("left-hidden") || !$("app").classList.contains("right-hidden"))) {
        event.preventDefault()
        $("scrim").click()
      } else if (state.dialog && $("terminal").classList.contains("hidden")) {
        event.preventDefault()
        void dialogAct("close")
      }
    }
  })
  document.documentElement.classList.toggle("light", localStorage.getItem("acode.web.theme") !== "dark")
  $("collapse-left").onclick = () => layout("left", true)
  $("expand-left").onclick = () => layout("left", false)
  $("toggle-right").onclick = () => layout("right", !document.querySelector(".app").classList.contains("right-hidden"))
  $("new-chat").onclick = async () => {
    if (narrow()) layout("left", true)
    state.composingNew = true
    activate(undefined)
    state.tab = undefined
    render()
    $("input").focus()
  }
  $("search").oninput = renderSessions
  $("send").onclick = () => void sendMessage()
  const input = $("input")
  // "/" at the start: the terminal's slash commands, as suggestions (a click, or Tab, puts one in).
  const slashBox = document.createElement("div")
  slashBox.className = "slash-box hidden"
  $("composer-wrap").prepend(slashBox)
  const showSlash = async () => {
    const text = input.value
    if (!/^\/[^\s]*$/.test(text)) return slashBox.classList.add("hidden")
    if (!state.commands) state.commands = (await get("web/commands").catch(() => ({ commands: [] }))).commands
    const query = text.slice(1).toLowerCase()
    const hits = state.commands.filter((item) => item.slash && item.slash.toLowerCase().includes(query)).sort((a, b) => (b.slash.toLowerCase().startsWith(query) ? 1 : 0) - (a.slash.toLowerCase().startsWith(query) ? 1 : 0)).slice(0, 8)
    slashBox.innerHTML = hits.map((item) => `<div class="dlg-row" data-slash="${escape(item.slash)}"><b>/${escape(item.slash)}</b><span class="desc">${escape(item.title)}</span></div>`).join("")
    slashBox.classList.toggle("hidden", !hits.length)
    for (const row of slashBox.querySelectorAll(".dlg-row"))
      row.onclick = () => {
        input.value = `/${row.dataset.slash}`
        slashBox.classList.add("hidden")
        void sendMessage()
      }
  }
  input.oninput = () => {
    autosize()
    if (state.tab?.status === "running") renderComposer()
    void showSlash()
  }
  input.onkeydown = (event) => {
    if (event.key === "ArrowDown" && !input.value && !event.isComposing && !event.ctrlKey && !event.shiftKey &&
        !event.metaKey && !event.altKey && !state.dialog && state.tab?.tasks?.some(t => t.worker)) {
      event.preventDefault()
      $("first-worker").click()
      return
    }
    if (event.key === "Tab" && !slashBox.classList.contains("hidden")) {
      event.preventDefault()
      const first = slashBox.querySelector(".dlg-row")
      if (first) input.value = `/${first.dataset.slash}`
      return
    }
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) slashBox.classList.add("hidden")
    if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
      event.preventDefault()
      void sendMessage()
    }
  }
  input.onpaste = (event) => {
    const files = [...(event.clipboardData?.files ?? [])]
    if (files.length) {
      event.preventDefault()
      void addFiles(files)
    }
  }
  document.ondragover = (event) => event.preventDefault()
  document.ondrop = (event) => {
    event.preventDefault()
    if (event.dataTransfer?.files?.length) void addFiles([...event.dataTransfer.files])
  }
  $("attach").onchange = (event) => void addFiles([...event.target.files]).then(() => (event.target.value = ""))
  $("mode").onchange = (event) => (state.active ? void post("web/agent", { key: state.active, agent: event.target.value }).then(refreshTab) : (state.newAgent = event.target.value))
  $("model").onchange = (event) => (state.active ? void post("web/model", { key: state.active, model: event.target.value }).then(refreshTab) : (state.newModel = event.target.value))
  $("effort").onchange = (event) => state.active && void post("web/effort", { key: state.active, effort: event.target.value }).then(refreshTab)
  $("stop").onclick = () => state.active && void post(`tabs/${state.active}/interrupt`)
  $("restart").onclick = () => state.active && void post("web/restart", { key: state.active }).then(() => toast("Engine restarting…"))
  $("close-tab").onclick = () => state.active && void closeTab(state.active)
  $("open-terminal").onclick = () => void openTerminal()
  $("close-terminal").onclick = closeTerminal
  const screen = $("screen")
  screen.onkeydown = screenKey
  screen.onmousedown = (event) => screenMouse("down", event)
  screen.onmouseup = (event) => screenMouse("up", event)
  let lastMove = 0
  screen.onmousemove = (event) => {
    if (Date.now() - lastMove < 40) return
    lastMove = Date.now()
    screenMouse(event.buttons ? "drag" : "move", event)
  }
  screen.oncontextmenu = (event) => event.preventDefault()
  screen.onwheel = (event) => {
    event.preventDefault()
    screenMouse("scroll", event)
  }
  screen.onpaste = (event) => {
    event.preventDefault()
    void post("web/key", { text: event.clipboardData.getData("text") })
  }
  $("open-settings").onclick = $("user-button").onclick = () => {
    renderSettings()
    $("settings").classList.remove("hidden")
  }
  $("close-settings").onclick = () => $("settings").classList.add("hidden")
  $("add-user").onclick = () => {
    const name = $("new-user").value.trim()
    if (name) void switchUser(name, true)
  }
  $("reset-user").onclick = () => {
    if (confirm("Put every setting of this user back to its default? (Saved first; chats, tabs and keys stay.)")) {
      void post("web/user", { action: "reset", name: state.boot.users.current }).then(() => setTimeout(waitForRestart, 1200))
    }
  }
  $("make-box").onclick = async () => {
    $("box-out").textContent = "Making the box…"
    try {
      const result = await post("web/box", { dir: $("box-dir").value.trim() })
      $("box-out").textContent = `${result.output}\n\nOpen it in this app with: ${result.open}\n(or in a terminal: acode-box in ${result.dir})`
    } catch (error) {
      $("box-out").textContent = error.message
    }
  }
  $("sign-out").onclick = async () => {
    if (!confirm("Sign this device out?")) return
    await post("remote/logout").catch(() => {})
    localStorage.removeItem(REMOTE_KEY)
    sessionStorage.removeItem(REMOTE_KEY)
    location.reload()
  }
  // The phone app's remote desktop (same server, under /phone/): it reads its key from its own storage.
  $("open-desktop").onclick = () => {
    localStorage.setItem("acode.token", token)
    window.open("phone/", "_blank", "noopener")
  }
  $("quit").onclick = () => confirm("Quit Agent Code?") && void post("web/quit").then(() => window.close())
  document.addEventListener("keydown", (event) => {
    if (term.open) return
    if (event.ctrlKey && event.key === "b") {
      event.preventDefault()
      layout("left", !document.querySelector(".app").classList.contains("left-hidden"))
    } else if (event.ctrlKey && event.key === ".") {
      event.preventDefault()
      layout("right", !document.querySelector(".app").classList.contains("right-hidden"))
    } else if (event.ctrlKey && event.key === "`") {
      event.preventDefault()
      void openTerminal()
    } else if (event.key === "Escape" && !event.defaultPrevented && state.tab?.status === "running") void post(`tabs/${state.active}/interrupt`)
  })
}

/**
 * Server-sent events read with fetch (not EventSource), so the key goes in a header and never into an address.
 * Reconnects by itself (Agent Code restarting, sleep, a network blip).
 */
function eventStream(path, on) {
  let first = true
  const run = async () => {
    for (;;) {
      try {
        const response = await fetch(path, { headers: { authorization: `Bearer ${token}` }, cache: "no-store" })
        if (response.status === 401) {
          const data = await response.json().catch(() => ({}))
          return signedOut(data.kicked || data.error)
        }
        if (response.ok && response.body) {
          on.open?.(first)
          first = false
          const reader = response.body.getReader()
          const decoder = new TextDecoder()
          let buffer = ""
          for (;;) {
            const { value, done } = await reader.read()
            if (done) break
            buffer += decoder.decode(value, { stream: true }).replace(/\r/g, "")
            let end
            while ((end = buffer.indexOf("\n\n")) >= 0) {
              const block = buffer.slice(0, end)
              buffer = buffer.slice(end + 2)
              let name = "message"
              let data = ""
              for (const line of block.split("\n")) {
                if (line.startsWith("event:")) name = line.slice(6).trim()
                else if (line.startsWith("data:")) data += line.slice(5).trim()
              }
              if (!data && name === "message") continue
              let value = {}
              try {
                value = data ? JSON.parse(data) : {}
              } catch {}
              on[name]?.(value)
            }
          }
        }
      } catch {}
      await new Promise((resolve) => setTimeout(resolve, 3000))
    }
  }
  void run()
}

function listen() {
  const timers = {}
  // Keep updating during continuous streams, with at most one fetch per kind
  // in flight and one more scheduled if events arrived while waiting.
  const later = (name, fn) => {
    if (timers[name]) {
      timers[name].again = true
      return
    }
    const task = timers[name] = {}
    setTimeout(async () => {
      task.again = false
      try { await fn() } catch {} finally {
        delete timers[name]
        if (task.again) later(name, fn)
      }
    }, 120)
  }
  eventStream("api/events", {
    usage: data => {
      if (data.key !== state.active) return
      if (readingLimits) pendingLimits = true
      else {
        nextLimits = 0
        void refreshLimits()
      }
    },
    tab: (data) => data.key === state.active && later("tab", refreshTab),
    tabs: () => later("tabs", () => refreshBoot().then(render)),
    dialog: () => later("dialog", refreshDialog),
    // Signed out on the server, or another device took the single account.
    kicked: (data) => signedOut(data.reason),
    bye: () => toast("Agent Code stopped its remote server", 6000),
    // Each (re)connection: whatever changed meanwhile is fetched (nothing is sent again for an idle chat).
    open: (first) => {
      if (first) return
      void refreshBoot()
        .then(() => refreshTab())
        .then(render)
        .then(() => refreshDialog())
        .catch(() => {})
    },
  })
  // Limits and costs change without chat events too.
  // (the open chat too: its control rows have times in them.)
  setInterval(() => refreshBoot().then(() => refreshTab()).catch(() => {}), 15000)
}

async function main() {
  wire()
  try {
    await claimKey()
    // Not the launcher's page: a device of a Remote server (signed in already, or now).
    if (tokenKind !== "web") {
      await loadInfo()
      if (!token) await showLogin()
      showRemoteBadge()
      $("remote-section").classList.remove("hidden")
      $("remote-who").textContent = `${info.name} · ${info.folder}`
    }
    await refreshBoot()
    const view = restoreView()
    await refreshTab()
    if (view) {
      const chat = $("chat")
      chat.scrollTop = chat.scrollHeight - chat.clientHeight - view.bottom
    }
    await refreshSessions()
    await refreshDialog()
    listen()
  } catch (error) {
    $("messages").innerHTML = `<div class="msg-notice error">${escape(error.message)}</div>`
  }
  $("input").focus()
}
void main()
