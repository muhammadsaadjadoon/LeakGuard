import { useState, type FormEvent } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { api } from '../api'
import Password from '../components/Password'
import Stream from '../components/Stream'
import { useSession } from '../session'
import { useGuest } from './Landing'

export default function Auth({ mode }: { mode: 'login' | 'register' }) {
  const { user, setUser, toast } = useSession()
  const { state } = useLocation()
  const guest = useGuest()
  const [f, setF] = useState({ name: '', email: '', password: '' })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const up = mode === 'register'
  const send = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true); setError('')
    try {
      const r = up ? await api.register(f.name, f.email, f.password) : await api.login(f.email, f.password)
      setUser(r.user)
      if (up) toast(user?.guest ? 'Account created. Your audits are safe.' : 'Account created')
    } catch (x) { setError((x as Error).message); setBusy(false) }
  }
  return (
    <div className="auth night">
      <div className="auth-show"><Stream count={9000} /><Link to="/" className="brand"><img src="/logo.svg" alt="" width="38" height="38" />LeakGuard</Link><p>If it knows the future, it is not a prediction.</p></div>
      <main className="auth-form">
        <form onSubmit={(e) => void send(e)}>
          <div><h1>{up ? 'Create your account' : 'Welcome back'}</h1><p className="muted">{up ? <>Already have one? <Link to="/login" state={state}>Sign in</Link></> : <>New here? <Link to="/register" state={state}>Create an account</Link></>}</p></div>
          {error && <p className="error" role="alert">{error}</p>}
          {up && <label className="field">Name<input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoComplete="name" maxLength={80} required /></label>}
          <label className="field">Email<input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} autoComplete="email" required /></label>
          <Password label="Password" value={f.password} onChange={(password) => setF({ ...f, password })} auto={up ? 'new-password' : 'current-password'} help={up ? 'At least 8 characters.' : undefined} />
          <button className="btn" disabled={busy}>{busy ? 'One moment…' : up ? 'Create account' : 'Sign in'}</button>
          {!user && <><span className="or">or</span><button type="button" className="btn quiet" onClick={() => void guest.start()} disabled={guest.busy}>Continue as a guest</button></>}
        </form>
      </main>
    </div>
  )
}
