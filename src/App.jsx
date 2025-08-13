import { useEffect, useMemo, useRef, useState } from 'react'
import { createClient } from '@supabase/supabase-js'

// --- Supabase client ---
const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || ''
const SUPABASE_ANON = import.meta.env.VITE_SUPABASE_ANON || ''
const supabase = SUPABASE_URL && SUPABASE_ANON ? createClient(SUPABASE_URL, SUPABASE_ANON) : null

// --- Helpers ---
const pad2 = (n) => n.toString().padStart(2, '0')
const msToParts = (ms) => {
  const total = Math.max(0, Math.floor(ms / 1000))
  const dagar = Math.floor(total / 86400)
  const timmar = Math.floor((total % 86400) / 3600)
  const minuter = Math.floor((total % 3600) / 60)
  const sekunder = total % 60
  return { dagar, timmar, minuter, sekunder }
}
const toDatetimeLocalValue = (date) => {
  const yyyy = date.getFullYear()
  const mm = pad2(date.getMonth() + 1)
  const dd = pad2(date.getDate())
  const hh = pad2(date.getHours())
  const mi = pad2(date.getMinutes())
  return `${yyyy}-${mm}-${dd}T${hh}:${mi}`
}
const KICKOFF_UTC_MS = Date.UTC(2025, 7, 15, 19, 0) // Fri 15 Aug 2025, 19:00 UTC (20:00 UK / 21:00 Sweden)
const DEFAULT_KICKOFF_LOCAL = toDatetimeLocalValue(new Date(KICKOFF_UTC_MS))

