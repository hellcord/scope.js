export async function answer(p, value) {
  const input = p.locator('dialog[open] input')
  await input.fill(value)
  await input.press('Enter')
}
