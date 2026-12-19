import assert from "node:assert/strict"
import test from "node:test"
import { followupMode, nextPromptBatch, steerText } from "../src/context/followups.js"

const isCommand = text => text === "/compact"
function drain(queue, engine = "codex") {
  const batches = []
  while (queue.length) {
    const { native, count } = nextPromptBatch(queue, engine, isCommand)
    assert.ok(count > 0 && count <= queue.length)
    const texts = queue.splice(0, count).map(item => item.text)
    if (native) assert.deepEqual(texts, ["/compact"])
    batches.push(texts)
  }
  return batches
}

test("Codex follow-ups default to one turn per message in order", () => {
  assert.equal(followupMode().value, "queue")
  assert.equal(followupMode("unknown").value, "queue")
  assert.equal(followupMode("hold").value, "hold")
  assert.equal(followupMode("steer").value, "steer")
  const queue = ["A", "B", "/compact", "C", "D"].map(text => ({ text }))
  assert.deepEqual(drain([...queue]), [["A"], ["B"], ["/compact"], ["C"], ["D"]])
  assert.deepEqual(drain([...queue], "dsh"), [["A", "B"], ["/compact"], ["C", "D"]])
})

test("held notes join only the next manual turn, never a native command", () => {
  const notes = [{ text: "note1", merged: true }, { text: "note2", merged: true }]
  assert.deepEqual(drain([...notes, { text: "A" }, { text: "B" }]), [["note1", "note2", "A"], ["B"]])
  assert.deepEqual(drain([...notes, { text: "/compact" }]), [["note1", "note2"], ["/compact"]])
})

test("a missing steering acknowledgement is never a confirmed rejection", async () => {
  const send = async request => steerText({ id: "s", harness: "codex", steering: true, client: { request } }, "note")
  assert.equal(await send(async () => { throw new Error("offline") }), "unknown")
  assert.equal(await send(async () => ({ outcome: "promptRequired" })), "queue")
  assert.equal(await send(async () => { throw Object.assign(new Error("not supported"), { code: -32601 }) }), "queue")
  assert.equal(await steerText({ steering: false, harness: "codex" }, "note"), "queue")
  assert.equal(await send(async (method, body) => {
    assert.equal(method, "_session/steering")
    assert.equal(body._meta.steering.idleBehavior, "promptRequired")
    return { outcome: "injected" }
  }), "steered")
})
