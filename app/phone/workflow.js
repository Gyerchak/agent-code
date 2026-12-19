// The same read-only activity view is used on the web and in the phone PWA.
// It only consumes snapshots from Agent Code, never prompts a model.
const esc = value => String(value ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c])
const number = n => Number.isFinite(n) ? n.toLocaleString() : "—"
const time = ms => {
  if (!Number.isFinite(ms) || ms < 0) return "—"
  const seconds = Math.floor(ms / 1000)
  return seconds < 60 ? (ms > 0 && !seconds ? "<1s" : seconds + "s")
    : seconds < 3600 ? Math.floor(seconds / 60) + "m " + seconds % 60 + "s"
    : Math.floor(seconds / 3600) + "h " + Math.floor(seconds / 60) % 60 + "m"
}
const status = item => item.running ? "Running" : item.failed ? "Failed" : item.saved ? "Saved" : "Done"
const keyFor = tab => tab?.key ?? tab?.sessionId
const current = tab => tab?.spend?.current?.label || tab?.model || "Current provider"
function amount(data) {
  const dollars = data?.total
  if (!Number.isFinite(dollars) || (data.partial && !dollars && data.tokens)) return "—"
  const value = dollars > 0 && dollars < .0001 ? "<$0.0001" : "$" + dollars.toFixed(dollars < 1 ? 4 : 2)
  return (data.estimated || data.streaming ? "~" : "") + value + (data.partial ? "*" : "")
}

function metrics(label, data) {
  if (!data) return ""
  const prefix = data.thinkingEstimated ? "~" : ""
  const thinking = data.thinkingMs == null ? "—" : prefix + time(data.thinkingMs)
  return '<div class="wf-metric"><div><b>' + label + '</b><span>' + (data.streaming ? "~" : "") + number(data.tokens) +
    ' tokens</span></div><div><b>' + esc(amount(data)) + '</b><span>' + (data.thinkingNow ? "● " : "") + 'Thinking ' + esc(thinking) + '</span></div></div>'
}

function breakdown(label, data) {
  if (!data) return ""
  return '<section class="wf-block"><h4>' + esc(label) + '</h4>' + (data.mainUsage
    ? metrics("Main", data.mainUsage) + metrics("Subagents", data.subUsage)
    : metrics("Combined", data)) + '</section>'
}

// Preserve expansion while the current chat streams and the numbers change.
export function renderSpend(element, tab) {
  const spend = tab?.spend
  const extra = spend?.others ?? []
  const open = element.dataset.key === keyFor(tab) && element.querySelector("details")?.open
  const html = spend ? '<details class="wf-spend"><summary>Whole session <span>' + (1 + extra.length) + ' provider' + (extra.length ? "s" : "") + '</span></summary>' +
    '<div class="wf-detail">' + [spend.current, ...extra].map(provider => breakdown(provider.label, provider)).join("") +
    '<small>' + (spend.total.cached ? number(spend.total.cached) + ' cached input tokens · ' : '') +
    '~ estimate · * partial · — unavailable</small></div></details>' +
    breakdown("", spend.total) + (extra.length ? breakdown(current(tab) + " · current", spend.current) : '<small>Current · ' + esc(current(tab)) + '</small>')
    : '<small>No usage recorded yet</small>'
  if (element.dataset.key === keyFor(tab) && element.dataset.content === html) return
  const focused = document.activeElement === element.querySelector("summary")
  element.dataset.key = keyFor(tab) ?? ""
  element.dataset.content = html
  element.innerHTML = html
  if (open && spend) element.querySelector("details").open = true
  if (focused) element.querySelector("summary")?.focus({ preventScroll: true })
}

export function quotaWindows(tab) {
  if (tab?.quota) return tab.quota
  if (tab?.modelValue?.includes("/")) return []
  const limits = tab?.limits ?? {}
  return [
    limits.fiveHour && { ...limits.fiveHour, name: "5-hour", label: "5h" },
    limits.week && { ...limits.week, name: "Weekly", label: "wk" },
    ...(limits.scoped ?? []),
  ].filter(Boolean)
}

export function quotaValue(item) {
  const reset = item.resetsAt && item.resetsAt <= Date.now()
  const used = reset ? 0 : item.hit ? 100 : Math.max(0, Math.min(100, item.utilization ?? 0))
  const value = Math.min(99.99, used).toFixed(2)
  return { used, text: (used >= 100 ? "100" : !reset && item.estimated ? "~" + value : value.replace(/0$/, "")) + "%" }
}

