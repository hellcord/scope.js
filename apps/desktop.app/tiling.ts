export interface Rect {
  x: number
  y: number
  w: number
  h: number
}
const gap = 8
export const zones = ['left', 'right', 'left-top', 'left-bottom', 'right-top', 'right-bottom']
export function tileBox(area: Rect, zone: string) {
  if (zone === 'max') return area
  const w = Math.floor((area.w - gap * 3) / 2)
  const half = zone.includes('-') && area.h >= 484
  const h = half ? Math.floor((area.h - gap * 3) / 2) : area.h - 2 * gap
  return {
    x: area.x + (zone.startsWith('right') ? area.w - gap - w : gap),
    y: area.y + (half && zone.endsWith('bottom') ? area.h - gap - h : gap),
    w,
    h,
  }
}
export function edge(x: number, y: number, area: Rect) {
  const side = x <= 14 ? 'left' : x >= area.w - 14 ? 'right' : ''
  if (!side) return y <= 8 ? 'max' : null
  if (area.h >= 484) {
    if (y < area.y + 64) return side + '-top'
    if (y > area.y + area.h - 64) return side + '-bottom'
  }
  return side
}
export function layoutFor(count: number, height: number) {
  if (count === 1) return ['max']
  if (height < 484 || count === 2) return ['left', 'right']
  if (count === 3) return ['left', 'right-top', 'right-bottom']
  return ['left-top', 'right-top', 'left-bottom', 'right-bottom']
}
