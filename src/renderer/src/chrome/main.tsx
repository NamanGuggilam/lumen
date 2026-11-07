import { createRoot } from 'react-dom/client'
import '../styles/base.css'
import { connectUiStore } from '../stores/ui'
import { connectDownloads } from '../downloads/store'
import { App } from './App'
import './chrome.css'

connectUiStore()
connectDownloads()
createRoot(document.getElementById('root')!).render(<App />)
