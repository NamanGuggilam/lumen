import { createRoot } from 'react-dom/client'
import '../styles/base.css'
import '../settings/controls.css'
import { connectUiStore } from '../stores/ui'
import './trail.css'
import { TrailApp } from './TrailApp'

connectUiStore()
createRoot(document.getElementById('root')!).render(<TrailApp />)
