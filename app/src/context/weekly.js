// Local wall time, Monday first. Rebuild the date for each occurrence so a
// daylight saving change does not shift the rest of the week's schedule.
export const weekDays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
export const everyDay = [1, 2, 3, 4, 5, 6, 0]
export const workDays = everyDay.slice(0, 5)
export const weekend = [6, 0]

export function dayNames(days) {
  const key = everyDay.filter((d) => days.includes(d)).join("")
  if (key === "1234560") return "Every day"
  if (key === "12345") return "Weekdays"
  if (key === "60") return "Weekends"
  return everyDay.filter((d) => days.includes(d)).map((d) => weekDays[d]).join(" ") || "Choose days"
}

export function wallTime(minutes) {
  return [Math.floor(minutes / 60), minutes % 60].map((n) => String(n).padStart(2, "0")).join(":")
}

export function nextWeekly(rule, after = Date.now()) {
  if (!rule?.days?.length || !Number.isInteger(rule.minute) || rule.minute < 0 || rule.minute >= 1440) return
  const today = new Date(after)
  for (let i = 0; i <= 7; i++) {
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() + i, 0, rule.minute)
    if (date.getTime() > after && rule.days.includes(date.getDay())) return date.getTime()
  }
}

export function breakEnd(entry) {
  const rule = entry?.weekly
  if (!Number.isInteger(rule?.end)) return
  const date = new Date(entry.at)
  const tomorrow = rule.end <= rule.minute ? 1 : 0
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + tomorrow, 0, rule.end).getTime()
}

export function weeklyLabel(entry) {
  const { minute, days, end } = entry.weekly
  const name = entry.group ? "Break" : entry.kind === "stop" ? "Stop" : "Resume"
  const span = entry.group ? " → " + wallTime(end) + (end <= minute ? " (+1 day)" : "") : ""
  return name + " " + wallTime(minute) + span + " · " + dayNames(days)
}

export function freezeEntry(entry, frozen) {
  const at = !frozen && entry.weekly ? nextWeekly(entry.weekly) : entry.at
  return { ...entry, at, frozen: frozen || undefined }
}
