/** Lucide icons for the panel UI (16px, 1.5 stroke), same recipe as ../icons.tsx. */
import { Globe, Music, Pause, Play, Plus, SkipForward, type LucideIcon } from 'lucide-react'

const make = (Icon: LucideIcon) => {
  const C = () => <Icon size={16} strokeWidth={1.5} absoluteStrokeWidth aria-hidden />
  C.displayName = Icon.displayName
  return C
}

export const IconMusic = make(Music)
export const IconSite = make(Globe)
export const IconAdd = make(Plus)
export const IconPlay = make(Play)
export const IconPause = make(Pause)
export const IconNext = make(SkipForward)
