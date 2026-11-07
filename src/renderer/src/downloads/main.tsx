import { createRoot } from 'react-dom/client'
import '../styles/base.css'
import '../settings/controls.css'
import { connectUiStore } from '../stores/ui'
import { connectDownloads } from './store'
import './downloads.css'
import { DownloadsApp } from './DownloadsApp'

connectUiStore()
connectDownloads()
createRoot(document.getElementById('root')!).render(<DownloadsApp />)
