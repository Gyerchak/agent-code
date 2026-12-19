import { createSignal } from "solid-js"
import { dayNames, everyDay, nextWeekly, wallTime, weekDays, weekend, workDays } from "../context/weekly"
import { theme } from "../context/theme"
import { dialog, DialogPrompt, DialogSelect } from "../ui/dialog"
import { toast } from "../ui/toast"

// Hold the draft outside the dialog component. Opening a time prompt unmounts
// the picker, and cancelling a time edit should keep the selected weekdays.
export function openWeekly(kind, previous, save) {
  const name = { stop: "Stop", resume: "Resume", break: "Break" }[kind]
  const [draft, setDraft] = createSignal(previous ?? {
    days: workDays, minute: { stop: 1080, resume: 540, break: 720 }[kind],
    ...(kind === "break" ? { end: 780 } : {}),
  })
  function time(key) {
    dialog.push(() => <DialogPrompt
      title={key === "end" ? "Resume at · HH:MM" : name + " at · HH:MM"}
      value={wallTime(draft()[key])}
      onConfirm={(text) => {
        const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(text.trim())
        if (!match) return toast.show({ variant: "warning", message: "Enter a local time such as 09:30" })
        setDraft({ ...draft(), [key]: Number(match[1]) * 60 + Number(match[2]) })
        dialog.pop()
      }}
    />)
  }
  const presets = { "Every day": everyDay, Weekdays: workDays, Weekends: weekend }
  function options() {
    const rule = draft()
    const next = nextWeekly(rule)
    const selection = dayNames(rule.days)
    const check = (on) => <text fg={on ? theme.success : theme.textMuted}>{on ? "[x]" : "[ ]"}</text>
    return [
      { title: name + " at", value: "minute", footer: wallTime(rule.minute), category: "Local time" },
      ...(kind === "break" ? [{ title: "Resume at", value: "end", footer: wallTime(rule.end),
        description: rule.end < rule.minute ? "next day" : "", category: "Local time" }] : []),
      ...Object.keys(presets).map((title) => ({ title, value: title, category: "Repeat", gutter: check(selection === title) })),
      ...everyDay.map((day) => ({ title: weekDays[day], value: String(day), category: "Custom days", gutter: check(rule.days.includes(day)) })),
      { title: "Save schedule", value: "save", category: selection,
        description: next ? "Next · " + new Date(next).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "Select a day" },
    ]
  }
  dialog.push(() => <DialogSelect
    title={name + " · weekly · " + dayNames(draft().days)}
    options={options()}
    onSelect={({ value }) => {
      if (value === "minute" || value === "end") return time(value)
      const rule = draft()
      if (value === "save") {
        const at = nextWeekly(rule)
        if (!at || rule.end === rule.minute) return toast.show({ variant: "warning", message: !at ? "Select at least one day" : "Choose different start and end times" })
        dialog.pop()
        save(rule, at)
        return
      }
      const days = presets[value] ?? everyDay.filter((day) => rule.days.includes(day) !== (day === Number(value)))
      setDraft({ ...rule, days })
    }}
  />, undefined, "large")
}
