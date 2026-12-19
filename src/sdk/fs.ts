import type { FileAPI } from './fs-client.ts'
export type { FileData, FileStat, FileAPI } from './fs-client.ts'

export const {
  readFile,
  readText,
  readJSON,
  writeFile,
  writeJSON,
  appendFile,
  readdir,
  exists,
  stat,
  mkdir,
  rm,
  rename,
  copyFile,
} = (window as Window & { scopeApp?: { fs: FileAPI } }).scopeApp!.fs
