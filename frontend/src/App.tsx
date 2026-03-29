import { useState, useEffect, useRef, useCallback } from 'react'
import {
  Zap, Activity, TrendingUp, TrendingDown, Clock, ExternalLink,
  RefreshCw, AlertTriangle, CheckCircle2, Cpu, Radio, ChevronRight,
  Layers
} from 'lucide-react'

// ─── Types ────────────────────────────────────────────────────────────────────

type Status = 'idle' | 'ai_thinking' | 'tx_pending' | 'confirmed' | 'error'
type LogType = 'info' | 'ai' | 'tx' | 'success' | 'error' | 'chain' | 'system'

interface LogEntry {
  id: number
  type: LogType
  message: string
  ts: Date
}

interface ChainState {
  currentInterestRate: number
  admin: string
  lastUpdate: number
  pdaAddress: string
}

interface HistoryEntry {
  rate: number
  signal: string
  txSig: string
  ts: Date
}

// ─── Constants ────────────────────────────────────────────────────────────────

const BACKEND_URL = ''  // Пустая строка — Vite proxy перенаправляет /api → :4000

const EXAMPLE_SIGNALS = [
  'Federal Reserve announces emergency rate hike',
  'Crypto market crash: BTC down 40% in 24h',
  'Inflation hits record 15% — stagflation fears rise',
  'Major stablecoin depegged from USD',
  'War escalation triggers global energy price spike',
  'Tech sector boom: GDP growth beats forecasts',
  'Alpenglow consensus activated on Solana mainnet',
]

let _logId = 0

// ─── Helpers ─────────────────────────────────────────────────────────────────

function formatRate(bps: number): string {
  return (bps / 100).toFixed(2) + '%'
}

function shortSig(sig: string): string {
  return sig.slice(0, 6) + '…' + sig.slice(-4)
}

