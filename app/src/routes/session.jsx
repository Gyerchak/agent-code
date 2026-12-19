import { indexedChildren } from "../context/codexusage"
import { RGBA, TextAttributes } from "@opentui/core"
import { spawn } from "node:child_process"
import { useRenderer, useTerminalDimensions } from "@opentui/solid"
import { createEffect, createMemo, createSignal, For, Match, on, Show, Switch } from "solid-js"
import { actions, refs, SIDEBAR_DOCK_WIDTH, setSidebarOpen, showScrollbar, showThinking, sidebarShown, transcriptDetail } from "../context/app"
import { shortcut } from "../context/keymap"
import { dialog } from "../ui/dialog"
import { active, store } from "../context/tabs"
import { agentIndex, isSubagentTool, prettyModel, agentName, subagentLogs } from "../context/session"
import { agentColor, alpha, mutedSyntax, syntax, theme } from "../context/theme"
import { Prompt } from "../component/prompt"
import { Spinner } from "../component/spinner"
import { SplitBorder } from "../ui/border"
import { ShellDisplay, ToolView } from "./tools"
import { AttachmentPreview } from "../component/attachment"
import { ModBand, ModPanes, ModStatus, modPanesVisible } from "../component/mods"
import { GoalStatus } from "../component/goal"
import { Sidebar, SIDEBAR_WIDTH } from "./sidebar"
import { ElicitationPrompt, PermissionPrompt, QuestionPrompt } from "./permission"
import { Slot } from "../plugin/slots"
import { CodeModeView } from "../component/codeterm"
import { openCommand } from "../context/platform"

/** When a message was sent: "14:32" today, "Wed 14:32" this week, "19 Nov 14:32" before. */
export function messageTime(ms) {
  if (!ms) return ""
  const date = new Date(ms)
  const now = new Date()
  const clock = date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
  if (date.toDateString() === now.toDateString()) return clock
  if (now.getTime() - date.getTime() < 6 * 86_400_000) return `${date.toLocaleDateString([], { weekday: "short" })} ${clock}`
  return `${date.toLocaleDateString([], { day: "numeric", month: "short" })} ${clock}`
}

export function duration(ms        ) {
  if (ms < 1000) return `${ms}ms`
  const seconds = ms / 1000
  if (seconds < 60) return `${seconds.toFixed(1)}s`
  const minutes = Math.floor(seconds / 60)
  return `${minutes}m ${Math.round(seconds % 60)}s`
}

/** Subagent (Task/Agent) tool calls of the transcript, in order. */
/** Kinds of work shown in Tasks, in display order. */
export const TASK_KINDS = [
  { id: "subagent", title: "Subagents" },
  { id: "remote", title: "Remote agents" },
  { id: "shell", title: "Shell processes" },
  { id: "terminal", title: "Terminals (! commands)" },
  { id: "monitor", title: "Monitors" },
  { id: "workflow", title: "Workflows" },
  { id: "other", title: "Other tasks" },
]















function kindOf(type                    )           {
  const value = (type ?? "").toLowerCase()
  if (/remote/.test(value)) return "remote"
  if (/bash|shell|command/.test(value)) return "shell"
  if (/monitor|watch/.test(value)) return "monitor"
  if (/workflow/.test(value)) return "workflow"
  if (/terminal|pty/.test(value)) return "terminal"
  if (/agent/.test(value)) return "subagent"
  return "other"
}

/** Every task of the focused tab, classified: subagents, shells, terminals, monitors, … */
export function taskEntries()              {
  const agents = subagentParts()
  const isRunning = (part          ) => part.status === "running" || part.status === "pending" || !!part.background
  const out              = agents.map((part) => ({
    kind: /remote/i.test(String(part.input?.subagent_type ?? "")) ? "remote" : "subagent",
    key: `agent:${part.id}`,
    title: subagentTitle(part),
    running: isRunning(part),
    failed: part.status === "error",
    detail: [isRunning(part) ? part.childTitle?.slice(0, 24) : part.children ? part.children + " tools" : "",
      part.childTokens ? part.childTokens.toLocaleString() + " ctx" : ""].filter(Boolean).join(" · "),
    part: part.id,
  }))
  for (const child of indexedChildren(store)) {
    const id = "acp:" + child.id
    if (agents.some((part) => part.id === id)) continue
    // An indexed thread can be open but idle. Only adapter events establish
    // that an agent is currently working.
    out.push({
      key: "agent:" + id, part: id, kind: "subagent", indexed: true, running: false,
      title: child.agent_nickname || child.agent_role || "Codex " + child.id.slice(0, 8),
      detail: [child.model, (child.tokens_used ?? 0).toLocaleString() + " tokens"].filter(Boolean).join(" · "),
    })
  }
  // Background shells, monitors and workflows from the conversation itself, so they stay listed once finished.
  const toolTasks = new Set()
  for (const message of store.messages) {
    if (message.type !== "assistant") continue
    for (const part of message.parts) {
      if (part.type !== "tool") continue
      const kind = part.name === "Bash" && (part.input?.run_in_background || part.background) ? "shell" : part.name === "Monitor" ? "monitor" : /workflow/i.test(part.name) ? "workflow" : undefined
      if (!kind) continue
      toolTasks.add(part.id)
      const running = part.status === "running" || part.status === "pending" || !!part.background
      const title = kind === "shell" ? `$ ${String(part.input?.command ?? "").split("\n")[0]}` : String(part.input?.description ?? part.input?.name ?? part.name)
      out.push({ kind, key: `tool:${part.id}`, title: title.slice(0, 120), running, failed: part.status === "error", detail: part.input?.description && kind === "shell" ? String(part.input.description).slice(0, 30) : undefined })
    }
  }
  for (const [id, task] of Object.entries(store.tasks)) {
    if (task.toolUseId && (agents.some((part) => part.id === task.toolUseId) || toolTasks.has(task.toolUseId))) continue
    out.push({ kind: kindOf(task.type), key: `task:${id}`, title: task.description, running: true, detail: task.type, task: id })
  }
  for (const message of store.messages)
    if (message.type === "shell") out.push({ kind: "terminal", key: `shell:${message.id}`, title: `! ${message.command}`, running: !!message.running })
  return out
}

