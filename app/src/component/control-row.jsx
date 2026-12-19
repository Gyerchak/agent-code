import { createSignal, Show } from "solid-js"
import { runCommand } from "../context/keymap"
import { theme } from "../context/theme"

/** The sidebar uses the same click, right click and Ctrl+click commands as the web controls. */
export function PlanRow(props) {
  const [hover, setHover] = createSignal(false)
  return (
    <box
      flexShrink={0}
      paddingLeft={1}
      backgroundColor={hover() || props.highlight ? theme.backgroundElement : theme.backgroundPanel}
      onMouseOver={() => setHover(true)}
      onMouseOut={() => setHover(false)}
      onMouseUp={(event) => runCommand(event?.button === 2 ? props.right : event?.modifiers?.ctrl && props.ctrl ? props.ctrl : props.click)}
    >
      <text fg={props.on ? theme.text : theme.textMuted} wrapMode="none" truncate>
        <span style={{ fg: props.on ? (props.color ?? theme.warning) : theme.textMuted }}>{props.icon}</span>
        {`  ${props.label}`}
        <Show when={props.extra}>
          <span style={{ fg: theme.textMuted }}>{props.extra}</span>
        </Show>
        <Show when={hover() && props.hint}>
          <span style={{ fg: theme.textMuted }}>{` (${props.hint})`}</span>
        </Show>
      </text>
    </box>
  )
}
