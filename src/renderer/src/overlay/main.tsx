import { createRoot } from 'react-dom/client'
import '../styles/base.css'
import { connectUiStore } from '../stores/ui'
import { Overlay } from './Overlay'
import './overlay.css'

connectUiStore()
createRoot(document.getElementById('root')!).render(<Overlay />)
