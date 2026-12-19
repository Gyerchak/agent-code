// Plan the activity strip in terminal cells. The arrow opens a worker directly,
// and the remaining links open lists and the workflow map.
export function workLabels(counts, style = "full") {
  const agent = style === "full" ? "Subagents" : style === "short" ? "Agents" : style === "compact" ? "Sub" : "A"
  return [
    agent + " " + counts.workers.running + "/" + counts.workers.total,
    (style === "tiny" ? "T " : "Tasks ") + counts.tasks.running + "/" + counts.tasks.total,
  ]
}

export function workLayout(counts, columns, inline, sizes) {
  function links(style, gap) {
    const labels = workLabels(counts, style)
    const size = [...labels, "All", "Map"].join(" ".repeat(gap)).length + (counts.workers.total ? 2 : 0)
    return { labels, gap, size }
  }
  const wide = links("full", 2)
  const stacked = wide.size + (sizes.compact ? 3 : 0) + sizes.compact > inline
  const room = stacked ? columns : inline
  const choices = [wide, links("full", 1), links("short", 2), links("short", 1), links("compact", 1), links("tiny", 2), links("tiny", 1)]
  const work = choices.find(item => item.size + (sizes.mini ? item.gap : 0) + sizes.mini <= room) ?? choices.at(-1)
  const separation = sizes.mini ? Math.min(work.gap + 1, Math.max(1, room - work.size - sizes.mini)) : 0
  const mode = ["full", "compact", "mini"].find(key => work.size + separation + sizes[key] <= room) ?? "mini"
  return { stacked, labels: work.labels, gap: work.gap, separation, mode, size: work.size + separation + sizes[mode] }
}
