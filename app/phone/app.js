import { createWorkflow, createQueue, quotaWindows, quotaValue } from "./workflow.js"
// Agent Code on a phone: shows the tabs and chats of Agent Code running on a computer, sends prompts and files, stops, pauses
// and answers permission prompts. The computer does the work; this page only talks to Agent Code's phone server.

import { openDesktop } from "./desktop.js"

const $ = (id) => document.getElementById(id)

// Phones paired before the rename kept their token under "occ.…": carry it over once, so they stay paired.
for (const key of ["token", "tab", "showFiles", "showTools"]) {
  const old = localStorage.getItem(`occ.${key}`)
  if (old !== null && localStorage.getItem(`acode.${key}`) === null) localStorage.setItem(`acode.${key}`, old)
  localStorage.removeItem(`occ.${key}`)
}
const state = { token: "", tabs: [], current: localStorage.getItem("acode.tab") ?? "", detail: undefined, files: [], serverFiles: true }
const prefs = {
  showFiles: localStorage.getItem("acode.showFiles") !== "0",
  showTools: localStorage.getItem("acode.showTools") !== "0",
  showThinking: (localStorage.getItem("acode.showThinking") ?? localStorage.getItem("acode.showTools")) !== "0",
}

const REMOTE_KEY = "acode.remote.token"
const link = new URLSearchParams(location.hash.slice(1))
if (location.hash) history.replaceState(null, "", location.pathname)
if (link.get("t")) localStorage.setItem("acode.token", link.get("t"))
state.token = sessionStorage.getItem("acode.web.t") || sessionStorage.getItem(REMOTE_KEY) || localStorage.getItem(REMOTE_KEY) || localStorage.getItem("acode.token") || ""

async function api(path, body) {
  const response = await fetch(`api/${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { authorization: `Bearer ${state.token}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const data = await response.json().catch(() => ({}))
  if (response.status === 401 && state.token && path !== "remote/login") signedOut(data.error)
  if (!response.ok) throw new Error(data.error ?? `HTTP ${response.status}`)
  return data
}

const escape = (text) => String(text ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c])

/** Just enough markdown for chat replies: code blocks, inline code, bold, links. */
function markdown(text) {
  const blocks = String(text ?? "").split(/```/)
  return blocks
    .map((block, index) => {
      if (index % 2) return `<pre>${escape(block.replace(/^[\w+-]*\n/, ""))}</pre>`
      return `<div class="text">${escape(block)
        .replace(/`([^`\n]+)`/g, "<code>$1</code>")
        .replace(/\*\*([^*\n]+)\*\*/g, "<b>$1</b>")
        .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')}</div>`
    })
    .join("")
}

const fileUrl = (path, download) => `api/file?tab=${encodeURIComponent(state.current)}&path=${encodeURIComponent(path)}&t=${encodeURIComponent(state.token)}${download ? "&download=1" : ""}`

function fileLink(path, name) {
  if (!prefs.showFiles || !state.serverFiles || !path) return ""
  const isImage = /\.(png|jpe?g|gif|webp)$/i.test(path)
  return `<a class="file" href="${fileUrl(path, !isImage)}" target="_blank" rel="noopener">⇩ ${escape(name ?? path.split("/").pop())}${isImage ? `<img loading="lazy" src="${fileUrl(path)}" alt="">` : ""}</a>`
}

function renderTabs() {
  const nav = $("tabs")
  nav.innerHTML = ""
  for (const tab of state.tabs) {
    const button = document.createElement("button")
    button.textContent = tab.title
    button.className = [tab.key === state.current && "active", tab.status === "running" && "running", tab.paused && "paused", tab.permissions && "ask"].filter(Boolean).join(" ")
    button.onclick = () => selectTab(tab.key)
    nav.append(button)
  }
}

// A phone refresh replaces the transcript. Keep each explicitly changed
// disclosure attached to the same part, including while its output grows.
const openParts = new Map()
document.addEventListener("toggle", (event) => {
  const { dataset, open } = event.target
  if (!dataset.part) return
  if (open === (dataset.expanded === "true")) openParts.delete(dataset.part)
  else openParts.set(dataset.part, open)
}, true)

