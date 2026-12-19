// Native slash commands always have their own queue boundaries. This policy
// applies only to messages a person submits from a composer or dictation.
export const followupModes = [
  { value: "queue", title: "Queue in order", description: "Default · send each message as a new turn when ready." },
  { value: "steer", title: "Steer mid-turn", description: "Add text to ongoing work. Queue if unavailable." },
  { value: "hold", title: "Hold for later", description: "Keep locally until your next idle send or explicit release." },
]

export function followupMode(value) {
  return followupModes.find((mode) => mode.value === value) ?? followupModes[0]
}

// A held note can join the next manual send. A slash command, including
// /compact, must run alone. Other ACP adapters retain their batching policy.
export function nextPromptBatch(queue, engine, isCommand) {
  if (!queue.length) return { native: false, count: 0 }
  const command = item => !item.merged && isCommand(item.text)
  if (command(queue[0])) return { native: true, count: 1 }
  if (engine === "codex") {
    const manual = queue.findIndex(item => !item.merged)
    if (manual < 0) return { native: false, count: queue.length }
    return { native: false, count: command(queue[manual]) ? manual : manual + 1 }
  }
  const boundary = queue.findIndex(command)
  return { native: false, count: boundary < 0 ? queue.length : boundary }
}

export function supportsSteering(hello) {
  // Older extensions can silently start another turn when the original
  // ends. Only enable the verified no-fallback protocol on Codex ACP 2.x.
  const info = hello?.agentInfo
  const version = /^2\.(\d+)\.(\d+)$/.exec(info?.version ?? "")
  return info?.name === "@agentclientprotocol/codex-acp" && hello?._meta?.steering?.supported === true &&
    !!version && (+version[1] > 16 || (+version[1] === 16 && +version[2] >= 1))
}

export async function steerText(session, text) {
  if (!session?.steering || session.harness !== "codex") return "queue"
  try {
    const result = await session.client.request("_session/steering", {
      sessionId: session.id,
      prompt: [{ type: "text", text }],
      _meta: { steering: { idleBehavior: "promptRequired" } },
    }, 30_000)
    if (result?.outcome === "injected") return "steered"
    if (result?.outcome === "promptRequired") return "queue"
  } catch (error) {
    // Unknown method / invalid parameters are refusals before delivery.
    if (error?.notSent || [-32601, -32602].includes(error?.code)) return "queue"
  }
  // Losing an acknowledgement must never cause automatic replay.
  return "unknown"
}

export const followupNotes = {
  hold: "HELD · joins your next idle Codex message",
  steering: "STEERING · awaiting Codex",
  steered: "STEERED · current turn",
  unknown: "DELIVERY UNCERTAIN · copy to resend",
}
