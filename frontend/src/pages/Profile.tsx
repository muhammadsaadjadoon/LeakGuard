import { useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api, plural } from '../api'
import Password from '../components/Password'
import { Avatar, Dialog, Segmented } from '../components/ui'
import { useSession } from '../session'

/** Cut the picture to a small square in the browser, so only a small file is sent. */
async function square(file: File): Promise<string> {
  const img = await createImageBitmap(file)
  const n = Math.min(img.width, img.height), c = document.createElement('canvas')
  c.width = c.height = 320
  c.getContext('2d')!.drawImage(img, (img.width - n) / 2, Math.max(0, (img.height - n) / 5), n, n, 0, 0, 320, 320)
  return c.toDataURL('image/jpeg', 0.88)
}

export default function Profile() {
  const { user, setUser, toast, theme, setTheme, audits } = useSession()
  const navigate = useNavigate()
  const file = useRef<HTMLInputElement>(null)
  const [name, setName] = useState(user?.name ?? '')
  const [role, setRole] = useState(user?.role ?? '')
  const [pw, setPw] = useState({ current: '', next: '' })
  const [pwError, setPwError] = useState('')
  const [leaving, setLeaving] = useState(false)
  const [confirm, setConfirm] = useState('')
  if (!user) return null
  const save = async (body: { name?: string; role?: string; avatar?: string }, text: string) => { try { setUser((await api.profile(body)).user); toast(text) } catch (e) { toast((e as Error).message, true) } }
  const picture = async (f: File | undefined) => {
    if (!f) return
    let url = ''
    try { url = await square(f) } catch { toast('This picture could not be read. Choose a PNG or JPG.', true); return }
    await save({ avatar: url }, 'Picture saved')
  }
  const password = async (e: FormEvent) => {
    e.preventDefault(); setPwError('')
    try { await api.password(pw.current, pw.next); setPw({ current: '', next: '' }); toast('Password changed. Other devices were signed out.') } catch (x) { setPwError((x as Error).message) }
  }
  const remove = async () => { try { await api.deleteAccount(confirm); navigate('/'); setUser(null); toast('Your account and files were deleted') } catch (e) { toast((e as Error).message, true) } }
  return (
    <>
      <div className="head"><div><h1>Profile</h1></div></div>
      <section className="panel profile-top" style={{ display: 'flex' }} aria-label="You"><Avatar user={user} size={112} />
        <div><h2>{user.name}</h2><p className="muted">{user.guest ? 'Guest workspace' : [user.role, user.email].filter(Boolean).join(', ')}</p><p className="muted small">{plural(audits, 'audit')} since {new Date(user.since).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}</p>
          <div className="row"><button className="btn quiet small" onClick={() => file.current?.click()}>{user.avatar ? 'Change picture' : 'Add a picture'}</button>{user.avatar && <button className="btn quiet small" onClick={() => void save({ avatar: '' }, 'Picture removed')}>Remove picture</button>}</div>
          <input ref={file} type="file" hidden data-testid="avatar" accept="image/png,image/jpeg,image/webp" onChange={(e) => { void picture(e.target.files?.[0]); e.target.value = '' }} /></div></section>
      <div className="two">
        <section className="panel" aria-labelledby="p-d"><h2 id="p-d">About you</h2><form className="stack" onSubmit={(e) => { e.preventDefault(); void save({ name, role }, 'Profile saved') }}>
          <label className="field">Name<input value={name} maxLength={80} required onChange={(e) => setName(e.target.value)} /></label><label className="field">Role<input value={role} maxLength={80} placeholder="Such as AI Engineer" onChange={(e) => setRole(e.target.value)} /><small>Shown in the sidebar.</small></label><button className="btn" disabled={!name.trim() || (name === user.name && role === user.role)}>Save profile</button></form></section>
        {user.guest ? <section className="panel" aria-labelledby="p-g"><h2 id="p-g">Keep your work</h2><p className="muted">A guest workspace is deleted after three days. Create an account and everything here stays.</p><Link className="btn" to="/register">Create account</Link></section>
          : <section className="panel" aria-labelledby="p-p"><h2 id="p-p">Password</h2><form className="stack" onSubmit={(e) => void password(e)}>{pwError && <p className="error" role="alert">{pwError}</p>}<Password label="Current password" value={pw.current} onChange={(current) => setPw({ ...pw, current })} auto="current-password" /><Password label="New password" value={pw.next} onChange={(next) => setPw({ ...pw, next })} auto="new-password" help="At least 8 characters." /><button className="btn" disabled={!pw.current || !pw.next}>Change password</button></form></section>}
        <section className="panel" aria-labelledby="p-t"><h2 id="p-t">Appearance</h2><div><Segmented label="Theme" value={theme} onChange={setTheme} options={[{ value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }]} /></div></section>
        <section className="panel" aria-labelledby="p-x"><h2 id="p-x">Delete account</h2><p className="muted">Removes your profile, audits and uploaded files from this computer.</p><button className="btn danger" onClick={() => setLeaving(true)}>Delete account</button></section>
      </div>
      {leaving && <Dialog title="Delete account" onClose={() => setLeaving(false)}><h2>Delete everything?</h2><p className="muted">{plural(audits, 'audit')} and all uploaded files are removed. This cannot be undone.</p>{!user.guest && <Password label="Your password" value={confirm} onChange={setConfirm} auto="current-password" />}<button className="btn danger" disabled={!user.guest && !confirm} onClick={() => void remove()}>Delete account</button></Dialog>}
    </>
  )
}
