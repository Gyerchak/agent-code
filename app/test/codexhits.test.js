import test from "node:test"
import assert from "node:assert/strict"
import { hitCounts, recordHit } from "../src/context/codexhits.js"

const request = (time, tokens = 100, total = time) => ({ time, tokens, total })
const now = 4_000_000

test("there is no since-hit value before an actual limit hit", () => {
  const observations = {}
  recordHit(observations, "primary", now + 30_000, now + 90_000, now)
  recordHit(observations, "other", 5, 8000, now)
  recordHit(observations, "primary", 15, NaN, now)
  assert.deepEqual(hitCounts({}, observations, [request(50)], [], now).combined, {})
})

test("rolling and weekly hits use distinct cutoffs across resets and restarts", () => {
  const observed = {}
  recordHit(observed, "secondary", 500, 3000, now)
  recordHit(observed, "primary", 1800, 2500, now)
  const batch = [request(500), request(700), request(1800, 6), request(3000, 30), request(3000, 30)]
  const { local, combined } = hitCounts({}, observed, batch, [], now)
  assert.deepEqual(combined.primary, { sinceHitTokens: 30, lastHitAt: 1800 })
  assert.deepEqual(combined.secondary, { sinceHitTokens: 136, lastHitAt: 500 })
  const restart = hitCounts(JSON.parse(JSON.stringify(local)), {}, [...batch, request(4000)], [], now)
  assert.equal(restart.combined.primary.sinceHitTokens, 130)
  assert.equal(restart.combined.secondary.sinceHitTokens, 236)
  const later = {}
  recordHit(later, "primary", 50_000, 55_000, now)
  const next = hitCounts(restart.local, later, [request(50_000)], [], now)
  assert.equal(next.combined.primary.sinceHitTokens, 0)
  assert.equal(next.combined.secondary.sinceHitTokens, 336)
})

test("main and box count only local spending and combine matching hit windows once", () => {
  const hit = {}
  recordHit(hit, "primary", 800, 2000, now)
  const main = hitCounts({}, hit, [request(2500, 12)], [], now)
  const box = hitCounts({}, {}, [request(2600, 8)], [main.local], now)
  assert.equal(box.local.primary.tokens, 8)
  assert.equal(box.combined.primary.sinceHitTokens, 20)
  const same = {}
  recordHit(same, "primary", 900, 2002, now)
  const refreshed = hitCounts(main.local, same, [request(2500, 12)], [box.local], now)
  assert.equal(refreshed.local.primary.tokens, 12)
  assert.equal(refreshed.combined.primary.sinceHitTokens, 20)
  const secondWindow = hitCounts({}, {}, [request(2500, 12)], [box.local], now, main.local)
  assert.equal(secondWindow.combined.primary.sinceHitTokens, 20)
  const newer = {}
  recordHit(newer, "primary", 10_000, 30_000, now)
  assert.equal(hitCounts(refreshed.local, {}, [request(45_000, 9)], [newer], now).combined.primary.sinceHitTokens, 9)
})
