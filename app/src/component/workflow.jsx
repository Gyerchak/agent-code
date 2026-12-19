import { TextAttributes } from "@opentui/core"
import { useTerminalDimensions } from "@opentui/solid"
import { createMemo, createSignal, For, onCleanup, Show } from "solid-js"
import { actions } from "../context/app"
import { runCommand, useLayer } from "../context/keymap"
import { theme } from "../context/theme"
import { timelineSegment, workflowSnapshot } from "../context/workflow"
import { dialog } from "../ui/dialog"

function duration(ms) {
  if (!Number.isFinite(ms) || ms < 0) return "—"
  const seconds = Math.floor(ms / 1000)
  if (seconds < 60) return seconds === 0 && ms > 0 ? "<1s" : seconds + "s"
  const minutes = Math.floor(seconds / 60)
  return minutes < 60 ? minutes + "m " + seconds % 60 + "s" : Math.floor(minutes / 60) + "h " + minutes % 60 + "m"
}

const state = node => node.running ? "Running" : node.failed ? "Failed" : node.saved ? "Saved" : "Done"
const color = node => node.running ? theme.secondary : node.failed ? theme.error : node.saved ? theme.textMuted : theme.success

function Timeline(props) {
  const segment = () => timelineSegment(props.node, props.snapshot, props.width)
  return (
    <text wrapMode="none" width={props.width} flexShrink={0} fg={theme.border}>
      <Show when={segment()} fallback={"·".repeat(props.width)}>
        {bar => <>
          {"─".repeat(bar().start)}
          <span style={{ fg: color(props.node) }}>{"━".repeat(bar().length - 1)}{props.node.running ? "▶" : "●"}</span>
          {"─".repeat(props.width - bar().start - bar().length)}
        </>}
      </Show>
    </text>
  )
}