export function subagentParts()             {
  const out             = []
  for (const message of store.messages) {
    if (message.type !== "assistant") continue
    for (const part of message.parts) if (part.type === "tool" && isSubagentTool(part.name)) out.push(part)
  }
  return out
}

export function titlecase(text        ) {
  return text
    .split(/[-_\s]/)
    .filter(Boolean)
    .map((word) => word[0].toUpperCase() + word.slice(1))
    .join(" ")
}

export function subagentTitle(part          ) {
  const type = titlecase(typeof part.input.subagent_type === "string" ? part.input.subagent_type : "General")
  return (part.parentAgent ? "↳ " : "") + type + " Subagent" + (part.input.description ? " — " + part.input.description : "")
}

/** Subagent result text without Claude Code's hand-back framing and trailing agent id. */
export function subagentResult(output        ) {
  let text = output.replace(/agentId:[\s\S]*$/, "")
  const marker = text.indexOf("The report follows:")
  if (marker >= 0) {
    text = text
      .slice(marker + "The report follows:".length)
      .split("\n")
      .map((line) => line.replace(/^ {2}/, ""))
      .join("\n")
  }
  return text.replace(/<usage>[\s\S]*?<\/usage>/g, "").trim()
}

export function openChild(id                    ) {
  active().openSubagent(id)
}

export function cycleChild(direction        ) {
  const list = subagentParts()
  if (!list.length) return
  const index = list.findIndex((part) => part.id === store.child)
  const next = index < 0 ? (direction === 1 ? 0 : list.length - 1) : (index + direction + list.length) % list.length
  openChild(list[next].id)
}

const MOD_PANE_WIDTH = 46
/**
 * Messages drawn at once. Every drawn message stays a live renderable that the renderer re-styles on each
 * frame (syntax highlighting), so a day-long transcript made Agent Code crawl. Older ones load when scrolled to.
 */
const TRANSCRIPT_WINDOW = 60

