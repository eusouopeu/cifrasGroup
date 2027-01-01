import { useEffect, useRef, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import { ArrowPathIcon, CheckIcon, MicrophoneIcon, StopIcon, XMarkIcon } from '@heroicons/react/24/outline'
import { nameOf, SHARP_NAMES } from '../theory/notes'
import { stringFrequencies, tuningById, type Tuning } from '../theory/tunings'
import { pluckNote } from '../audio/pluck'
import { getEssentia, pitchFromBuffer } from '../audio/analysis'
import { stabilizeCents } from '../audio/pitchDisplay'
import { IN_TUNE_CENTS, tunedVerdict, tunerTarget, type TunerMode } from '../audio/tunerTarget'
import { Ajuda } from './Ajuda'
import { useBackLayer } from '../native/backLayers'

const STANDARD_TUNING = tuningById('standard')
const MODE_KEY = 'cifrasgroup:tunerMode'
const MODES: { id: TunerMode; label: string }[] = [
  { id: 'auto', label: 'Automático' },
  { id: 'string', label: 'Corda a corda' },
  { id: 'chromatic', label: 'Cromático' },
]

function loadMode(): TunerMode {
  try {
    const v = localStorage.getItem(MODE_KEY)
    return v === 'string' || v === 'chromatic' ? v : 'auto'
  } catch { return 'auto' }
}

/** abaixo disso, a confiança do PitchYin é fraca/ambígua demais pra confiar */
const CLARITY_THRESHOLD = 0.4
/** quantas leituras recentes entram na mediana que amortece os saltos */
const PITCH_HISTORY_SIZE = 12
/**
 * O quanto a leitura suavizada anda em direção à mediana a cada quadro (0..1).
 *
 * Era 0.35: o ponteiro perseguia cada micro-variação da corda (o próprio
 * decaimento da nota muda a afinação em alguns cents) e ficava indo e voltando
 * sem parar, o que torna impossível decidir se já está afinado. Mais baixo, o
 * ponteiro leva uns décimos de segundo a mais para chegar, mas *para* quando
 * chega — que é o que se usa para afinar.
 */
const PITCH_SMOOTHING = 0.12
/** abaixo disso o sinal é silêncio — nem vale rodar a detecção de altura */
const RMS_THRESHOLD = 0.01
/** a leitura precisa parar numa corda por esse tempo para ganhar ou perder o ✓ */
const TUNED_HOLD_MS = 700

function rmsOf(buf: Float32Array): number {
  let sum = 0
  for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i]
  return Math.sqrt(sum / buf.length)
}

