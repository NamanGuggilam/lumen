import { createRoot } from 'react-dom/client'
import '../styles/base.css'
import { connectUiStore } from '../stores/ui'
import { App } from './App'
import './chrome.css'

connectUiStore()
createRoot(document.getElementById('root')!).render(<App />)
