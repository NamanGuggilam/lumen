/**
 * Space icons. `Space.icon` holds `lucide:<name>` for a Lucide glyph, or an emoji (older Spaces).
 * The renderer maps each name to its Lucide component (`chrome/sidebar/spaceIcons.tsx`).
 */
export const SPACE_ICON_PREFIX = 'lucide:'

/** The glyphs a Space can pick, in picker order. */
export const SPACE_ICON_NAMES = [
  'mic',
  'inbox',
  'leaf',
  'graduation-cap',
  'briefcase',
  'book-open',
  'flask-conical',
  'atom',
  'code',
  'music',
  'film',
  'gamepad-2',
  'heart',
  'star',
  'globe',
  'house',
  'camera',
  'coffee',
  'dumbbell',
  'plane',
  'wallet',
  'shopping-bag',
  'palette',
  'pen-line',
  'newspaper',
  'brain',
  'lightbulb',
  'rocket',
  'map',
  'circle-dot',
] as const

export type SpaceIconName = (typeof SPACE_ICON_NAMES)[number]
export const NEUTRAL_SPACE_ICON: SpaceIconName = 'circle-dot'

export const lucideIconValue = (name: SpaceIconName): string => SPACE_ICON_PREFIX + name

export type ParsedSpaceIcon = { kind: 'lucide'; name: SpaceIconName } | { kind: 'emoji'; text: string }

/** Parse `Space.icon`; undefined when empty or an unknown glyph name. */
export function parseSpaceIcon(icon: string | undefined | null): ParsedSpaceIcon | undefined {
  if (!icon) return undefined
  if (icon.startsWith(SPACE_ICON_PREFIX)) {
    const name = icon.slice(SPACE_ICON_PREFIX.length)
    return (SPACE_ICON_NAMES as readonly string[]).includes(name) ? { kind: 'lucide', name: name as SpaceIconName } : undefined
  }
  return { kind: 'emoji', text: icon }
}

const KEYWORDS: [RegExp, SpaceIconName][] = [
  [/work|job|career|office|business|intern/i, 'briefcase'],
  [/school|class|college|study|course|univ|learn|student/i, 'graduation-cap'],
  [/research|lab|science|physics|paper/i, 'flask-conical'],
  [/code|dev|program|build|hack/i, 'code'],
  [/music|audio|podcast|listen/i, 'music'],
  [/movie|film|video|watch|tv|entertain|stream/i, 'film'],
  [/game|play/i, 'gamepad-2'],
  [/home|house|family|personal/i, 'house'],
  [/read|book|library/i, 'book-open'],
  [/money|bank|finance|budget|invest/i, 'wallet'],
  [/shop|buy|store/i, 'shopping-bag'],
  [/travel|trip|flight|vacation/i, 'plane'],
  [/news|blog|article/i, 'newspaper'],
  [/design|art|draw|creative/i, 'palette'],
  [/fit|gym|health|run|sport/i, 'dumbbell'],
  [/photo|camera/i, 'camera'],
  [/food|cook|coffee|recipe/i, 'coffee'],
  [/idea|think|brain/i, 'brain'],
  [/nature|garden|plant|outdoor/i, 'leaf'],
]

/** Glyph shown for a Space that has no icon: guessed from its name, else a neutral dot. */
export function defaultSpaceIconName(spaceName: string): SpaceIconName {
  return KEYWORDS.find(([re]) => re.test(spaceName))?.[1] ?? NEUTRAL_SPACE_ICON
}

/** What the rail/header draw for a Space: its own glyph or emoji, else the default glyph. */
export function resolveSpaceIcon(space: { name: string; icon?: string }): ParsedSpaceIcon {
  return parseSpaceIcon(space.icon) ?? { kind: 'lucide', name: defaultSpaceIconName(space.name) }
}
