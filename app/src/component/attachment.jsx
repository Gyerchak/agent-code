import { FrameBufferRenderable, RGBA, resolveImageRenderProtocol } from "@opentui/core"
import { extend, useRenderer, useTerminalDimensions } from "@opentui/solid"
import { createEffect, createMemo, createResource, createSignal, on, onCleanup, Show } from "solid-js"
import { addThumb, sizeText, displayPath } from "../context/attachments"
import { spawn } from "node:child_process"
import { statSync } from "node:fs"
import { cellScratch, cellSize, imageCrop, quadrantCell } from "../context/mediacells"
import { config } from "../context/config"
import { openCommand } from "../context/platform"
import { canDecode, canPlaySound, durationText, mediaSource, playFrames, playSound, probe, stillFrame } from "../context/media"
import { filetype } from "../routes/tools"
import { syntax, theme } from "../context/theme"

// Attachment chips and previews, shared by the prompt (what will be sent) and the transcript (what was sent).
// Pictures, GIFs, videos and sound show as a small picture; a click shows the picture at the
// size of the chat, or plays the GIF/video (with its sound) or the sound in a loop; another click stops it.

/**
 * A frame buffer Solid can create: @opentui/solid constructs an element first and sets width/height after, but
 * FrameBufferRenderable needs them in its constructor (it threw on every picture). Starts at 1×1, redraws on resize.
 */
class PixelsRenderable extends FrameBufferRenderable {
  constructor(ctx, options) {
    super(ctx, { ...options, width: Number.isSafeInteger(options?.width) && options.width > 0 ? options.width : 1, height: Number.isSafeInteger(options?.height) && options.height > 0 ? options.height : 1 })
  }
  onResize(width, height) {
    super.onResize(width, height)
    this.redraw?.()
  }
}
extend({ pixels: PixelsRenderable })

const BADGE = { image: "img", pdf: "pdf", text: "file", dir: "dir", binary: "bin", video: "vid", audio: "aud" }

function facts(item) {
  return [
    item.width && item.height ? `${item.width}×${item.height}` : "",
    item.duration ? durationText(item.duration) : "",
    item.lines ? `${item.lines} lines` : "",
    sizeText(item.size),
  ]
    .filter(Boolean)
    .join(" · ")
}

/** One chip: kind badge, name, size; `onRemove` adds a ✕. */
export function AttachmentChip(props) {
  const media = () => ["image", "pdf", "video", "audio"].includes(props.item.kind)
  return (
    <text fg={theme.text} wrapMode="none" onMouseUp={event => {
      if (event.button !== 0) return
      event.stopPropagation()
      const action = props.onRemove ?? props.onPress
      action?.()
    }}>
      <span style={{ bg: media() ? theme.secondary : theme.accent, fg: theme.backgroundPanel, bold: true }}>
        {" "}
        {BADGE[props.item.kind] ?? "file"}{" "}
      </span>
      <span style={{ bg: theme.backgroundElement, fg: theme.text }}>
        {" "}
        {props.item.token && (props.item.kind === "image" || props.item.kind === "pdf") ? `${props.item.token} ` : ""}
        {props.item.path ? displayPath(props.item.path) : props.item.name}{" "}
      </span>
      <Show when={facts(props.item)}>
        <span style={{ bg: theme.backgroundElement, fg: theme.textMuted }}>{facts(props.item)} </span>
      </Show>
      <Show when={props.onRemove}>
        <span style={{ bg: theme.backgroundElement, fg: theme.error }}>✕ </span>
      </Show>
    </text>
  )
}

/** Bytes per pixel of a frame: RGB, or RGBA (premultiplied from ffmpeg, straight from ImageMagick). */
const channelsOf = (frame) => (frame.channels === 4 ? 4 : 3)

/** The colour a cell shows for one pixel: transparent parts show the chat's background `bg` ([r, g, b]). */
function pixel(rgb, i, channels, premultiplied, bg) {
  if (channels === 3) return RGBA.fromInts(rgb[i], rgb[i + 1], rgb[i + 2], 255)
  const a = rgb[i + 3] / 255
  const keep = premultiplied ? 1 : a
  const mix = (c, back) => Math.max(0, Math.min(255, Math.round(c * keep + back * (1 - a))))
  return RGBA.fromInts(mix(rgb[i], bg[0]), mix(rgb[i + 1], bg[1]), mix(rgb[i + 2], bg[2]), 255)
}

