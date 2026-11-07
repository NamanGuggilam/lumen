/**
 * Space icons. `Space.icon` holds `lucide:<name>` for a Lucide glyph, or nothing (the rail draws a colour circle
 * and the header an automatic glyph guessed from the name). Older Spaces stored an emoji there; those are
 * dropped on load (`normalizeSpaceIcon`) and by DB migration 10. No emoji anywhere in the app.
 * The renderer maps each name to its Lucide component (`chrome/sidebar/spaceIcons.tsx`).
 */
export const SPACE_ICON_PREFIX = 'lucide:'

/** The glyphs a Space can pick (picker order) with search keywords. */
export const SPACE_ICONS = [
  { name: 'mic', keywords: 'microphone podcast voice record' },
  { name: 'inbox', keywords: 'mail tray links' },
  { name: 'leaf', keywords: 'nature plant eco green' },
  { name: 'graduation-cap', keywords: 'school college study class student' },
  { name: 'briefcase', keywords: 'work job career business office' },
  { name: 'book-open', keywords: 'read reading library book' },
  { name: 'flask-conical', keywords: 'science lab research chemistry' },
  { name: 'atom', keywords: 'physics science research' },
  { name: 'code', keywords: 'dev programming developer software' },
  { name: 'music', keywords: 'audio songs listen' },
  { name: 'film', keywords: 'movie video cinema' },
  { name: 'gamepad-2', keywords: 'game play gaming' },
  { name: 'heart', keywords: 'love favourite personal' },
  { name: 'star', keywords: 'favorite best' },
  { name: 'globe', keywords: 'web world internet browse' },
  { name: 'house', keywords: 'home family' },
  { name: 'camera', keywords: 'photo picture' },
  { name: 'coffee', keywords: 'cafe break drink' },
  { name: 'dumbbell', keywords: 'gym fitness workout' },
  { name: 'plane', keywords: 'travel flight trip vacation' },
  { name: 'wallet', keywords: 'money finance budget bank' },
  { name: 'shopping-bag', keywords: 'shop buy store retail' },
  { name: 'palette', keywords: 'art design colour creative' },
  { name: 'pen-line', keywords: 'write writing notes edit' },
  { name: 'newspaper', keywords: 'news blog article' },
  { name: 'brain', keywords: 'think ideas mind' },
  { name: 'lightbulb', keywords: 'idea tips inspiration' },
  { name: 'rocket', keywords: 'launch startup project' },
  { name: 'map', keywords: 'navigate places geography' },
  { name: 'circle-dot', keywords: 'neutral default dot' },
  { name: 'puzzle', keywords: 'apps extensions plugin' },
  { name: 'blocks', keywords: 'apps tools build' },
  { name: 'bike', keywords: 'cycling ride exercise' },
  { name: 'car', keywords: 'drive auto vehicle' },
  { name: 'train', keywords: 'transit rail commute' },
  { name: 'bus', keywords: 'transit commute' },
  { name: 'ship', keywords: 'boat sea cruise' },
  { name: 'anchor', keywords: 'harbor sea' },
  { name: 'compass', keywords: 'explore direction' },
  { name: 'mountain', keywords: 'hike outdoors climb' },
  { name: 'tree-pine', keywords: 'forest outdoors camping' },
  { name: 'flower', keywords: 'garden bloom' },
  { name: 'sun', keywords: 'day bright weather' },
  { name: 'moon', keywords: 'night dark sleep' },
  { name: 'cloud', keywords: 'weather sky storage' },
  { name: 'flame', keywords: 'hot trending fire' },
  { name: 'zap', keywords: 'fast energy power electric' },
  { name: 'shield', keywords: 'security safe privacy' },
  { name: 'lock', keywords: 'private secure locked' },
  { name: 'key', keywords: 'password access' },
  { name: 'mail', keywords: 'email message' },
  { name: 'message-circle', keywords: 'chat talk messages' },
  { name: 'phone', keywords: 'call contact' },
  { name: 'calendar', keywords: 'schedule dates events' },
  { name: 'clock', keywords: 'time hours deadline' },
  { name: 'bookmark', keywords: 'saved reading list' },
  { name: 'folder', keywords: 'files organize' },
  { name: 'file-text', keywords: 'document paper notes' },
  { name: 'terminal', keywords: 'shell command line' },
  { name: 'cpu', keywords: 'hardware chip computer' },
  { name: 'database', keywords: 'data storage sql' },
  { name: 'server', keywords: 'hosting backend' },
  { name: 'wrench', keywords: 'fix tools settings' },
  { name: 'hammer', keywords: 'build construct' },
  { name: 'paintbrush', keywords: 'paint art' },
  { name: 'scissors', keywords: 'cut craft' },
  { name: 'gift', keywords: 'present birthday' },
  { name: 'trophy', keywords: 'win award competition' },
  { name: 'medal', keywords: 'award achievement' },
  { name: 'target', keywords: 'goal focus aim' },
  { name: 'flag', keywords: 'milestone report' },
  { name: 'users', keywords: 'people team group friends' },
  { name: 'user', keywords: 'person profile account' },
  { name: 'baby', keywords: 'kids child' },
  { name: 'dog', keywords: 'pet animal' },
  { name: 'cat', keywords: 'pet animal' },
  { name: 'fish', keywords: 'aquarium sea' },
  { name: 'bird', keywords: 'animals nature' },
  { name: 'utensils', keywords: 'food cook dinner restaurant' },
  { name: 'pizza', keywords: 'food dinner' },
  { name: 'wine', keywords: 'drink dinner' },
  { name: 'beer', keywords: 'drink social' },
  { name: 'cake', keywords: 'dessert birthday' },
  { name: 'headphones', keywords: 'listen audio podcast music' },
  { name: 'radio', keywords: 'broadcast audio' },
  { name: 'tv', keywords: 'television shows watch' },
  { name: 'monitor', keywords: 'desktop screen display' },
  { name: 'laptop', keywords: 'computer work' },
  { name: 'smartphone', keywords: 'mobile phone app' },
  { name: 'microscope', keywords: 'biology research lab' },
  { name: 'telescope', keywords: 'astronomy space stars' },
  { name: 'scale', keywords: 'law legal balance' },
  { name: 'landmark', keywords: 'government bank civic' },
  { name: 'building-2', keywords: 'company city office' },
  { name: 'school', keywords: 'education class' },
  { name: 'library', keywords: 'books archive' },
  { name: 'hospital', keywords: 'health medical' },
  { name: 'stethoscope', keywords: 'doctor medicine health' },
  { name: 'pill', keywords: 'medicine health' },
  { name: 'heart-pulse', keywords: 'health fitness' },
  { name: 'apple', keywords: 'fruit health food' },
  { name: 'carrot', keywords: 'vegetable food' },
  { name: 'shirt', keywords: 'clothes fashion' },
  { name: 'gem', keywords: 'jewel luxury' },
  { name: 'crown', keywords: 'royal top' },
  { name: 'sparkles', keywords: 'magic new ai' },
  { name: 'wand-sparkles', keywords: 'magic ai' },
  { name: 'dices', keywords: 'random games board' },
  { name: 'swords', keywords: 'battle fight' },
  { name: 'drama', keywords: 'theatre acting' },
  { name: 'ticket', keywords: 'event concert' },
  { name: 'tent', keywords: 'camping outdoors' },
  { name: 'umbrella', keywords: 'rain weather' },
] as const

