export interface AttachmentFile {
  name: string
  size: number
}

/**
 * The attachment files that the document text never mentions, by file name (plain or
 * percent-encoded, any letter case). A file named anywhere in the text counts as used, so this errs
 * on the side of keeping files. Other documents may still use the files; the caller says so.
 */
export function unusedAttachments(source: string, files: readonly AttachmentFile[]): AttachmentFile[] {
  const haystack = source.toLowerCase()
  return files.filter((file) => {
    const name = file.name.toLowerCase()
    if (haystack.includes(name)) return false
    try {
      if (haystack.includes(encodeURI(file.name).toLowerCase()) || haystack.includes(encodeURIComponent(file.name).toLowerCase())) return false
    } catch { /* names that cannot be encoded are matched as written */ }
    return true
  })
}