export function Session() {
  const dimensions = useTerminalDimensions()
  const wide = createMemo(() => dimensions().width > SIDEBAR_DOCK_WIDTH)
  const sidebarVisible = createMemo(() => sidebarShown(dimensions().width))
  const [awayFromBottom, setAwayFromBottom] = createSignal(false)
  let scroll
  // A subagent opened from its saved log may have no row in the conversation any more: its stand-in then.
  const childPart = createMemo(() => (store.child ? (active().findToolPart(store.child) ?? store.logParts?.[store.child]) : undefined))
  const transcript = createMemo(() => (store.child ? (store.children[store.child] ?? []) : store.messages))
  // Only the newest messages are drawn (see TRANSCRIPT_WINDOW); scrolling to the top draws more.
  const [shown, setShown] = createSignal(TRANSCRIPT_WINDOW)
  const windowStart = createMemo(() => Math.max(0, transcript().length - shown()))
  const windowed = createMemo(() => transcript().slice(windowStart()))
  createEffect(on([() => store.child, () => store.sessionID], () => setShown(TRANSCRIPT_WINDOW), { defer: true }))
  // Jumping to a message: draw history back to it first if it is older than the drawn window.
  actions.reveal = (id        , highlight = false) => {
    const index = transcript().findIndex((m) => m.id === id)
    if (index >= 0 && index < windowStart()) setShown(transcript().length - index + 5)
    setTimeout(() => refs.scroll?.scrollChildIntoView(`msg-${id}`), 0)
    // A found message lights up for a moment, like a match in a text editor.
    if (highlight) {
      setHighlighted(id)
      setTimeout(() => highlighted() === id && setHighlighted(undefined), 2500)
    }
  }
  const showEarlier = () => {
    if (!windowStart()) return
    const before = scroll ? scroll.scrollHeight - scroll.scrollTop : 0
    setShown((count) => count + TRANSCRIPT_WINDOW)
    // Keep what was on screen in place while the earlier messages appear above it.
    setTimeout(() => {
      if (scroll) scroll.scrollTop = Math.max(0, scroll.scrollHeight - before)
    }, 0)
  }
  /** Cells across the transcript column (what a mod's band is laid out in). */
  const mainColumns = createMemo(
    () =>
      dimensions().width -
      (sidebarVisible() && wide() ? SIDEBAR_WIDTH : 0) -
      (modPanesVisible() && wide() && dimensions().width >= 120 ? MOD_PANE_WIDTH : 0) -
      (dimensions().width < 44 ? 2 : 4),
  )
  // opencode's revert: the reverted prompt becomes a banner and everything after it is hidden.
  const revertIndex = createMemo(() => {
    const point = store.revert?.messageID
    return point && !store.child ? store.messages.findIndex((m) => m.id === point) : -1
  })

  // A revert to a prompt older than the drawn window: draw back to it, or its banner (restore with /redo) never shows.
  createEffect(() => {
    const index = revertIndex()
    if (index >= 0 && index < windowStart()) setShown(transcript().length - index + 5)
  })

  const updateAway = () => {
    if (!scroll) return
    const away = scroll.scrollTop + scroll.viewport.height < scroll.scrollHeight - 2
    setAwayFromBottom(away)
    if (scroll.scrollTop <= 0 && windowStart() > 0) showEarlier()
    // Back at the bottom: draw only the newest messages again.
    else if (!away && shown() > TRANSCRIPT_WINDOW) setShown(TRANSCRIPT_WINDOW)
  }

  return (
    <box flexDirection="row" flexGrow={1} minHeight={0}>
      <Show when={store.codeMode}>
        <CodeModeView
          session={active()}
          onExit={(id) => {
            const tab = active()
            tab.setStore("codeMode", false)
            // What happened in Code Mode is in the transcript: show it here.
            const conversation = id ?? tab.store.sessionID
            if (conversation) void tab.load(conversation, tab.store.title, false)
          }}
        />
      </Show>
      {/* The chat (its prompt included) is gone while Code Mode has the tab, so nothing else takes the keys. */}
      <Show when={!store.codeMode}>
      <box
        flexGrow={1}
        minHeight={0}
        paddingBottom={1}
        paddingLeft={dimensions().width < 44 ? 1 : 2}
        paddingRight={dimensions().width < 44 ? 1 : 2}
      >
        <box flexGrow={1} minHeight={0} position="relative">
          <scrollbox
            ref={(r                     ) => {
              scroll = r
              refs.scroll = r
              r.verticalScrollBar.on("change", updateAway)
              // Content that shrinks under the reader (a folded activity row) scrolls nothing, so no scroll event
              // would take "Jump to latest" away (opencode 2.4.3).
              r.content?.on?.("resize", () => {
                if (awayFromBottom() && !r.isDestroyed) setAwayFromBottom(r.scrollTop + r.viewport.height < r.scrollHeight - 2)
              })
            }}
            viewportOptions={{ paddingRight: showScrollbar() ? 1 : 0 }}
            verticalScrollbarOptions={{
              paddingLeft: 1,
              visible: showScrollbar(),
              trackOptions: { backgroundColor: theme.backgroundElement, foregroundColor: theme.border },
            }}
            stickyScroll={true}
            stickyStart="bottom"
            flexGrow={1}
            onMouseScroll={updateAway}
          >
            <Show when={childPart()}>
              {(part                ) => <ChildHeader part={part()} />}
            </Show>
            <Show when={windowStart() > 0}>
              <box flexShrink={0} paddingBottom={1} onMouseUp={() => showEarlier()}>
                <text fg={theme.textMuted}>
                  ▲ {windowStart()} earlier message{windowStart() === 1 ? "" : "s"} · scroll up or click to show
                </text>
              </box>
            </Show>
            <For each={windowed()}>
              {(message, index) => (
                <Switch>
                  <Match when={revertIndex() >= 0 && index() + windowStart() === revertIndex()}>
                    <RevertBanner />
                  </Match>
                  <Match when={revertIndex() >= 0 && index() + windowStart() > revertIndex()}>
                    <></>
                  </Match>
                  <Match when={message.repeat}>
                    <></>
                  </Match>
                  <Match when={true}>
                    <MessageView message={message} />
                  </Match>
                </Switch>
              )}
            </For>
            <Show when={childPart() && childPart() .status === "completed" && childPart() .output}>
              <box marginTop={1} paddingLeft={3} flexShrink={0}>
                <box border={["left"]} customBorderChars={SplitBorder.customBorderChars} borderColor={theme.success} paddingLeft={2}>
                  <text fg={theme.textMuted}>Result</text>
                  <markdown
                    syntaxStyle={syntax()}
                    content={subagentResult(childPart() .output )}
                    fg={theme.markdownText}
                    bg={theme.background}
                    conceal={true}
                  />
                </box>
              </box>
            </Show>
            <Show when={!store.child && store.compacting}>
              <box marginTop={1}>
                <Divider color={theme.textMuted} label="Compacting" spinner />
              </box>
            </Show>
          </scrollbox>
        </box>
        <box height={1} flexShrink={0} flexDirection="row" justifyContent="flex-end">
          <Show when={awayFromBottom()}>
            <box
              paddingLeft={1}
              onMouseUp={() => {
                scroll?.scrollTo(scroll.scrollHeight)
                setAwayFromBottom(false)
              }}
            >
              <text fg={theme.textMuted}>Jump to latest ↓</text>
            </box>
          </Show>
        </box>
        <box flexShrink={0}>
          <Switch>
            <Match when={store.questions[0]}>{(request           ) => <QuestionPrompt request={request()} />}</Match>
            <Match when={store.elicitations[0]}>{(entry           ) => <ElicitationPrompt entry={entry()} />}</Match>
            <Match when={store.permissions[0]}>{(request           ) => <PermissionPrompt request={request()} />}</Match>
            <Match when={childPart()}>
              {(part                ) => <SubagentFooter part={part()} />}
            </Match>
            <Match when={true}>
              <Show when={modPanesVisible() && !(wide() && dimensions().width >= 120)}>
                <ModPanes placement="inline" columns={mainColumns()} />
              </Show>
              <ModBand columns={mainColumns()} />
              <Slot name="session_prompt" mode="replace" session_id={store.sessionID ?? ""}>
                <Prompt right={<Slot name="session_prompt_right" session_id={store.sessionID ?? ""} />} />
              </Slot>
              <ModStatus />
              <GoalStatus />
            </Match>
          </Switch>
        </box>
      </box>
      </Show>
      <Show when={modPanesVisible() && wide() && dimensions().width >= 120}>
        <box flexShrink={0} width={MOD_PANE_WIDTH} paddingBottom={1}>
          <ModPanes placement="dock" columns={MOD_PANE_WIDTH} />
        </box>
      </Show>
      <Show when={sidebarVisible() && wide()}>
        <box flexShrink={0} width={SIDEBAR_WIDTH}>
          <Sidebar />
        </box>
      </Show>
      <Show when={sidebarVisible() && !wide()}>
        <box
          position="absolute"
          top={0}
          left={0}
          right={0}
          bottom={0}
          alignItems="flex-end"
          backgroundColor={RGBA.fromInts(0, 0, 0, 70)}
          onMouseUp={() => setSidebarOpen(false)}
        >
          <Sidebar />
        </box>
      </Show>
    </box>
  )
}

