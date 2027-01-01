/**
 * Parser de cifras em texto puro.
 *
 * Reconhece o formato do CifraClub (linha de acordes acima da linha de letra),
 * ChordPro ([C]colchetes na letra), marcações de seção e tablaturas.
 */

import { isChordToken, parseChord } from '../theory/chord'

export type LineKind = 'chords' | 'lyrics' | 'tab' | 'section' | 'blank'

export interface ChordHit {
  /** coluna onde o acorde começa na linha original */
  col: number
  symbol: string
}

export interface CifraLine {
  kind: LineKind
  text: string
  chords: ChordHit[]
  /** repetições escritas no meio da linha de acordes ("2x"): exibidas, mas não são acordes */
  marks?: ChordHit[]
  /** a linha veio com o nome da seção junto ("[Intro] Bm7  E7") */
  labeled?: boolean
}

export interface ParsedCifra {
  title: string | null
  artist: string | null
  /** tom declarado no cabeçalho, se houver */
  declaredKey: string | null
  capo: number | null
  lines: CifraLine[]
}

// nomes de seção em português (CifraClub/Cifra Nova) e em inglês (Ultimate Guitar e afins)
const SECTION_RE =
  /^\s*(\[[^\]]+\]|\{[^}]+\}|(intro|primeira parte|segunda parte|refr[ãa]o|verso|verse|chorus|bridge|ponte|solo|final|ending|outro|pr[ée][-\s]?refr[ãa]o|pre[-\s]?chorus|coda|interl[úu]dio|interlude|base)\s*:?\s*)$/i

// nome da seção na mesma linha dos acordes: "[Intro] Bm7  E7" ou "Intro: Bm7  E7"
const INLINE_SECTION_RE = /^(\s*(?:\[([^\]]+)\]|([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ0-9 -]*):)\s*)(\S.*)$/

/** "2x", "(2x)", "x2" */
const REPEAT_RE = /^\(?(?:\d{1,2}x|x\d{1,2})\)?$/i
/** pontuação solta entre acordes: | || |: :| - – / . , % ( ) */
const SEPARATOR_RE = /^[|:()\-–—/.,%*~]+$/

function isTabLine(line: string): boolean {
  if (/^\s*[EADGBe]\|/.test(line)) return true
  const dashes = (line.match(/-/g) ?? []).length
  return dashes >= 6 && dashes / Math.max(1, line.trim().length) > 0.4
}

export function tokenize(line: string): { token: string; col: number }[] {
  const out: { token: string; col: number }[] = []
  const re = /\S+/g
  let m: RegExpExecArray | null
  while ((m = re.exec(line)) !== null) out.push({ token: m[0], col: m.index })
  return out
}

/** Remove separadores comuns de linha de acorde nas pontas de um token: `| ( ) ,` */
export function cleanChordToken(token: string): string {
  return token.replace(/^[|(]+|[|),]+$/g, '')
}

/**
 * Uma linha é de acordes quando todos os tokens significativos são acordes —
 * ou foram marcados manualmente como acorde pelo usuário (edição de cifra).
 */
function analyzeChordLine(line: string, manualChordTokens?: Set<string>): Pick<CifraLine, 'chords' | 'marks'> | null {
  const tokens = tokenize(line)
  if (tokens.length === 0) return null
  const hits: ChordHit[] = []
  const marks: ChordHit[] = []
  for (const { token, col } of tokens) {
    // o token cru vem primeiro: "C7M(9)" não pode perder os parênteses
    if (isChordToken(token) || manualChordTokens?.has(token)) {
      hits.push({ col, symbol: token })
      continue
    }
    if (SEPARATOR_RE.test(token)) continue
    if (REPEAT_RE.test(token)) {
      marks.push({ col, symbol: token })
      continue
    }
    // só então tenta remover separadores comuns de linha de acorde: | ( ) ,
    const clean = cleanChordToken(token)
    if (clean === '') continue
    if (!isChordToken(clean) && !manualChordTokens?.has(clean)) return null
    hits.push({ col, symbol: clean })
  }
  if (hits.length === 0) return null
  return marks.length > 0 ? { chords: hits, marks } : { chords: hits }
}

