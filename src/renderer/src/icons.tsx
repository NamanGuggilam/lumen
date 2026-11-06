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
