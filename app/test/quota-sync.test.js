import test from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import { mergeQuota, providerPercent, quotaChannel } from "../src/context/quotasync.js"

const meter = (extra = {}) => ({ poolId: "codex", meterId: "secondary", observedAt: Date.now() - 10,
  utilization: 54, resetsAt: Date.now() + 60_000, ...extra })

test("precise percent survives normalization and an explicit limit remains full", () => {
  assert.equal(providerPercent(4.82905), 4.82905)
  assert.equal(providerPercent(4, 4.83921), 4.83921)
  assert.equal(providerPercent(100, 99.78), 100)
})

test("only newer authoritative readings from a matching window are accepted", () => {
  const local = [meter({ utilization: 91.25 })]
  const next = { ...local[0], observedAt: Date.now(), utilization: 90.2477 }
  assert.equal(mergeQuota(local, [next])[0].utilization, 90.2477)
  for (const extra of [{ observedAt: 0 }, { resetsAt: Date.now() - 1 }, { estimated: true }, { utilization: Infinity },
    { resetsAt: next.resetsAt + 90_000 }, { poolId: "team" }, { meterId: "primary" }])
    assert.equal(mergeQuota(local, [{ ...next, ...extra }]), local)
  assert.deepEqual(mergeQuota([], [next]), [])
})

test("sibling windows exchange only meter data and disconnect after login changes", async t => {
  const directory = mkdtempSync(path.join(os.tmpdir(), "acode-quota-"))
  const login = path.join(directory, "fixture-login")
  writeFileSync(login, "first")
  const setup = { directory, engine: "codex", login, write: writeFileSync }
  let box = [meter()]
  const first = quotaChannel({ ...setup, onChange() {} })
  const second = quotaChannel({ ...setup, onChange: meters => { box = mergeQuota(box, meters) } })
  t.after(() => {
    first.close()
    second.close()
    rmSync(directory, { recursive: true, force: true })
  })
  first.publish([{ ...box[0], observedAt: Date.now(), utilization: 63.7421, name: "private" }])
  for (let i = 0; i < 30 && box[0].utilization === 54; i++) await sleep(50)
  assert.equal(box[0].utilization, 63.7421)
  const file = path.join(directory, "quota-codex.json")
  const prior = readFileSync(file, "utf8")
  assert.equal(prior.includes("private"), false)
  writeFileSync(login, "second")
  first.publish([meter({ utilization: 72.78 })])
  assert.equal(readFileSync(file, "utf8"), prior)
  const fresh = quotaChannel({ ...setup, onChange() {} })
  fresh.publish([meter({ utilization: 73.49, observedAt: Date.now() })])
  fresh.close()
  await sleep(350)
  assert.equal(box[0].utilization, 63.7421)
})

test("a confirmed block travels with the meter and clears with a newer provider reading", () => {
  const first = meter({ utilization: 99.87, observedAt: Date.now() - 3000 })
  const hit = mergeQuota([first], [{ ...first, hit: true, observedAt: first.observedAt + 1000 }])
  assert.equal(hit[0].hit, true)
  const corrected = mergeQuota(hit, [{ ...first, utilization: 95.12, observedAt: first.observedAt + 2000 }])
  assert.equal(corrected[0].hit, false)
  assert.equal(corrected[0].utilization, 95.12)
  const reset = [meter({ utilization: 0, resetsAt: first.resetsAt + 3600000 })]
  assert.equal(mergeQuota(reset, hit), reset)
})