/** Converte ChordPro ([C]texto) em par linha-de-acordes + linha-de-letra. */
function expandChordPro(line: string, manualChordTokens?: Set<string>): { chordLine: string; lyricLine: string } | null {
  // "[Final]" e "[Base]" também começam com letra de nota: só vale se for acorde
  const inBrackets = [...line.matchAll(/\[([^\]]+)\]/g)].map((x) => x[1])
  if (!inBrackets.some((t) => isChordToken(t) || manualChordTokens?.has(t))) return null
  let chordLine = ''
  let lyricLine = ''
  const re = /\[([^\]]+)\]|([^[]+)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(line)) !== null) {
    if (m[1] !== undefined) {
      while (chordLine.length < lyricLine.length) chordLine += ' '
      chordLine += m[1] + ' '
    } else {
      lyricLine += m[2]
    }
  }
  return { chordLine: chordLine.replace(/\s+$/, ''), lyricLine }
}

/** Tags do Ultimate Guitar: [ch]C[/ch] vira colchete de ChordPro, [tab]/[/tab] são só marcadores de bloco. */
function stripSourceTags(text: string): string {
  return text
    .replace(/\[ch\]([^[]+)\[\/ch\]/gi, '[$1]')
    .replace(/^\s*\[\/?tab\]\s*$/gim, '')
}

export function parseCifra(
  raw: string,
  meta?: { title?: string; artist?: string },
  manualChordTokens?: Set<string>,
): ParsedCifra {
  const rawLines = stripSourceTags(raw).replace(/\r\n?/g, '\n').split('\n')
  const lines: CifraLine[] = []

  let title = meta?.title ?? null
  let artist = meta?.artist ?? null
  let declaredKey: string | null = null
  let capo: number | null = null

  // cabeçalho do CifraClub/Cifra Nova ("tom: G", "Capotraste na 2ª casa") e do
  // Ultimate Guitar e afins, em inglês ("Key: G", "Capo: 2")
  const headerScan = rawLines.slice(0, 12).join('\n')
  const keyM = /\b(tom|key)\s*:?\s*([A-G][#b]?m?)/i.exec(headerScan)
  if (keyM) declaredKey = keyM[2]
  const capoM = /\b(capotraste|capo)\D{0,20}(\d{1,2})/i.exec(headerScan)
  if (capoM) capo = parseInt(capoM[2], 10)

  for (const original of rawLines) {
    const line = original.replace(/\t/g, '    ')

    if (line.trim() === '') {
      lines.push({ kind: 'blank', text: '', chords: [] })
      continue
    }
    // cabeçalho ("Capotraste na 2ª casa", "Capo: 2", "Key: G", "Tuning: ...")
    if (/^\s*(tom|key|capotraste|capo|afina[çc][ãa]o|tuning)\s*[:.]/i.test(line)) continue
    if (/^\s*(capotraste|capo)\b/i.test(line)) continue
    if (isTabLine(line)) {
      lines.push({ kind: 'tab', text: line, chords: [] })
      continue
    }
    if (SECTION_RE.test(line)) {
      lines.push({ kind: 'section', text: line.trim().replace(/^[[{]|[\]}]$/g, ''), chords: [] })
      continue
    }

    const inline = INLINE_SECTION_RE.exec(line)
    if (inline) {
      const label = (inline[2] ?? inline[3]).trim()
      const chordLine = ' '.repeat(inline[1].length) + inline[4]
      const found = isChordToken(label) || manualChordTokens?.has(label) ? null : analyzeChordLine(chordLine, manualChordTokens)
      if (found) {
        lines.push({ kind: 'section', text: label, chords: [] })
        lines.push({ kind: 'chords', text: chordLine, ...found, labeled: true })
        continue
      }
    }

    const cp = expandChordPro(line, manualChordTokens)
    if (cp) {
      const hits = analyzeChordLine(cp.chordLine, manualChordTokens)
      lines.push({ kind: 'chords', text: cp.chordLine, ...(hits ?? { chords: [] }) })
      if (cp.lyricLine.trim()) lines.push({ kind: 'lyrics', text: cp.lyricLine, chords: [] })
      continue
    }

    const hits = analyzeChordLine(line, manualChordTokens)
    if (hits) lines.push({ kind: 'chords', text: line, ...hits })
    else lines.push({ kind: 'lyrics', text: line, chords: [] })
  }

  // remove linhas em branco repetidas nas pontas
  while (lines.length && lines[0].kind === 'blank') lines.shift()
  while (lines.length && lines[lines.length - 1].kind === 'blank') lines.pop()

  return { title, artist, declaredKey, capo, lines }
}

const PART_LABEL_RE = /^\s*parte\s+\d+\s*(de|\/)\s*\d+\s*$/i

/**
 * Uma linha "conta como tablatura" para fins de esconder/mostrar quando:
 *  - já é uma tablatura ASCII de fato (kind 'tab');
 *  - é um texto "parte 1 de 2" (CifraClub costuma dividir tablaturas longas
 *    assim — é cabeçalho de tablatura, não letra);
 *  - é uma linha de acordes sem letra logo abaixo — um lick/riff isolado,
 *    mais próximo de uma indicação de tablatura do que de algo pra cantar.
 *    Exceção: a linha que já traz o nome da seção ("[Intro] Bm7  E7") fica visível.
 */
export function isTabLikeLine(lines: CifraLine[], index: number): boolean {
  const line = lines[index]
  if (line.kind === 'tab') return true
  if (PART_LABEL_RE.test(line.text)) return true
  if (line.kind === 'chords') {
    if (line.labeled) return false
    const next = lines[index + 1]
    return !next || next.kind !== 'lyrics'
  }
  return false
}

/** Todos os símbolos de acorde na ordem em que aparecem (com repetições). */
export function chordSequence(parsed: ParsedCifra): string[] {
  const out: string[] = []
  for (const l of parsed.lines) for (const c of l.chords) out.push(c.symbol)
  return out
}

/** Símbolos únicos, ordenados por frequência decrescente. */
export function uniqueChords(parsed: ParsedCifra): { symbol: string; count: number }[] {
  const counts = new Map<string, number>()
  for (const s of chordSequence(parsed)) counts.set(s, (counts.get(s) ?? 0) + 1)
  return [...counts.entries()]
    .map(([symbol, count]) => ({ symbol, count }))
    .sort((a, b) => b.count - a.count)
}

/** Tom provável, pela primeira e última fundamental + frequência. */
export function guessKeyFromSymbols(seq: string[]): number | null {
  if (seq.length === 0) return null
  const counts = new Map<number, number>()
  seq.forEach((s, i) => {
    const c = parseChord(s)
    if (!c) return
    let w = 1
    if (i === 0) w += 2
    if (i === seq.length - 1) w += 3
    counts.set(c.rootPc, (counts.get(c.rootPc) ?? 0) + w)
  })
  let best: number | null = null
  let bestN = -1
  for (const [pc, n] of counts) if (n > bestN) { bestN = n; best = pc }
  return best
}

export function guessKey(parsed: ParsedCifra): number | null {
  return guessKeyFromSymbols(chordSequence(parsed))
}

export interface KeyGuess {
  pc: number
  /** true quando o acorde de tônica detectado é menor (ex.: "Am") */
  minor: boolean
}

/**
 * Igual a `guessKeyFromSymbols`, mas também decide maior/menor: entre as
 * ocorrências do pitch class vencedor, o modo é o que a maioria das
 * ocorrências realmente toca (tríade maior vs. menor) — não um palpite pela
 * armadura, já que a cifra não declara isso em lugar nenhum.
 */
export function guessKeyModeFromSymbols(seq: string[]): KeyGuess | null {
  const pc = guessKeyFromSymbols(seq)
  if (pc === null) return null
  let majorCount = 0
  let minorCount = 0
  for (const s of seq) {
    const c = parseChord(s)
    if (!c || c.rootPc !== pc) continue
    if (c.triad === 'min' || c.triad === 'dim') minorCount++
    else majorCount++
  }
  return { pc, minor: minorCount > majorCount }
}

/** Acordes e marcas de repetição da linha, na ordem em que aparecem. */
export function chordLineItems(line: CifraLine): (ChordHit & { mark: boolean })[] {
  return [
    ...line.chords.map((c) => ({ ...c, mark: false })),
    ...(line.marks ?? []).map((c) => ({ ...c, mark: true })),
  ].sort((a, b) => a.col - b.col)
}

/**
 * Reconstrói a linha de acordes com símbolos novos, preservando o alinhamento
 * com a letra sempre que o texto novo couber.
 */
export function renderChordLine(line: CifraLine, mapSymbol: (s: string) => string): string {
  let out = ''
  for (const hit of chordLineItems(line)) {
    const sym = hit.mark ? hit.symbol : mapSymbol(hit.symbol)
    let col = hit.col
    if (col < out.length + 1 && out.length > 0) col = out.length + 1
    while (out.length < col) out += ' '
    out += sym
  }
  return out
}
