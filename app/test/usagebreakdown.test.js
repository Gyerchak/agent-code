import test from "node:test"
import assert from "node:assert/strict"
import { attachTiming, splitUsage, thinkingText } from "../src/context/usagebreakdown.js"

const usage = (tokens = 0, subTokens = 0, total = 0, sub = 0, overrides = {}) =>
  splitUsage({ tokens, subTokens, total, sub, missing: 0, subMissing: 0, estimated: true, ...overrides })

test("separate main and worker estimates sum to the original API usage", () => {
  const view = usage(3200, 400, 0.125, 0.025, { missing: 60, subMissing: 60, subStreaming: true })
  assert.equal(view.mainUsage.tokens, 2800)
  assert.equal(view.mainUsage.total, 0.1)
  assert.equal(view.mainUsage.missing, 0)
  assert.equal(view.mainUsage.streaming, false)
  assert.equal(view.subUsage.tokens, 400)
  assert.equal(view.subUsage.total, 0.025)
  assert.equal(view.subUsage.partial, true)
  assert.equal(view.subUsage.streaming, true)
})

test("live thinking follows its original provider and native item times replace Codex stream intervals", () => {
  const total = usage(800, 200)
  const providers = new Map([["anthropic", usage(400, 100)], ["openai", usage(400, 100)]])
  const store = {
    thinkingByProvider: { anthropic: { main: 4000, sub: 2000, subEstimated: true }, ":codex": { main: 100, sub: 300 } },
    thinkingMs: 4100, subThinkingMs: 2300,
    thinkingSince: 9500, thinkingProvider: "anthropic",
    subThinkingOpen: [8000, 9000], subThinkingProviders: [":codex", "anthropic"],
  }
  attachTiming(store, { main: 7000, sub: 13000 }, total, providers, key => providers.get(key), 10000)
  assert.equal(providers.get("openai").mainUsage.thinkingMs, 7000)
  assert.equal(providers.get("openai").subUsage.thinkingMs, 15000)
  assert.equal(providers.get("anthropic").mainUsage.thinkingMs, 4500)
  assert.equal(providers.get("anthropic").subUsage.thinkingMs, 3000)
  assert.equal(total.mainUsage.thinkingMs, 11500)
  assert.equal(total.subUsage.thinkingMs, 18000)
  assert.equal(thinkingText(total.subUsage), "~18s •")
})

test("ambiguous legacy time is disclosed separately and unavailable time is not zero", () => {
  const total = usage(200)
  const providers = new Map(["openai", "deepseek"].map(provider => [provider, { ...usage(100), provider }]))
  attachTiming({ thinkingMs: 8000 }, undefined, total, providers, id => {
    if (!providers.has(id)) providers.set(id, usage())
    return providers.get(id)
  }, 0)
  assert.equal(total.mainUsage.thinkingMs, 8000)
  assert.equal(providers.get("unattributed").mainUsage.thinkingMs, 8000)
  assert.equal(thinkingText(providers.get("deepseek").mainUsage), "—")
  assert.equal(thinkingText(total.subUsage), "—")
})