// Local identifier (stored only in this browser)
function ensureLocalId() {
  let id = localStorage.getItem('user_id')
  if (!id) {
    id = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`
    localStorage.setItem('user_id', id)
  }
  return id
}

export default function App() {
  // Create a local anonymous identifier once
  const [userId] = useState(() => ensureLocalId())

  // --- Countdown ---
  const [avspark, setAvspark] = useState(DEFAULT_KICKOFF_LOCAL)
  const [nu, setNu] = useState(Date.now())
  useEffect(() => { const t = setInterval(() => setNu(Date.now()), 1000); return () => clearInterval(t) }, [])
  const avsparkDate = useMemo(() => new Date(avspark), [avspark])
  const diffMs = Math.max(0, avsparkDate.getTime() - nu)
  const { dagar, timmar, minuter, sekunder } = msToParts(diffMs)
  const isLive = diffMs <= 0
  const firedRef = useRef(false)
  useEffect(() => { if (isLive && !firedRef.current) { firedRef.current = true; fireConfetti() } }, [isLive])

  // --- Banter (realtime comments) ---
  const [alias, setAlias] = useState('')
  const [meddelande, setMeddelande] = useState('')
  const [kommentarer, setKommentarer] = useState([])
  const supaReady = !!supabase

  // Prefill alias from localStorage
  useEffect(() => {
    const savedAlias = localStorage.getItem('alias')
    if (savedAlias) setAlias(savedAlias)
  }, [])
  useEffect(() => { localStorage.setItem('alias', alias || '') }, [alias])

  useEffect(() => {
    if (!supaReady) return
    ;(async () => {
      const { data } = await supabase
        .from('comments')
        .select('id, alias, body, created_at')
        .order('created_at', { ascending: false })
        .limit(100)
      if (data) setKommentarer(data)
    })()
    const ch = supabase
      .channel('comments-live')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'comments' }, (payload) => {
        setKommentarer((prev) => [payload.new, ...prev].slice(0, 100))
      })
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [supaReady])

  async function postaKommentar(e) {
    e.preventDefault()
    if (!supaReady) { alert('Supabase ej konfigurerat'); return }
    const aliasSafe = (alias || '').trim() || 'anon'
    const bodySafe = meddelande.trim()
    if (!bodySafe) return
    await supabase.from('comments').insert({ alias: aliasSafe, body: bodySafe })
    setMeddelande('')
  }

  // --- Predictions (name + pick per GW) ---
  const kandidater = ['Vincent', 'Anton', 'Dickolas', 'Martin', 'Alexis']
  const [predName, setPredName] = useState('')
  const [gw, setGw] = useState(1)
  const [predPick, setPredPick] = useState('')
  const [preds, setPreds] = useState([]) // {id, gw, name, pick}

  // Prefill name from localStorage
  useEffect(() => {
    const saved = localStorage.getItem('pred_name')
    if (saved && kandidater.includes(saved)) setPredName(saved)
  }, [])
  useEffect(() => { localStorage.setItem('pred_name', predName || '') }, [predName])

  useEffect(() => {
    if (!supaReady) return
    ;(async () => {
      const { data } = await supabase
        .from('predictions')
        .select('id, gw, name, pick, created_at')
        .order('created_at', { ascending: false })
        .limit(5000)
      if (data) setPreds(data)
    })()
    const ch = supabase
      .channel('preds-live')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'predictions' }, (payload) => {
        setPreds((prev) => [payload.new, ...prev])
      })
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [supaReady])

  async function postaGissning(e) {
    e.preventDefault()
    if (!supaReady) { alert('Supabase ej konfigurerat'); return }
    const nameSafe = (predName || '').trim()
    if (!nameSafe || !predPick || !gw) return
    await supabase.from('predictions').insert({ gw, name: nameSafe, pick: predPick })
    setPredPick('')
  }

  // --- Weekly winners (used to compute leaderboards) ---
  const [winGw, setWinGw] = useState(1)
  const [winName, setWinName] = useState('')
  const [wins, setWins] = useState([]) // {id, gw, winner}

  useEffect(() => {
    if (!supaReady) return
    ;(async () => {
      const { data } = await supabase
        .from('weekly_wins')
        .select('id, gw, winner, created_at')
        .order('created_at', { ascending: false })
        .limit(5000)
      if (data) setWins(data)
    })()
    const ch = supabase
      .channel('wins-live')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'weekly_wins' }, (payload) => {
        setWins((prev) => [payload.new, ...prev])
      })
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [supaReady])

  async function registreraVinnare(e) {
    e.preventDefault()
    if (!supaReady) { alert('Supabase ej konfigurerat'); return }
    if (!winGw || !winName) return
    await supabase.from('weekly_wins').insert({ gw: winGw, winner: winName })
    setWinName('')
  }

  // --- Leaderboards ---
  const winsLB = useMemo(() => {
    const m = {}
    for (const w of wins) m[w.winner] = (m[w.winner] || 0) + 1
    return m
  }, [wins])

  const correctLB = useMemo(() => {
    const winnerByGw = new Map()
    for (const w of wins) if (!winnerByGw.has(w.gw)) winnerByGw.set(w.gw, w.winner)
    const m = {}
    for (const p of preds) {
      const winner = winnerByGw.get(p.gw)
      if (winner && winner === p.pick) m[p.name] = (m[p.name] || 0) + 1
    }
    return m
  }, [wins, preds])

  // --- UI ---
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
  return (
    <div className="relative min-h-screen w-full text-slate-100 bg-slate-950">
      {/* Glow grid background */}
      <BgFX />

      <main className="relative z-10 flex flex-col items-center px-4 py-10 gap-8">
        <div className="max-w-5xl w-full">
          <header className="mb-3">
            <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight drop-shadow">Nedräkning till PL‑avspark</h1>
            <p className="mt-2 text-slate-300">Liverpool – Bournemouth. Fre 15 aug 2025, <strong>20:00 UK / 21:00 Sverige</strong>.</p>
            <p className="text-xs text-slate-400">Din lokala tidszon: <span className="font-mono">{tz}</span>. Fältet nedan visas i <em>din</em> lokala tid.</p>
          </header>

          {/* Countdown */}
          <section className="bg-white/10 backdrop-blur rounded-3xl p-5 sm:p-7 shadow ring-1 ring-white/10">
            <label className="text-sm text-slate-200">Avspark (din lokala tid)</label>
            <input
              type="datetime-local"
              value={avspark}
              onChange={(e) => setAvspark(e.target.value)}
              className="mt-2 bg-white/10 text-white placeholder-slate-300 rounded-2xl px-4 py-2 focus:outline-none focus:ring-2 focus:ring-fuchsia-400/60 border border-white/10 w-full sm:w-auto"
            />
            <div className="mt-6 grid grid-cols-2 sm:grid-cols-4 gap-3">
              <TimeCard label="Dagar" value={dagar} />
              <TimeCard label="Timmar" value={pad2(timmar)} />
              <TimeCard label="Minuter" value={pad2(minuter)} />
              <TimeCard label="Sekunder" value={pad2(sekunder)} />
            </div>
          </section>

          {/* Bantervägg */}
          <section className="mt-6 bg-white/10 backdrop-blur rounded-3xl p-5 sm:p-7 shadow ring-1 ring-white/10">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-bold">Bantervägg 💬 (anonymt)</h2>
              {!supaReady && <span className="text-[11px] text-amber-300">.env saknas – lägg in Supabase‑nycklar</span>}
            </div>
            <form onSubmit={postaKommentar} className="mt-3 flex flex-col gap-2">
              <div className="grid gap-2 sm:grid-cols-2 grid-cols-1">
                <input
                  aria-label="Alias"
                  placeholder="alias (valfritt)"
                  value={alias}
                  onChange={(e) => setAlias(e.target.value)}
                  className="bg-white/10 rounded-2xl px-4 py-2 focus:outline-none focus:ring-2 focus:ring-fuchsia-400/60"
                />
                <input
                  aria-label="Din unika enhet"
                  value={userId}
                  readOnly
                  className="bg-white/10 rounded-2xl px-4 py-2 text-slate-300"
                  title="Lokal anonym ID (sparas i din webbläsare)"
                />
              </div>
              <textarea
                aria-label="Meddelande"
                placeholder="skriv din heta åsikt…"
                value={meddelande}
                onChange={(e) => setMeddelande(e.target.value)}
                rows={2}
                className="bg-white/10 rounded-2xl px-4 py-2 focus:outline-none focus:ring-2 focus:ring-fuchsia-400/60"
              />
              <button className="self-start bg-fuchsia-500/90 hover:bg-fuchsia-400 active:bg-fuchsia-600 rounded-2xl px-5 py-2 font-semibold shadow">Publicera</button>
            </form>
            <ul className="mt-4 space-y-2">
              {kommentarer.map((c) => (
                <li key={c.id} className="bg-white/10 rounded-2xl p-3 shadow hover:shadow-lg transition-shadow">
                  <div className="text-sm text-slate-200">@{c.alias || 'anon'} <span className="text-slate-300/70 text-xs">· {new Date(c.created_at).toLocaleString('sv-SE')}</span></div>
                  <div className="mt-1 leading-relaxed">{c.body}</div>
                </li>
              ))}
              {kommentarer.length === 0 && (
                <li className="text-slate-300/80 text-sm">Bli först att säga något.</li>
              )}
            </ul>
          </section>

          {/* Tippning (namn krävs) — selectable cards for pick, DROPDOWN for your name */}
          <section className="mt-6 bg-white/10 backdrop-blur rounded-3xl p-5 sm:p-7 shadow ring-1 ring-white/10">
            <h2 className="text-xl font-bold">Tippa GW‑vinnare (med namn) 🔮</h2>
            <form onSubmit={postaGissning} className="mt-3 grid gap-3">
              {/* Visual pick cards */}
              <div className="grid gap-2 sm:grid-cols-3 md:grid-cols-5">
                {kandidater.map((c) => (
                  <CandidateCard
                    key={c}
                    name={c}
                    selected={predPick === c}
                    onSelect={() => setPredPick(c)}
                  />
                ))}
              </div>

              {/* Name dropdown + GW input + submit */}
              <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] grid-cols-1">
                <select
                  aria-label="Ditt namn (sparas i denna webbläsare)"
                  value={predName}
                  onChange={(e) => setPredName(e.target.value)}
                  className="bg-white/10 rounded-2xl px-4 py-2 focus:outline-none focus:ring-2 focus:ring-emerald-400/60"
                >
                  <option value="">Välj ditt namn</option>
                  {kandidater.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
                <input
                  type="number"
                  min={1}
                  aria-label="Gameweek"
                  value={gw}
                  onChange={(e) => setGw(Number(e.target.value))}
                  className="bg-white/10 rounded-2xl px-4 py-2 focus:outline-none focus:ring-2 focus:ring-emerald-400/60"
                  placeholder="GW"
                />
                <button className="bg-emerald-500/90 hover:bg-emerald-400 active:bg-emerald-600 rounded-2xl px-5 py-2 font-semibold shadow disabled:opacity-60" disabled={!predName || !predPick || !gw}>Lägg in gissning</button>
              </div>
            </form>

            <div className="mt-4">
              <h3 className="font-semibold mb-2">Senaste gissningar</h3>
              <ul className="space-y-1 max-h-56 overflow-auto pr-1">
                {preds.slice(0, 40).map((p) => (
                  <li key={p.id} className="text-sm text-slate-100">GW{p.gw}: <span className="font-semibold">{p.name}</span> → {p.pick}</li>
                ))}
                {preds.length === 0 && <li className="text-sm text-slate-300">Inga gissningar ännu.</li>}
              </ul>
            </div>
          </section>

          {/* Registrera vinnare + Leaderboards */}
          <section className="mt-6 bg-white/10 backdrop-blur rounded-3xl p-5 sm:p-7 shadow ring-1 ring-white/10">
            <div className="flex items-center justify-between flex-wrap gap-3">
              <h2 className="text-xl font-bold">GW‑resultat & Leaderboards 🏆</h2>
              {!supaReady && <span className="text-[11px] text-amber-300">.env behövs för att spara data</span>}
            </div>

            <form onSubmit={registreraVinnare} className="mt-3 grid gap-2 sm:grid-cols-[1fr_1fr_auto] grid-cols-1">
              <input
                type="number"
                min={1}
                aria-label="Vilken GW?"
                value={winGw}
                onChange={(e) => setWinGw(Number(e.target.value))}
                className="bg-white/10 rounded-2xl px-4 py-2 focus:outline-none focus:ring-2 focus:ring-fuchsia-400/60"
                placeholder="GW"
              />
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                {kandidater.map((c) => (
                  <button
                    type="button"
                    key={c}
                    onClick={() => setWinName(c)}
                    className={`rounded-2xl px-4 py-2 border ${winName === c ? 'bg-fuchsia-500/90 border-fuchsia-300' : 'bg-white/10 border-white/10 hover:bg-white/20'}`}
                  >{c}</button>
                ))}
              </div>
              <button className="bg-fuchsia-500/90 hover:bg-fuchsia-400 active:bg-fuchsia-600 rounded-2xl px-5 py-2 font-semibold shadow disabled:opacity-60" disabled={!winName || !winGw}>Registrera GW‑vinnare</button>
            </form>

            <div className="mt-6 grid gap-6 md:grid-cols-2">
              <div>
                <h3 className="font-semibold mb-2">Flest GW‑vinster</h3>
                <LBTable rows={toSortedRows(winsLB)} labelLeft="Spelare" labelRight="Vinster" />
              </div>
              <div>
                <h3 className="font-semibold mb-2">Flest korrekta gissningar</h3>
                <LBTable rows={toSortedRows(correctLB)} labelLeft="Tippare" labelRight="Rätt" />
              </div>
            </div>
          </section>

          <footer className="text-xs text-slate-300 text-center mt-6">
            Namn och ID sparas endast lokalt i din webbläsare (ingen IP‑spårning). Supabase hanterar realtid.
          </footer>
        </div>
      </main>

      {/* A little extra spice for the background */}
      <StyleTags />
    </div>
  )
}

function TimeCard({ label, value }) {
  return (
    <div className="group bg-gradient-to-b from-white/20 to-white/10 rounded-3xl p-4 text-center shadow ring-1 ring-white/10 hover:from-white/30 hover:shadow-xl transition-all">
      <div className="text-4xl font-extrabold tabular-nums drop-shadow-sm">{value}</div>
      <div className="text-slate-300 text-sm mt-1">{label}</div>
    </div>
  )
}

function LBTable({ rows, labelLeft, labelRight }) {
  return (
    <div className="overflow-hidden rounded-2xl ring-1 ring-white/10">
      <table className="w-full text-sm">
        <thead className="bg-white/10">
          <tr>
            <th className="text-left px-3 py-2 w-10">#</th>
            <th className="text-left px-3 py-2">{labelLeft}</th>
            <th className="text-right px-3 py-2">{labelRight}</th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr><td colSpan={3} className="px-3 py-3 text-slate-300">Inget att visa ännu.</td></tr>
          )}
          {rows.map(({ name, count }, i) => (
            <tr key={name} className={i % 2 ? 'bg-white/5' : ''}>
              <td className="px-3 py-2 text-slate-400">{i + 1}</td>
              <td className="px-3 py-2 font-medium">{name}</td>
              <td className="px-3 py-2 text-right font-semibold">{count}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function toSortedRows(mapObj) {
  const rows = Object.entries(mapObj).map(([name, count]) => ({ name, count }))
  rows.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
  return rows
}

function CandidateCard({ name, selected, onSelect }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={`relative rounded-2xl px-4 py-3 text-left ring-1 transition-all shadow-sm focus:outline-none focus:ring-2 w-full
        ${selected ? 'bg-emerald-500/90 ring-emerald-300 shadow-emerald-500/30' : 'bg-white/10 hover:bg-white/20 ring-white/10'}`}
    >
      <div className="flex items-center justify-between">
        <span className="font-semibold">{name}</span>
        <span className={`w-2.5 h-2.5 rounded-full ${selected ? 'bg-white' : 'bg-white/40'}`} />
      </div>
      {selected && <div className="mt-2 text-xs text-emerald-50">Vald</div>}
    </button>
  )
}

function BgFX() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
      {/* soft gradient blobs */}
      <div className="absolute -inset-40 bg-[radial-gradient(circle_at_20%_20%,rgba(217,70,239,0.22),transparent_40%),radial-gradient(circle_at_80%_20%,rgba(59,130,246,0.22),transparent_40%),radial-gradient(circle_at_50%_80%,rgba(16,185,129,0.22),transparent_45%)] animate-slow-tilt" />
      {/* subtle grid overlay */}
      <div className="absolute inset-0 bg-[linear-gradient(rgba(255,255,255,0.06)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.06)_1px,transparent_1px)] bg-[size:32px_32px] opacity-40" />
      <div className="absolute inset-0 backdrop-blur-[2px]" />
    </div>
  )
}

function StyleTags() {
  return (
    <style>{`
      @keyframes slow-tilt { 0% { transform: rotate(0deg) scale(1.02);} 50% { transform: rotate(1deg) scale(1.05);} 100% { transform: rotate(0deg) scale(1.02);} }
      .animate-slow-tilt { animation: slow-tilt 20s ease-in-out infinite; }
      .confetti { position: fixed; top: -10px; font-size: 22px; pointer-events: none; z-index: 50; animation: fall 1.5s linear forwards; }
      @keyframes fall { to { transform: translateY(110vh) rotate(720deg); opacity: 0.85; } }
    `}</style>
  )
}

function fireConfetti() {
  const emojis = ['⚽', '🎉', '🥳', '🍻', '🔥']
  const count = 70
  for (let i = 0; i < count; i++) {
    const span = document.createElement('span')
    span.className = 'confetti'
    span.textContent = emojis[Math.floor(Math.random() * emojis.length)]
    span.style.left = Math.random() * 100 + 'vw'
    span.style.animationDelay = `${Math.random() * 0.8}s`
    document.body.appendChild(span)
    setTimeout(() => span.remove(), 2200)
  }
}