function ChildHeader(props                    ) {
  return (
    <box marginTop={1} flexShrink={0} border={["left"]} customBorderChars={SplitBorder.customBorderChars} borderColor={theme.secondary}>
      <box paddingLeft={2} paddingTop={1} paddingBottom={1} backgroundColor={theme.backgroundPanel}>
        <text fg={theme.text} attributes={TextAttributes.BOLD}>
          {subagentTitle(props.part)}
        </text>
        <text fg={theme.textMuted}>
          {props.part.status === "running" || props.part.status === "pending" || props.part.background ? "running" : props.part.status}
          {props.part.children ? ` · ${props.part.children} tool${props.part.children === 1 ? "" : "s"}` : ""}
        </text>
      </box>
    </box>
  )
}

/** Footer shown instead of the prompt while viewing a subagent (port of opencode's subagent-footer). */
function SubagentFooter(props                    ) {
  const list = createMemo(() => subagentParts())
  const index = createMemo(() => list().findIndex((part) => part.id === props.part.id))
  const running = () => props.part.status === "running" || props.part.status === "pending" || !!props.part.background
  return (
    <box border={["left"]} borderColor={theme.secondary} customBorderChars={SplitBorder.customBorderChars}>
      <box paddingLeft={2} paddingRight={2} paddingTop={1} paddingBottom={1} backgroundColor={theme.backgroundElement} gap={1}>
        <box flexDirection="row" gap={1}>
          <Show when={running()} fallback={<text fg={props.part.status === "error" ? theme.error : theme.success}>{props.part.status === "error" ? "✗" : "✓"}</text>}>
            <Spinner color={theme.secondary} />
          </Show>
          <text fg={theme.text} wrapMode="none" truncate flexShrink={1}>
            {subagentTitle(props.part)}
          </text>
          <text fg={theme.textMuted} flexShrink={0}>
            {index() + 1}/{list().length}
          </text>
        </box>
        <box flexDirection="row" gap={3}>
          <text fg={theme.text} onMouseUp={() => openChild(undefined)}>
            {shortcut("session.parent")} <span style={{ fg: theme.textMuted }}>Parent</span>
          </text>
          <Show when={list().length > 1}>
            <text fg={theme.text} onMouseUp={() => cycleChild(-1)}>
              {shortcut("session.child.prev")} <span style={{ fg: theme.textMuted }}>Prev</span>
            </text>
            <text fg={theme.text} onMouseUp={() => cycleChild(1)}>
              {shortcut("session.child.next")} <span style={{ fg: theme.textMuted }}>Next</span>
            </text>
          </Show>
        </box>
      </box>
    </box>
  )
}

/** Port of opencode's reverted-messages banner: click (or /redo) to bring them back. */
function RevertBanner() {
  const [hover, setHover] = createSignal(false)
  const reverted = createMemo(() => {
    const index = store.messages.findIndex((m) => m.id === store.revert?.messageID)
    return index < 0 ? 0 : store.messages.slice(index).filter((m) => m.type === "user").length
  })
  return (
    <box
      onMouseOver={() => setHover(true)}
      onMouseOut={() => setHover(false)}
      onMouseUp={() => actions.redo()}
      marginTop={1}
      flexShrink={0}
      border={["left"]}
      customBorderChars={SplitBorder.customBorderChars}
      borderColor={theme.backgroundPanel}
    >
      <box paddingTop={1} paddingBottom={1} paddingLeft={2} backgroundColor={hover() ? theme.backgroundElement : theme.backgroundPanel}>
        <text fg={theme.textMuted}>{reverted()} message reverted</text>
        <text fg={theme.textMuted}>
          <span style={{ fg: theme.text }}>{shortcut("session.redo")}</span> or /redo to restore
        </text>
        <Show when={store.revert?.files.length}>
          <box marginTop={1}>
            <For each={store.revert?.files ?? []}>
              {(file) => (
                <text fg={theme.text}>
                  {file.file}
                  <Show when={file.additions > 0}>
                    <span style={{ fg: theme.diffAdded }}> +{file.additions}</span>
                  </Show>
                  <Show when={file.deletions > 0}>
                    <span style={{ fg: theme.diffRemoved }}> -{file.deletions}</span>
                  </Show>
                </text>
              )}
            </For>
          </box>
        </Show>
      </box>
    </box>
  )
}

function Divider(props                                                   ) {
  return (
    <box flexDirection="row" alignItems="center">
      <box border={["top"]} borderColor={props.color} flexGrow={1} />
      <box flexDirection="row" gap={1} paddingLeft={1} paddingRight={1}>
        <Show when={props.spinner} fallback={<text fg={props.color}>◇</text>}>
          <Spinner color={props.color} />
        </Show>
        <text fg={props.color}>{props.label}</text>
      </box>
      <box border={["top"]} borderColor={props.color} flexGrow={1} />
    </box>
  )
}

/** The message a search jumped to (shown highlighted for a moment). */
const [highlighted, setHighlighted] = createSignal()

