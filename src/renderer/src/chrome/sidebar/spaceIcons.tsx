import {
  Atom,
  BookOpen,
  Brain,
  Briefcase,
  Camera,
  CircleDot,
  Code,
  Coffee,
  Dumbbell,
  FlaskConical,
  Film,
  Gamepad2,
  Globe,
  GraduationCap,
  Heart,
  House,
  Inbox,
  Leaf,
  Lightbulb,
  Map,
  Mic,
  Music,
  Newspaper,
  Palette,
  PenLine,
  Plane,
  Rocket,
  ShoppingBag,
  Star,
  Wallet,
  type LucideIcon,
} from 'lucide-react'
import { defaultSpaceIconName, resolveSpaceIcon, type SpaceIconName } from '../../../../shared/spaceIcons'

/** Lucide component per Space glyph name (keep in step with SPACE_ICON_NAMES; a unit test enforces it). */
export const SPACE_GLYPHS: Record<SpaceIconName, LucideIcon> = {
  mic: Mic,
  inbox: Inbox,
  leaf: Leaf,
  'graduation-cap': GraduationCap,
  briefcase: Briefcase,
  'book-open': BookOpen,
  'flask-conical': FlaskConical,
  atom: Atom,
  code: Code,
  music: Music,
  film: Film,
  'gamepad-2': Gamepad2,
  heart: Heart,
  star: Star,
  globe: Globe,
  house: House,
  camera: Camera,
  coffee: Coffee,
  dumbbell: Dumbbell,
  plane: Plane,
  wallet: Wallet,
  'shopping-bag': ShoppingBag,
  palette: Palette,
  'pen-line': PenLine,
  newspaper: Newspaper,
  brain: Brain,
  lightbulb: Lightbulb,
  rocket: Rocket,
  map: Map,
  'circle-dot': CircleDot,
}

/** One Space glyph by name; its size comes from the parent's CSS (`.sb-glyph`). */
export function Glyph({ name, className = '' }: { name: SpaceIconName; className?: string }) {
  const Icon = SPACE_GLYPHS[name]
  return <Icon className={('sb-glyph ' + className).trim()} strokeWidth={1.5} absoluteStrokeWidth aria-hidden />
}

/** A Space's icon: its Lucide glyph (or a default by name), or its emoji when `emoji` allows it. */
export function SpaceGlyph({ space, className = '', allowEmoji = true }: { space: { name: string; icon?: string }; className?: string; allowEmoji?: boolean }) {
  const r = resolveSpaceIcon(space)
  if (r.kind === 'emoji' && allowEmoji) {
    return (
      <span className={('sb-glyph-emoji ' + className).trim()} aria-hidden>
        {r.text}
      </span>
    )
  }
  return <Glyph name={r.kind === 'lucide' ? r.name : defaultSpaceIconName(space.name)} className={className} />
}
