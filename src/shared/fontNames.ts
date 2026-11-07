/** Turn a font file name into a family display name (pure). "Helvetica-BoldOblique.ttf" -> "Helvetica". */
export function familyFromFontFile(file: string): string | null {
  if (!/\.(ttf|otf|ttc|otc|dfont)$/i.test(file)) return null
  let name = file.replace(/\.[^.]+$/, '')
  name = name.split(/[-_]/)[0] ?? name
  // "SFNSDisplay" / "AndaleMono" -> words
  name = name.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/\s+/g, ' ').trim()
  if (!name || /^\./.test(file)) return null
  return name
}

/** Unique, sorted family names for a list of font file names. */
export function familiesFromFiles(files: readonly string[]): string[] {
  const set = new Set<string>()
  for (const f of files) {
    const fam = familyFromFontFile(f)
    if (fam) set.add(fam)
  }
  return [...set].sort((a, b) => a.localeCompare(b))
}