const frameColumns = frame => frame.quadrants ? frame.w / 2 : frame.w

/** Render 2×2 samples per cell. Existing thumbnails and waveforms keep their 1×2 format. */
function Pixels(props) {
  let view
  const cell = cellScratch()
  const draw = () => {
    const frame = props.frame
    if (!view || view.isDestroyed || !frame) return
    const buffer = view.frameBuffer
    const rows = Math.floor(frame.h / 2)
    // Until layout gives the buffer its size, a drawing would be cut: onResize draws again.
    const columns = frameColumns(frame)
    if (buffer.width < columns || buffer.height < rows) return
    const rgb = frame.rgb
    const channels = channelsOf(frame)
    const premultiplied = frame.alpha === "pre"
    const bg = (props.background ?? theme.backgroundPanel).toInts()
    for (let y = 0; y < rows; y++) {
      const top = y * 2 * frame.w * channels
      const bottom = (y * 2 + 1) * frame.w * channels
      for (let x = 0; x < columns; x++) {
        if (frame.quadrants) {
          const glyph = quadrantCell(rgb, top + x * 8, bottom + x * 8, bg, cell)
          const { fg, bg: back } = cell
          buffer.setCell(x, y, glyph, RGBA.fromInts(fg[0], fg[1], fg[2], 255), RGBA.fromInts(back[0], back[1], back[2], 255))
          continue
        }
        buffer.setCell(x, y, "▀", pixel(rgb, top + x * channels, channels, premultiplied, bg), pixel(rgb, bottom + x * channels, channels, premultiplied, bg))
      }
    }
    view.requestRender()
  }
  createEffect(on([() => props.frame, () => props.background], draw))
  return (
    <pixels
      width={frameColumns(props.frame)}
      height={Math.floor(props.frame.h / 2)}
      flexShrink={0}
      ref={(r) => {
        view = r
        r.redraw = draw
        setTimeout(draw, 0)
      }}
    />
  )
}

/**
 * A frame that can be drawn: whole positive pixel sizes and enough bytes. Anything else (a thumbnail saved by
 * an older Agent Code in another shape, a cut-off decode) is skipped: a frame buffer of NaN width throws while the
 * transcript is drawn, which used to stop the saved tabs from coming back.
 */
function drawable(frame) {
  if (!frame?.rgb || !Number.isSafeInteger(frame.w) || !Number.isSafeInteger(frame.h)) return false
  if (frame.w < 1 || frame.h < 2 || frame.w > 2000 || frame.h > 4000) return false
  if (frame.quadrants && (frame.w % 2 || frame.channels !== 4)) return false
  return frame.rgb.length >= frame.w * Math.floor(frame.h / 2) * 2 * channelsOf(frame)
}

/** A thumbnail as stored ({ w, h rows, rgb base64 }), as a frame, when it is in that shape. */
function thumbFrame(thumb) {
  if (!thumb || typeof thumb.rgb !== "string") return undefined
  const frame = { w: thumb.w, h: thumb.h * 2, rgb: Buffer.from(thumb.rgb, "base64"), channels: thumb.channels === 4 ? 4 : 3 }
  return drawable(frame) ? frame : undefined
}

/** A frame at its size: a new size gets a new buffer (the old one can't change size under a drawing). */
function Frame(props) {
  const size = createMemo(() => (drawable(props.frame) ? `${frameColumns(props.frame)}x${props.frame.h}` : ""))
  return (
    <Show when={size()} keyed>
      {() => <Pixels frame={props.frame} background={props.background} />}
    </Show>
  )
}

/** The small prompt-time thumbnail (base64 RGB) as pixels; kept for plugins that used it. */
export function ThumbView(props) {
  const frame = createMemo(() => thumbFrame(props.thumb))
  return <Frame frame={frame()} background={props.background} />
}

const stills = new Map()
async function cachedStill(key, make) {
  if (!stills.has(key)) {
    if (stills.size >= 48) stills.delete(stills.keys().next().value)
    const pending = make().catch(() => undefined)
    stills.set(key, pending)
    pending.then(frame => { if (!frame && stills.get(key) === pending) stills.delete(key) })
  }
  return stills.get(key)
}

