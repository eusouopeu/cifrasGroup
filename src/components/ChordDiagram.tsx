import { useState } from 'react'
import { ChevronLeftIcon, ChevronRightIcon } from '@heroicons/react/24/outline'
import { chordPrefersFlats, parseChord } from '../theory/chord'
import { nameOf } from '../theory/notes'
import { tuningById, type Tuning } from '../theory/tunings'
import { allVoicings, voicingDegrees, type Voicing } from '../theory/voicings'

const DEFAULT_TUNING: Tuning = tuningById('standard')

const FRETS = 5

/**
 * Numeração de dedo por corda (1 = indicador .. 4 = mindinho), estimada pela
 * ordem crescente de casa — não é a única digitação possível, mas é a
 * referência que a maioria dos métodos de violão ensina.
 */
function fingerNumbers(voicing: Voicing): (number | null)[] {
  const idxs = voicing.frets
    .map((f, i) => ({ f, i }))
    .filter(({ f }) => f !== null && f > 0 && !(voicing.barre !== null && f === voicing.barre))
  idxs.sort((a, b) => (a.f as number) - (b.f as number) || a.i - b.i)
  const out: (number | null)[] = voicing.frets.map(() => null)
  idxs.forEach(({ i }, n) => { out[i] = (voicing.barre !== null ? 1 : 0) + n + 1 })
  return out
}

export function GuitarDiagram({ symbol, voicing, size = 1, showDegrees = true, tuning = DEFAULT_TUNING }: {
  symbol: string
  voicing: Voicing
  size?: number
  showDegrees?: boolean
  tuning?: Tuning
}) {
  const chord = parseChord(symbol)
  const w = 96 * size
  const h = 128 * size
  const padX = 12 * size
  const padTop = 24 * size
  const gridW = w - padX * 2
  const gridH = h - padTop - 18 * size
  const dx = gridW / 5
  const dy = gridH / FRETS

  // a 1ª linha do grid representa o traste ANTES da primeira casa pisada
  // (por isso "-1"): sem o ajuste, uma nota bem na casa mais grave da janela
  // cai em cima da própria linha, colidindo com os símbolos de corda solta/presa
  const base = voicing.minFret > 0 && voicing.maxFret > FRETS ? voicing.minFret - 1 : 0
  const degrees = chord ? voicingDegrees(voicing, chord.rootPc, tuning.strings) : voicing.frets.map(() => null)
  const fingers = fingerNumbers(voicing)

  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="diagram">
      {/* pestana */}
      {voicing.barre !== null && (
        <>
          <rect
            x={padX - 4 * size}
            y={padTop + (voicing.barre - base - 0.5) * dy - 4 * size}
            width={gridW + 8 * size}
            height={8 * size}
            rx={4 * size}
            className="fill-accent opacity-85"
          />
          <text
            x={padX - 10 * size}
            y={padTop + (voicing.barre - base - 0.5) * dy + 3 * size}
            className="fill-dim font-bold"
            fontSize={7.5 * size}
            textAnchor="middle"
          >
            1
          </text>
        </>
      )}
      {/* cordas */}
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <line key={`s${i}`} x1={padX + i * dx} y1={padTop} x2={padX + i * dx} y2={padTop + gridH} strokeWidth={1} className="stroke-line" />
      ))}
      {/* trastes */}
      {Array.from({ length: FRETS + 1 }, (_, i) => {
        const isNut = i === 0 && base === 0
        return (
          <line
            key={`f${i}`}
            x1={padX}
            y1={padTop + i * dy}
            x2={padX + gridW}
            y2={padTop + i * dy}
            strokeWidth={isNut ? 3 : 1}
            className={isNut ? 'stroke-fg' : 'stroke-line'}
          />
        )
      })}
      {base > 0 && (
        <text x={padX + gridW + 4 * size} y={padTop + dy * 0.7} className="fill-dim" fontSize={9 * size}>
          {base + 1}ª
        </text>
      )}
      {/* marcações por corda */}
      {voicing.frets.map((f, i) => {
        const x = padX + i * dx
        if (f === null) return <text key={i} x={x} y={padTop - 6 * size} className="fill-dim" fontSize={10 * size} textAnchor="middle">×</text>
        if (f === 0) return <circle key={i} cx={x} cy={padTop - 9 * size} r={3.2 * size} strokeWidth={1.4} className="fill-none stroke-fg" />
        const rel = f - base
        const covered = voicing.barre !== null && f === voicing.barre
        if (covered) return null
        const cy = padTop + (rel - 0.5) * dy
        return (
          <g key={i}>
            <circle cx={x} cy={cy} r={5.2 * size} className="fill-accent" />
            {fingers[i] !== null && (
              <text x={x} y={cy + 2.6 * size} className="fill-[#14161a] font-bold" fontSize={7 * size} textAnchor="middle">{fingers[i]}</text>
            )}
          </g>
        )
      })}
      {/* graus */}
      {showDegrees &&
        degrees.map((d, i) =>
          d === null ? null : (
            <text key={`d${i}`} x={padX + i * dx} y={h - 5 * size} className="fill-dim" fontSize={8 * size} textAnchor="middle">
              {d}
            </text>
          ),
        )}
      {/* nomes das cordas */}
      {!showDegrees &&
        tuning.stringNames.map((n, i) => (
          <text key={`n${i}`} x={padX + i * dx} y={h - 5 * size} className="fill-dim" fontSize={8 * size} textAnchor="middle">
            {n}
          </text>
        ))}
    </svg>
  )
}