// Keep the selected worker stable when new workers start or finish. Only
// advance the local clock while the dialog is mounted.
export function Workflow(props) {
  const dimensions = useTerminalDimensions()
  const [now, setNow] = createSignal(Date.now())
  const timer = setInterval(() => setNow(Date.now()), 1000)
  onCleanup(() => clearInterval(timer))
  const [selected, select] = createSignal()
  const [live, setLive] = createSignal(false)
  const snapshot = createMemo(() => workflowSnapshot(props.entries, now()))
  const rows = createMemo(() => live() ? snapshot().nodes.filter(n => n.running) : snapshot().nodes)
  const current = () => rows().find(n => n.key === selected()) ?? rows().find(n => n.running) ?? rows()[0]
  const index = () => rows().indexOf(current())
  const width = () => Math.min(dimensions().width - 2, 116) - 6
  const chart = () => width() < 43 ? 0 : Math.min(39, Math.floor(width() * .32))
  const capacity = () => Math.max(2, Math.floor(dimensions().height * .75) - 13)
  const start = () => Math.max(0, Math.min(index() - Math.floor(capacity() / 2), rows().length - capacity()))
  const move = delta => select(rows()[Math.max(0, Math.min(rows().length - 1, index() + delta))]?.key)
  const inspect = node => {
    const entry = props.entries.find(e => e.key === node?.key)
    if (entry) actions.task(entry)
  }
  const elapsed = node => node?.start && (node.running || node.end) ? duration((node.running ? now() : node.end) - node.start) : "—"
  const details = () => {
    const n = current()
    if (!n) return ""
    return [n.model, n.tools && n.tools + (n.tools === 1 ? " tool" : " tools"), n.shells.total + (n.shells.total === 1 ? " shell call" : " shell calls"),
      n.tokens ? n.tokens.toLocaleString() + (n.cumulative ? " tokens" : " context tokens") : "", elapsed(n)]
      .filter(Boolean).join("  ·  ")
  }
  const toggle = () => setLive(on => !on)
  useLayer({
    priority: 101, commands: () => [],
    handler: event => {
      if (event.ctrl || event.meta) return false
      if (event.name === "down" || event.name === "j") move(1)
      else if (event.name === "up" || event.name === "k") move(-1)
      else if (event.name === "pageup") move(-capacity())
      else if (event.name === "pagedown") move(capacity())
      else if (event.name === "return" || event.name === "enter") inspect(current())
      else if (event.name === "tab") toggle()
      else if (event.name === "t") runCommand("tasks.all")
      else return false
      return true
    },
  })
  return (
    <box paddingLeft={3} paddingRight={3} paddingBottom={1} gap={1}
      onMouseScroll={e => move(e.scroll?.direction === "up" ? -1 : 1)}>
      <box flexDirection="row" gap={2}>
        <text fg={theme.primary} attributes={TextAttributes.BOLD} flexGrow={1} wrapMode="none" truncate>⑂  Subagent workflow</text>
        <text fg={theme.secondary} onMouseUp={toggle}>{live() ? "● Live" : "All"}</text>
        <text fg={theme.textMuted} onMouseUp={() => dialog.pop()}>esc</text>
      </box>
      <box flexDirection="row" gap={2}>
        <text fg={theme.text} flexShrink={1} truncate wrapMode="none">
          <span style={{ fg: theme.secondary }}>{snapshot().active} running</span>
          {"  ·  "}{snapshot().nodes.length} total{"  ·  "}Peak {snapshot().peak}
          <Show when={width() >= 60 && snapshot().startedAt}>{"  ·  "}{duration(snapshot().elapsedMs)} span</Show>
        </text>
        <text fg={theme.primary} flexShrink={0} onMouseUp={() => runCommand("tasks.other")}>
          Tasks {snapshot().counts.tasks.running}/{snapshot().counts.tasks.total}
        </text>
      </box>
      <Show when={rows().length} fallback={
        <box padding={1} backgroundColor={theme.backgroundElement}>
          <text fg={theme.text}>{live() ? "No workers running. Press Tab for all workers." : "No subagents recorded in this session."}</text>
          <text fg={theme.textMuted}>Workers appear here as the harness reports them.</text>
        </box>
      }>
        <box>
          <box flexDirection="row" gap={2}>
            <text fg={theme.textMuted} flexGrow={1}>Main session</text>
            <Show when={chart()}><text width={chart()} fg={theme.textMuted} wrapMode="none" truncate>Start{" ".repeat(Math.max(1, chart() - 11))}Latest</text></Show>
            <text width={8} fg={theme.textMuted}>Elapsed</text>
          </box>
          <For each={rows().slice(start(), start() + capacity())}>
            {node => (
              <box flexDirection="row" gap={2} backgroundColor={current()?.key === node.key ? theme.backgroundElement : undefined}
                onMouseUp={e => { if (e.button === 0) inspect(node) }}>
                <text fg={current()?.key === node.key ? theme.text : theme.textMuted} flexGrow={1} flexShrink={1} truncate wrapMode="none">
                  <span style={{ fg: theme.primary }}>{current()?.key === node.key ? "› " : "  "}</span>
                  {"  ".repeat(Math.min(node.depth, 5))}{node.last ? "└─ " : "├─ "}<span style={{ fg: color(node) }}>{node.running ? "●" : node.failed ? "×" : node.saved ? "◇" : "✓"}</span> {node.title}
                </text>
                <Show when={chart()}><Timeline node={node} snapshot={snapshot()} width={chart()} /></Show>
                <text width={8} fg={color(node)} truncate wrapMode="none">{elapsed(node)}</text>
              </box>
            )}
          </For>
        </box>
        <box backgroundColor={theme.backgroundElement} paddingLeft={1} paddingRight={1} onMouseUp={() => inspect(current())}>
          <text fg={theme.text} wrapMode="none" truncate>{index() + 1}/{rows().length}  {current()?.title}</text>
          <text fg={theme.textMuted} wrapMode="none" truncate>{details()}</text>
          <text fg={theme.secondary} wrapMode="none" truncate>{current() && (current().activity || state(current()))}  ›</text>
        </box>
      </Show>
      <box flexDirection="row" gap={2}>
        <text fg={theme.textMuted} wrapMode="none" truncate flexShrink={1}>↑↓ select   enter open   tab {live() ? "all" : "live"}</text>
        <text fg={theme.primary} onMouseUp={() => runCommand("tasks.all")}>t  All work</text>
      </box>
    </box>
  )
}
