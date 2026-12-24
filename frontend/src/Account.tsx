import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { call } from './api'

type User = { email: string; name: string; picture: string; goal: number }
const guest: User = { email: '', name: 'Guest', picture: '', goal: 180 }
const Ctx = createContext<User & { save: (u: User) => Promise<void> }>({ ...guest, save: async () => {} })
export const useUser = () => useContext(Ctx)
const KEYS = ['fm-planner-v1', 'fm-journal-v1', 'fm-session-notes-v1', 'fm-limits-v1']

export function AuthGate({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [clientId, setClientId] = useState('')
  const [error, setError] = useState('')
  const button = useRef<HTMLDivElement>(null)

  const load = async () => {
    // Clear browser-local copies first so one Google account never inherits
    // planner/journal data left behind by another account on this browser.
    KEYS.forEach((key) => localStorage.removeItem(key))
    const saved = await call<Record<string, string>>('/api/state')
    Object.entries(saved).forEach(([k, v]) => { if (KEYS.includes(k)) localStorage.setItem(k, v) })
    setUser(await call<User>('/api/profile'))
  }

  useEffect(() => {
    call<{ client_id: string }>('/api/auth/config').then(({ client_id }) => {
      if (!client_id || localStorage.getItem('fm-token')) return load()
      setClientId(client_id)
    }).catch(() => setError('Cannot reach the backend. Start it, then reload.'))
  }, [])

  useEffect(() => {
    if (!clientId) return
    let cancelled = false
    const script = document.createElement('script')
    script.src = 'https://accounts.google.com/gsi/client'
    script.async = true
    script.id = 'focusmirror-google-identity'
    script.onerror = () => { if (!cancelled) setError('Google sign-in could not load. Check your connection, then reload.') }
    script.onload = () => {
      if (cancelled || !button.current) return
      const google = (window as any).google.accounts.id
      google.initialize({ client_id: clientId, callback: async ({ credential }: { credential: string }) => {
        try {
          const { token } = await call<{ token: string }>('/api/auth/google', { method: 'POST', body: JSON.stringify({ credential }) })
          localStorage.setItem('fm-token', token)
          await load()
        } catch (e) { setError(String(e)) }
      } })
      google.renderButton(button.current, { theme: 'outline', size: 'large', width: 280 })
    }
    document.head.appendChild(script)
    return () => { cancelled = true; script.remove(); button.current?.replaceChildren() }
  }, [clientId])

  // Save planner, journal, notes and limits to the account whenever they change
  useEffect(() => {
    if (!user) return
    let last = ''
    const timer = window.setInterval(() => {
      const values = Object.fromEntries(KEYS.flatMap((k) => { const v = localStorage.getItem(k); return v ? [[k, v]] : [] }))
      const next = JSON.stringify(values)
      if (next !== last) call('/api/state', { method: 'PUT', body: next }).then(() => { last = next }).catch(() => undefined)
    }, 2000)
    return () => window.clearInterval(timer)
  }, [user])

  const save = async (u: User) => setUser(await call<User>('/api/profile', { method: 'PUT', body: JSON.stringify(u) }))

  if (user) return <Ctx.Provider value={{ ...user, save }}>{children}</Ctx.Provider>
  return (
    <main className="grid min-h-screen place-items-center p-6">
      <div className="card w-full max-w-sm p-8 text-center">
        <h1 className="text-2xl font-bold">Focus Mirror</h1>
        <p className="section-subtitle mb-6">Sign in to keep your study history with your account.</p>
        <div ref={button} className="flex justify-center" />
        {error && <p className="mt-4 text-sm text-red-500">{error}</p>}
      </div>
    </main>
  )
}

export function ProfileCard() {
  const user = useUser()
  const [open, setOpen] = useState(false)
  const [name, setName] = useState(user.name)
  const [goal, setGoal] = useState(user.goal)
  const signOut = async () => {
    await call('/api/state', { method: 'PUT', body: JSON.stringify(Object.fromEntries(KEYS.map((k) => [k, localStorage.getItem(k) || (k.includes('notes') || k.includes('limits') ? '{}' : '[]')]))) })
    await call('/api/auth/logout', { method: 'POST' })
    ;[...KEYS, 'fm-token'].forEach((k) => localStorage.removeItem(k))
    location.reload()
  }
  const field = 'mt-1 w-full rounded-lg border border-slate-200 bg-transparent px-2 py-1.5 text-sm dark:border-slate-700'
  return (
    <div className="border-t border-slate-200 px-5 py-4 dark:border-slate-800">
      <button className="flex w-full items-center gap-3 text-left" onClick={() => setOpen(!open)}>
        {user.picture ? <img src={user.picture} alt="" referrerPolicy="no-referrer" className="size-10 rounded-full" />
          : <span className="grid size-10 place-items-center rounded-full bg-violet-600 font-bold text-white">{user.name[0]}</span>}
        <span className="min-w-0"><span className="block truncate text-sm font-semibold">{user.name}</span>
          <span className="block truncate text-xs text-slate-500">{user.email || 'Local profile'}</span></span>
      </button>
      {open && (
        <div className="mt-3 space-y-2 text-xs">
          <label className="block">Name<input className={field} value={name} onChange={(e) => setName(e.target.value)} /></label>
          <label className="block">Daily goal (minutes)<input type="number" min={10} max={960} className={field} value={goal} onChange={(e) => setGoal(Number(e.target.value))} /></label>
          <button className="primary-button" onClick={() => user.save({ ...user, name, goal }).then(() => setOpen(false))}>Save profile</button>
          {!user.email && <p className="text-amber-600">Google sign-in is off. Add GOOGLE_CLIENT_ID to backend/.env and restart the backend.</p>}
          {user.email && <button className="font-semibold text-violet-600" onClick={signOut}>Sign out</button>}
        </div>
      )}
    </div>
  )
}