const mediaCapabilities = new WeakMap()
function rendererCapabilities(renderer) {
  if (!mediaCapabilities.has(renderer)) {
    const [caps, setCaps] = createSignal(renderer.capabilities)
    renderer.on("capabilities", () => setCaps(renderer.capabilities))
    mediaCapabilities.set(renderer, caps)
  }
  return mediaCapabilities.get(renderer)
}

/** Keep the original file available even if neither decoder can show an inline preview. */
function MediaPreview(props) {
  const renderer = useRenderer()
  const dimensions = useTerminalDimensions()
  const open = () => props.open
  const [playing, setPlaying] = createSignal()
  const [space, setSpace] = createSignal(0)
  const caps = rendererCapabilities(renderer)
  const [nativeFailed, setNativeFailed] = createSignal(false)
  const [focus, setFocus] = createSignal({ zoom: 1, x: 0.5, y: 0.5 })
  createEffect(on(open, value => { if (!value) setFocus({ zoom: 1, x: 0.5, y: 0.5 }) }))
  let host
  const source = createMemo(() => mediaSource(props.item))
  const [info] = createResource(source, async file => canDecode() ? await probe(file) : undefined)
  const animated = () => props.item.kind === "video" || (props.item.kind === "image" && /gif|webp/.test(props.item.mime ?? "") && (info()?.frames ?? 0) > 1)
  const audio = () => props.item.kind === "audio"
  const sound = () => audio() || (props.item.kind === "video" && info()?.hasAudio)
  const photo = () => props.item.kind === "image" && !animated()
  const pixels = () => info()?.width ? info() : props.item
  const crop = createMemo(() => imageCrop(pixels(), focus().zoom, focus().x, focus().y))
  const native = createMemo(() => {
    dimensions().width
    if (!photo() || !source() || nativeFailed() || !pixels().width || info.loading) return false
    return resolveImageRenderProtocol("auto", caps(), !!renderer.resolution) !== "blocks"
  })
  // Measure the actual chat column and the terminal's font proportions.
  // Stable dimensions avoid restarting a movie on unrelated layout changes.
  const size = createMemo(() => {
    const { width, height } = dimensions()
    const res = renderer.resolution
    const aspect = res?.width && res.height ? res.height * width / (res.width * height) : 2
    const cols = Math.max(1, Math.min(space() || width - 14, open() ? 400 : 46))
    const rows = Math.max(1, Math.min(Math.floor(height * (open() ? 0.76 : 0.32)), open() ? 200 : 14))
    const area = crop() ?? pixels()
    return cellSize(area.width, area.height, cols, rows, aspect)
  }, undefined, { equals: (a, b) => a?.columns === b.columns && a?.rows === b.rows })

  const [still] = createResource(
    () => info.loading || native() ? undefined : { file: source(), crop: crop(), ...size() },
    async ({ file, crop, columns, rows }) => {
      if (file && canDecode()) {
        const stamp = statSync(file, { throwIfNoEntry: false })?.mtimeMs
        const key = JSON.stringify([file, stamp, columns, rows, crop])
        const frame = await cachedStill(key, () => stillFrame(file, info(), columns, rows, {
          at: props.item.kind === "video" ? 1 : undefined, audio: audio(), crop, quadrants: true,
        }))
        if (frame) return frame
      }
      if (props.item.kind !== "image" || !props.item.data) return thumbFrame(props.item.thumb)
      const copy = { ...props.item, thumb: undefined }
      await addThumb(copy, columns, rows)
      return thumbFrame(copy.thumb)
    },
  )

  // One owner for both decoders. Resize changes restart picture and sound together.
  createEffect(() => {
    const file = source()
    if (!open() || !file || info.loading) return
    const stops = []
    if (animated() && canDecode()) {
      const w = size().columns * 2, h = size().rows * 2
      const fps = Math.min(24, Math.max(8, Math.round(info()?.fps ?? 15)))
      stops.push(playFrames(file, w, h, rgb => setPlaying({ w, h, rgb, channels: 4, alpha: "pre", quadrants: true }), fps, info()?.stream))
    }
    if (sound() && canPlaySound()) stops.push(playSound(file))
    onCleanup(() => {
      for (const stop of stops) stop()
      setPlaying(undefined)
    })
  })

  const picture = () => (open() && playing()) || still.latest
  const zoomable = () => open() && photo() && pixels().width > 1 && (native() || picture()?.quadrants)
  const move = (dx, dy) => setFocus(({ zoom, x, y }) => {
    const edge = 0.5 / zoom
    const clamp = n => Math.min(1 - edge, Math.max(edge, n))
    return { zoom, x: clamp(x + dx * edge), y: clamp(y + dy * edge) }
  })
  const press = fn => event => {
    event.stopPropagation()
    if (event.button === 0 && !renderer.getSelection()?.getSelectedText()) fn()
  }
  const label = () => {
    if (!open()) return photo() ? "▸ expand" : "▶ play"
    return photo() ? "▾ collapse" : "■ stop"
  }
  const original = () => {
    const [command, args] = openCommand(source())
    try {
      const child = spawn(command, args, { detached: true, stdio: "ignore", windowsHide: true })
      child.on("error", () => {})
      child.unref()
    } catch {}
  }
  return (
    <box
      ref={r => (host = r)}
      onSizeChange={() => host && host.width > 0 && setSpace(host.width)}
      flexDirection="column"
      flexShrink={0}
      paddingTop={1}
      onMouseUp={press(props.toggle)}
    >
      <Show when={native()} fallback={<Frame frame={picture()} background={props.background} />}>
        <image source={source()} width={size().columns} height={size().rows} crop={crop()} fit="fit"
          protocol="auto" flexShrink={0} onError={() => setNativeFailed(true)} />
      </Show>
      <box flexDirection="row" flexWrap="wrap" columnGap={2}>
        <text fg={theme.textMuted}>{audio() ? "♪ " : ""}{label()}</text>
        <Show when={zoomable()}>
          <text fg={theme.accent} onMouseUp={press(() => setFocus(f => ({ zoom: f.zoom === 4 ? 1 : f.zoom * 2, x: 0.5, y: 0.5 })))}>
            {focus().zoom === 4 ? "Fit" : "Zoom " + focus().zoom * 2 + "×"}
          </text>
          <Show when={focus().zoom > 1}>
            <text fg={theme.accent} onMouseUp={press(() => move(-1, 0))}>←</text>
            <text fg={theme.accent} onMouseUp={press(() => move(0, -1))}>↑</text>
            <text fg={theme.accent} onMouseUp={press(() => move(0, 1))}>↓</text>
            <text fg={theme.accent} onMouseUp={press(() => move(1, 0))}>→</text>
          </Show>
        </Show>
        <Show when={source()}>
          <text fg={theme.accent} onMouseUp={press(original)}>⤢ open original</text>
        </Show>
        <Show when={!canPlaySound() && sound()}><text fg={theme.textMuted}>No sound · install mpv</text></Show>
      </box>
    </box>
  )
}

