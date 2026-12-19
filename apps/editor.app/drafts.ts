import { saveAs } from 'app:files'
import { approve } from 'app:dialogs'
import { disk, home, projectPath } from 'std:disk'
import { readDocument } from './documents.ts'
import { problem } from 'std:workspace'

// The leading "./" cannot occur in a normalized workspace key, so a real
// file named "unnamed" and a draft can be open at the same time.
export function draftKey(opened: string[]) {
  let name = 'unnamed'
  for (let n = 2; opened.includes('./' + name); n++) name = 'unnamed-' + n
  return './' + name
}

export function confirmDiscard(drafts: Iterable<{ text: string } | undefined>) {
  const count = [...drafts].filter((draft) => draft?.text).length
  if (!count) return true
  return approve(
    count === 1 ? 'Закрыть несохранённый файл?' : 'Закрыть несохранённые файлы?',
    'Не сохранять',
    count === 1 ? 'Текст черновика будет потерян.' : 'Тексты черновиков будут потеряны.',
  )
}

export function saveDraft(key: string, draft: { text: string; directory: string }) {
  return saveAs({
    name: key.slice(2),
    directory: draft.directory,
    async save(absolute: string) {
      const path = absolute.slice(home.length + 1)
      const reason = problem(path)
      if (reason) throw Error(reason)
      await disk.writeFile(absolute, draft.text, true)
      if (projectPath(absolute) !== null) return path
      await readDocument(absolute)
      return absolute
    },
  })
}