function disclosure(key, classes, title, body, expanded = false) {
  const open = openParts.get(key) ?? expanded
  return `<details class="tool ${classes}" data-part="${escape(key)}" data-expanded="${expanded}"${open ? " open" : ""}><summary>${escape(title)}</summary>${body}</details>`
}

function renderParts(message, level = "low") {
  const rows = []
  let run = []
  function flush() {
    if (!run.length) return
    const tools = run.map((item) => item.row).join("")
    const title = `${run.length} steps · ${[...new Set(run.map((item) => item.name))].join(" · ")}`
    rows.push(run.length === 1 ? tools : disclosure("steps:" + run[0].key, "steps", title, tools))
    rows.push(...run.map((item) => item.file))
    run = []
  }
  for (const [index, part] of message.parts.entries()) {
    if (part.type === "text" && !part.text.trim()) continue
    const group = level === "low" && part.type === "tool" && part.status === "completed" && !part.worker && !part.exit
    if (!group) flush()
    const key = JSON.stringify([state.current, message.id, level, part.type, part.id ?? index])
    if (part.type === "text") rows.push(part.progress === true
      ? disclosure(key, "update", "Progress", markdown(part.text), level !== "low") : markdown(part.text))
    else if (part.type === "reasoning") {
      if (!prefs.showThinking) continue
      const label = part.done ? "Thought" + (part.ms ? " · " + Math.ceil(part.ms / 1000) + "s" : "") : "Thinking…"
      const title = part.reasoningTokens ? label + " · " + Number(part.reasoningTokens).toLocaleString() + " tokens" : label
      const classes = part.done ? "thought" : "thought running"
      rows.push(part.text.trim()
        ? disclosure(key, classes, title, `<pre>${escape(part.text)}</pre>`, level === "high")
        : `<div class="tool ${classes}">${title}${part.done ? " · No summary provided" : ""}</div>`)
    } else if (!prefs.showTools) rows.push(fileLink(part.file))
    else {
      const live = part.status === "running" || part.status === "pending"
      const failed = part.status === "error" || !!part.exit
      const exit = Number.isInteger(part.exit) ? " · exit " + part.exit : ""
      const preview = level === "high" && live && (part.progress || (part.name === "Bash" && part.output?.trim().split("\n").at(-1)))
      const title = `${live ? "…" : failed ? "✗" : "✓"} ${part.name}${exit} ${preview || part.title || ""}`
      const output = [part.title, part.progress, part.truncated ? "… output shortened" : "", part.output].filter(Boolean).join("\n")
      const row = disclosure(key, live ? "running" : failed ? "error" : "", title, `<pre>${escape(output || (live ? "Waiting for output…" : "No output"))}</pre>`)
      const file = /^(Write|Edit|MultiEdit|NotebookEdit)$/.test(part.name) ? fileLink(part.file) : ""
      if (group) run.push({ key, row, file, name: part.name })
      else rows.push(row, file)
    }
  }
  flush()
  return rows.join("")
}

function renderChat() {
  const chat = $("chat")
  const detail = state.detail
  renderActivity()
  if (!detail) {
    $("permissions").hidden = true
    chat.innerHTML = `<div class="empty muted">${state.newChat ? "Write the first message" : state.tabs.length ? "Pick a tab" : "No tabs open in Agent Code"}</div>`
    return
  }
  const nearBottom = chat.scrollHeight - chat.scrollTop - chat.clientHeight < 120
  chat.innerHTML = detail.messages
    .map((message) => {
      if (message.type === "user")
        return `<div class="msg user">${escape(message.text)}${message.followup || message.unsent || message.queued ? '<div class="queue-state">' + escape(message.followup || (message.unsent ? "Not sent" : "Queued")) + "</div>" : ""}${(message.attachments ?? []).map((item) => fileLink(item.path, item.name)).join("")}</div>`
      if (message.type === "assistant") {
        const parts = renderParts(message, detail.transcriptDetail)
        return `<div class="msg assistant">${parts}${message.error ? `<div class="notice error">${escape(message.error)}</div>` : ""}${message.done ? `<div class="meta">${escape(message.model ?? "")}</div>` : ""}</div>`
      }
      return message.text ? `<div class="msg notice ${message.variant === "error" ? "error" : ""}">${escape(message.text)}</div>` : ""
    })
    .join("")
  if (nearBottom) chat.scrollTop = chat.scrollHeight
  // Permission prompts: answered here as in Agent Code.
  const box = $("permissions")
  box.hidden = !detail.permissions?.length
  box.innerHTML = (detail.permissions ?? [])
    .map(
      (item) => `<div class="ask-card"><div class="title">Allow ${escape(item.title)}?</div><div class="detail">${escape(item.detail)}</div>
      <div class="row"><button data-id="${escape(item.id)}" data-decision="once" ${item.suppressOnce ? "hidden" : ""} class="primary">Allow once</button><button data-id="${escape(item.id)}" data-decision="always" ${item.suppressAlways ? "hidden" : ""}>Always</button><button data-id="${escape(item.id)}" data-decision="reject">Reject</button></div></div>`,
    )
    .join("")
  for (const button of box.querySelectorAll("button"))
    button.onclick = () => api(`tabs/${state.current}/permission`, { id: button.dataset.id, decision: button.dataset.decision }).then(refreshTab).catch(showError)
}