function MessageView(props                      ) {
  return (
    <Switch>
      <Match when={props.message.type === "user"}>
        <box marginTop={1} flexShrink={0} id={`msg-${props.message.id}`} backgroundColor={highlighted() === props.message.id ? theme.accent : undefined}>
          <UserMessageView message={props.message               } />
        </box>
      </Match>
      {/* A finished reply with nothing in it (Claude Code's "No response requested." to a background note) is not drawn. */}
      <Match when={props.message.type === "assistant" && !(props.message.end !== undefined && !props.message.parts.length && !props.message.error && !props.message.retry)}>
        <box flexShrink={0} id={`msg-${props.message.id}`} backgroundColor={highlighted() === props.message.id ? theme.backgroundElement : undefined}>
          <AssistantView message={props.message                    } />
        </box>
      </Match>
      <Match when={props.message.type === "notice"}>
        <box marginTop={1} flexShrink={0}>
          <NoticeView message={props.message                 } />
        </box>
      </Match>
      <Match when={props.message.type === "shell"}>
        <box marginTop={1} flexShrink={0}>
          <ShellMessageView message={props.message                } />
        </box>
      </Match>
    </Switch>
  )
}

/** The prompt's text split around what was pasted collapsed, so each paste can show as its placeholder. */
function pasteSegments(text        , pastes           = [])                                     {
  let segments                                     = [{ text }]
  for (const paste of pastes) {
    if (!paste.trim()) continue
    const next                  = []
    let done = false
    for (const segment of segments) {
      const at = done || segment.paste !== undefined ? -1 : segment.text.indexOf(paste)
      if (at < 0) {
        next.push(segment)
        continue
      }
      done = true
      next.push({ text: segment.text.slice(0, at) }, { text: "", paste }, { text: segment.text.slice(at + paste.length) })
    }
    segments = next
  }
  return segments.filter((segment) => segment.paste !== undefined || segment.text)
}

/** A pasted block, collapsed to "[Pasted ~N lines]" like in the prompt; a click expands or collapses it. */
function PasteBlock(props                  ) {
  const renderer = useRenderer()
  const [open, setOpen] = createSignal(false)
  const lines = () => props.text.split("\n").length
  return (
    <box
      flexShrink={0}
      onMouseUp={(event            ) => {
        // The message's own click opens its actions; a click here only folds the paste.
        event.stopPropagation()
        if (renderer.getSelection()?.getSelectedText()) return
        setOpen((value) => !value)
      }}
    >
      <text fg={theme.text} wrapMode="none">
        {/* The same highlighted chip as in the prompt (opencode's "extmark.paste" look). */}
        <span style={{ bg: theme.warning, fg: theme.background, bold: true }}>[Pasted ~{lines()} lines]</span>
        <span style={{ fg: theme.textMuted }}> {open() ? "▾ click to collapse" : "▸ click to expand"}</span>
      </text>
      <Show when={open()}>
        <box marginTop={1} paddingLeft={1} border={["left"]} customBorderChars={SplitBorder.customBorderChars} borderColor={theme.border}>
          <text fg={theme.text}>{props.text}</text>
        </box>
      </Show>
    </box>
  )
}

// Bare http(s) URLs in a prompt, cut like opencode's urlRanges: trailing punctuation is not part of the link.
function urlParts(text        ) {
  const parts = []
  let at = 0
  for (const match of text.matchAll(/https?:\/\/[^\s<>"'`]+/g)) {
    const href = match[0].replace(/[),.;:!?\]]+$/, "")
    if (!URL.canParse(href)) continue
    if (match.index > at) parts.push({ text: text.slice(at, match.index) })
    parts.push({ text: href, href })
    at = match.index + href.length
  }
  if (at < text.length) parts.push({ text: text.slice(at) })
  return parts
}

/** A prompt's text with its bare URLs drawn as links (the terminal knows them too: OSC 8). */
function LinkedText(props                  ) {
  const parts = createMemo(() => urlParts(props.text))
  return (
    <Show when={parts().some((part) => part.href)} fallback={<text fg={theme.text}>{props.text}</text>}>
      <text fg={theme.text}>
        <For each={parts()}>
          {(part) =>
            part.href ? (
              <a href={part.href} style={{ fg: theme.markdownLink, attributes: TextAttributes.UNDERLINE }}>
                {part.text}
              </a>
            ) : (
              <span>{part.text}</span>
            )
          }
        </For>
      </text>
    </Show>
  )
}

function openLink(url        ) {
  try {
    const [command, args] = openCommand(url)
    spawn(command, args, { detached: true, stdio: "ignore", windowsHide: true }).unref()
  } catch {}
}

