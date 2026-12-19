import { enqueue } from 'app:dialogs'
import type { FileDialogOptions, FileDialogMode } from './file-dialog.tsx'
export type { FileDialogOptions } from './file-dialog.tsx'

function choose(
  mode: FileDialogMode,
  options: FileDialogOptions,
  signal?: AbortSignal,
  caller?: string,
) {
  return enqueue(async () => {
    if (signal?.aborted) return null
    const { fileDialog } = await import('./file-dialog.tsx')
    return fileDialog(mode, options, signal, caller)
  })
}

export const openFile = (options: FileDialogOptions = {}) => choose('open', options)
export const openFolder = (options: FileDialogOptions = {}) => choose('folder', options)
export const saveAs = (options: FileDialogOptions = {}) => choose('save', options)

export function connect({ title, signal }: { title: string; signal: AbortSignal }) {
  function picker(mode: FileDialogMode) {
    return (options: Pick<FileDialogOptions, 'name' | 'directory' | 'extensions'> = {}) => {
      const { name, directory, extensions } = options
      if (
        (name !== undefined && (typeof name !== 'string' || name.length > 255)) ||
        (directory !== undefined && (typeof directory !== 'string' || directory.length > 4096)) ||
        (extensions !== undefined &&
          (!Array.isArray(extensions) ||
            extensions.length > 64 ||
            extensions.some((ext) => typeof ext !== 'string' || !/^\.?[\w+-][\w.+-]{0,31}$/.test(ext))))
      )
        throw Error('Проверьте параметры выбора файла')
      return choose(mode, { name, directory, extensions }, signal, title)
    }
  }
  return { openFile: picker('open'), openFolder: picker('folder'), saveAs: picker('save') }
}
