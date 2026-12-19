// Native slash commands always have their own queue boundaries. This policy
// applies only to messages a person submits from a composer or dictation.
export const followupModes = [
  { value: "hold", title: "Hold for my next message", description: "Save locally until your next idle send." },
  { value: "steer", title: "Steer active turn", description: "Text only. Uses tokens." },
  { value: "queue", title: "Start the next turn", description: "Auto-send when idle. Uses tokens." },
]

export function followupMode(value) {
  return followupModes.find((mode) => mode.value === value) ?? followupModes[2]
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
  if (!session?.steering || session.harness !== "codex") return "hold"
  try {
    const result = await session.client.request("_session/steering", {
      sessionId: session.id,
      prompt: [{ type: "text", text }],
      _meta: { steering: { idleBehavior: "promptRequired" } },
    }, 30_000)
    if (result?.outcome === "injected") return "steered"
    if (result?.outcome === "promptRequired") return "hold"
  } catch (error) {
    // Unknown method / invalid parameters are refusals before delivery.
    if ([-32601, -32602].includes(error?.code)) return "hold"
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