function UserMessageView(props                          ) {
  const renderer = useRenderer()
  const [hover, setHover] = createSignal(false)
  const color = createMemo(() => agentColor(agentIndex(store.mode === "plan" ? "plan" : "build")))
  return (
    <Show when={props.message.text.trim() || props.message.attachments?.length}>
      <box
        border={["left"]}
        borderColor={props.message.queued ? theme.border : color()}
        customBorderChars={SplitBorder.customBorderChars}
        backgroundColor={theme.backgroundPanel}
      >
        <box
          onMouseOver={() => setHover(true)}
          onMouseOut={() => setHover(false)}
          onMouseUp={(event) => {
            // Like opencode: a click opens the message actions, unless it ended a text selection.
            // Queued (not yet delivered) messages open it too, with the actions that apply to them.
            if (renderer.getSelection()?.getSelectedText() || store.child || dialog.open) return
            // A click on a link in the message opens the link instead (opencode 2.4.3).
            const href = event && renderer.getLinkAt?.(event.x, event.y)
            if (href) return openLink(href)
            actions.message(props.message.id)
          }}
          paddingTop={1}
          paddingBottom={1}
          paddingLeft={2}
          backgroundColor={hover() ? theme.backgroundElement : theme.backgroundPanel}
          flexShrink={0}
        >
          <Show when={props.message.text.trim()}>
            <For each={pasteSegments(props.message.text, props.message.pastes)}>
              {(segment) => (
                <Show when={segment.paste !== undefined} fallback={<Show when={segment.text.trim()}><LinkedText text={segment.text.replace(/^\n+|\n+$/g, "")} /></Show>}>
                  <PasteBlock text={segment.paste } />
                </Show>
              )}
            </For>
          </Show>
          <Show when={props.message.attachments?.length}>
            <box flexDirection="column" gap={1} paddingTop={props.message.text.trim() ? 1 : 0}>
              <For each={props.message.attachments ?? []}>{(item) => <AttachmentPreview item={item} background={hover() ? theme.backgroundElement : theme.backgroundPanel} />}</For>
            </box>
          </Show>
          <Show when={props.message.time}>
            <text fg={theme.textMuted} wrapMode="none">
              {messageTime(props.message.time)}
            </text>
          </Show>
          <Show when={props.message.files.length || props.message.queued || props.message.unsent}>
            <box flexDirection="row" paddingTop={1} gap={1} flexWrap="wrap">
              <Show when={props.message.unsent}>
                <text fg={theme.background}>
                  <span style={{ bg: theme.error, fg: theme.background, bold: true }}> {store.authRequired ? "NOT SENT · waiting for /login" : (props.message.unsentNote ?? "NOT SENT · reconnecting")} </span>
                </text>
              </Show>
              <Show when={props.message.queued}>
                <text fg={theme.background}>
                  <span style={{ bg: theme.warning, fg: theme.background, bold: true }}> QUEUED </span>
                </text>
              </Show>
              <For each={props.message.files}>
                {(file) => (
                  <text fg={theme.text}>
                    <span style={{ bg: theme.accent, fg: theme.backgroundPanel, bold: true }}>
                      {file.endsWith("/") ? " dir " : " file "}
                    </span>
                    <span style={{ bg: theme.backgroundElement, fg: theme.textMuted }}> {file} </span>
                  </text>
                )}
              </For>
            </box>
          </Show>
        </box>
      </box>
    </Show>
  )
}

/** Steps drawn at once inside one reply (an hours-long turn can hold hundreds of tool calls). */
const PART_WINDOW = 80

function AssistantView(props                               ) {
  const allParts = createMemo(() =>
    props.message.parts.filter((part) => {
      if (part.type === "reasoning") return showThinking() && (part.text.trim() || !part.end)
      if (part.type === "text") return !!part.text.trim()
      return true
    }),
  )
  const [expanded, setExpanded] = createSignal(false)
  const hiddenParts = createMemo(() => (expanded() ? 0 : Math.max(0, allParts().length - PART_WINDOW)))
  const visibleParts = createMemo(() => (hiddenParts() ? allParts().slice(hiddenParts()) : allParts()))
  // Low detail: each run of two or more steps (tool calls and thoughts) becomes one activity row. The parts keep
  // their own components (so nothing is redrawn from scratch); a part inside a closed run just draws nothing.
  const [openRuns, setOpenRuns] = createSignal(new Set())
  const runs = createMemo(() => {
    const info = new Map()
    if (transcriptDetail() !== "low") return info
    let run = []
    const flush = () => {
      if (run.length >= 2) run.forEach((part, index) => info.set(part, { first: run[0], index, parts: run }))
      run = []
    }
    for (const part of visibleParts()) {
      const step = (part.type === "tool" && !isSubagentTool(part.name)) || part.type === "reasoning"
      if (step) run.push(part)
      else flush()
    }
    flush()
    return info
  })
  const runOpen = (first) => openRuns().has(first)
  const toggleRun = (first) =>
    setOpenRuns((set) => {
      const next = new Set(set)
      if (next.has(first)) next.delete(first)
      else next.add(first)
      return next
    })
  return (
    <>
      <Show when={hiddenParts() > 0}>
        <box marginTop={1} flexShrink={0} paddingLeft={3} onMouseUp={() => setExpanded(true)}>
          <text fg={theme.textMuted}>
            ▲ {hiddenParts()} earlier step{hiddenParts() === 1 ? "" : "s"} in this reply · click to show
          </text>
        </box>
      </Show>
      <For each={visibleParts()}>
        {(part) => {
          const run = () => runs().get(part)
          return (
            <>
              <Show when={run()?.index === 0}>
                <box marginTop={1} flexShrink={0}>
                  <ActivityRow parts={run().parts} open={runOpen(part)} onToggle={() => toggleRun(part)} />
                </box>
              </Show>
              <Show when={!run() || runOpen(run().first)}>
                <box marginTop={1} flexShrink={0}>
                  <PartView part={part} message={props.message} />
                </box>
              </Show>
            </>
          )
        }}
      </For>
      <Show when={props.message.retry}>
        {(retry                                              ) => (
          <box marginTop={1} paddingLeft={3}>
            <text fg={theme.error}>
              {retry().error} · retrying in {Math.round(retry().delay / 1000)}s (attempt {retry().attempt}/{retry().max})
            </text>
          </box>
        )}
      </Show>
      <Show when={props.message.end !== undefined}>
        <box marginTop={1} flexShrink={0}>
          <AssistantFooter message={props.message} />
        </box>
      </Show>
    </>
  )
}

const stepName = (part) => {
  if (part.type === "reasoning") return "thought"
  const mcp = part.name.match(/^mcp__(.+?)__(.+)$/)
  if (mcp?.[1] === "acode" && mcp[2].startsWith("memory_")) return "Memory"
  return mcp ? mcp[2] : part.name
}

