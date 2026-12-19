import { isWorker, workCounts } from "./tasklist.js"

// Pure projection of events already collected by the tab. No polling, model
// requests, log reads or generated explanations belong in this view.
export function workflowSnapshot(entries, now = Date.now()) {
  const counts = workCounts(entries)
  const workers = new Map()
  const mainShells = { running: 0, total: 0 }
  for (const entry of entries) {
    if (!isWorker(entry)) continue
    const { key, kind, running, failed, model, tools, tokens, activity, detail } = entry
    const start = entry.start > 0 ? entry.start : undefined
    const end = !running && entry.end > 0 ? entry.end : undefined
    workers.set(key, {
      key, kind, title: entry.title.replace(/^↳ /, "").replace(/ Subagent(?= — |$)/, ""), parent: entry.parent ?? null, cumulative: entry.cumulative,
      start, end, running, failed, saved: !!entry.indexed && !end && !running,
      model, tools, tokens, activity, detail, shells: { running: 0, total: 0 }, order: entry.order,
    })
  }
  for (const entry of entries) {
    if (entry.kind !== "shell" && entry.kind !== "terminal") continue
    const group = workers.get(entry.owner)?.shells ?? mainShells
    group.total++
    if (entry.running) group.running++
  }
  const children = new Map()
  const changes = []
  let startedAt, last
  for (const node of workers.values()) {
    if (!workers.has(node.parent) || node.parent === node.key) node.parent = null
    if (!children.has(node.parent)) children.set(node.parent, [])
    children.get(node.parent).push(node)
    if (!node.start) continue
    const until = node.running ? now : node.end
    startedAt = Math.min(startedAt ?? node.start, node.start)
    last = Math.max(last ?? 0, until || node.start)
    if (until > node.start) changes.push([node.start, 1], [until, -1])
  }
  for (const group of children.values()) group.sort((a,b) => (a.start ?? Infinity) - (b.start ?? Infinity) || a.order - b.order)
  const nodes = [], seen = new Set()
  function append(root) {
    const stack = [[root, 0]]
    while (stack.length) {
      const [node, depth] = stack.pop()
      if (seen.has(node.key)) continue
      seen.add(node.key)
      if (!depth) node.parent = null
      node.depth = depth
      nodes.push(node)
      const group = children.get(node.key) ?? []
      for (let i = group.length - 1; i >= 0; i--) stack.push([group[i], depth + 1])
    }
  }
  for (const root of children.get(null) ?? []) append(root)
  // Corrupt parent cycles should neither hang the UI nor hide a worker.
  for (const node of workers.values()) if (!seen.has(node.key)) append(node)
  for (const node of nodes) node.last = children.get(node.parent)?.at(-1) === node
  let current = 0, peak = counts.workers.running
  for (const [, delta] of changes.sort((a,b) => a[0] - b[0] || a[1] - b[1])) {
    current += delta
    peak = Math.max(current, peak)
  }
  return { nodes, counts, mainShells, startedAt, active: counts.workers.running, peak,
    elapsedMs: startedAt ? Math.max(0, last - startedAt) : 0 }
}

export function timelineSegment(node, snapshot, width) {
  if (!node.start || !snapshot.startedAt || !width) return
  const span = Math.max(1, snapshot.elapsedMs)
  const start = Math.min(width - 1, Math.max(0, Math.floor((node.start - snapshot.startedAt) * width / span)))
  const end = node.running ? width : node.end ? Math.ceil((node.end - snapshot.startedAt) * width / span) : start + 1
  return { start, length: Math.max(1, Math.min(width, end) - start) }
}
