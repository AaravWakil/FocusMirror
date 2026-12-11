import { useEffect, useRef, useState } from 'react'
import { api, WS_BASE, type DashboardData, type ApiSession } from './api'
import {
  Activity,
  BarChart3,
  Bell,
  BookOpen,
  Brain,
  Camera,
  Check,
  ChevronRight,
  CirclePause,
  Clock3,
  Download,
  Focus,
  Image,
  Palette,
  Pause,
  PlayCircle,
  Globe,
  Monitor,
  Gamepad2,
  Lightbulb,
  Menu,
  MoreHorizontal,
  Moon,
  Play,
  RefreshCw,
  Sparkles,
  Sun,
  Target,
  TimerReset,
  Trash2,
  Video,
  VideoOff,
  X,
  Zap,
} from 'lucide-react'


type Session = {
  subject: string
  task: string
  time: string
  duration: string
  score: number
  color: string
}

function sessionFromApi(row: ApiSession): Session {
  const date = new Date(row.started_at)
  const time = Number.isNaN(date.getTime()) ? row.started_at : new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(date)
  const minutes = Number(row.duration_minutes || 0)
  const duration = minutes >= 60 ? `${Math.floor(minutes / 60)}h ${Math.round(minutes % 60)}m` : `${Math.round(minutes)} min`
  const score = row.focus_percentage ?? (row.focus_rating ? row.focus_rating * 20 : 0)
  return { subject: row.subject || 'Study', task: row.task || 'Focus session', time, duration, score: Math.round(score), color: 'violet' }
}

function formatTime(totalSeconds: number) {
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}

