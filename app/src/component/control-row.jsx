import { useTerminalDimensions } from "@opentui/solid"
import { createContext, createMemo, createSignal, onCleanup, useContext } from "solid-js"
import { sidebarLayout } from "../context/app"
import { runCommand } from "../context/keymap"
import { theme } from "../context/theme"

// The footer already has a location line. Reuse it for hints without moving
// any of the click targets. A scrolling panel may not have that line in view.
export const ControlHint = createContext()

/** The sidebar uses the same click, right click and Ctrl+click commands as the web controls. */
export function PlanRow(props) {
  const hints = useContext(ControlHint)
  const dimensions = useTerminalDimensions()
  const [hover, setHover] = createSignal(false)
  const width = () => sidebarLayout(dimensions().width).content - 4
  const label = createMemo(() => {
    const full = props.label + (props.extra ?? "")
    if (full.length <= width()) return full
    if (props.shortLabel) return props.shortLabel
    return props.label
  })
  const hint = () => props.action ?? props.hint
  const leave = () => {
    setHover(false)
    hints?.clear(hint)
  }
  onCleanup(() => hints?.clear(hint))
  const inline = () => hover() && !hints && hint()
  return (
    <box
      flexShrink={0}
      paddingLeft={1}
      backgroundColor={hover() || props.highlight ? theme.backgroundElement : theme.backgroundPanel}
      onMouseOver={() => { setHover(true); hints?.show(hint) }}
      onMouseOut={leave}
      onMouseUp={(event) => {
        if (event.button !== 0 && event.button !== 2) return
        const command = event.button === 2 ? props.right : event.modifiers?.ctrl && props.ctrl ? props.ctrl : props.click
        if (command) runCommand(command)
      }}
    >
      <text fg={props.on || hover() ? theme.text : theme.textMuted} wrapMode="none" truncate>
        <span style={{ fg: props.on ? (props.color ?? theme.warning) : hover() || props.accent ? theme.primary : theme.textMuted }}>{props.icon}</span>
        {inline() ? " " + inline() : "  " + label()}
      </text>
    </box>
  )
}
