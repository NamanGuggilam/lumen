import { createRoot } from 'react-dom/client'
import '../styles/base.css'
import { connectUiStore } from '../stores/ui'
import './controls.css'
import './settings.css'
import { SettingsApp } from './SettingsApp'

connectUiStore()
createRoot(document.getElementById('root')!).render(<SettingsApp />)
