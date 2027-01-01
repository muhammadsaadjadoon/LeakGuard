import { useCallback, useEffect, useMemo, useState } from 'react'
import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import { api, type User } from './api'
import { SessionContext } from './session'
import Shell from './components/Shell'
import Landing from './pages/Landing'
import Auth from './pages/Auth'
import Home from './pages/Home'
import NewAudit from './pages/NewAudit'
import Audits from './pages/Audits'
import AuditPage from './pages/Audit'
import Compare from './pages/Compare'
import Report from './pages/Report'
import SplitCheck from './pages/SplitCheck'
import Learn from './pages/Learn'
import CaseStudy from './pages/CaseStudy'
import Profile from './pages/Profile'

const TITLES: Record<string, string> = {
  '/login': 'Sign in', '/register': 'Create account', '/app': 'Home', '/app/new': 'New audit', '/app/audits': 'Audits', '/app/compare': 'Compare audits',
  '/app/split': 'Split checker', '/app/learn': 'Leak library', '/app/case-study': 'Case study', '/app/profile': 'Profile',
}

/** After signing in, go back to the page the person wanted. */
function GoBack() {
  const from = (useLocation().state as { from?: string } | null)?.from
  return <Navigate to={from ?? '/app'} replace />
}

export default function App() {
  const [user, setUser] = useState<User | null>(null)
  const [ready, setReady] = useState(false)
  const [offline, setOffline] = useState('')
  const [notes, setNotes] = useState<{ id: number; text: string; bad: boolean }[]>([])
  const [audits, setAudits] = useState(0)
  const [theme, setThemeState] = useState<'dark' | 'light'>(() => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'))
  const { pathname, search } = useLocation()

  const toast = useCallback((text: string, bad = false) => {
    const id = Date.now() + Math.random()
    setNotes((n) => [...n.slice(-2), { id, text, bad }])
    setTimeout(() => setNotes((n) => n.filter((x) => x.id !== id)), bad ? 6000 : 3200)
  }, [])
  const setTheme = useCallback((t: 'dark' | 'light') => {
    document.documentElement.dataset.theme = t
    try { localStorage.setItem('leakguard-theme', t) } catch { /* storage can be blocked */ }
    setThemeState(t)
  }, [])
  const refresh = useCallback(() => { api.audits().then((a) => setAudits(a.length), () => undefined) }, [])

  useEffect(() => {
    api.me().then((r) => { setUser(r.user); setReady(true) }, (e: Error) => { setOffline(e.message); setReady(true) })
    const out = () => setUser(null)
    window.addEventListener('leakguard-signed-out', out)
    return () => window.removeEventListener('leakguard-signed-out', out)
  }, [])
  const userId = user?.id
  useEffect(() => { if (userId) refresh() }, [userId, refresh])
  useEffect(() => {
    window.scrollTo(0, 0)
    document.title = TITLES[pathname] ? `${TITLES[pathname]} | LeakGuard` : 'LeakGuard'
  }, [pathname])

  const session = useMemo(() => ({ user, setUser, toast, theme, setTheme, audits, refresh }), [user, toast, theme, setTheme, audits, refresh])
  const gate = !ready ? <p className="loading" role="status">Opening LeakGuard…</p> : user ? <Outlet /> : <Navigate to="/login" replace state={{ from: pathname + search }} />

  return (
    <SessionContext.Provider value={session}>
      {offline && <p className="error" role="alert">{offline}</p>}
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/login" element={ready && user && !user.guest ? <GoBack /> : <Auth key="in" mode="login" />} />
        <Route path="/register" element={ready && user && !user.guest ? <GoBack /> : <Auth key="up" mode="register" />} />
        <Route element={gate}>
          <Route path="/app/audits/:id/report" element={<Report />} />
          <Route path="/app" element={<Shell />}>
            <Route index element={<Home />} />
            <Route path="new" element={<NewAudit />} />
            <Route path="audits" element={<Audits />} />
            <Route path="audits/:id" element={<AuditPage />} />
            <Route path="compare" element={<Compare />} />
            <Route path="split" element={<SplitCheck />} />
            <Route path="learn" element={<Learn />} />
            <Route path="case-study" element={<CaseStudy />} />
            <Route path="profile" element={<Profile />} />
          </Route>
        </Route>
        <Route path="*" element={<Navigate to={user ? '/app' : '/'} replace />} />
      </Routes>
      <div className="toasts" aria-live="polite">{notes.map((n) => <p key={n.id} className={n.bad ? 'bad' : ''}>{n.text}</p>)}</div>
    </SessionContext.Provider>
  )
}