export default function App() {
  const [darkMode, setDarkMode] = useState(() => {
    const saved = window.localStorage.getItem('focus-mirror-theme')
    return saved ? saved === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches
  })
  const [accent, setAccent] = useState(() => window.localStorage.getItem('focus-mirror-accent') || 'violet')
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [sessionActive, setSessionActive] = useState(false)
  const [sessionPaused, setSessionPaused] = useState(false)
  const [elapsed, setElapsed] = useState(0)
  const [activityUsage, setActivityUsage] = useState<{source:'website'|'app';name:string;seconds:number}[]>([])
  const [task, setTask] = useState('Review calculus chapter 6')
  const [selectedDay, setSelectedDay] = useState(() => new Intl.DateTimeFormat('en', { weekday: 'short' }).format(new Date()))
  const [period, setPeriod] = useState<'week' | 'month'>('week')
  const [sessions, setSessions] = useState<Session[]>([])
  const [dashboard, setDashboard] = useState<DashboardData | null>(null)
  const [apiError, setApiError] = useState('')
  const [sessionStartedAt, setSessionStartedAt] = useState<string | null>(null)
  const [showAllSessions, setShowAllSessions] = useState(false)
  const [notificationsOpen, setNotificationsOpen] = useState(false)
  const [profileOpen, setProfileOpen] = useState(false)
  const [environment, setEnvironment] = useState({ lux: 0, movement: 'No reading', updated: 'not yet updated' })

  useEffect(() => {
    if (!sessionActive || sessionPaused) return
    const timer = window.setInterval(() => setElapsed((value) => value + 1), 1000)
    return () => window.clearInterval(timer)
  }, [sessionActive, sessionPaused])

  const refreshDashboard = async (selectedPeriod: 'week' | 'month' = period) => {
    try {
      const data = await api.dashboard(selectedPeriod)
      setDashboard(data)
      setSessions(data.recent_sessions.map(sessionFromApi))
      if (data.environment) {
        setEnvironment({
          lux: Number(data.environment.lux || 0),
          movement: data.environment.motion === null ? 'Unavailable' : data.environment.motion ? 'Detected' : 'Low',
          updated: new Date(data.environment.recorded_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }),
        })
      }
      setApiError('')
    } catch (error) {
      setApiError(error instanceof Error ? error.message : 'Could not connect to the Python backend')
    }
  }

  useEffect(() => {
    refreshDashboard(period)
    const poll = window.setInterval(() => refreshDashboard(period), 15000)
    return () => window.clearInterval(poll)
  }, [period])

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode)
    document.documentElement.dataset.accent = accent
    window.localStorage.setItem('focus-mirror-theme', darkMode ? 'dark' : 'light')
    window.localStorage.setItem('focus-mirror-accent', accent)
  }, [darkMode, accent])

  useEffect(() => {
    if (!sessionActive || sessionPaused) return
    const collect = async () => {
      try {
        const usage = await api.activitySummary(7, true)
        setActivityUsage(usage)
      } catch { /* activity monitoring is optional */ }
    }
    collect()
    const interval = window.setInterval(collect, 10000)
    return () => window.clearInterval(interval)
  }, [sessionActive, sessionPaused])

  useEffect(() => {
    api.activitySummary(7, true).then(setActivityUsage).catch(() => undefined)
    const poll = window.setInterval(() => api.activitySummary(7, true).then(setActivityUsage).catch(() => undefined), 15000)
    return () => window.clearInterval(poll)
  }, [])

  const startSession = () => {
    setSessionStartedAt(new Date().toISOString())
    setElapsed(0)
    setSessionPaused(false)
    setSessionActive(true)
    api.trackingState('active').catch(() => undefined)
    document.querySelector('#overview')?.scrollIntoView({ behavior: 'smooth' })
  }

  const pauseSession = async () => {
    const nextPaused = !sessionPaused
    setSessionPaused(nextPaused)
    try { await api.trackingState(nextPaused ? 'paused' : 'active') } catch { /* backend status will retry on next session */ }
  }

  const endSession = async () => {
    const endedAt = new Date().toISOString()
    api.trackingState('stopped').catch(() => undefined)
    if (elapsed > 0 && sessionStartedAt) {
      try {
        await api.createSession({
          subject: 'Personal study',
          task: task.trim() || 'Untitled focus session',
          started_at: sessionStartedAt,
          ended_at: endedAt,
          focus_rating: null,
          completed: false,
          notes: '',
          duration_minutes: elapsed / 60,
        })
        await refreshDashboard()
      } catch (error) {
        setApiError(error instanceof Error ? error.message : 'Could not save the study session')
      }
    }
    setSessionActive(false)
    setSessionPaused(false)
    setSessionStartedAt(null)
    setElapsed(0)
  }

  const refreshEnvironment = async () => {
    try {
      const reading = await api.environment()
      setEnvironment({
        lux: reading.lux,
        movement: reading.motion === null ? 'Unavailable' : reading.motion ? 'Detected' : 'Low',
        updated: 'just now',
      })
      await refreshDashboard()
    } catch (error) {
      setApiError(error instanceof Error ? error.message : 'Could not read environment sensors')
    }
  }

  const weekData = dashboard?.daily?.length ? dashboard.daily.map((item) => ({
    day: item.day, focus: item.focus, hours: `${Math.floor(item.focus_minutes / 60)}h ${Math.round(item.focus_minutes % 60)}m`,
  })) : []

  return (
    <div className="min-h-screen bg-[#f5f7fb] text-slate-950 transition-colors duration-300 dark:bg-[#090b10] dark:text-slate-100">
      <aside className={`sidebar ${menuOpen ? 'sidebar-open' : ''}`}>
        <div className="flex h-full flex-col">
          <div className="flex h-20 items-center justify-between px-6">
            <a href="#overview" className="flex items-center gap-3" aria-label="Focus Mirror home">
              <span className="grid size-10 place-items-center rounded-xl bg-violet-600 text-white shadow-lg shadow-violet-200">
                <Focus size={22} strokeWidth={2.4} />
              </span>
              <span className="text-lg font-bold tracking-[-0.03em]">Focus Mirror</span>
            </a>
            <button className="icon-button lg:hidden" onClick={() => setMenuOpen(false)} aria-label="Close menu">
              <X size={20} />
            </button>
          </div>

          <nav className="mt-4 space-y-1.5 px-4" aria-label="Primary navigation">
            <NavLink icon={<Activity />} label="Overview" href="#overview" active />
            <NavLink icon={<TimerReset />} label="Focus sessions" href="#sessions" />
            <NavLink icon={<Video />} label="Webcam & breaks" href="#webcam" />
            <NavLink icon={<Monitor />} label="Websites & apps" href="#activity" />
            <NavLink icon={<Lightbulb />} label="Environment" href="#environment" />
            <NavLink icon={<BarChart3 />} label="Insights" href="#insights" />
            <NavLink icon={<Sparkles />} label="Focus Studio" href="#focus-studio" />
          </nav>

          <div className="mx-4 mt-auto mb-5 rounded-2xl border border-violet-100 bg-violet-50 p-4 dark:border-violet-500/20 dark:bg-violet-500/10">
            <div className="mb-3 grid size-9 place-items-center rounded-xl bg-white text-violet-600 shadow-sm dark:bg-violet-500/15 dark:text-violet-300">
              <Sparkles size={18} />
            </div>
            <p className="text-sm font-semibold">Build a focus habit</p>
            <p className="mt-1 text-xs leading-5 text-slate-500">Track sessions to understand your study rhythm.</p>
            <a href="#insights" className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-violet-700">
              View insights <ChevronRight size={14} />
            </a>
          </div>

          <div className="relative flex items-center gap-3 border-t border-slate-200 px-5 py-5 dark:border-slate-800">
            <div className="grid size-10 place-items-center rounded-full bg-slate-900 text-xs font-bold text-white dark:bg-violet-600">FM</div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold">Your workspace</p>
              <p className="truncate text-xs text-slate-500">Local profile</p>
            </div>
            <button onClick={() => setProfileOpen((open) => !open)} className="grid size-8 place-items-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200" aria-label="Account options">
              <MoreHorizontal size={18} />
            </button>
            {profileOpen && (
              <div className="absolute right-4 bottom-16 z-50 w-52 rounded-xl border border-slate-200 bg-white p-2 text-sm shadow-xl dark:border-slate-700 dark:bg-slate-900">
                <p className="px-3 py-2 text-xs font-semibold text-slate-400">ACCOUNT</p>
                <button className="w-full rounded-lg px-3 py-2 text-left font-medium hover:bg-slate-50 dark:hover:bg-slate-800" onClick={() => { setProfileOpen(false); document.querySelector('#sessions')?.scrollIntoView() }}>View session history</button>
                <button className="w-full rounded-lg px-3 py-2 text-left font-medium hover:bg-slate-50 dark:hover:bg-slate-800" onClick={() => setProfileOpen(false)}>Close menu</button>
              </div>
            )}
          </div>
        </div>
      </aside>

      {menuOpen && <button className="fixed inset-0 z-30 bg-slate-950/30 backdrop-blur-sm lg:hidden" onClick={() => setMenuOpen(false)} aria-label="Close navigation" />}

      <main className="lg:pl-[260px]">
        <header className="sticky top-0 z-20 flex h-20 items-center justify-between border-b border-slate-200/80 bg-[#f5f7fb]/90 px-5 backdrop-blur-xl transition-colors duration-300 sm:px-8 lg:px-10 dark:border-slate-800 dark:bg-[#090b10]/90">
          <button className="icon-button lg:hidden" onClick={() => setMenuOpen(true)} aria-label="Open menu">
            <Menu size={20} />
          </button>
          <div className="hidden sm:block">
            <p className="text-sm font-medium text-slate-500">{new Intl.DateTimeFormat('en', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date())}</p>
          </div>
          <div className="ml-auto flex items-center gap-3">
            <button className="theme-toggle" onClick={() => setDarkMode((dark) => !dark)} aria-label={`Switch to ${darkMode ? 'light' : 'dark'} theme`} aria-pressed={darkMode}>
              <span className={`theme-toggle-thumb ${darkMode ? 'translate-x-7' : 'translate-x-0'}`}>
                {darkMode ? <Moon size={14} /> : <Sun size={14} />}
              </span>
              <Sun size={14} className="absolute left-2 text-amber-500" />
              <Moon size={14} className="absolute right-2 text-slate-500 dark:text-slate-300" />
            </button>
            <div className="relative">
              <button className="icon-button" onClick={() => setPaletteOpen((open) => !open)} aria-label="Choose colour scheme" title="Colour scheme"><Palette size={18} /></button>
              {paletteOpen && <div className="absolute right-0 top-12 z-50 w-48 rounded-xl border border-slate-200 bg-white p-2 shadow-xl dark:border-slate-700 dark:bg-slate-900">
                <p className="px-2 py-1 text-xs font-bold text-slate-400">COLOUR SCHEMES</p>
                {[['violet','Violet'],['blue','Ocean blue'],['emerald','Forest'],['rose','Rose'],['amber','Sunset'],['cyan','Aqua']].map(([key,label]) => <button key={key} onClick={() => {setAccent(key);setPaletteOpen(false)}} className={`flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-sm hover:bg-slate-50 dark:hover:bg-slate-800 ${accent===key?'font-bold':''}`}><span className={`size-3 rounded-full accent-dot-${key}`} />{label}{accent===key?' ✓':''}</button>)}
              </div>}
            </div>
            <button className="icon-button relative" onClick={() => setNotificationsOpen((open) => !open)} aria-label="Notifications" aria-expanded={notificationsOpen}>
              <Bell size={19} />
              <span className="absolute top-2.5 right-2.5 size-1.5 rounded-full bg-violet-600 ring-2 ring-white" />
            </button>
            {notificationsOpen && (
              <div className="absolute top-16 right-5 z-50 w-[min(22rem,calc(100vw-2.5rem))] rounded-2xl border border-slate-200 bg-white p-3 shadow-xl sm:right-8 dark:border-slate-700 dark:bg-slate-900">
                <div className="flex items-center justify-between px-2 py-1">
                  <p className="text-sm font-bold">Notifications</p>
                  <button onClick={() => setNotificationsOpen(false)} className="text-xs font-semibold text-violet-600">Mark as read</button>
                </div>
                <div className="mt-2 rounded-xl bg-violet-50 p-3 dark:bg-violet-500/10">
                  <p className="text-sm font-semibold">Focus Mirror is ready</p>
                  <p className="mt-1 text-xs leading-5 text-slate-500">Start a session to begin collecting your focus history.</p>
                </div>
              </div>
            )}
            <button className="primary-button" onClick={startSession} disabled={sessionActive}>
              <Play size={16} fill="currentColor" />
              <span className="hidden sm:inline">{sessionActive ? 'Session active' : 'Start focus session'}</span>
              <span className="sm:hidden">{sessionActive ? 'Active' : 'Start'}</span>
            </button>
          </div>
        </header>

        <div className="mx-auto max-w-[1480px] px-5 py-8 sm:px-8 lg:px-10 lg:py-10">
          {apiError && <div role="status" className="mb-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-200">Python backend: {apiError}. Start it with the instructions in README.md.</div>}

          <section id="overview" className="scroll-mt-28">
            <div className="mb-8 flex flex-col justify-between gap-4 md:flex-row md:items-end">
              <div>
                <p className="mb-2 flex items-center gap-2 text-sm font-semibold text-violet-600">
                  <Sparkles size={16} /> Welcome back
                </p>
                <h1 className="text-3xl font-bold tracking-[-0.04em] sm:text-4xl">Make today count.</h1>
                <p className="mt-2 text-sm text-slate-500 sm:text-base">A clear view of your study rhythm and environment.</p>
              </div>
              <div className="flex items-center gap-2">
                <button onClick={() => refreshDashboard()} className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 shadow-sm hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300" aria-label="Refresh dashboard"><RefreshCw size={14} /> Refresh</button>
                <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white p-1 text-sm shadow-sm dark:border-slate-700 dark:bg-slate-900">
                <button onClick={() => setPeriod('week')} className={`rounded-lg px-4 py-2 font-semibold transition ${period === 'week' ? 'bg-slate-900 text-white dark:bg-violet-600' : 'text-slate-500 hover:bg-slate-50 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white'}`}>This week</button>
                <button onClick={() => setPeriod('month')} className={`rounded-lg px-4 py-2 font-semibold transition ${period === 'month' ? 'bg-slate-900 text-white dark:bg-violet-600' : 'text-slate-500 hover:bg-slate-50 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white'}`}>This month</button>
                </div>
              </div>
            </div>

            {sessionActive && (
              <div className="mb-6 flex flex-col gap-4 rounded-2xl bg-slate-950 p-5 text-white shadow-xl shadow-slate-200 sm:flex-row sm:items-center dark:border dark:border-slate-700 dark:shadow-none">
                <span className="relative grid size-11 shrink-0 place-items-center rounded-full bg-emerald-400/15 text-emerald-300">
                  <span className="absolute size-3 animate-ping rounded-full bg-emerald-400/30" />
                  <Focus size={21} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold tracking-widest text-emerald-300 uppercase">{sessionPaused ? 'Session paused' : 'Focus session in progress'}</p>
                  <input value={task} onChange={(event) => setTask(event.target.value)} aria-label="Current focus task" className="mt-1 w-full bg-transparent text-base font-semibold outline-none placeholder:text-slate-500" />
                </div>
                <div className="font-mono text-2xl font-semibold tabular-nums">{formatTime(elapsed)}</div>
                <button onClick={pauseSession} className="flex h-10 items-center justify-center gap-2 rounded-xl bg-white/10 px-4 text-sm font-semibold text-white transition hover:bg-white/20">
                  {sessionPaused ? <PlayCircle size={17} /> : <Pause size={17} />} {sessionPaused ? 'Resume' : 'Pause'}
                </button>
                <button onClick={endSession} className="flex h-10 items-center justify-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold text-slate-950 transition hover:bg-slate-100 dark:bg-violet-600 dark:text-white dark:hover:bg-violet-500">
                  <CirclePause size={17} /> End session
                </button>
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <MetricCard icon={<Clock3 />} label="Focused time" value={`${Math.floor(((dashboard?.monitoring.focus_seconds || 0) + (dashboard?.study.total_hours || 0) * 3600) / 3600)}h ${Math.round((((dashboard?.monitoring.focus_seconds || 0) + (dashboard?.study.total_hours || 0) * 3600) % 3600) / 60)}m`} change={`${dashboard?.monitoring.sessions || 0} monitored`} note="Recorded in your database" tone="violet" />
              <MetricCard icon={<Brain />} label="Average focus" value={`${dashboard?.monitoring.focus_percentage ?? 0}%`} change="Live history" note="Webcam monitoring sessions" tone="blue" />
              <MetricCard icon={<Check />} label="Tasks completed" value={String(dashboard?.study.completed_tasks ?? 0)} change={`${dashboard?.study.sessions ?? 0} study sessions`} note="Marked complete when saved" tone="emerald" />
              <MetricCard icon={<Zap />} label="Current streak" value="—" change="Not calculated" note="No streak data stored yet" tone="amber" />
            </div>
          </section>

          <section id="insights" className="mt-6 grid scroll-mt-28 gap-6 xl:grid-cols-[1.65fr_1fr]">
            <div className="card p-5 sm:p-7">
              <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                <div>
                  <h2 className="section-title">Weekly focus</h2>
                  <p className="section-subtitle">Focused time and performance across your week</p>
                </div>
                <div className="flex items-center gap-2 text-sm">
                  <span className="size-2 rounded-full bg-violet-600" />
                  <span className="text-slate-500">Focus score</span>
                </div>
              </div>

              {weekData.length === 0 && <p className="mt-8 flex h-[230px] items-center justify-center text-sm text-slate-400">Your daily focus chart will appear after you complete a monitoring session.</p>}
              {weekData.length > 0 && <div className="mt-8 flex h-[230px] items-end gap-3 sm:gap-5">
                {weekData.map((item) => (
                  <button key={item.day} className="group flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-3" onClick={() => setSelectedDay(item.day)} aria-label={`${item.day}: ${item.focus}% focus, ${item.hours}`}>
                    <span className={`text-xs font-semibold transition ${selectedDay === item.day ? 'text-violet-700 opacity-100' : 'text-slate-500 opacity-0 group-hover:opacity-100'}`}>{item.focus}%</span>
                    <span className="relative flex h-[170px] w-full max-w-12 items-end overflow-hidden rounded-lg bg-slate-100 dark:bg-slate-800">
                      <span className={`w-full rounded-lg transition-all duration-500 ${selectedDay === item.day ? 'bg-violet-600 shadow-lg shadow-violet-200 dark:bg-violet-500 dark:shadow-none' : 'bg-violet-200 group-hover:bg-violet-300 dark:bg-violet-500/25 dark:group-hover:bg-violet-500/40'}`} style={{ height: `${item.focus}%` }} />
                    </span>
                    <span className={`text-xs font-semibold ${selectedDay === item.day ? 'text-slate-950 dark:text-white' : 'text-slate-400'}`}>{item.day}</span>
                  </button>
                ))}
              </div>}
              <div className="mt-6 flex items-center justify-between rounded-xl bg-slate-50 px-4 py-3 text-sm dark:bg-slate-800/70">
                <span className="text-slate-500">{selectedDay} performance</span>
                <span className="font-semibold">{weekData.find((item) => item.day === selectedDay)?.hours || 'No data'} focused</span>
              </div>
            </div>

            <div className="card flex flex-col p-5 sm:p-7">
              <div>
                <h2 className="section-title">Today’s goal</h2>
                <p className="section-subtitle">You’re closer than you think</p>
              </div>
              <div className="relative mx-auto mt-8 grid size-48 place-items-center">
                <svg className="absolute inset-0 -rotate-90" viewBox="0 0 120 120" aria-hidden="true">
                  <circle cx="60" cy="60" r="52" fill="none" stroke="currentColor" className="text-slate-100 dark:text-slate-800" strokeWidth="8" />
                  <circle cx="60" cy="60" r="52" fill="none" stroke="#7c3aed" strokeWidth="8" strokeLinecap="round" strokeDasharray="327" strokeDashoffset={327 - 327 * Math.min(1, ((dashboard?.daily?.[6]?.focus_minutes || 0) / 180))} />
                </svg>
                <div className="text-center">
                  <span className="block text-4xl font-bold tracking-[-0.05em]">{Math.round(Math.min(100, ((dashboard?.daily?.[6]?.focus_minutes || 0) / 180) * 100))}%</span>
                  <span className="mt-1 block text-xs font-medium text-slate-500">{Math.floor((dashboard?.daily?.[6]?.focus_minutes || 0) / 60)}h {Math.round((dashboard?.daily?.[6]?.focus_minutes || 0) % 60)}m of 3h</span>
                </div>
              </div>
              <div className="mt-auto flex items-center gap-3 rounded-xl border border-violet-100 bg-violet-50 p-4 dark:border-violet-500/20 dark:bg-violet-500/10">
                <span className="grid size-9 place-items-center rounded-lg bg-white text-violet-600 dark:bg-violet-500/20 dark:text-violet-300"><Target size={18} /></span>
                <p className="text-sm text-slate-600 dark:text-slate-300"><strong className="text-slate-950 dark:text-white">{Math.max(0, Math.round(180 - (dashboard?.daily?.[6]?.focus_minutes || 0)))} minutes</strong> left to hit your goal</p>
              </div>
            </div>
          </section>

          <section id="activity" className="mt-6 scroll-mt-28 card p-5 sm:p-7">
            <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
              <div><h2 className="section-title">Websites & apps</h2><p className="section-subtitle">Time spent in websites and desktop apps during this focus session</p></div>
              <span className="rounded-full bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-500 dark:bg-slate-800">Current focus session</span>
            </div>
            {activityUsage.length === 0 ? <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-sm text-slate-400 dark:border-slate-700">No activity recorded yet. Start a focus session and install the included Chrome extension to track websites.</div> : <div className="grid gap-3 md:grid-cols-2">{activityUsage.slice(0,12).map((item) => <div key={`${item.source}-${item.name}`} className="flex items-center gap-3 rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60"><span className="grid size-10 place-items-center rounded-xl bg-white text-violet-600 dark:bg-slate-900">{item.source==='website'?<Globe size={18}/>:<Monitor size={18}/>}</span><div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{item.name}</p><p className="text-xs capitalize text-slate-400">{item.source}</p></div><p className="text-sm font-bold tabular-nums">{formatTime(Math.round(item.seconds))}</p></div>)}</div>}
            <p className="mt-4 text-xs leading-5 text-slate-400">Website tracking records domain names only, not page contents. Desktop app tracking records the foreground process name. Tracking runs only while a focus session is active.</p>
          </section>

          <CameraSection onSessionSaved={refreshDashboard} sessionPaused={sessionPaused} sessionActive={sessionActive} />

          <UpgradeSuite activityUsage={activityUsage} />

          <section className="mt-6 grid gap-6 xl:grid-cols-[1.65fr_1fr]">
            <div id="sessions" className="card scroll-mt-28 overflow-hidden">
              <div className="flex items-center justify-between px-5 pt-6 pb-4 sm:px-7">
                <div>
                  <h2 className="section-title">Recent sessions</h2>
                  <p className="section-subtitle">Your latest focused study blocks</p>
                </div>
                <div className="flex items-center gap-3"><button onClick={() => refreshDashboard()} className="flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-violet-700"><RefreshCw size={13} /> Refresh</button><button onClick={() => setShowAllSessions((show) => !show)} className="text-sm font-semibold text-violet-700 hover:text-violet-900">{showAllSessions ? 'Show recent' : 'View all'}</button></div>
              </div>
              <div>
                {sessions.slice(0, showAllSessions ? sessions.length : 3).map((session, index) => (
                  <div key={`${session.task}-${index}`} className="group flex items-center gap-4 border-t border-slate-100 px-5 py-4 transition hover:bg-slate-50/80 sm:px-7 dark:border-slate-800 dark:hover:bg-slate-800/50">
                    <span className={`subject-icon ${session.color}`}><BookOpen size={19} /></span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <p className="truncate text-sm font-semibold">{session.task}</p>
                        <span className="hidden rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500 sm:inline dark:bg-slate-800 dark:text-slate-400">{session.subject}</span>
                      </div>
                      <p className="mt-1 text-xs text-slate-400">{session.time} · {session.duration}</p>
                    </div>
                    <div className="hidden text-right sm:block">
                      <p className="text-sm font-bold text-slate-900 dark:text-slate-100">{session.score}%</p>
                      <p className="text-[10px] font-medium text-slate-400">FOCUS</p>
                    </div>
                    <ChevronRight size={17} className="text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-slate-500" />
                  </div>
                ))}
              </div>
            </div>

            <div id="environment" className="card scroll-mt-28 p-5 sm:p-7">
              <div className="flex items-start justify-between">
                <div>
                  <h2 className="section-title">Environment</h2>
                  <p className="section-subtitle">Your study space right now</p>
                </div>
                <button onClick={refreshEnvironment} className="flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600 transition hover:bg-slate-200 active:scale-95 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700" aria-label="Refresh environment readings">
                  <RefreshCw size={12} /> Refresh
                </button>
              </div>
              <div className="mt-7 grid grid-cols-2 gap-3">
                <EnvironmentItem icon={<Lightbulb />} label="Ambient light" value={`${environment.lux} lux`} status={environment.lux > 320 && environment.lux < 380 ? 'Ideal range' : 'Consider adjusting'} />
                <EnvironmentItem icon={<Activity />} label="Movement" value={environment.movement} status={environment.movement === 'Low' ? 'No distractions' : 'Some activity'} />
              </div>
              <div className="mt-5 rounded-xl bg-slate-950 p-4 text-white">
                <div className="flex items-center gap-2 text-xs font-semibold text-violet-300"><Sparkles size={14} /> SMART TIP</div>
                <p className="mt-2 text-sm leading-5 text-slate-300">{environment.lux > 320 && environment.lux < 380 ? 'Your space is set up well for focused work. Keep your current lighting.' : 'Adjust your desk light toward 350 lux to reduce eye strain.'}</p>
              </div>
              <p className="mt-3 text-right text-[10px] font-medium text-slate-400">Updated {environment.updated}</p>
            </div>
          </section>

          <footer className="mt-10 flex flex-col items-center justify-between gap-3 border-t border-slate-200 py-6 text-xs text-slate-400 sm:flex-row dark:border-slate-800">
            <p>Focus Mirror · Your data stays private and local.</p>
            <p>Last synced just now</p>
          </footer>
        </div>
      </main>
    </div>
  )
}

/** Add-on workspace: local-first productivity features that do not require a third-party service. */
type ActivityItem = { source: 'website' | 'app'; name: string; seconds: number }
type PlannerTask = { id: string; title: string; date: string; minutes: number; done: boolean }
type JournalEntry = { id: string; date: string; title: string; body: string; minutes: number }
type RoomPeer = { name: string; xp: number }
type RoomMessage = { name: string; text: string; sent_at: string }
type RoomTimer = { running: boolean; ends_at: number | null }

function readStored<T>(key: string, fallback: T): T {
  try { const raw = window.localStorage.getItem(key); return raw ? JSON.parse(raw) as T : fallback } catch { return fallback }
}

function UpgradeSuite({ activityUsage }: { activityUsage: ActivityItem[] }) {
  const [history, setHistory] = useState<ApiSession[]>([])
  const [planner, setPlanner] = useState<PlannerTask[]>(() => readStored('fm-planner-v1', []))
  const [journal, setJournal] = useState<JournalEntry[]>(() => readStored('fm-journal-v1', []))
  const [sessionNotes, setSessionNotes] = useState<Record<number, string>>(() => readStored('fm-session-notes-v1', {}))
  const [taskTitle, setTaskTitle] = useState('')
  const [taskDate, setTaskDate] = useState(new Date().toISOString().slice(0, 10))
  const [taskMinutes, setTaskMinutes] = useState(45)
  const [noteTitle, setNoteTitle] = useState('Study reflection')
  const [noteBody, setNoteBody] = useState('')
  const [pomodoroMinutes, setPomodoroMinutes] = useState(25)
  const [pomodoroSeconds, setPomodoroSeconds] = useState(25 * 60)
  const [pomodoroRunning, setPomodoroRunning] = useState(false)
  const [pomodoroBreak, setPomodoroBreak] = useState(false)
  const [expandedSession, setExpandedSession] = useState<number | null>(null)
  const [calendarOffset, setCalendarOffset] = useState(0)
  const [limits, setLimits] = useState<Record<string, number>>(() => readStored('fm-limits-v1', {}))
  const [sound, setSound] = useState<'off' | 'rain' | 'brown'>('off')
  const [fullscreen, setFullscreen] = useState(false)
  const [roomCode, setRoomCode] = useState(() => readStored('fm-room-code', ''))
  const [roomName, setRoomName] = useState(() => readStored('fm-room-name', 'Study buddy'))
  const [roomStatus, setRoomStatus] = useState('Not connected')
  const [peers, setPeers] = useState<RoomPeer[]>([])
  const [roomSocket, setRoomSocket] = useState<WebSocket | null>(null)
  const [roomMessages, setRoomMessages] = useState<RoomMessage[]>([])
  const [roomMessage, setRoomMessage] = useState('')
  const [roomTimer, setRoomTimer] = useState<RoomTimer>({ running: false, ends_at: null })
  const [roomTimerNow, setRoomTimerNow] = useState(Date.now())
  const [celebrate, setCelebrate] = useState(false)
  const audioRef = useRef<{ context: AudioContext; source: AudioBufferSourceNode; gain: GainNode } | null>(null)

  const refreshHistory = () => api.sessions().then(setHistory).catch(() => undefined)
  useEffect(() => {
    refreshHistory()
    const poll = window.setInterval(refreshHistory, 15000)
    return () => window.clearInterval(poll)
  }, [])
  useEffect(() => { window.localStorage.setItem('fm-planner-v1', JSON.stringify(planner)) }, [planner])
  useEffect(() => { window.localStorage.setItem('fm-journal-v1', JSON.stringify(journal)) }, [journal])
  useEffect(() => { window.localStorage.setItem('fm-session-notes-v1', JSON.stringify(sessionNotes)) }, [sessionNotes])
  useEffect(() => { window.localStorage.setItem('fm-limits-v1', JSON.stringify(limits)) }, [limits])
  useEffect(() => {
    if (!pomodoroRunning) return
    const timer = window.setInterval(() => setPomodoroSeconds((seconds) => Math.max(0, seconds - 1)), 1000)
    return () => window.clearInterval(timer)
  }, [pomodoroRunning])
  useEffect(() => {
    if (!pomodoroRunning || pomodoroSeconds !== 0) return
    setPomodoroRunning(false)
    setPomodoroBreak(!pomodoroBreak)
    setPomodoroSeconds(pomodoroBreak ? pomodoroMinutes * 60 : 5 * 60)
    setCelebrate(true)
    const celebration = window.setTimeout(() => setCelebrate(false), 2400)
    return () => window.clearTimeout(celebration)
  }, [pomodoroSeconds, pomodoroRunning, pomodoroBreak, pomodoroMinutes])
  useEffect(() => () => {
    roomSocket?.close()
    try { audioRef.current?.source.stop(); audioRef.current?.context.close() } catch { /* audio already stopped */ }
    audioRef.current = null
  }, [roomSocket])

  const totalMinutes = history.reduce((sum, s) => sum + Number(s.duration_minutes || 0), 0)
  const xp = Math.floor(totalMinutes) * 10 + journal.length * 5 + planner.filter((t) => t.done).length * 15
  const level = Math.floor(xp / 500) + 1
  const levelProgress = xp % 500 / 500 * 100
  const dates = [...new Set(history.map((s) => (s.started_at || '').slice(0, 10)).filter(Boolean))].sort().reverse()
  const monitoredSessions = history.filter((s) => Number(s.focus_seconds || 0) + Number(s.away_seconds || 0) > 0)
  const webcamFocus = monitoredSessions.length ? Math.round(monitoredSessions.reduce((sum, s) => sum + Number(s.focus_percentage || 0), 0) / monitoredSessions.length) : null
  const webcamAwayMinutes = Math.round(monitoredSessions.reduce((sum, s) => sum + Number(s.away_seconds || 0), 0) / 60)
  const webcamInterruptions = monitoredSessions.reduce((sum, s) => sum + Number(s.interruptions || 0), 0)
  let streak = 0
  const cursor = new Date(); cursor.setHours(0, 0, 0, 0)
  if (!dates.includes(cursor.toISOString().slice(0, 10))) cursor.setDate(cursor.getDate() - 1)
  while (dates.includes(cursor.toISOString().slice(0, 10))) { streak += 1; cursor.setDate(cursor.getDate() - 1) }
  const achievements = [
    { title: 'First steps', detail: 'Complete your first study session', unlocked: history.length >= 1 },
    { title: 'Deep work', detail: 'Log 5 focused hours', unlocked: totalMinutes >= 300 },
    { title: 'Consistency', detail: 'Build a 3-day streak', unlocked: streak >= 3 },
    { title: 'Planner pro', detail: 'Complete 5 planned tasks', unlocked: planner.filter((t) => t.done).length >= 5 },
  ]
  const today = new Date().toISOString().slice(0, 10)
  const todayTasks = planner.filter((t) => t.date === today)
  const challengeDone = history.some((s) => (s.started_at || '').slice(0, 10) === today && Number(s.duration_minutes || 0) >= 25)

  const addTask = () => {
    if (!taskTitle.trim()) return
    setPlanner((old) => [{ id: crypto.randomUUID(), title: taskTitle.trim(), date: taskDate, minutes: Math.max(5, taskMinutes), done: false }, ...old])
    setTaskTitle('')
  }
  const saveNote = () => {
    if (!noteBody.trim()) return
    setJournal((old) => [{ id: crypto.randomUUID(), date: new Date().toISOString(), title: noteTitle.trim() || 'Study note', body: noteBody.trim(), minutes: 0 }, ...old])
    setNoteBody('')
    setCelebrate(true); window.setTimeout(() => setCelebrate(false), 1800)
  }
  const resetPomodoro = () => { setPomodoroRunning(false); setPomodoroBreak(false); setPomodoroSeconds(pomodoroMinutes * 60) }
  const stopSound = () => {
    try { audioRef.current?.source.stop(); audioRef.current?.context.close() } catch { /* already stopped */ }
    audioRef.current = null
    setSound('off')
  }
  const startSound = async (kind: 'rain' | 'brown') => {
    stopSound()
    try {
      const context = new AudioContext()
      const buffer = context.createBuffer(1, context.sampleRate * 2, context.sampleRate)
      const data = buffer.getChannelData(0)
      let last = 0
      for (let i = 0; i < data.length; i++) { const white = Math.random() * 2 - 1; last = kind === 'brown' ? (last + 0.02 * white) / 1.02 : white * 0.35 + last * 0.65; data[i] = last * (kind === 'brown' ? 3.5 : 0.7) }
      const source = context.createBufferSource(); const gain = context.createGain()
      source.buffer = buffer; source.loop = true; gain.gain.value = 0.12
      source.connect(gain); gain.connect(context.destination); source.start()
      audioRef.current = { context, source, gain }; setSound(kind)
    } catch { setSound('off') }
  }
  const joinRoom = () => {
    const code = roomCode.trim().toUpperCase()
    if (code.length < 3) {
      setRoomStatus('Enter a room code with at least 3 characters')
      return
    }

    roomSocket?.close()
    setRoomStatus('Connecting…')
    setPeers([])

    // WS_BASE is already the backend WebSocket origin (wss:// on Render).
    const socket = new WebSocket(
      `${WS_BASE}/ws/rooms/${encodeURIComponent(code)}`
    )

    socket.onopen = () => {
      setRoomStatus('Connected')
      socket.send(JSON.stringify({
        type: 'join',
        name: roomName.trim() || 'Study buddy',
        xp,
      }))
    }

    socket.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data)
        if (data.type === 'presence' || data.type === 'room_state') { setPeers(data.peers || []); if (data.timer) setRoomTimer(data.timer); if (data.messages) setRoomMessages(data.messages) }
      } catch {
        // Ignore malformed room messages.
      }
    }

    socket.onerror = () => {
      setRoomStatus('Connection failed. Check the backend WebSocket.')
    }

    socket.onclose = () => {
      setRoomStatus('Disconnected')
      setPeers([])
    }

    setRoomSocket(socket)
    window.localStorage.setItem('fm-room-code', code)
    window.localStorage.setItem('fm-room-name', roomName)
  }
  const leaveRoom = () => { roomSocket?.close(); setRoomSocket(null); setPeers([]); setRoomMessages([]); setRoomTimer({ running: false, ends_at: null }); setRoomStatus('Not connected') }
  const sendRoomMessage = () => {
    const text = roomMessage.trim()
    if (!text || roomSocket?.readyState !== WebSocket.OPEN) return
    roomSocket.send(JSON.stringify({ type: 'chat', text }))
    setRoomMessage('')
  }
  const controlRoomTimer = (action: 'start' | 'stop') => {
    if (roomSocket?.readyState === WebSocket.OPEN) roomSocket.send(JSON.stringify({ type: 'timer', action, seconds: 1500 }))
  }
  useEffect(() => {
    if (!roomTimer.running) return
    const tick = window.setInterval(() => setRoomTimerNow(Date.now()), 1000)
    return () => window.clearInterval(tick)
  }, [roomTimer.running])
  useEffect(() => { if (roomSocket?.readyState === WebSocket.OPEN) roomSocket.send(JSON.stringify({ type: 'score', name: roomName, xp })) }, [xp, roomName, roomSocket])
  const enterFullscreen = async () => {
    try { if (!document.fullscreenElement) await document.documentElement.requestFullscreen(); else await document.exitFullscreen() } catch { setFullscreen(Boolean(document.fullscreenElement)) }
  }
  useEffect(() => { const fn = () => setFullscreen(Boolean(document.fullscreenElement)); document.addEventListener('fullscreenchange', fn); return () => document.removeEventListener('fullscreenchange', fn) }, [])

  return <section id="focus-studio" className="mt-8 scroll-mt-24 space-y-6">
    <div className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-[.18em] text-violet-600">FocusMirror Plus</p><h2 className="mt-1 text-2xl font-bold tracking-tight">Your focus studio</h2><p className="section-subtitle">Plan, focus, reflect and grow — saved locally in this browser.</p></div><button className="primary-button" onClick={enterFullscreen}>{fullscreen ? 'Exit full screen' : 'Distraction-free mode'}</button></div>
    {celebrate && <div className="celebration-banner" role="status">🎉 Nice work! Progress saved — keep the momentum going.</div>}
    <div className="grid gap-4 sm:grid-cols-3">
      <div className="card p-4"><p className="text-xs font-semibold text-slate-500">WEBCAM FOCUS ACCURACY</p><p className="mt-2 text-2xl font-bold">{webcamFocus === null ? '—' : `${webcamFocus}%`}</p><p className="text-xs text-slate-400">Average face-presence time in monitored sessions</p></div>
      <div className="card p-4"><p className="text-xs font-semibold text-slate-500">WEBCAM AWAY TIME</p><p className="mt-2 text-2xl font-bold">{webcamAwayMinutes} min</p><p className="text-xs text-slate-400">Total recorded away time</p></div>
      <div className="card p-4"><p className="text-xs font-semibold text-slate-500">INTERRUPTIONS</p><p className="mt-2 text-2xl font-bold">{webcamInterruptions}</p><p className="text-xs text-slate-400">Recorded face-absence interruptions</p></div>
    </div>
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <div className="card p-5"><p className="text-xs font-semibold text-slate-500">TOTAL XP</p><p className="mt-2 text-3xl font-bold">{xp.toLocaleString()} <span className="text-sm text-violet-600">XP</span></p><p className="mt-1 text-xs text-slate-400">Level {level}</p><div className="progress-track mt-4"><span style={{ width: `${levelProgress}%` }} /></div><p className="mt-2 text-xs text-slate-400">{500 - xp % 500} XP to next level</p></div>
      <div className="card p-5"><p className="text-xs font-semibold text-slate-500">CURRENT STREAK</p><p className="mt-2 text-3xl font-bold">🔥 {streak} days</p><p className="mt-1 text-xs text-slate-400">Based on saved sessions</p></div>
      <div className="card p-5"><p className="text-xs font-semibold text-slate-500">STUDY TIME</p><p className="mt-2 text-3xl font-bold">{Math.floor(totalMinutes / 60)}h {Math.round(totalMinutes % 60)}m</p><p className="mt-1 text-xs text-slate-400">From your session history</p></div>
      <div className="card p-5"><p className="text-xs font-semibold text-slate-500">TODAY'S CHALLENGE</p><p className="mt-2 text-xl font-bold">25-minute focus</p><p className="mt-1 text-xs text-slate-400">{challengeDone ? '✓ Completed today' : 'Complete one 25+ minute session'}</p></div>
    </div>
    <div className="grid gap-6 xl:grid-cols-2">
      <div className="card p-5 sm:p-6"><div className="flex items-center justify-between"><div><h3 className="font-bold">Smart Pomodoro</h3><p className="section-subtitle">A simple focus and recovery cycle</p></div><span className="rounded-full bg-violet-50 px-3 py-1 text-xs font-semibold text-violet-700 dark:bg-violet-500/10 dark:text-violet-300">{pomodoroBreak ? 'Break' : 'Focus'}</span></div>
        <div className="pomodoro-ring mx-auto my-5" style={{ '--progress': `${100 - pomodoroSeconds / ((pomodoroBreak ? 5 : pomodoroMinutes) * 60) * 100}%` } as React.CSSProperties}><div><strong>{String(Math.floor(pomodoroSeconds / 60)).padStart(2, '0')}:{String(pomodoroSeconds % 60).padStart(2, '0')}</strong><span>{pomodoroBreak ? 'REST' : 'FOCUS'}</span></div></div>
        <div className="flex flex-wrap items-center justify-center gap-2"><label className="text-xs text-slate-500">Focus minutes <select className="ml-2 rounded-lg border border-slate-200 bg-transparent p-2 dark:border-slate-700" value={pomodoroMinutes} onChange={(e) => { setPomodoroMinutes(Number(e.target.value)); setPomodoroSeconds(Number(e.target.value) * 60); setPomodoroRunning(false); setPomodoroBreak(false) }}><option value={15}>15</option><option value={25}>25</option><option value={45}>45</option><option value={50}>50</option></select></label><button className="primary-button" onClick={() => setPomodoroRunning((v) => !v)}>{pomodoroRunning ? 'Pause timer' : 'Start timer'}</button><button className="secondary-button" onClick={resetPomodoro}>Reset</button></div>
      </div>
      <div className="card p-5 sm:p-6"><h3 className="font-bold">Achievements</h3><p className="section-subtitle">Milestones unlocked by your real activity</p><div className="mt-4 grid gap-3 sm:grid-cols-2">{achievements.map((a) => <div key={a.title} className={`rounded-xl border p-3 ${a.unlocked ? 'border-violet-200 bg-violet-50/70 dark:border-violet-500/20 dark:bg-violet-500/10' : 'border-slate-100 bg-slate-50 dark:border-slate-800 dark:bg-slate-800/40'}`}><p className="text-sm font-semibold">{a.unlocked ? '🏆' : '🔒'} {a.title}</p><p className="mt-1 text-xs text-slate-500">{a.detail}</p></div>)}</div></div>
    </div>
    <div className="grid gap-6 xl:grid-cols-2">
      <div className="card p-5 sm:p-6"><h3 className="font-bold">Study planner & timetable</h3><p className="section-subtitle">Add tasks with a date and estimated duration</p><div className="mt-4 grid gap-2 sm:grid-cols-2"><input className="field-input sm:col-span-2" placeholder="What will you study?" value={taskTitle} onChange={(e) => setTaskTitle(e.target.value)} /><input className="field-input" type="date" value={taskDate} onChange={(e) => setTaskDate(e.target.value)} /><input className="field-input" type="number" min={5} max={600} value={taskMinutes} onChange={(e) => setTaskMinutes(Number(e.target.value))} /><button className="primary-button sm:col-span-2" onClick={addTask}>Add to timetable</button></div><div className="mt-4 max-h-64 space-y-2 overflow-auto">{planner.length === 0 && <p className="text-sm text-slate-400">Your planned tasks will appear here.</p>}{planner.map((t) => <div key={t.id} className="flex items-center gap-3 rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60"><input type="checkbox" checked={t.done} onChange={(e) => setPlanner((old) => old.map((x) => x.id === t.id ? { ...x, done: e.target.checked } : x))} /><div className="min-w-0 flex-1"><p className={`truncate text-sm font-semibold ${t.done ? 'line-through opacity-50' : ''}`}>{t.title}</p><p className="text-xs text-slate-400">{t.date} · {t.minutes} min</p></div><button className="text-xs text-rose-500" onClick={() => setPlanner((old) => old.filter((x) => x.id !== t.id))}>Delete</button></div>)}</div></div>
      <div className="card p-5 sm:p-6"><h3 className="font-bold">Study journal</h3><p className="section-subtitle">Capture what you learned and what to improve next time</p><input className="field-input mt-4" value={noteTitle} onChange={(e) => setNoteTitle(e.target.value)} aria-label="Journal title" /><textarea className="field-input mt-2 min-h-28 w-full resize-y" placeholder="What did you learn? What felt difficult?" value={noteBody} onChange={(e) => setNoteBody(e.target.value)} /><button className="primary-button mt-2" onClick={saveNote}>Save journal entry</button><div className="mt-4 max-h-48 space-y-2 overflow-auto">{journal.slice(0, 5).map((n) => <article key={n.id} className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60"><p className="text-sm font-semibold">{n.title}</p><p className="mt-1 whitespace-pre-wrap text-xs text-slate-500">{n.body}</p><p className="mt-2 text-[10px] text-slate-400">{new Date(n.date).toLocaleString()}</p></article>)}</div></div>
    </div>
    <div className="grid gap-6 xl:grid-cols-2">
      <div className="card p-5 sm:p-6"><div className="flex items-start justify-between gap-2"><div><h3 className="font-bold">Focus heatmap & session review</h3><p className="section-subtitle">Saved sessions by day; select a session to inspect its notes and webcam stats</p></div><button className="secondary-button min-h-8 px-2" onClick={refreshHistory}><RefreshCw size={13} /> Refresh</button></div><div className="mt-4 flex flex-wrap gap-1.5">{Array.from({ length: 84 }, (_, i) => { const d = new Date(); d.setDate(d.getDate() - (83 - i)); const key = d.toISOString().slice(0, 10); const mins = history.filter((s) => (s.started_at || '').slice(0, 10) === key).reduce((sum, s) => sum + Number(s.duration_minutes || 0), 0); return <span key={key} title={`${key}: ${Math.round(mins)} minutes`} className={`heat-cell ${mins >= 120 ? 'heat-4' : mins >= 60 ? 'heat-3' : mins >= 25 ? 'heat-2' : mins > 0 ? 'heat-1' : ''}`} /> })}</div><div className="mt-5 flex items-center justify-between"><h4 className="text-sm font-semibold">{new Date(new Date().getFullYear(), new Date().getMonth() + calendarOffset, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</h4><div className="flex gap-2"><button className="secondary-button min-h-8 px-2" onClick={() => setCalendarOffset((v) => v - 1)} aria-label="Previous month">‹</button><button className="secondary-button min-h-8 px-2" onClick={() => setCalendarOffset(0)}>Today</button><button className="secondary-button min-h-8 px-2" onClick={() => setCalendarOffset((v) => Math.min(0, v + 1))} aria-label="Next month">›</button></div></div><div className="mt-2 grid grid-cols-7 gap-1 text-center">{['S','M','T','W','T','F','S'].map((day, i) => <span key={`${day}-${i}`} className="py-1 text-[10px] font-bold text-slate-400">{day}</span>)}{Array.from({ length: new Date(new Date().getFullYear(), new Date().getMonth() + calendarOffset, 1).getDay() }, (_, i) => <span key={`blank-${i}`} />)}{Array.from({ length: new Date(new Date().getFullYear(), new Date().getMonth() + calendarOffset + 1, 0).getDate() }, (_, i) => { const date = new Date(new Date().getFullYear(), new Date().getMonth() + calendarOffset, i + 1); const key = `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`; const mins = history.filter((s) => (s.started_at || '').slice(0,10) === key).reduce((sum,s) => sum + Number(s.duration_minutes || 0),0); return <span key={key} title={`${key}: ${Math.round(mins)} study minutes`} className={`grid aspect-square place-items-center rounded-lg text-xs ${mins >= 60 ? 'bg-violet-600 text-white' : mins > 0 ? 'bg-violet-100 text-violet-800 dark:bg-violet-500/20 dark:text-violet-200' : 'text-slate-400'}`}>{i+1}</span> })}</div><div className="mt-4 max-h-72 space-y-2 overflow-auto">{history.length === 0 && <p className="text-sm text-slate-400">Complete a session to build your history.</p>}{history.map((s) => <div key={s.id} className="rounded-xl border border-slate-100 dark:border-slate-800"><button className="flex w-full items-center gap-3 p-3 text-left" onClick={() => setExpandedSession(expandedSession === s.id ? null : s.id)}><span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{s.task || 'Study session'}</span><span className="text-xs text-slate-400">{new Date(s.started_at).toLocaleString()} · {Math.round(s.duration_minutes || 0)} min</span></span><span className="text-xs font-semibold text-violet-600">{s.focus_percentage ?? (s.focus_rating ? s.focus_rating * 20 : '—')}% focus</span><span>⌄</span></button>{expandedSession === s.id && <div className="border-t border-slate-100 p-3 text-xs text-slate-500 dark:border-slate-800"><p>Subject: {s.subject || 'General study'}</p><p>Focused: {Math.round((s.focus_seconds || 0) / 60)} min · Away: {Math.round((s.away_seconds || 0) / 60)} min · Interruptions: {s.interruptions ?? 'Not measured'}</p><p className="mt-1 whitespace-pre-wrap">Original notes: {s.notes || 'No notes were attached when this session was saved.'}</p><label className="mt-3 block text-xs font-semibold">Your session review<textarea className="field-input mt-1 min-h-20 w-full" placeholder="What went well? What should you do next time?" value={sessionNotes[s.id] ?? ''} onChange={(e) => setSessionNotes((old) => ({ ...old, [s.id]: e.target.value }))} /></label><p className="mt-1 text-[10px] text-slate-400">Review notes are saved in this browser.</p></div>}</div>)}</div></div>
      <div className="card p-5 sm:p-6"><h3 className="font-bold">Distraction limits</h3><p className="section-subtitle">Set warning thresholds for tracked websites and apps</p><div className="mt-4 space-y-3">{activityUsage.length === 0 && <p className="text-sm text-slate-400">Start tracking to see sites and apps here. Limits warn inside FocusMirror; they do not block apps.</p>}{activityUsage.slice(0, 6).map((a) => { const minutes = Math.round(a.seconds / 60); const limit = limits[`${a.source}:${a.name}`] ?? 30; const exceeded = minutes >= limit; return <div key={`${a.source}:${a.name}`} className="flex items-center gap-3"><div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{a.name}</p><p className={`text-xs ${exceeded ? 'font-semibold text-rose-500' : 'text-slate-400'}`}>{minutes} min used {exceeded ? '· Limit reached' : ''}</p></div><label className="text-xs text-slate-500">Warn at <input className="field-input ml-1 w-16 p-1.5" type="number" min={1} max={1440} value={limit} onChange={(e) => setLimits((old) => ({ ...old, [`${a.source}:${a.name}`]: Math.max(1, Number(e.target.value)) }))} /></label></div> })}</div><p className="mt-4 text-xs text-slate-400">Website limits rely on the optional Chrome extension. Hard blocking requires a separate browser/OS permission layer and is intentionally not simulated.</p></div>
    </div>
    <div className="grid gap-6 xl:grid-cols-2">
      <div className="card p-5 sm:p-6"><h3 className="font-bold">Focus atmosphere</h3><p className="section-subtitle">Generated ambient noise runs locally in your browser</p><div className="mt-4 flex flex-wrap gap-2"><button className={sound === 'rain' ? 'primary-button' : 'secondary-button'} onClick={() => sound === 'rain' ? stopSound() : void startSound('rain')}>🌧 Soft rain</button><button className={sound === 'brown' ? 'primary-button' : 'secondary-button'} onClick={() => sound === 'brown' ? stopSound() : void startSound('brown')}>〰 Brown noise</button><button className="secondary-button" onClick={stopSound}>Stop sound</button></div><p className="mt-3 text-xs text-slate-400">Sound: {sound === 'off' ? 'off' : `${sound} playing`} · Keep volume low and stop any time.</p></div>
      <div className="card p-5 sm:p-6"><h3 className="font-bold">Live study room & leaderboard</h3><p className="section-subtitle">Invite friends to the same FocusMirror backend using a shared room code</p><div className="mt-4 grid gap-2 sm:grid-cols-2"><input className="field-input" placeholder="Your display name" value={roomName} onChange={(e) => setRoomName(e.target.value)} /><input className="field-input uppercase" placeholder="Room code e.g. MATH26" value={roomCode} onChange={(e) => setRoomCode(e.target.value.toUpperCase())} /></div><div className="mt-3 flex flex-wrap gap-2"><button className="primary-button" onClick={joinRoom}>Join room</button><button className="secondary-button" onClick={leaveRoom}>Leave room</button><button className="secondary-button" disabled={roomStatus !== 'Connected'} onClick={() => roomSocket?.readyState === WebSocket.OPEN && roomSocket.send(JSON.stringify({ type: 'score', name: roomName, xp }))}><RefreshCw size={14} /> Sync</button></div><p className="mt-3 text-xs text-slate-400">{roomStatus}. For friends outside your computer, the host must make the backend reachable on their network and share its address safely.</p><div className="mt-3 space-y-2">{[...peers].sort((a, b) => b.xp - a.xp).map((p, i) => <div key={`${p.name}-${i}`} className="flex items-center justify-between rounded-lg bg-slate-50 p-2 text-sm dark:bg-slate-800/60"><span>{i + 1}. {p.name}</span><strong>{p.xp.toLocaleString()} XP</strong></div>)}{roomStatus !== 'Connected' && <p className="text-xs text-slate-400">No live participants yet. Connect to share a room.</p>}</div><div className="mt-4 rounded-xl border border-slate-200 p-3 dark:border-slate-700"><div className="flex items-center justify-between gap-2"><div><p className="text-sm font-semibold">Shared 25-minute timer</p><p className="text-xs text-slate-400">Synchronized with everyone in this room</p></div><strong className="text-lg tabular-nums">{roomTimer.running && roomTimer.ends_at ? formatTime(Math.max(0, Math.ceil(roomTimer.ends_at - roomTimerNow / 1000))) : '25:00'}</strong></div><div className="mt-2 flex gap-2"><button className="primary-button" disabled={roomStatus !== 'Connected'} onClick={() => controlRoomTimer('start')}>Start shared timer</button><button className="secondary-button" disabled={roomStatus !== 'Connected'} onClick={() => controlRoomTimer('stop')}>Stop</button></div></div><div className="mt-4 rounded-xl border border-slate-200 p-3 dark:border-slate-700"><p className="text-sm font-semibold">Room chat</p><div className="mt-2 max-h-36 space-y-2 overflow-y-auto">{roomMessages.map((m, i) => <p key={`${m.sent_at}-${i}`} className="text-xs"><strong>{m.name}:</strong> {m.text}</p>)}{roomMessages.length === 0 && <p className="text-xs text-slate-400">No messages yet.</p>}</div><div className="mt-2 flex gap-2"><input className="field-input min-w-0 flex-1" value={roomMessage} onChange={(e) => setRoomMessage(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') sendRoomMessage() }} placeholder="Message your room" maxLength={300} /><button className="primary-button" disabled={roomStatus !== 'Connected' || !roomMessage.trim()} onClick={sendRoomMessage}>Send</button></div></div></div>
    </div>
    <div className="card p-5 sm:p-6"><div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="font-bold">Daily & weekly challenges</h3><p className="section-subtitle">Small, measurable goals based on your saved activity</p></div><span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">{todayTasks.filter((t) => t.done).length}/{todayTasks.length} today's tasks done</span></div><div className="mt-4 grid gap-3 sm:grid-cols-3"><div className="rounded-xl bg-slate-50 p-4 dark:bg-slate-800/50"><p className="text-sm font-semibold">Daily: one 25-minute session</p><p className="mt-1 text-xs text-slate-500">{challengeDone ? 'Completed' : 'Not completed yet'}</p></div><div className="rounded-xl bg-slate-50 p-4 dark:bg-slate-800/50"><p className="text-sm font-semibold">Weekly: 5 study hours</p><p className="mt-1 text-xs text-slate-500">{Math.round(history.filter((s) => new Date(s.started_at).getTime() > Date.now() - 7 * 86400000).reduce((sum, s) => sum + Number(s.duration_minutes || 0), 0))}/300 minutes</p></div><div className="rounded-xl bg-slate-50 p-4 dark:bg-slate-800/50"><p className="text-sm font-semibold">Planner: finish 3 tasks</p><p className="mt-1 text-xs text-slate-500">{planner.filter((t) => t.done).length}/3 completed</p></div></div></div>
  </section>
}

type Snapshot = {
  id: string
  dataUrl: string
  capturedAt: string
}

function CameraSection({ onSessionSaved, sessionPaused, sessionActive }: { onSessionSaved: () => void; sessionPaused: boolean; sessionActive: boolean }) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const socketRef = useRef<WebSocket | null>(null)
  const frameTimerRef = useRef<number | null>(null)
  const [focusStats, setFocusStats] = useState<{focus_time:number;away_time:number;interruptions:number;focus_percentage:number;is_away:boolean;face_detected:boolean} | null>(null)
  const [cameraActive, setCameraActive] = useState(false)
  const [cameraError, setCameraError] = useState('')
  const [snapshots, setSnapshots] = useState<Snapshot[]>([])
  const [gameMode, setGameMode] = useState<'reaction'|'memory'|'breathing'>('reaction')
  const [reactionReady, setReactionReady] = useState(false)
  const [reactionStarted, setReactionStarted] = useState(0)
  const [reactionResult, setReactionResult] = useState('Tap start, then react when the panel turns green.')
  const [memoryCards, setMemoryCards] = useState([1,2,3,1,2,3].sort(() => Math.random() - .5))
  const [memoryOpen, setMemoryOpen] = useState<number[]>([])
  const [memoryMatched, setMemoryMatched] = useState<number[]>([])
  const [breathing, setBreathing] = useState(false)

  const stopCamera = () => {
    if (frameTimerRef.current !== null) window.clearInterval(frameTimerRef.current)
    frameTimerRef.current = null
    const socket = socketRef.current
    socketRef.current = null
    if (socket && socket.readyState === WebSocket.OPEN) socket.close()
    else if (socket && socket.readyState === WebSocket.CONNECTING) socket.close()
    streamRef.current?.getTracks().forEach((track) => track.stop())
    streamRef.current = null
    if (videoRef.current) videoRef.current.srcObject = null
    setCameraActive(false)
  }

  useEffect(() => {
    return () => {
      if (frameTimerRef.current !== null) window.clearInterval(frameTimerRef.current)
      socketRef.current?.close()
      streamRef.current?.getTracks().forEach((track) => track.stop())
    }
  }, [])

  useEffect(() => {
    const socket = socketRef.current
    if (socket?.readyState === WebSocket.OPEN) socket.send(sessionPaused || !sessionActive ? 'pause' : 'resume')
  }, [sessionPaused, sessionActive])

  const startCamera = async () => {
    setCameraError('')
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Camera access is not supported in this browser.')
      return
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      })
      streamRef.current = stream
      if (videoRef.current) {
        videoRef.current.srcObject = stream
        await videoRef.current.play()
      }
      setCameraActive(true)
      setFocusStats(null)
      const socket = new WebSocket(`${WS_BASE}/ws/focus`)
      socketRef.current = socket
      socket.onmessage = (event) => {
        try { setFocusStats(JSON.parse(event.data)) } catch { /* ignore malformed frames */ }
      }
      socket.onclose = () => { onSessionSaved() }
      socket.onerror = () => setCameraError('The Python focus monitor could not connect. Check that the backend is running.')
      socket.onopen = () => {
        if (sessionPaused || !sessionActive) socket.send('pause')
        frameTimerRef.current = window.setInterval(() => {
          const video = videoRef.current
          const canvas = canvasRef.current
          if (!video || !canvas || video.readyState < 2 || socket.readyState !== WebSocket.OPEN || sessionPaused || !sessionActive) return
          const width = 480
          const height = Math.max(1, Math.round(width * video.videoHeight / video.videoWidth))
          canvas.width = width
          canvas.height = height
          const context = canvas.getContext('2d')
          if (!context) return
          context.drawImage(video, 0, 0, width, height)
          canvas.toBlob((blob) => { if (blob && socket.readyState === WebSocket.OPEN) socket.send(blob) }, 'image/jpeg', 0.65)
        }, 500)
      }
    } catch (error) {
      const denied = error instanceof DOMException && error.name === 'NotAllowedError'
      setCameraError(denied ? 'Camera permission was denied. Allow access in your browser settings and try again.' : 'We could not start your camera. Check that it is connected and not used by another app.')
      stopCamera()
    }
  }

  const captureSnapshot = async () => {
    const video = videoRef.current
    const canvas = canvasRef.current
    if (!video || !canvas || !video.videoWidth) {
      setCameraError('The camera is still starting. Try again in a moment.')
      return
    }

    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    const context = canvas.getContext('2d')
    if (!context) return
    context.drawImage(video, 0, 0, canvas.width, canvas.height)
    const dataUrl = canvas.toDataURL('image/jpeg', 0.9)
    const snapshotBlob = await fetch(dataUrl).then((response) => response.blob())
    api.saveSnapshot(snapshotBlob).catch((error) => setCameraError(error instanceof Error ? `Snapshot saved locally only: ${error.message}` : 'Snapshot could not be sent to backend'))
    setSnapshots((current) => [
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        dataUrl,
        capturedAt: new Intl.DateTimeFormat('en', { hour: 'numeric', minute: '2-digit', second: '2-digit' }).format(new Date()),
      },
      ...current,
    ])
    setCameraError('')
  }

  const downloadSnapshot = (snapshot: Snapshot) => {
    const link = document.createElement('a')
    link.href = snapshot.dataUrl
    link.download = `focus-mirror-${snapshot.id}.jpg`
    link.click()
  }

  return (
    <section id="webcam" className="mt-6 scroll-mt-28">
      <div className="mb-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <h2 className="section-title">Webcam & snapshots</h2>
          <p className="section-subtitle">Check your setup and save reference photos directly in your browser</p>
        </div>
        <div className="flex items-center gap-2 rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">
          <span className="size-1.5 rounded-full bg-emerald-500" /> Private · processed by your local Python backend
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-[1.65fr_1fr]">
        <div className="card overflow-hidden">
          <div className="relative aspect-video min-h-[280px] overflow-hidden bg-slate-950">
            <video ref={videoRef} muted playsInline className={`h-full w-full object-cover ${cameraActive ? 'block' : 'hidden'}`} />
            {!cameraActive && (
              <div className="absolute inset-0 grid place-items-center p-6 text-center">
                <div>
                  <span className="mx-auto grid size-16 place-items-center rounded-2xl bg-white/10 text-violet-300 ring-1 ring-white/10">
                    <Video size={28} />
                  </span>
                  <h3 className="mt-5 text-lg font-bold text-white">Camera is off</h3>
                  <p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-slate-400">Turn it on to preview your study setup and capture a local snapshot.</p>
                </div>
              </div>
            )}
            {cameraActive && (
              <span className="absolute top-4 left-4 flex items-center gap-2 rounded-full bg-slate-950/70 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur">
                <span className="size-2 animate-pulse rounded-full bg-emerald-400" /> Camera live
              </span>
            )}
          </div>
          <canvas ref={canvasRef} className="hidden" />
          <div className="flex flex-col gap-3 border-t border-slate-800 bg-slate-950 p-4 sm:flex-row sm:items-center">
            {cameraActive ? (
              <>
                <button onClick={captureSnapshot} className="primary-button justify-center sm:min-w-40">
                  <Camera size={17} /> Capture snapshot
                </button>
                <button onClick={stopCamera} className="flex h-10 items-center justify-center gap-2 rounded-xl border border-slate-700 px-4 text-sm font-semibold text-slate-200 transition hover:bg-slate-800">
                  <VideoOff size={17} /> Turn camera off
                </button>
              </>
            ) : (
              <button onClick={startCamera} className="primary-button justify-center sm:min-w-40">
                <Video size={17} /> Turn camera on
              </button>
            )}
            <p className="text-center text-xs text-slate-500 sm:ml-auto sm:text-right">Frames are sent to your local Python backend</p>
          </div>
          {cameraError && (
            <div role="alert" className="border-t border-red-100 bg-red-50 px-4 py-3 text-sm font-medium text-red-700 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-300">{cameraError}</div>
          )}
          {focusStats && (
            <div className="grid grid-cols-3 gap-3 border-t border-slate-100 p-4 dark:border-slate-800">
              <div><p className="text-xs text-slate-400">Focus</p><p className="text-lg font-bold">{formatTime(Math.floor(focusStats.focus_time))}</p></div>
              <div><p className="text-xs text-slate-400">Away</p><p className="text-lg font-bold">{formatTime(Math.floor(focusStats.away_time))}</p></div>
              <div><p className="text-xs text-slate-400">Focus rate</p><p className="text-lg font-bold">{focusStats.focus_percentage.toFixed(0)}%</p></div>
              <div className="col-span-3 flex items-center justify-between text-xs">
                <span className={focusStats.face_detected ? 'font-semibold text-emerald-600' : 'font-semibold text-amber-600'}>{focusStats.face_detected ? 'Face detected · Present' : 'No face detected · Away'}</span>
                <span className="text-slate-400">{focusStats.interruptions} interruptions</span>
              </div>
            </div>
          )}
        </div>

        <div className="card flex min-h-[360px] flex-col overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-5 sm:px-6 dark:border-slate-800">
            <div>
              <h3 className="text-base font-bold">Saved snapshots</h3>
              <p className="mt-1 text-xs text-slate-400">{snapshots.length} saved this visit</p>
            </div>
            {snapshots.length > 0 && (
              <button onClick={() => setSnapshots([])} className="text-xs font-semibold text-slate-400 transition hover:text-red-600">Clear all</button>
            )}
          </div>
          {snapshots.length === 0 ? (
            <div className="grid flex-1 place-items-center p-8 text-center">
              <div>
                <span className="mx-auto grid size-12 place-items-center rounded-xl bg-slate-100 text-slate-400 dark:bg-slate-800"><Image size={21} /></span>
                <p className="mt-4 text-sm font-semibold">No snapshots yet</p>
                <p className="mt-1 text-xs leading-5 text-slate-400">Captured photos will appear here so you can download or remove them.</p>
              </div>
            </div>
          ) : (
            <div className="grid max-h-[410px] grid-cols-2 gap-3 overflow-y-auto p-4">
              {snapshots.map((snapshot) => (
                <div key={snapshot.id} className="group relative overflow-hidden rounded-xl bg-slate-100 dark:bg-slate-800">
                  <img src={snapshot.dataUrl} alt={`Snapshot captured at ${snapshot.capturedAt}`} className="aspect-video h-full w-full object-cover" />
                  <div className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-gradient-to-t from-slate-950/90 to-transparent p-2 pt-7 text-white">
                    <span className="text-[10px] font-medium">{snapshot.capturedAt}</span>
                    <div className="flex gap-1">
                      <button onClick={() => downloadSnapshot(snapshot)} className="grid size-7 place-items-center rounded-lg bg-white/15 backdrop-blur transition hover:bg-white/30" aria-label={`Download snapshot from ${snapshot.capturedAt}`}><Download size={13} /></button>
                      <button onClick={() => setSnapshots((current) => current.filter((item) => item.id !== snapshot.id))} className="grid size-7 place-items-center rounded-lg bg-white/15 backdrop-blur transition hover:bg-red-500" aria-label={`Delete snapshot from ${snapshot.capturedAt}`}><Trash2 size={13} /></button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="card mt-6 p-5 sm:p-7">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3"><div><h3 className="section-title flex items-center gap-2"><Gamepad2 size={19}/> Quick break corner</h3><p className="section-subtitle">Take a short reset, then return to your work refreshed</p></div><span className="rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">Break time</span></div>
        <div className="mb-4 flex flex-wrap gap-2">{([['reaction','Reaction test'],['memory','Memory match'],['breathing','Breathing reset']] as const).map(([key,label])=><button key={key} onClick={()=>setGameMode(key)} className={`rounded-lg px-3 py-2 text-sm font-semibold ${gameMode===key?'bg-violet-600 text-white':'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}`}>{label}</button>)}</div>
        {gameMode==='reaction' && <div className="rounded-xl bg-slate-50 p-6 text-center dark:bg-slate-800/60"><p className="mb-4 text-sm text-slate-500">Test your reaction speed. Wait for green, then click as fast as you can.</p><button className={`mx-auto min-h-28 w-full max-w-md rounded-xl text-lg font-bold text-white ${reactionReady?'bg-emerald-500':'bg-slate-700'}`} onClick={()=>{if(reactionReady){setReactionResult(`Your reaction time: ${Date.now()-reactionStarted} ms`);setReactionReady(false)}else{setReactionResult('Wait for green…');window.setTimeout(()=>{setReactionStarted(Date.now());setReactionReady(true)},1200+Math.random()*2200)}}}>{reactionReady?'CLICK NOW!':'Start reaction test'}</button><p className="mt-3 text-sm font-semibold text-slate-600 dark:text-slate-300">{reactionResult}</p></div>}
        {gameMode==='memory' && <div className="rounded-xl bg-slate-50 p-6 dark:bg-slate-800/60"><p className="mb-4 text-center text-sm text-slate-500">Find all matching pairs.</p><div className="mx-auto grid max-w-sm grid-cols-3 gap-3">{memoryCards.map((value,index)=><button key={index} onClick={()=>{if(memoryOpen.includes(index)||memoryMatched.includes(index)||memoryOpen.length>=2)return;const next=[...memoryOpen,index];setMemoryOpen(next);if(next.length===2){if(memoryCards[next[0]]===memoryCards[next[1]]){setMemoryMatched((m)=>[...m,...next]);setMemoryOpen([])}else window.setTimeout(()=>setMemoryOpen([]),650)}}} className="grid aspect-square place-items-center rounded-xl bg-white text-2xl font-bold shadow-sm dark:bg-slate-900">{memoryOpen.includes(index)||memoryMatched.includes(index)?['🌱','⭐','📚'][value-1]:'?'}</button>)}</div><div className="mt-4 flex justify-center gap-3"><span className="text-sm text-slate-500">Pairs: {memoryMatched.length/2}/3</span><button className="text-sm font-semibold text-violet-600" onClick={()=>{setMemoryCards([1,2,3,1,2,3].sort(()=>Math.random()-.5));setMemoryOpen([]);setMemoryMatched([])}}>Reset game</button></div></div>}
        {gameMode==='breathing' && <div className="rounded-xl bg-slate-50 p-6 text-center dark:bg-slate-800/60"><div className={`mx-auto grid size-36 place-items-center rounded-full bg-cyan-100 text-cyan-800 transition-transform duration-[4000ms] dark:bg-cyan-500/20 dark:text-cyan-200 ${breathing?'scale-110':'scale-90'}`}><span className="text-sm font-bold">{breathing?'Breathe in':'Breathe out'}</span></div><p className="mt-4 text-sm text-slate-500">Follow a gentle 4-second breathing rhythm.</p><button className="primary-button mx-auto mt-4" onClick={()=>setBreathing((v)=>!v)}>{breathing?'Pause breathing':'Start breathing'}</button></div>}
      </div>
    </section>
  )
}

function NavLink({ icon, label, href, active = false }: { icon: React.ReactElement; label: string; href: string; active?: boolean }) {
  return (
    <a href={href} className={`nav-link ${active ? 'active' : ''}`}>
      <span className="flex size-5 items-center justify-center [&>svg]:size-[19px]">{icon}</span>
      {label}
    </a>
  )
}

function MetricCard({ icon, label, value, change, note, tone }: { icon: React.ReactElement; label: string; value: string; change: string; note: string; tone: string }) {
  return (
    <div className="card p-5 transition duration-200 hover:-translate-y-0.5 hover:shadow-lg hover:shadow-slate-200/60 dark:hover:border-slate-700 dark:hover:shadow-none">
      <div className="flex items-start justify-between">
        <span className={`metric-icon ${tone}`}>{icon}</span>
        <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${tone === 'amber' ? 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400' : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300'}`}>{change}</span>
      </div>
      <p className="mt-5 text-sm font-medium text-slate-500">{label}</p>
      <p className="mt-1 text-2xl font-bold tracking-[-0.04em]">{value}</p>
      {note && <p className="mt-1 text-[11px] text-slate-400">{note}</p>}
    </div>
  )
}

function EnvironmentItem({ icon, label, value, status }: { icon: React.ReactElement; label: string; value: string; status: string }) {
  return (
    <div className="rounded-xl border border-slate-100 bg-slate-50 p-4 transition hover:-translate-y-0.5 dark:border-slate-800 dark:bg-slate-800/60">
      <span className="text-violet-600 [&>svg]:size-[18px]">{icon}</span>
      <p className="mt-4 text-[11px] font-medium text-slate-400">{label}</p>
      <p className="mt-0.5 text-base font-bold">{value}</p>
      <p className="mt-1 text-[10px] font-medium text-emerald-600">{status}</p>
    </div>
  )
}