const WHITE = [0, 2, 4, 5, 7, 9, 11]
const BLACK: Record<number, number> = { 1: 0, 3: 1, 6: 3, 8: 4, 10: 5 }

export function PianoDiagram({ symbol, size = 1 }: { symbol: string; size?: number }) {
  const chord = parseChord(symbol)
  const pcs = new Set(chord?.pcs ?? [])
  const flats = chordPrefersFlats(symbol)
  const octaves = 2
  const kw = 13 * size
  const kh = 54 * size
  const w = kw * 7 * octaves + 2
  const h = kh + 16 * size

  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="diagram">
      {Array.from({ length: octaves }, (_, o) =>
        WHITE.map((pc, i) => {
          const x = (o * 7 + i) * kw + 1
          const on = pcs.has(pc)
          return (
            <g key={`w${o}-${i}`}>
              <rect x={x} y={0} width={kw - 1} height={kh} rx={2} strokeWidth={1} className={on ? 'fill-accent stroke-line' : 'fill-bg2 stroke-line'} />
              {on && (
                <text x={x + (kw - 1) / 2} y={kh - 6 * size} className="fill-[#14161a] font-semibold" fontSize={7 * size} textAnchor="middle">
                  {nameOf(pc, flats)}
                </text>
              )}
            </g>
          )
        }),
      )}
      {Array.from({ length: octaves }, (_, o) =>
        Object.entries(BLACK).map(([pcs2, idx]) => {
          const pc = Number(pcs2)
          const x = (o * 7 + idx + 1) * kw - kw * 0.3 + 1
          const on = pcs.has(pc)
          return (
            <g key={`b${o}-${pc}`}>
              <rect x={x} y={0} width={kw * 0.6} height={kh * 0.62} rx={2} className={on ? 'fill-accent2' : 'fill-fg'} />
              {on && (
                <text x={x + (kw * 0.6) / 2} y={kh * 0.62 - 5 * size} className="fill-[#14161a] font-semibold" fontSize={6 * size} textAnchor="middle">
                  {nameOf(pc, flats)}
                </text>
              )}
            </g>
          )
        }),
      )}
      {chord && (
        <text x={2} y={h - 3} className="fill-dim" fontSize={9 * size}>
          {chord.pcs.length} notas
        </text>
      )}
    </svg>
  )
}

export function ChordCard({ symbol, instrument, compact = false, tuning = DEFAULT_TUNING }: {
  symbol: string
  instrument: 'guitar' | 'piano'
  compact?: boolean
  tuning?: Tuning
}) {
  if (instrument === 'piano') {
    return (
      <div className="chordcard">
        <div className="mono text-[.82rem] text-accent font-bold mb-[.2rem]">{symbol}</div>
        <PianoDiagram symbol={symbol} size={compact ? 0.85 : 1} />
      </div>
    )
  }
  const vs = allVoicings(symbol, 3, tuning.strings)
  if (vs.length === 0) {
    return (
      <div className="chordcard">
        <div className="mono text-[.82rem] text-accent font-bold mb-[.2rem]">{symbol}</div>
        <div className="text-[.68rem] text-dim p-[1rem_.3rem]">sem digitação viável no violão</div>
      </div>
    )
  }
  if (compact) return <CompactChordCard symbol={symbol} voicings={vs} tuning={tuning} />
  return (
    <div className="chordcard">
      <div className="mono text-[.82rem] text-accent font-bold mb-[.2rem]">{symbol}</div>
      <div className="flex gap-2 flex-wrap justify-center">
        {vs.map((v, i) => (
          <div key={i} className="flex flex-col items-center">
            <GuitarDiagram symbol={symbol} voicing={v} size={1} tuning={tuning} />
            <div className="voicing-meta">
              {v.barre !== null ? 'pestana' : 'sem pestana'} · {v.open} solta{v.open === 1 ? '' : 's'} · {v.muted} muda{v.muted === 1 ? '' : 's'}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

/** Cartão compacto do grid de acordes: mostra uma digitação por vez, com setas para ciclar entre as melhores sem abrir a ficha completa. */
function CompactChordCard({ symbol, voicings, tuning }: { symbol: string; voicings: Voicing[]; tuning: Tuning }) {
  const [idx, setIdx] = useState(0)
  const safeIdx = idx % voicings.length
  const v = voicings[safeIdx]
  return (
    <div className="chordcard">
      <div className="mono text-[.82rem] text-accent font-bold mb-[.2rem]">{symbol}</div>
      <GuitarDiagram symbol={symbol} voicing={v} size={0.85} tuning={tuning} />
      {voicings.length > 1 && (
        <div className="flex items-center justify-center gap-[.2rem] -mt-[.2rem]">
          <button
            className="icon small text-base p-[0_.4rem] leading-none min-w-7 min-h-7"
            aria-label="Digitação anterior"
            onClick={(e) => { e.stopPropagation(); setIdx((i) => (i - 1 + voicings.length) % voicings.length) }}
          >
            <ChevronLeftIcon />
          </button>
          <span className="text-[.62rem] text-dim">{safeIdx + 1}/{voicings.length}</span>
          <button
            className="icon small text-base p-[0_.4rem] leading-none min-w-7 min-h-7"
            aria-label="Próxima digitação"
            onClick={(e) => { e.stopPropagation(); setIdx((i) => (i + 1) % voicings.length) }}
          >
            <ChevronRightIcon />
          </button>
        </div>
      )}
    </div>
  )
}
