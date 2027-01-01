import { useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { BookOpen, FlaskConical, FolderOpen, GitCompareArrows, House, LogOut, Menu, Moon, Plus, Sun, UserRound, X } from 'lucide-react'
import { api } from '../api'
import { useSession } from '../session'
import { Avatar } from './ui'

export default function Shell() {
  const { user, setUser, theme, setTheme, audits, toast } = useSession()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const [openAt, setOpenAt] = useState('')
  const open = openAt === pathname  // the menu closes by itself on every new page
  if (!user) return null
  const leave = async () => {
    if (user.guest && audits > 0 && !window.confirm('You are a guest. If you leave now, your audits are lost. Create an account to keep them. Leave anyway?')) return
    try { await api.logout() } catch (e) { toast((e as Error).message, true); return }
    navigate('/')
    setUser(null)
  }
  const item = (to: string, label: string, Icon: typeof House, count?: number, end = true) => (
    <NavLink to={to} end={end}><Icon size={19} aria-hidden /><span>{label}</span>{!!count && <span className="count">{count}</span>}</NavLink>
  )
  return (
    <div className="app">
      <a className="skip" href="#main">Skip to content</a>
      <aside className={`side ${open ? 'open' : ''}`}>
        <div className="side-in">
          <div className="side-top">
            <Link to="/app" className="brand"><img src="/logo.svg" alt="" width="36" height="36" />LeakGuard</Link>
            <button className="icon-btn theme-btn" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} aria-label={theme === 'dark' ? 'Use light theme' : 'Use dark theme'}>{theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}</button>
            <button className="icon-btn menu-btn" onClick={() => setOpenAt(open ? '' : pathname)} aria-expanded={open} aria-label={open ? 'Close menu' : 'Open menu'}>{open ? <X size={19} /> : <Menu size={19} />}</button>
          </div>
          <Link to="/app/new" className="btn fold"><Plus size={18} aria-hidden />New audit</Link>
          <nav aria-label="Main" className="fold">
            <h2>Workspace</h2>
            {item('/app', 'Home', House)}
            {item('/app/audits', 'Audits', FolderOpen, audits, false)}
            {item('/app/split', 'Split checker', GitCompareArrows)}
            <h2>Learn</h2>
            {item('/app/learn', 'Leak library', BookOpen)}
            {item('/app/case-study', 'Case study', FlaskConical)}
            <h2>Account</h2>
            {item('/app/profile', 'Profile', UserRound)}
          </nav>
          <div className="me-card fold">
            <Link to="/app/profile"><Avatar user={user} /><span><span>{user.name}</span><small>{user.guest ? 'Guest workspace' : user.role || user.email}</small></span></Link>
            <button className="icon-btn" onClick={() => void leave()} aria-label="Sign out"><LogOut size={17} /></button>
          </div>
        </div>
      </aside>
      <div className="main">
        <main id="main" tabIndex={-1}>
          {user.guest && pathname !== '/app' && <div className="guest"><span>You are working as a guest. Your audits are deleted after three days.</span><Link className="btn small" to="/register">Create account and keep them</Link></div>}
          <Outlet />
        </main>
      </div>
    </div>
  )
}