export type SpaceIconName = (typeof SPACE_ICONS)[number]['name']
export const SPACE_ICON_NAMES = SPACE_ICONS.map((i) => i.name) as readonly SpaceIconName[]
export const NEUTRAL_SPACE_ICON: SpaceIconName = 'circle-dot'

export const lucideIconValue = (name: SpaceIconName): string => SPACE_ICON_PREFIX + name

export interface ParsedSpaceIcon {
  kind: 'lucide'
  name: SpaceIconName
}

/** Parse `Space.icon`; undefined when empty, an unknown glyph name, or a legacy emoji. */
export function parseSpaceIcon(icon: string | undefined | null): ParsedSpaceIcon | undefined {
  if (!icon || !icon.startsWith(SPACE_ICON_PREFIX)) return undefined
  const name = icon.slice(SPACE_ICON_PREFIX.length)
  return (SPACE_ICON_NAMES as readonly string[]).includes(name) ? { kind: 'lucide', name: name as SpaceIconName } : undefined
}

/** Keep only a valid `lucide:<name>` value; anything else (emoji, junk, empty) becomes undefined. */
export function normalizeSpaceIcon(icon: string | undefined | null): string | undefined {
  const p = parseSpaceIcon(icon)
  return p ? lucideIconValue(p.name) : undefined
}

/** Picker search: every word of the query must match the glyph's name or keywords (case-insensitive). Empty query = all. */
export function searchSpaceIcons(query: string): SpaceIconName[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return [...SPACE_ICON_NAMES]
  return SPACE_ICONS.filter((i) => {
    const hay = (i.name.replace(/-/g, ' ') + ' ' + i.keywords).toLowerCase()
    return words.every((w) => hay.includes(w))
  }).map((i) => i.name)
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
  [/app|tool/i, 'puzzle'],
  [/nature|garden|plant|outdoor/i, 'leaf'],
]

/** Glyph shown for a Space that has no icon: guessed from its name, else a neutral dot. */
export function defaultSpaceIconName(spaceName: string): SpaceIconName {
  return KEYWORDS.find(([re]) => re.test(spaceName))?.[1] ?? NEUTRAL_SPACE_ICON
}

/** What the header draws for a Space: its own glyph, else the default glyph. */
export function resolveSpaceIcon(space: { name: string; icon?: string }): ParsedSpaceIcon {
  return parseSpaceIcon(space.icon) ?? { kind: 'lucide', name: defaultSpaceIconName(space.name) }
}