// A sample used to calibrate percentage estimates is not a recorded hit.
export function sinceHitLabel(item) {
  const known = Number.isSafeInteger(item.sinceHitTokens) && item.sinceHitTokens >= 0
  if (!known && !item.primary) return ""
  return (known ? number(item.sinceHitTokens) : "—") + " tokens since last limit hit"
}

const icon = '<svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M5 7v9a3 3 0 0 0 3 3h7M5 11h10"/><circle cx="5" cy="5" r="2"/><circle cx="18" cy="11" r="2.5"/><circle cx="18" cy="19" r="2.5"/></svg>'
const stamp = n => n ? new Date(n).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "—"
const clamp = n => Math.min(100, Math.max(0, n))
function timeline(items, flow, tab, shells) {
  const times = items.map(i => i.start).filter(Number.isFinite)
  const base = times.reduce((a, b) => Math.min(a, b), flow.startedAt || times[0])
  const now = flow.active && flow.startedAt ? flow.startedAt + flow.elapsedMs : Date.now()
  const span = items.reduce((a, item) => Math.max(a, ((item.running ? now : item.end) || base) - base), Math.max(1, flow.elapsedMs || 0))
  const owners = new Map(flow.nodes.map((item, index) => [item.key, index + 1]))
  return '<div class="wf-origin"><span>◆</span><strong>Main session</strong><small>' + esc(current(tab)) + '</small></div>' +
    (flow.peak ? '<small>Peak concurrency · ' + number(flow.peak) + ' · Main shell calls · ' + number(flow.mainShells?.total) + '</small>' : "") +
    (base ? '<div class="wf-axis"><span>' + stamp(base) + '</span><span>+' + esc(time(span)) + '</span></div>' : "") +
    items.map((item, index) => {
      const owner = owners.get(shells ? item.owner : item.parent)
      const id = (shells ? "T" : "A") + (index + 1)
      const label = status(item)
      const duration = item.start && (item.end || item.running) ? (item.running ? now : item.end) - item.start : undefined
      const facts = [owner ? "from A" + owner : "from main", item.model,
        item.tools ? number(item.tools) + (item.tools === 1 ? " tool" : " tools") : "",
        item.tokens ? number(item.tokens) + " tokens" : "",
        item.shells?.total ? item.shells.running + "/" + item.shells.total + " shells" : ""].filter(Boolean)
      const left = item.start ? clamp((item.start - base) / span * 100) : 0
      const width = duration == null ? 0 : Math.min(100 - left, clamp(duration / span * 100))
      const depth = Math.max(0, Math.min(5, Number(item.depth) || 0))
      const note = item.activity || (shells ? item.detail : "")
      return '<button class="wf-node wf-' + label.toLowerCase() + '" data-entry="' + esc(item.key) + '" style="--level:' + depth +
        '"><span class="wf-state"><b>' + id + '</b><strong>' + label + '</strong><span>' + esc(time(duration)) +
        '</span></span><span class="wf-track">' + (item.start ? '<i style="left:' + left + '%;width:' + width + '%"></i>' : "") +
        '</span><b class="wf-title">' + esc(item.title) + '</b><small>' + esc(facts.join(" · ")) +
        '</small>' + (note ? '<span class="wf-note">' + esc(note) + '</span>' : "") + '</button>'
    }).join("")
}