/** What a sent prompt carried: chips, pictures and media (small until clicked), the head of text files. */
export function AttachmentPreview(props) {
  const [open, setOpen] = createSignal(false)
  const toggle = () => setOpen(value => !value)
  const media = () => ["image", "video", "audio"].includes(props.item.kind)
  const head = () => {
    const lines = (props.item.text ?? "").split("\n")
    return open() ? lines.slice(0, 200).join("\n") : lines.slice(0, 6).join("\n")
  }
  const more = () => Math.max(0, (props.item.lines ?? 0) - (open() ? 200 : 6))
  return (
    <box flexDirection="column" flexShrink={0} gap={0}>
      <AttachmentChip item={props.item} onPress={toggle} />
      <Show when={config.attachmentPreviews !== false}>
        <Show when={media() && (props.item.path || props.item.data || props.item.thumb)}>
          <MediaPreview item={props.item} background={props.background} open={open()} toggle={toggle} />
        </Show>
        <Show when={props.item.kind === "text" && props.item.text}>
          <box paddingTop={1} paddingLeft={1} border={["left"]} borderColor={theme.border} onMouseUp={() => setOpen((value) => !value)}>
            <code filetype={filetype(props.item.name)} content={head()} syntaxStyle={syntax()} drawUnstyledText={true} fg={theme.textMuted} />
            <Show when={more() > 0}>
              <text fg={theme.textMuted}>… {more()} more lines (click to {open() ? "collapse" : "expand"})</text>
            </Show>
          </box>
        </Show>
      </Show>
    </box>
  )
}