const workflow = createWorkflow($("workflow"), showWorker)
const updateQueue = createQueue($("queue-settings"), async body => {
  const key = state.current
  if (!key) return
  try {
    await api("tabs/" + encodeURIComponent(key) + "/queue", body)
    if (state.current === key) await refreshTab()
  } catch (error) { showError(error) }
})

function renderActivity() {
  const tab = state.detail
  workflow.update(tab)
  updateQueue(tab)
  $("activity").hidden = !tab
  $("interrupt").disabled = tab?.status !== "running"
  $("pause").disabled = !tab
  $("pause").textContent = tab?.paused ? "▶ Resume" : "⏸ Pause"
  $("status").textContent = tab ? [tab.model, tab.paused ? "paused" : tab.status].filter(Boolean).join(" · ") : ""
  $("status").disabled = !tab
  if (!tab) { $("prompt").placeholder = "Ask anything…"; return }
  for (const [id, label, count] of [["agents", "Agents", tab.counts?.workers], ["processes", "Tasks", tab.counts?.tasks]]) {
    $(id).textContent = label + " " + (count?.running ?? 0) + "/" + (count?.total ?? 0)
    $(id).classList.toggle("live", !!count?.running)
  }
  $("usage").textContent = quotaWindows(tab).filter(m => m.primary !== false).slice(0, 2)
    .map(m => (m.label || m.name) + " " + quotaValue(m).text).join(" · ") || "Usage ›"
  const mode = tab.followupMode?.value ?? tab.followupMode
  const codex = tab.engine === "codex" || tab.modelValue?.startsWith("codex/")
  const followup = tab.status === "running" && codex ? mode === "hold" ? "Hold for next manual send" :
    mode === "steer" && tab.canSteer && !state.files.length ? "Steer this turn" : "Queue next message" : ""
  $("send").setAttribute("aria-label", followup || "Send")
  $("prompt").placeholder = (followup || "Ask anything") + "…"
}

$("agents").onclick = () => workflow.open("agents")
$("processes").onclick = () => workflow.open("tasks")
$("usage").onclick = $("status").onclick = () => workflow.open("usage")
let inspecting
async function showWorker(key) {
  const tab = state.current
  const dialog = $("work-view")
  const request = inspecting = {}
  if (!dialog.open) {
    $("work-name").textContent = "Activity"
    $("work-status").textContent = "Loading…"
    $("work-output").replaceChildren()
    dialog.showModal()
  }
  try {
    const work = await api("tabs/" + encodeURIComponent(tab) + "/worker?key=" + encodeURIComponent(key))
    if (request !== inspecting || state.current !== tab || !dialog.open) return
    $("work-name").textContent = work.title
    $("work-status").textContent = [work.running ? "Running" : work.failed ? "Failed" : work.saved ? "Saved" : "Finished", work.detail].filter(Boolean).join(" · ")
    const body = $("work-output")
    const follow = body.scrollHeight - body.scrollTop - body.clientHeight < 60
    const transcript = (work.messages ?? []).map(m => m.parts ? renderParts(m, state.detail?.transcriptDetail) : "").join("")
    const output = [work.command && "$ " + work.command, work.truncated && "… earlier output omitted", work.output].filter(Boolean).join("\n")
    body.innerHTML = transcript || output ? transcript + (output ? "<pre>" + escape(output) + "</pre>" : "") :
      work.running ? "Waiting for output…" : "No recorded output"
    if (follow) body.scrollTop = body.scrollHeight
    if (work.running) setTimeout(() => {
      if (request === inspecting && dialog.open && tab === state.current) void showWorker(key)
    }, 1400)
  } catch (error) { if (request === inspecting) $("work-status").textContent = error.message }
}
$("work-close").onclick = () => $("work-view").close()
$("work-view").onclose = event => { if (!event.currentTarget.open) inspecting = undefined }