/** A folded run of steps: how many, of which kinds, what is going on now, and what failed. */
function ActivityRow(props) {
  const summary = createMemo(() => {
    const counts = new Map()
    for (const part of props.parts) counts.set(stepName(part), (counts.get(stepName(part)) ?? 0) + 1)
    return [...counts].map(([name, count]) => (count > 1 ? `${name} ×${count}` : name)).join(" · ")
  })
  const running = createMemo(() => props.parts.findLast((part) => (part.type === "tool" ? part.status === "running" || part.status === "pending" : part.end === undefined)))
  const failed = createMemo(() => props.parts.filter((part) => part.type === "tool" && part.status === "error").length)
  const now = () => {
    const part = running()
    if (!part) return ""
    if (part.type === "reasoning") return "thinking"
    const target = part.input?.file_path ?? part.input?.path ?? part.input?.pattern ?? part.input?.command ?? part.input?.description ?? part.input?.query
    return `${stepName(part)}${target ? ` ${String(target).split("\n")[0].slice(0, 60)}` : ""}`
  }
  return (
    <box paddingLeft={3} flexDirection="row" gap={1} onMouseUp={() => props.onToggle()}>
      <Show when={running()} fallback={<text fg={theme.textMuted}>{props.open ? "▾" : "▸"}</text>}>
        <Spinner color={theme.textMuted} />
      </Show>
      <text fg={theme.textMuted} wrapMode="none" truncate>
        {props.parts.length} steps · {summary()}
        <Show when={failed()}>
          <span style={{ fg: theme.error }}> · {failed()} failed</span>
        </Show>
        <Show when={now()}>
          <span style={{ fg: theme.text }}> · {now()}</span>
        </Show>
      </text>
    </box>
  )
}

/** A reply's steps as Code Mode-style JavaScript: Code steps as written, other tool calls as the call they were. */
export function stepsAsCode(parts) {
  const lines = []
  const short = (value) => {
    const text = JSON.stringify(value, (key, item) => (typeof item === "string" && item.length > 240 ? item.slice(0, 237) + "…" : item))
    return text && text.length > 400 ? text.slice(0, 397) + "…" : text
  }
  for (const part of parts) {
    if (part.type === "reasoning") {
      const first = part.text.trim().split("\n")[0]
      if (first) lines.push(`// thinking: ${first.slice(0, 110)}`)
    } else if (part.type === "tool") {
      if (/^(REPL|Eval)$/.test(part.name)) {
        const code = typeof part.input?.code === "string" ? part.input.code : Object.values(part.input ?? {}).find((value) => typeof value === "string") ?? ""
        lines.push("// Code (Code Mode)", code.trimEnd())
      } else {
        const name = part.name.replace(/^mcp__(.+?)__/, "$1.")
        lines.push(`await ${name}(${short(part.input ?? {})})`)
      }
      const output = String(part.output ?? part.error ?? "").trim().split("\n")[0]
      if (part.status === "error") lines.push(`// ✗ ${output.slice(0, 110)}`)
      else if (output) lines.push(`// → ${output.slice(0, 110)}`)
    }
  }
  return lines.join("\n")
}

function AssistantFooter(props                               ) {
  const dimensions = useTerminalDimensions()
  // "</>": this reply's steps as code (Code Mode's own code, or the calls as Code Mode would write them).
  const [codeOpen, setCodeOpen] = createSignal(false)
  const hasSteps = createMemo(() => props.message.parts.some((part) => part.type === "tool"))
  const elapsed = createMemo(() => (props.message.end && props.message.start ? props.message.end - props.message.start : 0))
  const name = () => agentName(props.message.agent)
  // tok/s over the time tokens were actually streaming (tools and waiting excluded), like opencode's Zen meter.
  const speed = createMemo(() => {
    const tokens = props.message.outputTokens ?? 0
    const ms = props.message.streamMs ?? 0
    if (!props.message.end || tokens < 20 || ms < 200) return undefined
    const tps = (tokens / ms) * 1000
    return `${tokens.toLocaleString()} tok · ${tps >= 100 ? Math.round(tps) : tps.toFixed(1)} tok/s`
  })
  return (
    <>
      <Show when={props.message.error && !props.message.interrupted}>
        <box paddingLeft={3} marginBottom={1}>
          <text fg={theme.error}>Error: {props.message.error}</text>
        </box>
      </Show>
      <Show when={codeOpen()}>
        <box marginBottom={1}>
          <PartView part={{ type: "text", id: `${props.message.id}:code`, text: "```js\n" + stepsAsCode(props.message.parts) + "\n```", done: true }} message={props.message} />
        </box>
      </Show>
      <box paddingLeft={3} flexDirection="row" gap={1}>
        <Show when={hasSteps()}>
          <text fg={codeOpen() ? theme.primary : theme.textMuted} flexShrink={0} onMouseUp={() => setCodeOpen((open) => !open)}>
            {"</>"}
          </text>
        </Show>
        <text>
          <span style={{ fg: props.message.error ? theme.textMuted : agentColor(agentIndex(props.message.agent)) }}>{name()}</span>
          <Show when={dimensions().width >= 28 && props.message.model}>
            <span style={{ fg: theme.textMuted }}> · {prettyModel(props.message.model)}</span>
            <Show when={props.message.effort}>
              <span style={{ fg: theme.textMuted }}> · {props.message.effort}</span>
            </Show>
          </Show>
          <Show when={elapsed() > 0 && (dimensions().width < 28 || dimensions().width >= 36)}>
            <span style={{ fg: theme.textMuted }}> · {duration(elapsed())}</span>
          </Show>
          <Show when={speed() && dimensions().width >= 60}>
            <span style={{ fg: theme.textMuted }}> · {speed()}</span>
          </Show>
          <Show when={(props.message.end || props.message.start) && dimensions().width >= 44}>
            <span style={{ fg: theme.textMuted }}> · {messageTime(props.message.end || props.message.start)}</span>
          </Show>
          <Show when={props.message.interrupted}>
            <span style={{ fg: theme.textMuted }}> · interrupted</span>
          </Show>
        </text>
      </box>
    </>
  )
}

function PartView(props                                           ) {
  return (
    <Switch>
      <Match when={props.part.type === "text"}>
        <TextPartView part={props.part            } />
      </Match>
      <Match when={props.part.type === "reasoning"}>
        <ReasoningView part={props.part                 } />
      </Match>
      <Match when={props.part.type === "tool"}>
        <ToolView part={props.part       } />
      </Match>
    </Switch>
  )
}

