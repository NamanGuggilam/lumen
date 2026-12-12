import { useEffect } from 'react'
import { themeColorCss } from '../../shared/theme'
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
    root.dataset.style = a.style
    root.dataset.frame = a.style === 'glass' && a.glass.frame === 'none' && platform === 'darwin' ? 'none' : 'window'
    root.dataset.card = a.pageInset > 0 ? 'on' : 'off'
    if (a.reduceMotion === 'system') delete root.dataset.reduceMotion
    else root.dataset.reduceMotion = String(a.reduceMotion === 'on')
    root.style.removeProperty('--accent') // accent now lives in the #user-theme stylesheet
    const vars: Record<string, string> = {
      '--user-radius': `${a.radius}px`,
      '--user-page-inset': `${a.pageInset}px`,
      '--user-blur': `${a.glass.blur}px`,
      '--user-tint': String(a.glass.tintOpacity),
      '--user-color-strength': String(a.colorStrength),
      '--user-font': a.font.ui,
      '--user-font-serif': a.font.serif,
      '--user-font-size': `${a.font.size}px`,
      '--user-motion-scale': String(a.motionScale * (settings.developer.slowMotion ? 10 : 1)),
      '--user-dur-open': `${settings.edges.openMs}ms`,
      '--user-dur-close': `${settings.edges.closeMs}ms`,
    }
    for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v)

    // User accent + surface colours (theme editor) go before custom CSS so custom CSS can still override them.
    let colors = document.getElementById('user-theme')
    if (!colors) {
      colors = document.createElement('style')
      colors.id = 'user-theme'
      document.head.appendChild(colors)
    }
    colors.textContent = themeColorCss(a.colors, a.accent)

    let style = document.getElementById('user-css')
    if (!style) {
      style = document.createElement('style')
      style.id = 'user-css'
      document.head.appendChild(style)
    }
    style.textContent = a.customCSS
  }, [settings, platform])
}
