const base = {
  viewBox: '0 0 16 16',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.6,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
}

export const IconBack = () => (
  <svg {...base}>
    <path d="M10 3.5 5.5 8l4.5 4.5" />
  </svg>
)
export const IconForward = () => (
  <svg {...base}>
    <path d="M6 3.5 10.5 8 6 12.5" />
  </svg>
)
export const IconReload = () => (
  <svg {...base}>
    <path d="M13 8a5 5 0 1 1-1.5-3.6" />
    <path d="M13 2.5v3h-3" />
  </svg>
)
export const IconStop = () => (
  <svg {...base}>
    <path d="M4.5 4.5l7 7M11.5 4.5l-7 7" />
  </svg>
)
export const IconSidebar = () => (
  <svg {...base}>
    <rect x="2" y="3" width="12" height="10" rx="2" />
    <path d="M6 3v10" />
  </svg>
)
export const IconCopy = () => (
  <svg {...base}>
    <rect x="5.5" y="5.5" width="8" height="8" rx="1.6" />
    <path d="M10.5 5.5V4a1.5 1.5 0 0 0-1.5-1.5H4A1.5 1.5 0 0 0 2.5 4v5A1.5 1.5 0 0 0 4 10.5h1.5" />
  </svg>
)
export const IconCheck = () => (
  <svg {...base}>
    <path d="M3.5 8.5 6.5 11.5 12.5 4.5" />
  </svg>
)
export const IconGlobe = () => (
  <svg {...base} strokeWidth={1.3}>
    <circle cx="8" cy="8" r="5.5" />
    <path d="M2.5 8h11M8 2.5c1.6 1.6 2.4 3.4 2.4 5.5S9.6 11.9 8 13.5C6.4 11.9 5.6 10.1 5.6 8S6.4 4.1 8 2.5Z" />
  </svg>
)
export const IconMin = () => (
  <svg {...base}>
    <path d="M4 8h8" />
  </svg>
)
export const IconMax = () => (
  <svg {...base}>
    <rect x="4" y="4" width="8" height="8" rx="1" />
  </svg>
)
export const IconClose = IconStop

export const IconPlus = () => (
  <svg {...base}>
    <path d="M8 3.5v9M3.5 8h9" />
  </svg>
)
export const IconChevron = () => (
  <svg {...base}>
    <path d="M6 4l4 4-4 4" />
  </svg>
)
export const IconVolume = () => (
  <svg {...base} strokeWidth={1.4}>
    <path d="M3 6.2h2L8 3.6v8.8L5 9.8H3z" />
    <path d="M10.4 6a3 3 0 0 1 0 4M12 4.4a5.4 5.4 0 0 1 0 7.2" />
  </svg>
)
export const IconVolumeOff = () => (
  <svg {...base} strokeWidth={1.4}>
    <path d="M3 6.2h2L8 3.6v8.8L5 9.8H3z" />
    <path d="M10.6 6.4l3 3.2M13.6 6.4l-3 3.2" />
  </svg>
)
export const IconReturn = () => (
  <svg {...base}>
    <path d="M6 3.5 3 6.5l3 3" />
    <path d="M3 6.5h6.2a3.3 3.3 0 0 1 0 6.6H7" />
  </svg>
)
export const IconFolder = () => (
  <svg {...base} strokeWidth={1.4}>
    <path d="M2.5 5a1.5 1.5 0 0 1 1.5-1.5h2.2l1.4 1.6H12A1.5 1.5 0 0 1 13.5 6.6V11A1.5 1.5 0 0 1 12 12.5H4A1.5 1.5 0 0 1 2.5 11z" />
  </svg>
)
export const IconFolderPlus = () => (
  <svg {...base} strokeWidth={1.4}>
    <path d="M2.5 5a1.5 1.5 0 0 1 1.5-1.5h2.2l1.4 1.6H12A1.5 1.5 0 0 1 13.5 6.6V11A1.5 1.5 0 0 1 12 12.5H4A1.5 1.5 0 0 1 2.5 11z" />
    <path d="M8 7.4v3M6.5 8.9h3" />
  </svg>
)
