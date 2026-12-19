import test from "node:test"
import assert from "node:assert/strict"
import { taskEntries, taskOutput, workCounts } from "../src/context/tasklist.js"
import { timelineSegment, workflowSnapshot } from "../src/context/workflow.js"

const tool = (id, name, fields) => ({ id, type: "tool", name, status: "running", ...fields })
const message = (...parts) => ({ type: "assistant", parts })
const worker = (key, start, end, parent) => ({ kind: "subagent", key, title: key, start, end, running: !end, parent })

test("worker timeline orders parents first, measures overlap and leaves missing times unknown", () => {
  const snapshot = workflowSnapshot([
    worker("child", 20, 40, "p"), worker("p", 10), worker("other", 40, 60),
    { key: "unknown", kind: "remote", title: "Unknown", indexed: true, running: false },
  ], 90)
  assert.deepEqual(snapshot.nodes.map(n => [n.key, n.depth]), [["p",0],["child",1],["other",0],["unknown",0]])
  assert.equal(snapshot.peak, 2)
  assert.equal(snapshot.elapsedMs, 80)
  assert.deepEqual(timelineSegment(snapshot.nodes[1], snapshot, 16), { start: 2, length: 4 })
  assert.equal(timelineSegment(snapshot.nodes[3], snapshot, 16), undefined)
})

test("orphaned records and parent cycles appear once without trapping navigation", () => {
  const { nodes } = workflowSnapshot([worker("x", 1, 2, "gone"), worker("y", 2, 4, "z"), worker("z", 3, 5, "y")])
  assert.equal(nodes.length, 3)
  assert.equal(nodes[0].parent, null)
  for (const [i,node] of nodes.entries()) if (node.parent) assert(nodes.slice(0,i).some(n => n.key === node.parent))
})

for (const engine of [undefined, "codex", "dsh", "opencode"]) {
  test((engine || "claude") + " counts foreground, background and worker shells once and ignores terminal polling", () => {
    const child = engine ? "acp:worker" : "worker"
    const active = tool("c", "Read", { shell: true, input: { cmd: "cat README" }, output: "contents" })
    const store = {
      engine, sessionID: "root", children: { [child]: [message(active)] },
      messages: [message(tool("a", "Bash", { input: { command: "true" }, status: "completed" }),
        tool("b", "Bash", { background: true }), tool(child, "Agent", { input: { description: "Explore" } }),
        tool("poll", "Bash", { terminalInteraction: true }), tool("read", "Read"))],
      tasks: { bg: { toolUseId: "b" } },
    }
    const indexed = engine === "codex" ? [{ id: "worker", parent: "root", running: true, shells: [tool("c", "exec_command")] }] : []
    const entries = taskEntries(store, indexed)
    assert.deepEqual(workCounts(entries), { workers: { total: 1, running: 1 }, tasks: { total: 4, running: 3 } })
    assert.equal(entries.find(e => e.key === "tool:read").kind, "tool")
    const view = workflowSnapshot(entries)
    assert.deepEqual(view.mainShells, { running: 1, total: 2 })
    assert.deepEqual(view.nodes[0].shells, { running: 1, total: 1 })
    assert.deepEqual(taskOutput(store, entries.find(e => e.owner)), { command: "cat README", output: "contents" })
    assert(!JSON.stringify(view).includes("contents"))
  })
}