function timeStr(d: Date): string {
  return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

function explorerUrl(sig: string): string {
  return `https://explorer.solana.com/tx/${sig}?cluster=devnet`
}

// ─── Log color by type ────────────────────────────────────────────────────────

function logColor(type: LogType): string {
  switch (type) {
    case 'ai':      return 'rgba(153,69,255,0.9)'
    case 'tx':      return 'rgba(0,194,255,0.9)'
    case 'success': return 'rgba(20,241,149,0.95)'
    case 'error':   return 'rgba(255,100,100,0.95)'
    case 'chain':   return 'rgba(20,241,149,0.75)'
    case 'system':  return 'rgba(255,255,255,0.35)'
    default:        return 'rgba(255,255,255,0.75)'
  }
}

// ─── StatusBadge ─────────────────────────────────────────────────────────────

function StatusBadge({ status }: { status: Status }) {
  const config: Record<Status, { label: string; cls: string }> = {
    idle:        { label: 'LIVE',         cls: 'chip-green'  },
    ai_thinking: { label: 'AI THINKING',  cls: 'chip-purple' },
    tx_pending:  { label: 'TX PENDING',   cls: 'chip-cyan'   },
    confirmed:   { label: 'CONFIRMED',    cls: 'chip-green'  },
    error:       { label: 'ERROR',        cls: 'chip-red'    },
  }
  const { label, cls } = config[status]
  return (
    <span className={`chip ${cls}`}>
      <span className={`status-orb ${status === 'idle' ? 'idle' : status === 'ai_thinking' ? 'thinking' : status === 'tx_pending' ? 'pending' : status === 'confirmed' ? 'confirmed' : 'error'}`} />
      {label}
    </span>
  )
}

// ─── Main App ─────────────────────────────────────────────────────────────────

export default function App() {
  const [status, setStatus]         = useState<Status>('idle')
  const [signal, setSignal]         = useState('')
  const [chainState, setChainState] = useState<ChainState | null>(null)
  const [logs, setLogs]             = useState<LogEntry[]>([])
  const [history, setHistory]       = useState<HistoryEntry[]>([])
  const [lastTx, setLastTx]         = useState<string | null>(null)
  const [rateChanged, setRateChanged] = useState(false)
  const [isLoading, setIsLoading]   = useState(false)
  const [fetchError, setFetchError] = useState(false)
  const [txCount, setTxCount]       = useState(0)
  const logsEndRef = useRef<HTMLDivElement>(null)

  // ── Log helpers ─────────────────────────────────────────────────────────────
  const addLog = useCallback((type: LogType, message: string) => {
    setLogs(prev => [...prev.slice(-80), { id: _logId++, type, message, ts: new Date() }])
  }, [])

  // ── Auto-scroll logs ────────────────────────────────────────────────────────
  useEffect(() => {
    logsEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [logs])

  // ── Fetch chain state ────────────────────────────────────────────────────────
  const fetchChainState = useCallback(async (log = false) => {
    try {
      const res = await fetch(`${BACKEND_URL}/api/state`)
      if (!res.ok) { setFetchError(true); return null }
      const data: ChainState = await res.json()
      setChainState(data)
      setFetchError(false)
      if (log) addLog('chain', `✅ On-chain confirmed: ${formatRate(data.currentInterestRate)} (${data.currentInterestRate} bps)`)
      return data
    } catch {
      setFetchError(true)
      return null
    }
  }, [addLog])

  // Initial load + polling every 12 sec
  useEffect(() => {
    addLog('system', '⬡ Solana AI Oracle — connection initializing...')
    fetchChainState().then(d => {
      if (d) addLog('system', `⬡ GlobalState PDA found. Current rate: ${formatRate(d.currentInterestRate)}`)
      else   addLog('system', '⬡ GlobalState not found — awaiting initialization.')
    })
    const iv = setInterval(() => fetchChainState(), 12_000)
    return () => clearInterval(iv)
  }, [fetchChainState, addLog])

  // ── Trigger Handler ─────────────────────────────────────────────────────────
  const handleTrigger = async () => {
    if (isLoading) return
    const signalText = signal.trim() || EXAMPLE_SIGNALS[Math.floor(Math.random() * EXAMPLE_SIGNALS.length)]

    setIsLoading(true)
    setStatus('ai_thinking')
    setRateChanged(false)

    addLog('info',   `⚡ Signal dispatched: "${signalText}"`)
    addLog('ai',     '🤖 Gemini AI — analyzing market conditions...')

    try {
      const res = await fetch(`${BACKEND_URL}/api/trigger-signal`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ signal: signalText }),
      })

      const data = await res.json()

      if (!res.ok || !data.success) throw new Error(data.error || 'Backend returned an error.')

      // AI responded
      addLog('ai',      `🧠 Decision: Rate → ${formatRate(data.newRate)} (${data.newRate} bps)`)
      addLog('ai',      `💬 Reasoning: "${data.aiResult.reasoning}"`)

      setStatus('tx_pending')
      addLog('tx',      '📡 Broadcasting signed transaction to Solana Devnet...')
      addLog('tx',      `🔗 Tx: ${shortSig(data.txSignature)}`)

      setLastTx(data.txSignature)
      setTxCount(c => c + 1)

      setStatus('confirmed')
      addLog('success', '✅ Transaction finalized on Solana!')

      // Fetch on-chain confirmation
      addLog('chain',   '🔄 Reading GlobalState PDA from chain...')
      await fetchChainState(true)

      setHistory(prev => [{
        rate: data.newRate,
        signal: signalText,
        txSig: data.txSignature,
        ts: new Date(),
      }, ...prev.slice(0, 4)])

      setRateChanged(true)
      setTimeout(() => setRateChanged(false), 2500)
      setTimeout(() => setStatus('idle'), 1500)

    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      setStatus('error')
      addLog('error', `❌ Error: ${msg}`)
      setTimeout(() => setStatus('idle'), 4000)
    } finally {
      setIsLoading(false)
    }
  }

  // ── Random signal filler ─────────────────────────────────────────────────────
  const fillRandom = () => {
    setSignal(EXAMPLE_SIGNALS[Math.floor(Math.random() * EXAMPLE_SIGNALS.length)])
  }

  const prevRate = history.length > 0 ? history[0].rate : null
  const currentBps = chainState?.currentInterestRate ?? null
  const rateDirection = prevRate && currentBps ? (currentBps > prevRate ? 'up' : currentBps < prevRate ? 'down' : 'flat') : 'flat'

  // ─────────────────────────────────────────────────────────────────────────────
  return (
    <div className="relative min-h-screen" style={{ background: 'var(--bg-0)' }}>

      {/* Animated background mesh */}
      <div className="bg-mesh" />

      <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 py-6 flex flex-col gap-6 min-h-screen">

        {/* ── Header ─────────────────────────────────────────────────────────── */}
        <header className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl flex items-center justify-center"
              style={{ background: 'linear-gradient(135deg, #9945FF, #14F195)' }}>
              <Layers size={18} color="#fff" />
            </div>
            <div>
              <h1 className="font-black text-lg leading-none">
                <span className="logo-gradient">Solana</span>
                <span className="text-white/80"> AI Oracle</span>
              </h1>
              <p className="text-xs text-white/30 mt-0.5 font-mono">bridge_contract • Anchor 0.32.1</p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <StatusBadge status={status} />
            <span className="chip chip-purple hidden sm:inline-flex">
              <Radio size={10} />
              DEVNET
            </span>
            {!fetchError && chainState && (
              <button
                onClick={() => fetchChainState()}
                className="p-2 rounded-lg text-white/30 hover:text-white/70 hover:bg-white/5 transition-all"
                title="Refresh on-chain state"
              >
                <RefreshCw size={14} />
              </button>
            )}
          </div>
        </header>

        <div className="glow-line" />

        {/* ── Main Grid ──────────────────────────────────────────────────────── */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 flex-1">

          {/* ── LEFT COLUMN (Rate + Log) ──────────────────────────────────────── */}
          <div className="lg:col-span-2 flex flex-col gap-5">

            {/* Rate Display Card */}
            <div className="glass-card p-7">
              <div className="flex items-start justify-between mb-6">
                <div>
                  <p className="text-xs font-semibold tracking-widest text-white/30 uppercase mb-1">
                    Current Interest Rate
                  </p>
                  <div className="flex items-end gap-4">
                    <div
                      className={`rate-value ${rateChanged ? 'changed' : ''}`}
                      id="current-rate-display"
                    >
                      {currentBps !== null ? formatRate(currentBps) : '—'}
                    </div>
                    {currentBps !== null && (
                      <div className="mb-2 flex flex-col gap-1">
                        <span className="text-white/30 text-sm font-mono">{currentBps} bps</span>
                        {rateDirection !== 'flat' && (
                          <span className={`flex items-center gap-1 text-sm font-semibold ${rateDirection === 'up' ? 'text-red-400' : 'text-emerald-400'}`}>
                            {rateDirection === 'up'
                              ? <TrendingUp size={14} />
                              : <TrendingDown size={14} />}
                            {rateDirection === 'up' ? 'Hawkish' : 'Dovish'}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Mini sparkline placeholder using glowing bars */}
                <div className="hidden sm:flex items-end gap-1 h-12 opacity-40">
                  {[40, 65, 45, 80, 55, 90, 70, 100].map((h, i) => (
                    <div
                      key={i}
                      className="w-2 rounded-sm"
                      style={{
                        height: `${h}%`,
                        background: i === 7
                          ? 'linear-gradient(to top, #9945FF, #14F195)'
                          : 'rgba(153,69,255,0.5)'
                      }}
                    />
                  ))}
                </div>
              </div>

              {/* Stats row */}
              <div className="grid grid-cols-3 gap-4 pt-4 border-t border-white/5">
                <div>
                  <p className="stat-label">Admin</p>
                  <p className="stat-value mt-1">{chainState ? shortSig(chainState.admin) : '—'}</p>
                </div>
                <div>
                  <p className="stat-label">Last Update</p>
                  <p className="stat-value mt-1">
                    {chainState?.lastUpdate
                      ? new Date(chainState.lastUpdate * 1000).toLocaleTimeString()
                      : '—'}
                  </p>
                </div>
                <div>
                  <p className="stat-label">Tx This Session</p>
                  <p className="stat-value mt-1" style={{ color: '#9945FF' }}>{txCount}</p>
                </div>
              </div>

              {/* PDA address */}
              {chainState && (
                <div className="mt-4 p-3 rounded-xl" style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.05)' }}>
                  <p className="text-xs text-white/25 font-mono overflow-hidden text-ellipsis whitespace-nowrap">
                    <span className="text-white/40 mr-2">PDA</span>
                    {chainState.pdaAddress}
                  </p>
                </div>
              )}

              {fetchError && (
                <div className="mt-4 flex items-center gap-2 p-3 rounded-xl" style={{ background: 'rgba(255,80,80,0.08)', border: '1px solid rgba(255,80,80,0.15)' }}>
                  <AlertTriangle size={14} className="text-red-400 flex-shrink-0" />
                  <p className="text-xs text-red-400">Cannot reach backend. Is the server running on :4000?</p>
                </div>
              )}
            </div>

            {/* Log Feed Card */}
            <div className="glass-card p-5 flex-1 flex flex-col">
              <div className="flex items-center gap-2 mb-4">
                <Activity size={15} style={{ color: '#14F195' }} />
                <h2 className="text-sm font-semibold text-white/70">System Log</h2>
                <span className="ml-auto text-xs text-white/20 font-mono">{logs.length} entries</span>
              </div>

              <div className="log-container flex-1">
                {logs.length === 0 && (
                  <p className="text-center text-white/20 text-sm mt-8 font-mono">Waiting for events...</p>
                )}
                {logs.map(entry => (
                  <div key={entry.id} className="log-entry">
                    <span className="log-time">{timeStr(entry.ts)}</span>
                    <span style={{ color: logColor(entry.type) }}>{entry.message}</span>
                  </div>
                ))}
                <div ref={logsEndRef} />
              </div>
            </div>

          </div>

          {/* ── RIGHT COLUMN (Control + History) ─────────────────────────────── */}
          <div className="flex flex-col gap-5">

            {/* Trigger Panel */}
            <div className="glass-card p-5">
              <div className="flex items-center gap-2 mb-5">
                <Zap size={15} style={{ color: '#9945FF' }} />
                <h2 className="text-sm font-semibold text-white/70">Market Signal</h2>
              </div>

              <label className="text-xs text-white/40 uppercase tracking-widest mb-2 block">
                Event Description
              </label>
              <textarea
                id="signal-input"
                className="signal-input mb-3"
                rows={4}
                placeholder="e.g. Fed raises rates by 75bps amid inflation surge..."
                value={signal}
                onChange={e => setSignal(e.target.value)}
                disabled={isLoading}
              />

              {/* Quick-fill random event */}
              <button
                onClick={fillRandom}
                disabled={isLoading}
                className="w-full mb-4 text-xs text-white/35 hover:text-white/60 flex items-center justify-center gap-1.5 py-2 rounded-lg transition-all hover:bg-white/5"
              >
                <RefreshCw size={11} />
                Random market event
              </button>

              {/* Primary CTA */}
              <button
                id="trigger-button"
                className="btn-primary"
                onClick={handleTrigger}
                disabled={isLoading}
              >
                {isLoading ? (
                  <>
                    <div className="spinner" />
                    {status === 'ai_thinking' ? 'AI analyzing...' : status === 'tx_pending' ? 'Publishing to Solana...' : 'Processing...'}
                  </>
                ) : (
                  <>
                    <Zap size={16} />
                    Trigger Market Volatility
                  </>
                )}
              </button>

              {/* Status info strip */}
              {isLoading && (
                <div className="mt-3 p-3 rounded-xl text-center" style={{ background: 'rgba(153,69,255,0.07)', border: '1px solid rgba(153,69,255,0.15)' }}>
                  <p className="text-xs text-purple-300">
                    {status === 'ai_thinking' && '🤖 Gemini is analyzing your signal...'}
                    {status === 'tx_pending'  && '📡 Waiting for Solana Devnet confirmation...'}
                    {status === 'confirmed'   && '✅ On-chain update confirmed!'}
                  </p>
                </div>
              )}

              {/* Last tx link */}
              {lastTx && !isLoading && (
                <a
                  href={explorerUrl(lastTx)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-3 flex items-center justify-center gap-1.5 text-xs text-white/30 hover:text-white/60 transition-colors"
                >
                  <CheckCircle2 size={11} style={{ color: '#14F195' }} />
                  Last tx: {shortSig(lastTx)}
                  <ExternalLink size={10} />
                </a>
              )}
            </div>

            {/* Rate History Card */}
            <div className="glass-card p-5 flex-1">
              <div className="flex items-center gap-2 mb-4">
                <Clock size={15} style={{ color: '#00C2FF' }} />
                <h2 className="text-sm font-semibold text-white/70">Rate History</h2>
              </div>

              {history.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-10 gap-2">
                  <Cpu size={28} className="text-white/10" />
                  <p className="text-xs text-white/25 text-center">
                    No updates yet.<br />Trigger the first signal above.
                  </p>
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  {history.map((item, i) => (
                    <div key={i} className="history-item">
                      <div className="flex flex-col gap-0.5 min-w-0 flex-1">
                        <span className="text-sm font-bold" style={{ color: '#14F195' }}>
                          {formatRate(item.rate)}
                        </span>
                        <span className="text-xs text-white/35 truncate max-w-[160px]">{item.signal}</span>
                        <span className="text-xs text-white/20 font-mono">{timeStr(item.ts)}</span>
                      </div>
                      <a
                        href={explorerUrl(item.txSig)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex-shrink-0 p-1.5 rounded-lg hover:bg-white/5 text-white/25 hover:text-white/60 transition-all"
                        title="View on Explorer"
                      >
                        <ChevronRight size={14} />
                      </a>
                    </div>
                  ))}
                </div>
              )}

              {history.length > 0 && (
                <div className="mt-4 pt-4 border-t border-white/5">
                  <div className="stat-row">
                    <span className="stat-label">Session high</span>
                    <span className="stat-value" style={{ color: '#FF8A80' }}>
                      {formatRate(Math.max(...history.map(h => h.rate)))}
                    </span>
                  </div>
                  <div className="stat-row">
                    <span className="stat-label">Session low</span>
                    <span className="stat-value" style={{ color: '#69F0AE' }}>
                      {formatRate(Math.min(...history.map(h => h.rate)))}
                    </span>
                  </div>
                </div>
              )}
            </div>

          </div>
        </div>

        {/* ── Footer ─────────────────────────────────────────────────────────── */}
        <footer className="text-center py-2">
          <p className="text-xs text-white/15 font-mono">
            Solana AI Rate Oracle · Anchor 0.32.1 · Bankrun Tests · Devnet
          </p>
        </footer>

      </div>
    </div>
  )
}
