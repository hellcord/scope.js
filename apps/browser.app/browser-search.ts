import { $, bind } from 'std:dom'

export function createSearch(
  el: HTMLElement,
  focusPage: () => void,
  send: (query: { term: string; backwards: boolean }) => void,
) {
  const box = $('.page-search', el)
  const input = $<HTMLInputElement>('input', box),
    status = $('small', box)
  let timer: number | undefined
  function hide() {
    box.hidden = true
    status.textContent = ''
    clearTimeout(timer)
  }
  function find(backwards = false) {
    clearTimeout(timer)
    status.textContent = ''
    if (input.value) send({ term: input.value, backwards })
  }
  input.oninput = () => {
    clearTimeout(timer)
    timer = setTimeout(find, 140)
  }
  input.onkeydown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      find(e.shiftKey)
    }
  }
  bind(box, {
    prevMatch: () => find(true),
    nextMatch: () => find(),
    hideSearch: () => {
      hide()
      focusPage()
    },
  })
  return {
    hide,
    visible: () => !box.hidden,
    show() {
      box.hidden = false
      input.focus()
      input.select()
    },
    result(found: boolean) {
      if (!box.hidden) status.textContent = found ? '' : 'Не найдено'
    },
  }
}
