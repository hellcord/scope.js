import { resolve } from 'node:path'
export async function dropFiles(page, selector, files) {
  const session = await page.context().newCDPSession(page)
  try {
    const box = await page.locator(selector).boundingBox()
    const data = { items: [], files: files.map((name) => resolve(name)), dragOperationsMask: 1 }
    for (const type of ['dragEnter', 'dragOver', 'drop'])
      await session.send('Input.dispatchDragEvent', {
        type,
        x: box.x + box.width / 2,
        y: box.y + box.height / 2,
        data,
      })
  } finally {
    await session.detach()
  }
}
export async function dropData(page, selector, name, buffer, type = 'text/plain') {
  await page.locator(selector).evaluate(
    (target, { name, bytes, type }) => {
      const dataTransfer = new DataTransfer()
      dataTransfer.items.add(
        new File([Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0))], name, { type }),
      )
      target.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }))
    },
    { name, bytes: Buffer.from(buffer).toString('base64'), type },
  )
}