let latestState = 0, latestTab = 0
async function refreshState(full = false) {
  const request = ++latestState
  const data = await api("state")
  if (latestState !== request) return
  state.tabs = data.tabs
  state.serverFiles = data.files
  $("host").textContent = data.host
  $("desktop-button").hidden = data.desktop?.available === false
  $("paired").textContent = data.host
  if (!state.newChat && !state.tabs.some(tab => tab.key === state.current)) switchTo(state.tabs[0]?.key ?? "")
  renderTabs()
  if (state.current && (!state.detail || full)) await refreshTab()
  else if (state.detail) {
    const summary = state.tabs.find(tab => tab.key === state.current)
    if (summary) Object.assign(state.detail, summary, { permissions: state.detail.permissions })
    renderActivity()
  } else renderChat()
}

async function refreshTab() {
  const key = state.current
  if (!key) return
  const request = ++latestTab
  const detail = await api("tabs/" + encodeURIComponent(key))
  if (key !== state.current || latestTab !== request) return
  state.detail = detail
  renderChat()
}

// Usage events invalidate a small snapshot. Do not fetch the entire chat to
// update a timer or request another read from a provider.
let reading = false, pending = false
async function refreshActivity() {
  if (document.hidden || !state.current || !state.detail || !state.token || !events) return
  if (reading) { pending = true; return }
  const key = state.current, tab = state.detail
  reading = true
  try {
    const fields = await api("tabs/" + encodeURIComponent(key) + "/activity")
    if (state.current === key && state.detail === tab && (!fields.modelValue || fields.modelValue === tab.modelValue)) {
      Object.assign(tab, fields, { permissions: tab.permissions })
      renderActivity()
    }
  } catch (error) { if (key === state.current) showError(error) }
  finally {
    reading = false
    if (pending) { pending = false; void refreshActivity() }
  }
}
setInterval(() => {
  if (state.detail?.status === "running" || state.detail?.counts?.workers?.running || workflow.visible()) void refreshActivity()
}, 1100)

const drafts = new Map()
function renderFiles() {
  $("attached").replaceChildren(...state.files.map((file, i) => {
    const button = document.createElement("button")
    button.textContent = file.name + " ×"
    button.setAttribute("aria-label", "Remove " + file.name)
    button.onclick = () => { state.files.splice(i, 1); renderFiles() }
    return button
  }))
}
function switchTo(key) {
  if (key === state.current) return
  drafts.set(state.current, { text: $("prompt").value, files: state.files })
  state.current = key
  localStorage.setItem("acode.tab", key)
  state.detail = undefined
  latestTab++
  $("work-view").close()
  workflow.close()
  $("prompt").value = drafts.get(key)?.text || ""
  $("prompt").style.height = "auto"
  state.files = drafts.get(key)?.files || []
  renderFiles()
  $("chat").scrollTop = 0
  renderChat()
}

function selectTab(key) {
  state.newChat = !key
  switchTo(key)
  renderTabs()
  void refreshTab().catch(showError)
}

function showError(error) {
  $("status").textContent = String(error?.message ?? error)
  $("status").title = $("status").textContent
}

