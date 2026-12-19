import test from "node:test"
import assert from "node:assert/strict"
import { currentProviderModels } from "../src/context/modelpicker.js"
import { reasoningActivity, reasoningForTurn, transcriptParts } from "../src/context/transcriptparts.js"
import { workerRows, workerTranscript } from "../src/context/codexworkers.js"
import { mkdtemp, writeFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"

const provider = (id, ...ids) => ({ id, models: ids.map(id => ({ id })) })
const ids = p => p.models.map(m => m.id)

test("newest numeric revision wins across routes while distinct variants survive", () => {
  const sources = [
    { ...provider("codex", "gpt-6.2-astra", "gpt-6.3-astra", "gpt-6.2-sol", "gpt-6.1-sol"), harness: true },
    provider("opencode", "openai/gpt-6-astra", "openai/gpt-6.3-astra", "openai/gpt-6.2-sol-2026-01-01",
      "openai/gpt-6.1-mini", "ollama/gpt-6-astra", "custom-model-123"),
    provider("openai", "gpt-6.9-terra", "gpt-6.10-terra"),
    { ...provider("gateway", "gpt-7-astra"), status: "key rejected" },
  ]
  const visible = currentProviderModels(sources)
  assert.deepEqual(ids(visible[0]), ["gpt-6.3-astra", "gpt-6.2-sol"])
  assert.deepEqual(ids(visible[1]), ["openai/gpt-6.3-astra", "openai/gpt-6.1-mini", "ollama/gpt-6-astra", "custom-model-123"])
  assert.deepEqual(ids(visible[2]), ["gpt-6.10-terra"])
  assert.equal(sources[0].models.length, 4)
})

test("a real summary replaces local activity without altering the raw turn", () => {
  const turn = { parts: [{ type: "text", text: "answer" }] }
  turn.reasoningActivity = reasoningActivity("t", { reasoning: 42, output: 100 })
  assert.equal(transcriptParts(turn)[0].reasoningTokens, 42)
  assert.equal(turn.parts.length, 1)
  turn.parts.unshift({ type: "reasoning", text: "Provider summary" })
  assert.equal(transcriptParts(turn), turn.parts)
  assert.equal(reasoningActivity("t", { reasoning: 0 }), undefined)
})

test("replay uses matching call ids and live time matches must be unambiguous", () => {
  const a = { start: 5, reasoning: 12 }, b = { start: 11, reasoning: 16 }
  const state = { byCall: new Map([["call", b]]), turns: new Map([["a", a], ["b", b]]) }
  assert.equal(reasoningForTurn(state, { parts: [{ type: "tool", id: "call" }], start: 0 }), b)
  assert.equal(reasoningForTurn(state, { parts: [], start: 0 }), undefined)
  assert.equal(reasoningForTurn(state, { parts: [], start: 1 }), undefined)
  assert.equal(reasoningForTurn(state, { parts: [], start: 1, end: 9 }), a)
})

test("a worker shows only public summary text and labels commentary", async t => {
  const dir = await mkdtemp(path.join(tmpdir(), "acode-worker-"))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = path.join(dir, "worker.jsonl")
  const rows = [
    ["event_msg", { type: "task_started", thread_id: "child" }],
    ["response_item", { type: "reasoning", summary: [{ type: "summary_text", text: "Public" }], content: ["excluded"], encrypted_content: "excluded" }],
    ["response_item", { type: "message", role: "assistant", phase: "commentary", content: [{ type: "output_text", text: "Progress" }] }],
    ["token_usage_record", { thread_id: "child", turn_token_usage: { reasoning_output_tokens: 12, output_tokens: 30 } }],
  ]
  await writeFile(file, rows.map(([type, payload]) => JSON.stringify({ type, payload, timestamp: new Date().toISOString() })).join("\n") + "\n")
  const [worker] = await workerRows([{ id: "child", parent: "root", cwd: dir, rollout_path: file }],
    [{ sessionID: "root", engine: "codex", cwd: dir }], dir + path.sep)
  const [turn] = workerTranscript(worker)
  assert.equal(transcriptParts(turn)[0].text, "Public")
  assert.equal(transcriptParts(turn)[1].progress, true)
  assert.equal(JSON.stringify(turn).includes("excluded"), false)
})