function median(nums: number[]): number {
  const sorted = [...nums].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

interface Reading {
  note: string
  pc: number
  octave: number
  cents: number
  freq: number
}

function freqToReading(freq: number): Reading {
  const semitoneFromA4 = 12 * Math.log2(freq / 440)
  const midi = Math.round(69 + semitoneFromA4)
  const cents = Math.round((semitoneFromA4 - (midi - 69)) * 100)
  const pc = ((midi % 12) + 12) % 12
  const octave = Math.floor(midi / 12) - 1
  return { note: nameOf(pc), pc, octave, cents, freq }
}

/**
 * @param tuning afinação alvo para comparar a leitura — por padrão a afinação
 * padrão do violão. Quando aberto a partir de uma música, o chamador passa a
 * afinação salva para ela (theory/tunings.ts), então o afinador já "lembra"
 * qual afinação essa música usa sem precisar escolher de novo.
 * @param embedded quando true, renderiza sem a folha modal (usado na aba "Afinação").
 */
export function Tuner({ onClose, tuning = STANDARD_TUNING, embedded = false }: { onClose?: () => void; tuning?: Tuning; embedded?: boolean }) {
  // o microfone só liga quando o usuário manda: com a tela aberta e a escuta
  // sempre ativa, o ponteiro reagia a TV, conversa e ruído de fundo o tempo
  // inteiro — e o app ficava gravando som sem ninguém ter pedido
  const [listenOn, setListenOn] = useState(false)
  const [status, setStatus] = useState<'off' | 'starting' | 'listening' | 'denied' | 'unsupported'>('off')
  const [reading, setReading] = useState<Reading | null>(null)
  const [permHelpOpen, setPermHelpOpen] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [mode, setModeState] = useState<TunerMode>(loadMode)
  const [selected, setSelected] = useState(0)
  // cordas já afinadas nesta escuta; recomeça ao ligar o microfone ou trocar de afinação
  const [tuned, setTuned] = useState<ReadonlySet<number>>(new Set())
  useBackLayer(!embedded, () => onClose?.())
  useBackLayer(permHelpOpen, () => setPermHelpOpen(false))
  const setMode = (m: TunerMode) => {
    setModeState(m)
    try { localStorage.setItem(MODE_KEY, m) } catch { /* sem armazenamento: só não lembra */ }
  }
  const streamRef = useRef<MediaStream | null>(null)
  const audioCtxRef = useRef<AudioContext | null>(null)
  const rafRef = useRef(0)
  // suaviza a leitura entre quadros: sem isso, ruído e erros de oitava da
  // autocorrelação (comuns num sinal rico em harmônicos como o de uma corda
  // dedilhada) faziam o ponteiro saltar mesmo numa nota sustentada e estável
  const historyRef = useRef<number[]>([])
  const smoothedRef = useRef<number | null>(null)
  const lastAcceptedAtRef = useRef(0)

  useEffect(() => {
    if (!listenOn) {
      setStatus('off')
      setReading(null)
      return
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setStatus('unsupported')
      return
    }
    let cancelled = false
    setStatus('starting')
    historyRef.current = []
    smoothedRef.current = null
    lastAcceptedAtRef.current = 0
    void Promise.all([
      getEssentia(),
      navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }),
    ])
      .then(([essentia, stream]) => {
        if (cancelled) { stream.getTracks().forEach((t) => t.stop()); return }
        streamRef.current = stream
        const ctx = new AudioContext()
        audioCtxRef.current = ctx
        const source = ctx.createMediaStreamSource(stream)
        const analyser = ctx.createAnalyser()
        analyser.fftSize = 2048
        source.connect(analyser)
        const buf = new Float32Array(analyser.fftSize)
        setStatus('listening')
        // a detecção de altura (chamada WASM) roda a cada 2 quadros — a
        // 60fps isso ainda dá ~30 leituras/s, de sobra pro olho perceber, e
        // poupa metade das chamadas num celular mais fraco
        let frame = 0
        const tick = () => {
          frame++
          if (frame % 2 === 0) {
            analyser.getFloatTimeDomainData(buf)
            if (rmsOf(buf) >= RMS_THRESHOLD) {
              const sample = pitchFromBuffer(essentia, buf, ctx.sampleRate)
              if (sample && sample.frequency > 60 && sample.frequency < 1500 && sample.confidence >= CLARITY_THRESHOLD) {
                let freq = sample.frequency
                const now = performance.now()
                // uma pausa longa (troca de corda/nota) descarta o histórico —
                // sem isso a suavização "puxa" a leitura nova pra trás por um instante
                if (now - lastAcceptedAtRef.current > 400) {
                  historyRef.current = []
                  smoothedRef.current = null
                }
                lastAcceptedAtRef.current = now
                // lido depois do descarte: numa afinação com cordas em oitava (Drop D,
                // DADGAD), a corda nova era "corrigida" para a oitava da anterior
                const prevSmoothed = smoothedRef.current
                if (prevSmoothed) {
                  // erro de oitava: o detector às vezes prende no dobro/metade
                  // do período real quando um harmônico é mais forte que a fundamental
                  const ratio = freq / prevSmoothed
                  if (ratio > 1.85 && ratio < 2.15) freq /= 2
                  else if (ratio > 0.46 && ratio < 0.54) freq *= 2
                }
                const hist = historyRef.current
                hist.push(freq)
                if (hist.length > PITCH_HISTORY_SIZE) hist.shift()
                const med = median(hist)
                const next = smoothedRef.current === null ? med : smoothedRef.current + (med - smoothedRef.current) * PITCH_SMOOTHING
                smoothedRef.current = next
                // zona morta no que é exibido: variação de menos de ~2,5 cents
                // não mexe no ponteiro nem no número (audio/pitchDisplay.ts)
                setReading((prev) => {
                  const fresh = freqToReading(next)
                  const cents = stabilizeCents(prev && prev.pc === fresh.pc && prev.octave === fresh.octave ? prev.cents : null, fresh.cents)
                  if (prev && prev.pc === fresh.pc && prev.octave === fresh.octave && prev.cents === cents && Math.abs(prev.freq - fresh.freq) < 0.15) {
                    return prev
                  }
                  return { ...fresh, cents }
                })
              }
            }
          }
          rafRef.current = requestAnimationFrame(tick)
        }
        tick()
      })
      .catch(() => setStatus('denied'))

    return () => {
      cancelled = true
      if (rafRef.current) cancelAnimationFrame(rafRef.current)
      streamRef.current?.getTracks().forEach((t) => t.stop())
      void audioCtxRef.current?.close()
    }
  }, [attempt, listenOn])

  // altura real de cada corda solta desta afinação, para tocar a nota-alvo
  const targetFreqs = stringFrequencies(tuning.strings)
  // no automático e no corda a corda, o desvio é contra a corda-alvo (pode
  // passar de ±50 cents numa corda muito frouxa); no cromático, contra a nota
  // mais próxima — que é a leitura estabilizada de sempre
  const target = reading ? tunerTarget(reading.freq, targetFreqs, mode, selected) : null
  const deviation = reading && target ? (mode === 'chromatic' ? reading.cents : target.cents) : 0
  const inTune = reading !== null && Math.abs(deviation) <= IN_TUNE_CENTS
  const tunedString = target?.stringIndex ?? null
  const verdict = tunedString === null ? null : tunedVerdict(deviation)
  useEffect(() => {
    if (tunedString === null || verdict === null) return
    const timer = window.setTimeout(() => {
      setTuned((prev) => {
        if (prev.has(tunedString) === (verdict === 'tuned')) return prev
        const next = new Set(prev)
        if (verdict === 'tuned') next.add(tunedString)
        else next.delete(tunedString)
        return next
      })
    }, TUNED_HOLD_MS)
    return () => window.clearTimeout(timer)
  }, [tunedString, verdict])
  const tuningKey = tuning.strings.join()
  useEffect(() => setTuned(new Set()), [tuningKey])
  const allTuned = tuned.size === tuning.stringNames.length
  const clampedCents = Math.max(-50, Math.min(50, deviation))
  const targetLabel = target?.stringIndex != null
    ? `${6 - target.stringIndex}ª corda (${tuning.stringNames[target.stringIndex]})`
    : null

  const content = (
    <>
      {!embedded && (
        <div className="sheet-head">
          <h3>Afinador</h3>
          <button className="icon" onClick={onClose}><XMarkIcon /></button>
        </div>
      )}

      <p className="hint small">
        Afinação alvo: <strong>{tuning.name}</strong>
        {tuning.id !== 'standard' && ' — a última usada nesta música'}
        <Ajuda className="ml-1" label="Sobre o afinador">
          O microfone só liga quando você toca em “começar a escutar”, para não reagir a conversa ou TV. Referência: A4 = 440 Hz. Automático descobre a corda tocada; corda a corda mede só a corda escolhida, mesmo longe do tom; cromático mostra a nota mais próxima de qualquer som.
        </Ajuda>
      </p>
      <div className="toggle flex w-full my-2 [&>button]:flex-1" role="group" aria-label="Modo do afinador">
        {MODES.map((m) => (
          <button key={m.id} className={mode === m.id ? 'on' : ''} aria-pressed={mode === m.id} onClick={() => setMode(m.id)}>{m.label}</button>
        ))}
      </div>
      {mode === 'string' && <p className="hint small center">Toque na corda que vai afinar. Serve para corda nova ou para descer a afinação.</p>}
      <div className="flex justify-center gap-1.5 my-2">
        {tuning.stringNames.map((name, i) => {
          const match = mode === 'string' ? selected === i : mode === 'auto' && target?.stringIndex === i
          return (
            <button
              key={i}
              type="button"
              className={`relative font-mono text-[.82rem] border rounded-md py-1 px-2 cursor-pointer ${
                match
                  ? 'border-accent2 text-accent2 font-bold bg-[color-mix(in_srgb,var(--accent2)_16%,var(--bg3))]'
                  : 'bg-bg3 border-line text-dim hover:border-accent hover:text-fg'
              }`}
              onClick={() => { if (mode === 'string') setSelected(i); pluckNote(targetFreqs[i]) }}
              aria-pressed={mode === 'string' ? selected === i : undefined}
              aria-label={`${mode === 'string' ? `Afinar a ${6 - i}ª corda (${name}) e ouvir a nota` : `Tocar a nota da ${6 - i}ª corda (${name})`}${tuned.has(i) ? ', já afinada' : ''}`}
              title={`Ouvir ${name} — ${targetFreqs[i].toFixed(1)} Hz`}
            >
              {name}
              {tuned.has(i) && (
                <span className="absolute -top-[7px] -right-[7px] grid place-items-center w-[15px] h-[15px] rounded-full bg-[var(--ok)] text-bg [&>svg]:w-[10px] [&>svg]:h-[10px] [&>svg]:[stroke-width:3.5]">
                  <CheckIcon aria-hidden />
                </span>
              )}
            </button>
          )
        })}
      </div>
      {allTuned && <p className="hint small center" role="status">Todas as cordas afinadas.</p>}

      <div className="flex justify-center my-3">
        <button
          className={`btn${listenOn ? '' : ' primary'} [&>svg]:w-[18px] [&>svg]:h-[18px] flex items-center gap-2`}
          onClick={() => { if (!listenOn) setTuned(new Set()); setListenOn((v) => !v) }}
          aria-pressed={listenOn}
        >
          {listenOn ? <><StopIcon /> parar de escutar</> : <><MicrophoneIcon /> começar a escutar</>}
        </button>
      </div>

      {status === 'unsupported' && <p className="hint danger">Este navegador não dá acesso ao microfone.</p>}
      {status === 'denied' && (
        <div>
          <p className="hint danger">Não consegui acessar o microfone. É preciso permitir o acesso nas configurações.</p>
          <div className="row tight">
            <button className="btn" onClick={() => setPermHelpOpen(true)}>como permitir o microfone</button>
            <button className="icon" onClick={() => setAttempt((n) => n + 1)} aria-label="Tentar de novo" title="Tentar de novo">
              <ArrowPathIcon />
            </button>
          </div>
        </div>
      )}
      {status === 'starting' && <p className="hint">Pedindo acesso ao microfone…</p>}

      {status === 'listening' && (
        reading ? (
          <TunerGauge reading={reading} inTune={inTune} cents={clampedCents} deviation={deviation} targetLabel={targetLabel} embedded={embedded} />
        ) : (
          <p className="hint">Toque uma corda ou nota isolada, num ambiente silencioso.</p>
        )
      )}
    </>
  )

  const permHelp = permHelpOpen && (
    <div className="sheet-backdrop" onClick={(e) => { e.stopPropagation(); setPermHelpOpen(false) }}>
      <div className="sheet small" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <h3>Permitir o microfone</h3>
          <button className="icon" onClick={() => setPermHelpOpen(false)}><XMarkIcon /></button>
        </div>
        {Capacitor.isNativePlatform() ? (
          <ol className="my-3 pl-5 flex flex-col gap-1.5 text-[.85rem]">
            <li>Abra os <strong>Ajustes</strong> (Configurações) do celular</li>
            <li>Toque em <strong>Apps</strong> (ou "Aplicativos")</li>
            <li>Procure e toque em <strong>CifrasGroup</strong></li>
            <li>Toque em <strong>Permissões</strong></li>
            <li>Toque em <strong>Microfone</strong> e escolha <strong>Permitir</strong></li>
          </ol>
        ) : (
          <ol className="my-3 pl-5 flex flex-col gap-1.5 text-[.85rem]">
            <li>Toque no ícone de cadeado (ou "ⓘ") ao lado do endereço, na barra do navegador</li>
            <li>Toque em <strong>Permissões do site</strong> (ou "Configurações do site")</li>
            <li>Procure <strong>Microfone</strong> e escolha <strong>Permitir</strong></li>
            <li>Recarregue a página</li>
          </ol>
        )}
        <p className="hint small">Depois de permitir, volte aqui e toque em "tentar de novo".</p>
        <button className="btn primary wide" onClick={() => { setPermHelpOpen(false); setAttempt((n) => n + 1) }}>já permiti, tentar de novo</button>
      </div>
    </div>
  )

  if (embedded) return <div>{content}{permHelp}</div>

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet small" onClick={(e) => e.stopPropagation()}>
        {content}
      </div>
      {permHelp}
    </div>
  )
}

