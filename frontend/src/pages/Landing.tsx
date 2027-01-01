import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '../api'
import { CHECK_NAMES } from '../components/Columns'
import { LeakMap } from '../components/charts'
import Stream from '../components/Stream'
import { Count, VerdictTag } from '../components/ui'
import { DEMO } from '../demo'
import { useSession } from '../session'

const CHECKS: [string, string][] = [
  ['availability', 'You say when each column is filled in. Anything that comes after the prediction is out.'],
  ['single_power', 'If one column alone gets almost everything right, it probably contains the answer.'],
  ['pure_values', 'Some values only ever appear with one outcome. That is the outcome in disguise.'],
  ['missing_signal', 'A cell that is only filled in after something happened tells you that it happened.'],
  ['frozen_average', 'An average over the whole table already knows how the future turned out.'],
  ['dated_later', 'A date after the prediction cannot be known at the time of the prediction.'],
  ['id_like', 'Row numbers and IDs help a model memorise, not learn.'],
]

export function useGuest() {
  const { user, setUser, toast } = useSession()
  const navigate = useNavigate()
  const [busy, setBusy] = useState(false)
  const start = async () => {
    if (user) return navigate('/app')
    setBusy(true)
    try { setUser((await api.guest()).user); navigate('/app') } catch (e) { toast((e as Error).message, true) }
    setBusy(false)
  }
  return { start, busy }
}

export default function Landing() {
  const { user } = useSession()
  const { start, busy } = useGuest()
  return (
    <div className="land night">
      <header className="land-nav"><div className="land-wrap">
        <Link to="/" className="brand"><img src="/logo.svg" alt="" width="40" height="40" />LeakGuard</Link>
        <nav aria-label="Account">{user ? <Link className="btn small" to="/app">Open workspace</Link> : <><Link to="/login">Sign in</Link><Link className="btn small" to="/register">Create account</Link></>}</nav>
      </div></header>
      <main>
        <section className="land-hero">
          <Stream shift={[0.36, -0.02]} />
          <div className="land-wrap"><div className="land-copy">
            <h1>Catch your model cheating</h1>
            <p>A model that sees the future looks perfect in testing and fails in real life. Upload your data. LeakGuard finds the columns that give the answer away, shows you the honest score, and hands you clean data and code.</p>
            <div className="land-cta">
              <Link className="btn" to={user ? '/app/new' : '/register'}>Start an audit</Link>
              <button className="btn quiet" onClick={() => void start()} disabled={busy}>{user ? 'Open workspace' : 'Try it without an account'}</button>
            </div>
            <ul className="land-legend"><li><i style={{ background: '#7a6bff' }} />Your raw data</li><li><i style={{ background: '#ff4d6b' }} />Leaks, exposed at the gate</li><li><i style={{ background: '#4fdcef' }} />Data you can trust</li></ul>
          </div></div>
        </section>

        <section className="block land-wrap" aria-labelledby="l1">
          <div className="lead"><h2 id="l1">A perfect score is a warning</h2><p>We trained a model on 150,000 real bank complaints to predict who gets their money back. These are its real scores, where 0.5 is a coin flip and 1.0 is perfect.</p></div>
          <div className="trio">
            <div className="bad"><h3>In testing</h3><b><Count to={1} digits={3} /></b><p>Everyone celebrates.</p></div>
            <div className="bad"><h3>In real use</h3><b><Count to={0.5} digits={3} /></b><p>The columns it relied on are still empty.</p></div>
            <div className="good"><h3>After LeakGuard</h3><b><Count to={0.827} digits={3} /></b><p>Lower on paper. True on 60,014 complaints it had never seen.</p></div>
          </div>
        </section>

        <section className="block land-wrap" aria-labelledby="l2">
          <div className="map-demo">
            <LeakMap columns={DEMO} target="churned" metric="AUC" />
            <div className="lead">
              <h2 id="l2">See the leaks at a glance</h2>
              <p>Every column circles your target. The closer it is, the better it predicts the target alone.</p>
              <ul>
                <li><VerdictTag verdict="leak" /><span>Contains the answer, or is filled in too late.</span></li>
                <li><VerdictTag verdict="review" /><span>Strong or strange. You decide.</span></li>
                <li><VerdictTag verdict="clean" /><span>Safe to train on.</span></li>
              </ul>
            </div>
          </div>
        </section>

        <section className="block land-wrap" aria-labelledby="l3">
          <div className="lead"><h2 id="l3">From file to fixed in four steps</h2></div>
          <ol className="steps">
            <li><h3>Upload your table</h3><p>CSV, Excel or Parquet. Predict a yes or no, a class, or a number.</p></li>
            <li><h3>Say what you know</h3><p>Pick the target and mark the columns that are filled in later.</p></li>
            <li><h3>Read the verdict</h3><p>Seven checks and four trained models show what is real.</p></li>
            <li><h3>Leave with the fix</h3><p>Switch columns on and off, then download clean data, a Python script and a report.</p></li>
          </ol>
        </section>

        <section className="block land-wrap" aria-labelledby="l4">
          <div className="lead"><h2 id="l4">Seven checks on every column</h2></div>
          <dl className="check-list">{CHECKS.map(([k, t]) => <div key={k}><dt>{CHECK_NAMES[k]}</dt><dd>{t}</dd></div>)}</dl>
        </section>

        <div className="land-wrap"><section className="last-call" aria-labelledby="l5">
          <img src="/logo.svg" alt="" width="86" height="86" />
          <h2 id="l5">Is your score real?</h2><p>Three sample datasets are ready if you want to look around first.</p>
          <div className="row"><Link className="btn" to={user ? '/app/new' : '/register'}>Start an audit</Link>{!user && <button className="btn quiet" onClick={() => void start()} disabled={busy}>Try it without an account</button>}</div>
        </section></div>
      </main>
      <footer className="land-wrap land-foot">
        <span>Designed and built by Muhammad Saad Jadoon</span>
        <nav aria-label="Author"><a href="https://github.com/muhammadsaadjadoon">GitHub</a><a href="https://www.linkedin.com/in/muhammad-saad-jadoon/">LinkedIn</a><a href="https://muhammadsaadjadoon.netlify.app">Portfolio</a></nav>
      </footer>
    </div>
  )
}
