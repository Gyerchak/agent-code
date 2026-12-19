import { createSignal } from "solid-js"

// Only the presentation layer interpolates. Retarget from the current frame
// on a new sample. Downward corrections and context compaction snap immediately.
const [frame, redraw] = createSignal(0)
let timer
const counters = new Map()
export function meterValue(key, value, duration = 450) {
  if (!key || !Number.isFinite(value)) return value
  const now = performance.now()
  let motion = counters.get(key)
  const at = (m) => m.from + (m.to - m.from) * Math.min(1, (now - m.start) / duration)
  if (!motion || motion.to !== value) {
    const from = !motion || value < motion.to ? value : at(motion)
    motion = { start: now, from, to: value }
    counters.delete(key)
    counters.set(key, motion)
    if (counters.size > 256) counters.delete(counters.keys().next().value)
  }
  if (motion.from === value || now - motion.start >= duration) return value
  frame()
  timer ??= setTimeout(() => {
    timer = undefined
    redraw((n) => n + 1)
  }, 66)
  return at(motion)
}

export function shownContext(store) {
  const item = store.context
  if (!item || !store.sessionID || (!store.engine && !item.estimated)) return item
  const tokens = Math.round(meterValue("context/" + store.sessionID, item.tokens, 280))
  const estimated = !!item.estimated || tokens !== item.tokens
  const percent = item.max ? (100 * tokens / item.max).toFixed(2) : item.percent
  return { ...item, tokens, estimated, percent }
}
