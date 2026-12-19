// Commit after navigation succeeds so a failed read cannot move the cursor.
export class FolderHistory {
  private entries: string[] = []
  private index = -1

  get previous() {
    return this.entries[this.index - 1]
  }
  get next() {
    return this.entries[this.index + 1]
  }
  visit(path: string, offset = 0) {
    if (offset && this.entries[this.index + offset] === path) this.index += offset
    else if (path !== this.entries[this.index]) this.entries.splice(++this.index, Infinity, path)
  }
  replace(path: string) {
    this.entries[this.index] = path
  }
}