/**
 * Mostrador do afinador: ponteiro em arco, nota e a frequência exata em Hz.
 *
 * A barra horizontal anterior dizia se estava perto do centro, mas não *quanto*
 * nem em que frequência — que é o número que se usa para conferir a afinação
 * contra uma referência (A4=440) ou para afinar um instrumento que não é
 * violão. O ponteiro em arco também é mais legível de longe que um traço
 * deslizando: o ângulo se percebe de relance.
 */
const NEEDLE_SWEEP = 55 // graus para cada lado, correspondendo a ±50 cents

function TunerGauge({ reading, inTune, cents, deviation, targetLabel, embedded }: {
  reading: Reading
  inTune: boolean
  /** desvio já limitado a ±50, para o ponteiro */
  cents: number
  /** desvio real em cents contra o alvo do modo */
  deviation: number
  /** "6ª corda (E)" nos modos com corda-alvo; null no cromático */
  targetLabel: string | null
  embedded: boolean
}) {
  const angle = (cents / 50) * NEEDLE_SWEEP
  const pivotX = 150
  const pivotY = 118
  const needleLen = 96
  const accentClass = inTune ? 'text-accent2' : 'text-accent'

  return (
    <div className="flex flex-col items-center gap-2 pt-5 pb-1.5">
      <div className={`font-bold font-mono leading-none ${embedded ? 'text-[3.6rem]' : 'text-5xl'} ${inTune ? 'text-accent2' : 'text-fg'}`}>
        {reading.note}<sub className="text-[1.1rem] text-dim">{reading.octave}</sub>
      </div>
      <div className={`font-mono leading-none ${embedded ? 'text-[1.6rem]' : 'text-[1.35rem]'} ${accentClass}`}>{reading.freq.toFixed(1).replace('.', ',')} Hz</div>

      <svg
        className={`w-full h-auto ${embedded ? 'max-w-[460px]' : 'max-w-[320px]'}`}
        viewBox="0 0 300 132"
        role="img"
        aria-label={`${reading.note}${reading.octave}, ${reading.freq.toFixed(1)} hertz, ${deviation} cents${targetLabel ? ` da ${targetLabel}` : ''}`}
      >
        {/* marcas: as três centrais delimitam a zona afinada (±5 cents) */}
        {[-50, -30, -15, -5, 0, 5, 15, 30, 50].map((c) => {
          const a = ((c / 50) * NEEDLE_SWEEP * Math.PI) / 180
          const inner = c === 0 ? 74 : Math.abs(c) <= 5 ? 84 : 90
          const outer = 106
          const center = Math.abs(c) <= 5
          return (
            <line
              key={c}
              x1={pivotX + Math.sin(a) * inner}
              y1={pivotY - Math.cos(a) * inner}
              x2={pivotX + Math.sin(a) * outer}
              y2={pivotY - Math.cos(a) * outer}
              strokeWidth={center ? 2.5 : 2}
              className={center ? 'stroke-dim' : 'stroke-line'}
            />
          )
        })}
        <text x={pivotX - 128} y={64} fontSize={20} textAnchor="middle" className="fill-dim">♭</text>
        <text x={pivotX + 120} y={64} fontSize={20} textAnchor="middle" className="fill-dim">♯</text>
        <line
          x1={pivotX}
          y1={pivotY}
          x2={pivotX + Math.sin((angle * Math.PI) / 180) * needleLen}
          y2={pivotY - Math.cos((angle * Math.PI) / 180) * needleLen}
          strokeWidth={2.5}
          strokeLinecap="round"
          className={`transition-all duration-300 ease-out ${inTune ? 'stroke-accent2' : 'stroke-accent'}`}
        />
        <circle cx={pivotX} cy={pivotY} r={7} strokeWidth={2} className="fill-bg3 stroke-line" />
      </svg>

      <div className="text-[.8rem] text-dim font-mono">
        {deviation > 0 ? '+' : ''}{deviation} cents{targetLabel && <> · {targetLabel}</>}
      </div>
      {!inTune && Math.abs(deviation) > 5 && targetLabel && (
        <div className={`text-[.85rem] font-semibold ${Math.abs(deviation) > 50 ? 'text-accent' : 'text-dim'}`}>
          {deviation < 0 ? 'aperte a corda ↑' : 'afrouxe a corda ↓'}
        </div>
      )}
      <div className="flex flex-wrap justify-center gap-1 mt-1.5">
        {SHARP_NAMES.map((n, pc) => (
          <span
            key={n}
            className={`font-mono text-[.72rem] px-[.15rem] ${pc === reading.pc ? 'text-accent font-bold border-b-2 border-accent' : 'text-dim'}`}
          >
            {n}
          </span>
        ))}
      </div>
    </div>
  )
}
