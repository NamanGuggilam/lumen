/** Lucide icons for the panel UI (16px, 1.5 stroke), same recipe as ../icons.tsx. */
import { ArrowLeft, ArrowRight, History, BookMarked, Ellipsis, House, FileInput, Globe, NotebookPen, Maximize2, Minimize2, Music, Pause, Play, Plus, RotateCw, Search, SkipBack, SkipForward, SquarePen, Trash2, X, type LucideIcon } from 'lucide-react'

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
export const IconPrev = make(SkipBack)
export const IconExpand = make(Maximize2)
export const IconCollapse = make(Minimize2)
export const IconReadLater = make(BookMarked)
export const IconClose = make(X)
export const IconNotes = make(NotebookPen)
export const IconSendPage = make(FileInput)
export const IconBack = make(ArrowLeft)
export const IconSearch = make(Search)
export const IconTrash = make(Trash2)
export const IconNewNote = make(SquarePen)
export const IconReload = make(RotateCw)
export const IconMore = make(Ellipsis)
export const IconForward = make(ArrowRight)
export const IconHome = make(House)
export const IconHistory = make(History)
