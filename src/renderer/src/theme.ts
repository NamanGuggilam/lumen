import { useEffect } from 'react'
import { useUi } from './stores/ui'

/** Push settings into CSS variables / root attributes. Applies live, no reload. */
export function useTheme(): void {
  const settings = useUi((s) => s.state?.settings)
  const platform = window.browserAPI.platform

  useEffect(() => {
    const root = document.documentElement
    root.dataset.platform = platform
    if (!settings) return
    const a = settings.appearance
    if (a.theme === 'system') delete root.dataset.theme
    else root.dataset.theme = a.theme
    root.dataset.density = a.density
    if (a.reduceMotion === 'system') delete root.dataset.reduceMotion
    else root.dataset.reduceMotion = String(a.reduceMotion === 'on')
    const vars: Record<string, string> = {
      '--accent': a.accent,
      '--user-radius': `${a.radius}px`,
      '--user-blur': `${a.glass.blur}px`,
      '--user-tint': String(a.glass.tintOpacity),
      '--user-font': a.font.ui,
      '--user-font-size': `${a.font.size}px`,
    }
    for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v)

    let style = document.getElementById('user-css')
    if (!style) {
      style = document.createElement('style')
      style.id = 'user-css'
      document.head.appendChild(style)
    }
    style.textContent = a.customCSS
  }, [settings, platform])
}