// The server sends workers in tree order and a bounded snapshot of active and
// recent tasks. Attach those tasks to the reported owner, never to the worker
// that merely happened to be running at the same time.
function processMap(flow, tasks, tab, expanded) {
  const owners = new Map(flow.nodes.map((node, i) => [node.key, "A" + (i + 1)]))
  const byOwner = new Map()
  const counts = flow.counts ?? tab.counts
  for (const task of tasks) {
    const owner = owners.has(task.owner) ? task.owner : task.owner ? "unlinked" : null
    if (!byOwner.has(owner)) byOwner.set(owner, [])
    byOwner.get(owner).push(task)
  }
  const now = Date.now()
  function branch(item, depth, facts, label) {
    const state = status(item)
    const elapsed = item.start && (item.end || item.running) ? (item.running ? now : item.end) - item.start : undefined
    const note = [facts, item.activity || item.detail].filter(Boolean).join(" · ")
    return '<button class="wf-branch wf-' + state.toLowerCase() + '" data-entry="' + esc(item.key) +
      '" style="--level:' + Math.min(depth, 5) + '">' +
      '<span class="wf-kind">' + esc(label) + '</span><span class="wf-caption"><b>' + esc(item.title) +
      '</b><small>' + esc(note) + '</small></span><span class="wf-progress">' + state +
      (elapsed != null ? '<small>' + esc(time(elapsed)) + '</small>' : '') + '</span></button>'
  }
  const names = { shell: "Shell", terminal: "Term", monitor: "Watch", workflow: "Flow", tool: "Tool" }
  function calls(owner, depth) {
    const calls = byOwner.get(owner) ?? []
    const group = owner ?? "root"
    const open = expanded.has(group)
    const active = calls.filter(task => task.running)
    const complete = calls.filter(task => !task.running)
    const visible = [...active, ...(open ? complete : complete.slice(0, 3))]
    const more = complete.length - 3
    return visible.map(task => branch(task, depth,
      task.owner && !owners.has(task.owner) ? "Owner unavailable" : "", names[task.kind] || "Task")).join("") +
      (more > 0 ? '<button class="wf-more" data-group="' + esc(group) + '" aria-expanded="' + open + '">' +
        (open ? "Show fewer tasks" : "Show " + more + " more completed " + (more === 1 ? "task" : "tasks")) + "</button>" : "")
  }
  const active = (counts?.workers?.running || 0) + (counts?.tasks?.running || 0)
  const running = tab.status === "running" || active
  const label = tab.paused ? "Paused" : running ? "Live" : "Idle"
  return '<div class="wf-root">' + icon + '<span><strong>Main session</strong><small>' + esc(current(tab)) +
    '</small></span><span>' + label + (active ? ' · ' + number(active) + ' running' : '') + '</span></div>' +
    (tasks.length || owners.size ? "" : '<p class="wf-wait">Tool calls and subagents appear here as work starts.</p>') +
    calls(null, 0) + flow.nodes.map(node => {
      const depth = Math.max(0, Number(node.depth) || 0)
      const facts = ["from " + (owners.get(node.parent) || "main"), node.model].filter(Boolean).join(" · ")
      return branch(node, depth, facts, owners.get(node.key)) + calls(node.key, depth + 1)
    }).join("") + calls("unlinked", 0) +
    (counts?.tasks?.total > tasks.length ? '<small>Showing active and recent tasks</small>' : "")
}

