// Low resolution layers are drawn once, then scaled with nearest-neighbour sampling.
export function landscape() {
  const canvas = document.createElement('canvas')
  canvas.width = 288
  canvas.height = 144
  const ctx = canvas.getContext('2d')!
  let seed = 25
  const rand = () => (seed = Math.imul(seed, 16807) >>> 0) / 4294967296
  function rect(color: string | CanvasGradient, x: number, y: number, w = 1, h = 1) {
    ctx.fillStyle = color
    ctx.fillRect(Math.floor(x), Math.floor(y), w, h)
  }
  const sky = ctx.createLinearGradient(0, 0, 0, 130)
  ;['#332484', '#6550ce', '#a178f5', '#ff94c5', '#ffc3a0', '#ec88a9'].forEach((c, i) =>
    sky.addColorStop(i / 5, c),
  )
  rect(sky, 0, 0, 288, 144)
  for (let i = 0; i < 148; i++) {
    const x = rand() * 288,
      y = rand() * 74
    rect('#ffffff88', x, y)
    if (i % 14 === 0) {
      rect('#fff8', x - 1, y, 3)
      rect('#fff8', x, y - 1, 1, 3)
      rect('#fff', x, y)
    }
  }
  for (let i = 0; i < 28; i++) {
    const x = rand() * 300 - 32,
      y = rand() * 57 + 25
    const light = y > 57 ? '#ffbfbb' : '#ec9ef5'
    for (let j = 0; j < 7; j++) {
      const h = Math.floor(rand() * 7)
      rect(light + '77', x + j * 5, y - h, 10, h + 1)
      rect('#7952c456', x + j * 5, y - h + 2, 11, h)
    }
    rect(light + 'aa', x - 4, y + 2, 32)
  }
  function ridge(base: number, spread: number, color: string, highlight: string, frequency: number) {
    let v = 0
    for (let x = 0; x < 288; x++) {
      v = v * 0.95 + rand() * 2.9 - 1.42
      const y =
        base +
        Math.sin(x * frequency) * 5 +
        Math.cos(x * 0.17 + base) * 2 +
        v -
        Math.abs(x - 144) * spread
      rect(color, x, y, 1, 144)
      if (rand() > 0.26) rect(highlight, x, y, 1, Math.floor(rand() * 5) + 1)
    }
  }
  ridge(101, 0.16, '#a764cc', '#d880cf', 0.098)
  ridge(106, 0.11, '#6643ad', '#8651c5', 0.06)
  ridge(121, 0.17, '#37277f', '#52349a', 0.106)
  function pine(x: number, y: number, h: number, color: string) {
    rect(color, x, y, 1, h)
    for (let j = 2; j < h * 0.92; j++) {
      const w = Math.floor(j * 0.22 * (0.64 + (0.4 * (j % 6)) / 5))
      rect(color, x - w, y + j, 2 * w + 1)
      if (rand() > 0.65) rect(color, x - w - 1, y + j + 1, 2 * w + 2)
    }
  }
  for (let i = 0; i < 230; i++) {
    const x = rand() * 288
    pine(x, 125 - rand() * 12 - Math.abs(x - 144) * 0.14, 36, '#30206d')
  }
  ridge(139, 0.19, '#211752', '#362378', 0.05)
  for (let i = 0; i < 88; i++) {
    const x = rand() * 288,
      h = 6 + Math.floor(rand() * 37 * Math.pow(Math.abs(x - 144) / 120, 2))
    pine(x, 142 - h, h + 6, '#181344')
  }
  for (const [x, h] of [
    [53, 66],
    [66, 51],
    [213, 45],
    [230, 63],
    [241, 77],
    [36, 85],
  ])
    pine(x, 144 - h, h, '#16123f')
  ridge(144, 0.06, '#16123f', '#16123f', 0.03)
  return canvas.toDataURL()
}

export const coin = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 42 24" shape-rendering="crispEdges">
<path fill="#411e4a" d="M17 1h8v1h3v2h2v3h1v9h-1v3h-2v2h-3v1h-8v-1h-3v-2h-2v-3h-1V7h1V4h2V2h3Z"/>
<path fill="#ff8624" d="M17 2h8v1h3v2h1v2h1v9h-1v2h-2v2h-3v1h-6v-1h-3v-2h-2v-2h-1V7h1V5h2V3h2Z"/>
<path fill="#ffdc35" d="M17 2h7v1h2v2h2v2h1v7h-1v3h-2v1h-2v1h-7v-1h-2v-1h-1v-3h-2V7h1V5h2V3h2Z"/>
<path fill="#fffdb1" d="M17 2h7v1h-6v1h-2v2h-2v3h-2V7h1V5h2V3h2Zm9 11h2v3h-2v2h-3v-1h2v-2h1Z"/>
<path fill="#e86a1b" d="M18 5h5v1h2v2h1v6h-1v1h-2v1h-5v-1h-2v-2h-1V8h1V6h2Z"/>
<path fill="#ffae16" d="M18 7h6v1h1v6h-2v1h-5v-1h-2V9h2Z"/>
<path fill="#fff881" d="M20 7h2v7h-2z"/>
<path fill="#fff296" d="M5 6h1v2h2v1H6v2H5V9H3V8h2Zm30 7h1v2h2v1h-2v2h-1v-2h-2v-1h2Z"/>
<path fill="white" d="M34 1h1v2h2v1h-2v2h-1V4h-2V3h2ZM8 16h1v1h1v1H9v1H8v-1H7v-1h1Z"/>
</svg>`
