import { createRoot } from 'react-dom/client'
import '../styles/base.css'
import { connectUiStore } from '../stores/ui'
import './onboarding.css'
import { OnboardingApp } from './OnboardingApp'

connectUiStore()
createRoot(document.getElementById('root')!).render(<OnboardingApp />)