// Reconnect after mobile browsers suspend page timers and network streams.
let events
function connect() {
  events?.close()
  events = new EventSource("api/events?t=" + encodeURIComponent(state.token))
  events.onopen = () => {
    $("dot").classList.add("on")
    void refreshState(true).catch(showError)
  }
  events.onerror = () => {
    $("dot").classList.remove("on")
    if (events?.readyState === EventSource.CLOSED) void refreshState().catch(showError)
  }
  events.addEventListener("kicked", () => signedOut("Please sign in again."))
  events.addEventListener("usage", event => {
    if (JSON.parse(event.data).key === state.current) void refreshActivity()
  })
  events.addEventListener("tabs", () => void refreshState().catch(showError))
  events.addEventListener("tab", event => {
    const { key, attention } = JSON.parse(event.data)
    if (key === state.current) void refreshTab().catch(showError)
    if (attention && document.hidden && "Notification" in window && Notification.permission === "granted") new Notification("Agent Code needs you", { body: "A tab is asking for permission" })
  })
}
document.addEventListener("visibilitychange", () => {
  if (document.hidden || !state.token) return
  if (events?.readyState !== EventSource.OPEN) connect()
  else void refreshState(true).catch(showError)
})

let uploading = 0
$("files").onchange = async event => {
  const files = state.files
  const picked = Array.from(event.target.files)
  event.target.value = ""
  uploading++
  try {
    for (const file of picked) {
      const data = await new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "")
        reader.onerror = () => reject(new Error("Cannot read " + file.name))
        reader.readAsDataURL(file)
      })
      files.push({ name: file.name, data })
    }
    if (files === state.files) renderFiles()
  } catch (error) { showError(error) }
  finally { uploading-- }
}

async function send() {
  if ($("send").disabled || !state.token) return
  if (uploading) return showError("Wait for files to finish loading")
  const original = $("prompt").value
  const text = original.trim()
  const key = state.current
  const files = state.files
  if (!text && !files.length) return
  if (!files.length && ["/workflow", "/workflows", "/map", "/tasks", "/spend", "/workers", "/background-tasks", "/queue"].includes(text.toLowerCase())) {
    if (!state.detail) return showError("Select a session first")
    $("prompt").value = ""
    const command = text.toLowerCase()
    if (command === "/queue") return $("settings-button").click()
    workflow.open(command === "/spend" ? "usage" : ["/tasks", "/background-tasks"].includes(command) ? "tasks" : command === "/workers" ? "agents" : "map")
    return
  }
  $("send").disabled = true
  $("prompt").value = ""
  $("prompt").style.height = "auto"
  state.files = []
  renderFiles()
  let sent = false
  try {
    const response = await api(key ? "tabs/" + encodeURIComponent(key) + "/send" : "new",
      { text: text || "See the attached files.", attachments: files })
    sent = true
    if (state.current !== key) return
    if (!key) {
      state.newChat = false
      state.current = response.key
      localStorage.setItem("acode.tab", response.key)
      await refreshState(true)
    } else await refreshTab()
  } catch (error) {
    if (!sent) {
      const current = key === state.current
      const next = current ? { text: $("prompt").value, files: state.files } : drafts.get(key)
      const draft = { text: [original, next?.text].filter(Boolean).join("\n"), files: [...files, ...(next?.files ?? [])] }
      if (current) { $("prompt").value = draft.text; state.files = draft.files; renderFiles() }
      else drafts.set(key, draft)
    }
    showError(error)
  } finally { $("send").disabled = false }
}

