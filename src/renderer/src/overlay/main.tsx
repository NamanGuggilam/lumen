import { createRoot } from 'react-dom/client'
import '../styles/base.css'
import { connectUiStore } from '../stores/ui'
import { connectDownloads } from '../downloads/store'
import { Overlay } from './Overlay'
import './overlay.css'

connectUiStore()
connectDownloads()
createRoot(document.getElementById('root')!).render(<Overlay />)
