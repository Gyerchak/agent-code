// Each terminal cell can show two colours. Try all seven partitions of
// the four samples and keep the one with the least squared colour error.
// The top/bottom split used by older previews remains a candidate.
const glyphs = ["▀", "▌", "▚", "▘", "▝", "▖", "▗"]

export function quadrantCell(pixels, top, bottom, bg, cell) {
  const sums = cell.sums
  for (let c = 0; c < 3; c++) {
    // ffmpeg frames are premultiplied, with pixels in TL, TR, BL, BR order.
    const back = bg[c] / 255
    const a = pixels[top + c] + (255 - pixels[top + 3]) * back
    const b = pixels[top + 4 + c] + (255 - pixels[top + 7]) * back
    const d = pixels[bottom + c] + (255 - pixels[bottom + 3]) * back
    const e = pixels[bottom + 4 + c] + (255 - pixels[bottom + 7]) * back
    const at = c * 8
    sums[at] = a + b
    sums[at + 1] = a + d
    sums[at + 2] = a + e
    sums[at + 3] = a
    sums[at + 4] = b
    sums[at + 5] = d
    sums[at + 6] = e
    sums[at + 7] = a + b + d + e
  }
  // Maximise variance between groups. This avoids computing 14 RGB centroids.
  let best = 0, score = 0
  for (let i = 0; i < glyphs.length; i++) {
    const n = i < 3 ? 2 : 1
    const r = 4 * sums[i] - n * sums[7]
    const g = 4 * sums[i + 8] - n * sums[15]
    const b = 4 * sums[i + 16] - n * sums[23]
    const value = (r*r + g*g + b*b) / (n * (4 - n))
    if (value > score) {
      best = i
      score = value
    }
  }
  const n = best < 3 ? 2 : 1
  for (let c = 0; c < 3; c++) {
    const front = sums[c * 8 + best]
    cell.fg[c] = front / n
    cell.bg[c] = (sums[c * 8 + 7] - front) / (4 - n)
  }
  return glyphs[best]
}

export function cellScratch() {
  return { sums: new Float32Array(24), fg: new Uint8ClampedArray(3), bg: new Uint8ClampedArray(3) }
}

// Fit to the measured cell dimensions. Both the native graphics path and
// the Unicode fallback occupy the same number of columns and rows.
export function cellSize(width, height, columns, rows, aspect = 2) {
  if (!width || !height) return { columns, rows }
  const scale = Math.min(columns / width, rows * aspect / height)
  return { columns: Math.max(1, Math.round(width * scale)), rows: Math.max(1, Math.round(height * scale / aspect)) }
}

export function imageCrop(info, zoom, x, y) {
  if (!info?.width || !info.height || zoom <= 1) return
  const width = Math.max(1, Math.round(info.width / zoom))
  const height = Math.max(1, Math.round(info.height / zoom))
  const offset = (center, size, whole) => Math.max(0, Math.min(whole - size, Math.round(center * whole - size / 2)))
  return { width, height, left: offset(x, width, info.width), top: offset(y, height, info.height) }
}