$("send").onclick = send
$("prompt").addEventListener("keydown", (event) => {
  if (event.key === "ArrowDown" && !$("prompt").value && !event.isComposing && !event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey) {
    const first = state.detail?.tasks?.find(t => t.worker)
    if (first) { event.preventDefault(); void showWorker(first.key) }
    return
  }
  if (event.key === "Enter" && !event.isComposing && !event.shiftKey && !matchMedia("(pointer: coarse)").matches) {
    event.preventDefault()
    void send()
  }
})
$("prompt").addEventListener("input", (event) => {
  event.target.style.height = "auto"
  event.target.style.height = `${event.target.scrollHeight}px`
})
$("interrupt").onclick = () => api(`tabs/${state.current}/interrupt`, {}).catch(showError)
$("pause").onclick = () => {
  const tab = state.tabs.find((item) => item.key === state.current)
  if (tab?.paused) return void api(`tabs/${state.current}/resume`, {}).catch(showError)
  $("pause-dialog").showModal()
}
for (const button of $("pause-dialog").querySelectorAll("button")) {
  button.onclick = () => {
    $("pause-dialog").close()
    if (button.hasAttribute("data-close")) return
    void api(`tabs/${state.current}/pause`, { minutes: button.dataset.minutes ? Number(button.dataset.minutes) : undefined }).catch(showError)
  }
}
$("new").onclick = () => { selectTab(""); renderChat(); $("prompt").focus() }
$("settings-button").onclick = () => {
  $("show-files").checked = prefs.showFiles
  $("show-tools").checked = prefs.showTools
  $("show-thinking").checked = prefs.showThinking
  $("settings").showModal()
  if ("Notification" in window && Notification.permission === "default") void Notification.requestPermission()
}
$("show-files").onchange = (event) => {
  prefs.showFiles = event.target.checked
  localStorage.setItem("acode.showFiles", prefs.showFiles ? "1" : "0")
  renderChat()
}
$("show-tools").onchange = (event) => {
  prefs.showTools = event.target.checked
  localStorage.setItem("acode.showTools", prefs.showTools ? "1" : "0")
  renderChat()
}
$("show-thinking").onchange = (event) => {
  prefs.showThinking = event.target.checked
  localStorage.setItem("acode.showThinking", prefs.showThinking ? "1" : "0")
  renderChat()
}
$("close-settings").onclick = () => $("settings").close()
$("desktop-button").onclick = () => (state.token ? openDesktop(state.token) : showError("Pair this phone first"))
$("unpair").onclick = async () => {
  await api("remote/logout", {}).catch(() => {})
  signedOut()
}

function signedOut(reason) {
  events?.close()
  events = undefined
  latestState++
  latestTab++
  for (const storage of [sessionStorage, localStorage]) {
    if (storage.getItem(REMOTE_KEY) === state.token) storage.removeItem(REMOTE_KEY)
  }
  if (sessionStorage.getItem("acode.web.t") === state.token) sessionStorage.removeItem("acode.web.t")
  localStorage.removeItem("acode.token")
  sessionStorage.setItem("acode.phone.notice", reason || "")
  location.reload()
}

async function pairing() {
  $("pairing").hidden = false
  document.body.classList.add("pairing")
  $("login-error").textContent = sessionStorage.getItem("acode.phone.notice") ?? ""
  sessionStorage.removeItem("acode.phone.notice")
  let info
  try { info = await api("remote/info") }
  catch {
    $("login-error").textContent = "Connect to the Agent Code server to sign in."
    $("submit").textContent = "Retry"
    $("signin").onsubmit = event => { event.preventDefault(); location.reload() }
    return
  }
  const mode = info.auth || "code"
  $("pair-server").textContent = [info.name, info.folder].filter(Boolean).join(" · ")
  $("code-label").hidden = mode !== "code"
  $("account").hidden = mode === "code"
  $("code").value = link.get("pair") || ""
  $("user").value = link.get("user") || ""
  $("auth-note").textContent = (mode === "code" ? "Open Remote server on your computer to get a pairing code." :
    mode === "users" ? "Your first sign-in sets the password." : "Signing in will sign out other devices.") +
    (location.protocol === "http:" ? " This connection is unencrypted." : "")
  $("signin").onsubmit = async event => {
    event.preventDefault()
    const remember = mode === "code" || $("remember").checked
    const body = mode === "code" ? { mode, code: $("code").value.replace(/\D/g, "") } :
      { mode, user: $("user").value.trim(), password: $("password").value, remember }
    $("submit").disabled = true
    try {
      const result = await api("remote/login", { ...body, device: "Agent Code · Phone" })
      state.token = result.token
      ;(remember ? localStorage : sessionStorage).setItem(REMOTE_KEY, result.token)
      $("password").value = $("code").value = ""
      $("pairing").hidden = true
      document.body.classList.remove("pairing")
      await start()
    } catch (error) { $("login-error").textContent = error.message }
    finally { $("submit").disabled = false }
  }
}

async function start() {
  if (!state.token) return pairing()
  try { await refreshState(true) }
  catch (error) { showError(error) }
  if (state.token) connect()
}
void start()

if ("serviceWorker" in navigator && window.isSecureContext) void navigator.serviceWorker.register("sw.js").catch(() => {})
