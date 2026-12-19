import test from "node:test"
import assert from "node:assert/strict"
import { workLayout } from "../src/context/footerlayout.js"

const counts = { workers: { running: 1, total: 3 }, tasks: { running: 2, total: 4 } }
const sizes = { full: 46, compact: 32, mini: 18 }

test("wide footer keeps both work links beside full usage bars", () => {
  const layout = workLayout(counts, 146, 98, sizes)
  assert.deepEqual(layout.labels, ["Subagents 1/3", "Tasks 2/4"])
  assert.equal(layout.stacked, false)
  assert.equal(layout.mode, "full")
  assert.equal(layout.size, 85)
})

test("80 columns with a docked sidebar leave 46 cells for counts and percentages", () => {
  const layout = workLayout(counts, 46, 2, sizes)
  assert.equal(layout.stacked, true)
  assert.equal(layout.mode, "mini")
  assert.ok(layout.size <= 46)
  const estimates = workLayout(counts, 46, 2, { ...sizes, mini: 22 })
  assert.ok(estimates.size <= 46)
  assert.deepEqual(estimates.labels, ["A 1/3", "T 2/4"])
  assert.ok(estimates.size >= [...estimates.labels, "All", "Map"].join(" ").length + 2 + 22)
})

test("providers without meters reserve no extra gap or row", () => {
  const layout = workLayout(counts, 88, 36, { full: 0, compact: 0, mini: 0 })
  assert.equal(layout.size, 36)
  assert.equal(layout.stacked, false)
})
