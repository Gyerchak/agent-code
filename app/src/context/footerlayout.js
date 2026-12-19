// Plan the activity strip in terminal cells. Keep both work lists beside the
// meters, even when the sidebar leaves too little room for a single footer.
export function workLabels(counts, style = "full") {
  const agent = style === "full" ? "Subagents" : style === "short" ? "Agents" : "A"
  return [
    agent + " " + counts.workers.running + "/" + counts.workers.total,
    (style === "tiny" ? "T " : "Tasks ") + counts.tasks.running + "/" + counts.tasks.total,
  ]
}

export function workLayout(counts, columns, inline, sizes) {
  const width = style => workLabels(counts, style).join("  ").length
  const gap = sizes.mini ? 3 : 0
  // Prefer one line if both bars can still be drawn. Drop hints before
  // sacrificing detail. In the second row, abbreviate before wrapping.
  const stacked = width("full") + gap + sizes.compact > inline
  const room = stacked ? columns : inline
  const style = ["full", "short"].find(name => width(name) + gap + sizes.mini <= room) ?? "tiny"
  const labels = workLabels(counts, style)
  const work = width(style)
  const mode = ["full", "compact", "mini"].find(key => work + gap + sizes[key] <= room) ?? "mini"
  return { stacked, labels, mode, size: work + gap + sizes[mode] }
}