function TextPartView(props                    ) {
  return (
    <box paddingLeft={3} flexShrink={0}>
      <markdown
        syntaxStyle={syntax()}
        content={props.part.text.trim()}
        streaming={!props.part.done}
        internalBlockMode="top-level"
        tableOptions={{ style: "grid", cellPaddingX: 1, borderColor: theme.border }}
        conceal={true}
        fg={theme.markdownText}
        bg={theme.background}
      />
    </box>
  )
}

function reasoningTitle(text        ) {
  const heading = text.match(/^\s*\*\*(.+?)\*\*/)
  if (heading) return heading[1]
  const first = text.trim().split("\n")[0] ?? ""
  return first.length > 60 ? first.slice(0, 59) + "…" : first
}

function ReasoningView(props                         ) {
  // Open by default at "high" detail (also for thoughts already on screen when it changes); a click decides after that.
  const [toggled, setToggled] = createSignal()
  const expanded = () => toggled() ?? transcriptDetail() === "high"
  const setExpanded = (value) => setToggled(typeof value === "function" ? value(expanded()) : value)
  const done = () => props.part.end !== undefined
  const content = createMemo(() => props.part.text.replace("[REDACTED]", "").trim())
  const fg = () => (expanded() ? alpha(theme.warning, 0.6) : theme.warning)
  // No length when it isn't known: reopened conversations (and whole thinking blocks) get start = end, not "0ms".
  const elapsed = () => (props.part.end && props.part.start && props.part.end > props.part.start ? duration(props.part.end - props.part.start) : undefined)
  const header = () => (
        <Show
      when={done()}
      fallback={
        <box flexDirection="row" overflow="hidden">
          <Spinner color={fg()}>{content() ? "Thinking: " + reasoningTitle(content()) : "Thinking"}</Spinner>
        </box>
      }
    >
      <text fg={fg()} wrapMode="none" truncate>
        <span>{expanded() ? "- " : "+ "}</span>
        <span>Thought</span>
        <Show when={props.part.start || props.part.end}>
          <span style={{ fg: theme.textMuted }}> {messageTime(props.part.start || props.part.end)}</span>
        </Show>
        <Show when={!expanded() && content()}>
          <span>: {reasoningTitle(content())}</span>
        </Show>
        <Show when={elapsed()}>
          <span>
            {!expanded() && content() ? " · " : ": "}
            {elapsed()}
          </span>
        </Show>
      </text>
    </Show>
  )
  return (
    <box paddingLeft={3} paddingRight={1} flexDirection="column" flexShrink={0} overflow="hidden">
      <Show
        when={expanded()}
        fallback={<box onMouseUp={() => setExpanded(true)}>{header()}</box>}
      >
        <box
          border={["left"]}
          customBorderChars={SplitBorder.customBorderChars}
          borderColor={theme.backgroundElement}
          paddingLeft={1}
          onMouseUp={() => setExpanded(false)}
        >
          {header()}
        </box>
      </Show>
      <Show when={expanded() && content()}>
        <box marginTop={1}>
          <box border={["left"]} customBorderChars={SplitBorder.customBorderChars} borderColor={theme.backgroundElement} paddingLeft={1}>
            <code
              filetype="markdown"
              drawUnstyledText={false}
              streaming={!done()}
              syntaxStyle={mutedSyntax()}
              content={content()}
              conceal={true}
              fg={theme.textMuted}
            />
          </box>
        </box>
      </Show>
    </box>
  )
}

function NoticeView(props                            ) {
  return (
    <Switch>
      <Match when={props.message.variant === "compaction"}>
        <Divider color={theme.textMuted} label={props.message.text} />
      </Match>
      <Match when={props.message.variant === "command"}>
        <box
          border={["left"]}
          customBorderChars={SplitBorder.customBorderChars}
          borderColor={theme.background}
          backgroundColor={theme.backgroundPanel}
          paddingTop={1}
          paddingBottom={1}
          paddingLeft={2}
          paddingRight={2}
        >
          <markdown syntaxStyle={syntax()} content={props.message.text.trim()} fg={theme.markdownText} bg={theme.backgroundPanel} conceal={true} />
        </box>
      </Match>
      <Match when={true}>
        <ClampedNotice message={props.message} />
      </Match>
    </Switch>
  )
}

/** A notice longer than three lines shows its first three; a click shows the rest (and folds it again). */
function ClampedNotice(props) {
  const [open, setOpen] = createSignal(false)
  const lines = createMemo(() => String(props.message.text ?? "").split("\n"))
  const long = () => lines().length > 3
  return (
    <box paddingLeft={3} paddingRight={1} onMouseUp={() => long() && setOpen((value) => !value)}>
      <text fg={props.message.variant === "error" ? theme.error : props.message.variant === "warning" ? theme.warning : theme.textMuted}>
        {props.message.variant === "error" ? "Error: " : ""}
        {long() && !open() ? lines().slice(0, 3).join("\n") : props.message.text}
      </text>
      <Show when={long()}>
        <text fg={theme.textMuted}>{open() ? "▲ click to fold" : `▼ ${lines().length - 3} more lines · click to expand`}</text>
      </Show>
    </box>
  )
}

function ShellMessageView(props                           ) {
  return (
    <ShellDisplay
      command={props.message.command}
      running={props.message.running}
      output={props.message.output}
      error={
        !props.message.running && props.message.exitCode !== null && props.message.exitCode !== 0
          ? `Command exited with code ${props.message.exitCode}`
          : undefined
      }
    />
  )
}

export function useRendererSafe() {
  return useRenderer()
}

export { TextAttributes }
