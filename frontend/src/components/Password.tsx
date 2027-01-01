import { useState } from 'react'
import { Eye, EyeOff } from 'lucide-react'

export default function Password({ label, value, onChange, auto, help }: { label: string; value: string; onChange: (v: string) => void; auto: 'current-password' | 'new-password'; help?: string }) {
  const [show, setShow] = useState(false)
  return (
    <div className="field"><label htmlFor={`pw-${label}`}>{label}</label>
      <div className="password">
        <input id={`pw-${label}`} type={show ? 'text' : 'password'} value={value} onChange={(e) => onChange(e.target.value)} autoComplete={auto} minLength={auto === 'new-password' ? 8 : undefined} maxLength={200} required />
        <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? 'Hide password' : 'Show password'}>{show ? <EyeOff size={18} /> : <Eye size={18} />}</button>
      </div>{help && <small>{help}</small>}
    </div>
  )
}
