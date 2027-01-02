import { StrictMode } from 'react'
import { useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Routes, Route } from 'react-router-dom'
import './index.css'
import { LocaleProvider } from './i18n.jsx'
import AuthProvider from './authProvider.jsx'
import HomePage from './pages/HomePage.jsx'
import AccountPage from './pages/AccountPage.jsx'
import ResultsPage from './pages/ResultsPage.jsx'
import AdminPage from './pages/AdminPage.jsx'
import AuthPage from './pages/AuthPage.jsx'
import TrackingGuidePage from './pages/TrackingGuidePage.jsx'
import SeoManager from './components/SeoManager.jsx'

function PreloaderDismissal() {
  useEffect(() => {
    const preloader = document.getElementById('app-preloader')
    if (!preloader) return undefined
    preloader.classList.add('app-preloader-leaving')
    const timeoutId = window.setTimeout(() => preloader.remove(), 350)
    return () => window.clearTimeout(timeoutId)
  }, [])
  return null
}

function AtlasApp() {
  return (
    <StrictMode>
      <LocaleProvider>
        <AuthProvider>
          <BrowserRouter>
            <SeoManager />
            <PreloaderDismissal />
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route path="/guide-suivi-colis" element={<TrackingGuidePage />} />
              <Route path="/en/parcel-tracking-guide" element={<TrackingGuidePage />} />
              <Route path="/track/:number" element={<ResultsPage />} />
              <Route path="/account" element={<AccountPage />} />
              <Route path="/admin" element={<AdminPage />} />
              <Route path="/login" element={<AuthPage mode="login" />} />
              <Route path="/signup" element={<AuthPage mode="signup" />} />
              <Route path="/forgot-password" element={<AuthPage mode="recovery" />} />
            </Routes>
          </BrowserRouter>
        </AuthProvider>
      </LocaleProvider>
    </StrictMode>
  )
}

createRoot(document.getElementById('root')).render(<AtlasApp />)
