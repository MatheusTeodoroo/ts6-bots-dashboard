import type { LyricLine } from './types'

/** Índice da linha cantada em `posMs` (a última cujo tempo já passou); -1 antes da primeira. */
export function currentLine(lines: LyricLine[], posMs: number): number {
  let lo = 0, hi = lines.length - 1, ans = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (lines[mid].t <= posMs) { ans = mid; lo = mid + 1 } else hi = mid - 1
  }
  return ans
}