// One sheet for drill-down from the session sidebar or the phone's status row.
export function createWorkflow(button, inspect) {
  const dialog = document.createElement("dialog")
  dialog.className = "wf-dialog"
  dialog.setAttribute("aria-label", "Session workflow")
  dialog.innerHTML = '<div class="wf-head">' + icon + '<strong>Workflow</strong><button class="wf-close" aria-label="Close workflow" autofocus>×</button></div>' +
    '<div class="wf-nav"><button data-page="map">Map</button><button data-page="agents">Subagents</button><button data-page="tasks">Tasks</button><button data-page="usage">Usage</button></div>' +
    '<div class="wf-scroll"><div class="wf-report"></div><div class="wf-ledger" hidden><div class="wf-spending"></div><div class="wf-limits"></div></div></div>'
  document.body.append(dialog)
  const report = dialog.querySelector(".wf-report")
  const ledger = dialog.querySelector(".wf-ledger")
  const limitBox = ledger.querySelector(".wf-limits")
  const spending = ledger.querySelector(".wf-spending")
  const pages = Array.from(dialog.querySelectorAll("[data-page]"))
  const summary = button.querySelector(".wf-count")
  const expanded = new Set()
  let tab, page = "map", prior = ""
  function render() {
    if (!dialog.open || !tab) return
    const flow = tab.workflow ?? { nodes: [] }
    const counts = flow.counts ?? tab.counts
    const tasks = (tab.tasks ?? []).filter(t => !t.worker)
    const shells = page === "tasks"
    const items = shells ? tasks : flow.nodes
    pages.forEach(node => {
      node.setAttribute("aria-pressed", String(node.dataset.page === page))
      const count = node.dataset.page === "agents" ? counts?.workers : node.dataset.page === "tasks" ? counts?.tasks : null
      const text = { map: "Map", agents: "Subagents", tasks: "Tasks", usage: "Usage" }[node.dataset.page]
      node.textContent = text + (count ? " " + count.running + "/" + count.total : "")
    })
    ledger.hidden = page !== "usage"
    report.hidden = !ledger.hidden
    if (!ledger.hidden) {
      renderSpend(spending, tab)
      const ctx = tab.context
      const context = ctx?.max ? '<div><b>Context · ' + (ctx.estimated ? "~" : "") + number(ctx.tokens) + ' / ' + number(ctx.max) +
        ' tokens</b><progress max="100" value="' + clamp(100 * (ctx.tokens || 0) / ctx.max) + '"></progress></div>' : ""
      limitBox.innerHTML = context + quotaWindows(tab).map(item => {
        const { text, used } = quotaValue(item)
        const sinceHit = sinceHitLabel(item)
        return '<div><b>' + esc(item.name || item.label) + ' · ' + text + '</b><progress max="100" value="' + used + '"></progress>' +
          (sinceHit ? '<small>' + esc(sinceHit) + '</small>' : "") +
          (item.resetsAt ? '<small>Resets ' + esc(new Date(item.resetsAt).toLocaleString()) + '</small>' : "") + '</div>'
      }).join("")
      return
    }
    const content = page === "map" ? processMap(flow, tasks, tab, expanded) :
      items.length ? (shells && counts?.tasks?.total > items.length ? '<small>Showing active and recent tasks</small>' : "") + timeline(items, flow, tab, shells) :
      '<div class="wf-empty">' + icon + '<b>No ' + (shells ? "tasks" : "subagents") + ' yet</b><span>Activity appears here as the session runs.</span></div>'
    if (content !== prior) {
      const focused = report.contains(document.activeElement) && document.activeElement.dataset
      const scroll = report.parentNode.scrollTop
      report.innerHTML = prior = content
      if (focused) Array.from(report.querySelectorAll("button")).find(el =>
        focused.group ? el.dataset.group === focused.group : el.dataset.entry === focused.entry)?.focus({ preventScroll: true })
      report.parentNode.scrollTop = scroll
    }
  }
  function select(next) {
    page = next
    dialog.querySelector(".wf-scroll").scrollTop = 0
    render()
  }
  function open(next = "map") {
    if (!tab) return
    if (!dialog.open) dialog.showModal()
    select(next)
  }
  button.addEventListener("click", () => open())
  dialog.onkeydown = event => event.stopPropagation()
  dialog.querySelector(".wf-close").onclick = () => dialog.close()
  pages.forEach(node => node.onclick = () => select(node.dataset.page))
  report.onclick = event => {
    const group = event.target.closest("[data-group]")?.dataset.group
    if (group) {
      if (expanded.has(group)) expanded.delete(group)
      else expanded.add(group)
      return render()
    }
    const row = event.target.closest("[data-entry]")
    if (row) inspect(row.dataset.entry)
  }
  function update(next) {
    if (keyFor(tab) !== keyFor(next)) {
      if (dialog.open) dialog.close()
      expanded.clear()
    }
    tab = next
    button.disabled = !tab
    const counts = tab?.workflow?.counts ?? tab?.counts
    const active = (counts?.workers?.running || 0) + (counts?.tasks?.running || 0)
    if (summary) summary.textContent = active ? active + " live" : ""
    button.classList.toggle("wf-live", !!active)
    render()
  }
  return { open, update, close: () => dialog.close(), visible: () => dialog.open }
}

// The phone shares Codex delivery preferences with the terminal.
export function createQueue(element, submit) {
  element.innerHTML = '<label>Codex follow-ups <select aria-label="Default Codex follow-up mode"><option value="queue">Queue</option><option value="steer">Steer mid-turn</option><option value="hold">Hold</option></select></label><small></small><button type="button" hidden></button>'
  const select = element.querySelector("select")
  const hint = element.querySelector("small")
  const release = element.querySelector("button")
  let pending = false, tab
  function update(next) {
    tab = next
    element.hidden = !(tab?.engine === "codex" || tab?.modelValue?.startsWith("codex/"))
    if (element.hidden || pending) return
    const mode = tab.followupMode?.value ?? tab.followupMode ?? "queue"
    select.value = mode
    select.querySelector('[value="steer"]').disabled = !tab.canSteer
    const help = mode === "queue" ? "Send in order when idle." : mode === "hold" ? "Join the next manual message." :
      tab.canSteer ? "Guide the active turn with text. Attachments queue." : "Steering unavailable. Messages will queue."
    hint.textContent = [tab.queuedCount ? tab.queuedCount + " queued" : "", help,
      tab.heldCount && mode !== "queue" ? "Choosing Queue releases held messages." : ""].filter(Boolean).join(" · ")
    release.hidden = !tab.heldCount
    release.textContent = "Queue " + tab.heldCount + " held"
  }
  async function change(body) {
    if (pending) return
    select.disabled = release.disabled = pending = true
    try { await submit(body) }
    finally { select.disabled = release.disabled = pending = false; update(tab) }
  }
  select.onchange = () => void change({ mode: select.value })
  release.onclick = () => void change({ action: "release" })
  return update
}
