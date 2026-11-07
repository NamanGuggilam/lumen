/**
 * Icon set: Lucide, 16px, 1.5px stroke, coloured by `currentColor`
 * (text-secondary/tertiary via the parent). No filled or multicolour icons.
 */
import { AlarmClock, Archive, ArrowLeft, ArrowRight, Blocks, Bookmark, Check, ChevronDown, ChevronRight, ChevronUp, CircleHelp, Columns2, Command, Copy, CornerDownLeft, CornerUpLeft, Download, EllipsisVertical, ExternalLink, Folder, FolderPlus, Globe, GripVertical, History, Inbox, Keyboard, Layers, Lock, LockOpen, Maximize2, Minus, PanelLeft, Pin, PinOff, Plus, RotateCcw, RotateCw, Search, Settings, Shield, ShieldOff, Tornado, Trash2, TriangleAlert, Undo2, Volume2, VolumeX, X, Zap, type LucideIcon } from 'lucide-react'

const make = (Icon: LucideIcon) => {
  const C = () => <Icon size={16} strokeWidth={1.5} absoluteStrokeWidth aria-hidden />
  C.displayName = Icon.displayName
  return C
}

export const IconSnooze = make(AlarmClock)
export const IconBack = make(ArrowLeft)
export const IconForward = make(ArrowRight)
export const IconReload = make(RotateCw)
export const IconStop = make(X)
export const IconClose = make(X)
export const IconCopy = make(Copy)
export const IconCheck = make(Check)
export const IconGlobe = make(Globe)
export const IconMin = make(Minus)
export const IconMax = make(Maximize2)
export const IconPlus = make(Plus)
export const IconChevron = make(ChevronRight)
export const IconVolume = make(Volume2)
export const IconVolumeOff = make(VolumeX)
export const IconReturn = make(CornerUpLeft)
export const IconFolder = make(Folder)
export const IconFolderPlus = make(FolderPlus)
export const IconDone = make(Check)
export const IconLock = make(Lock)
export const IconUnlock = make(LockOpen)
export const IconPin = make(Pin)
export const IconPinOff = make(PinOff)
export const IconInbox = make(Inbox)
export const IconArchive = make(Archive)
export const IconSplit = make(Columns2)
export const IconSearch = make(Search)
export const IconUp = make(ChevronUp)
export const IconDown = make(ChevronDown)
export const IconTrash = make(Trash2)
export const IconUndo = make(Undo2)
export const IconSettings = make(Settings)
export const IconShield = make(Shield)
export const IconShieldOff = make(ShieldOff)
export const IconHistory = make(History)
export const IconBookmark = make(Bookmark)
export const IconCommand = make(Command)
export const IconEnter = make(CornerDownLeft)
export const IconDownload = make(Download)
export const IconOpenFile = make(ExternalLink)
export const IconBlocks = make(Blocks)
export const IconWarning = make(TriangleAlert)
export const IconMore = make(EllipsisVertical)
export const IconPanelLeft = make(PanelLeft)
export const IconGrip = make(GripVertical)
export const IconHelp = make(CircleHelp)
export const IconReset = make(RotateCcw)
export const IconQuick = make(Tornado) // Quick Search (SigmaOS uses a whirlwind)
export const IconLayers = make(Layers)
export const IconKeyboard = make(Keyboard)
