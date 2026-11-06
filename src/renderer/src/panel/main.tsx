import { createRoot } from 'react-dom/client'
import '../styles/base.css'
import { connectUiStore } from '../stores/ui'
import { PanelApp } from './PanelApp'
import './panel.css'

connectUiStore()
createRoot(document.getElementById('root')!).render(<PanelApp />)
