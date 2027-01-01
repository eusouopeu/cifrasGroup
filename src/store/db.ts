/**
 * Persistência local em IndexedDB. Sem servidor, sem conta.
 *
 * Versões anteriores guardavam tudo em localStorage, serializando o banco
 * inteiro a cada mudança — lento e limitado a poucos MB. Na primeira carga,
 * se o IndexedDB estiver vazio, o que estiver no localStorage é migrado para
 * lá automaticamente e a chave antiga é removida.
 */
import { idbGet, idbSet } from './idb'
import { computeSongMeta, META_VERSION, type SongMeta } from '../cifra/meta'
import { buildView } from '../cifra/view'

export interface SongSettings {
  /** semitons de transposição aplicados sobre a cifra original */
  transpose: number
  capo: number
  /** 0 = original, 1 = nível 1, 2 = nível 1 + melhor tom */
  simplifyLevel: 0 | 1 | 2
  /** limiar de semelhança do nível 1 (0..1) */
  threshold: number
  paletteId: string
  rhythmId: string | null
  /** andamento do metrônomo em batidas por minuto */
  bpm: number
  /** tocar os golpes da batida junto com o clique */
  playPattern: boolean
  /** clique do metrônomo audível */
  playClick: boolean
  /** trocas manuais feitas pelo usuário: símbolo original -> símbolo escolhido, no tom original da cifra */
  overrides: Record<string, string>
  /** false/ausente em bancos antigos, que guardavam a troca no tom exibido — ver normalize() */
  overridesInOriginalKey: boolean
  scrollSpeed: number
  /** rolagem automática atrelada ao andamento: uma linha da cifra por compasso do metrônomo */
  scrollSyncBpm: boolean
  /** id do catálogo em theory/tunings.ts */
  tuning: string
  /**
   * Digitação preferida por acorde, só para a faixa de acordes desta música —
   * chave é o símbolo exibido, valor é a "impressão digital" da digitação
   * (theory/voicings.ts#voicingFingerprint). Não afeta outras músicas nem o
   * grid de "construção dos acordes".
   */
  preferredVoicings: Record<string, string>
  /** tokens que o parser não reconheceu como acorde, mas o usuário marcou manualmente na edição da cifra */
  manualChordTokens: string[]
}

export interface PracticeStats {
  /** sessões de prática nesta música (até 30/12/2026, só com o metrônomo ligado) */
  count: number
  /** soma do tempo das sessões, em ms */
  totalMs: number
  lastPlayedAt: number | null
}

export interface Song {
  id: string
  title: string
  artist: string
  source: string | null
  /** texto original da cifra, nunca modificado */
  raw: string
  /** `raw` de antes da última edição de texto — permite desfazer 1 nível; limpo depois de usado */
  previousRaw?: string
  /** anotações livres do usuário (ex.: "repetir refrão 2x") */
  notes: string
  /** tags livres do usuário, para busca e filtro na biblioteca (ex.: "roda", "iniciante") */
  tags: string[]
  createdAt: number
  updatedAt: number
  settings: SongSettings
  /** dificuldade, nº de acordes e prévia — calculados uma vez a partir de `raw`, nunca recalculados na biblioteca */
  meta: SongMeta
  practice: PracticeStats
}

export interface SongList {
  id: string
  name: string
  description: string
  songIds: string[]
  createdAt: number
  /** quando cada música entrou na lista (id -> ms) — base da ordem "mais antigas" */
  addedAt?: Record<string, number>
  /** como a lista é exibida; a ordem manual de `songIds` não muda (store/listOrder.ts) */
  sort?: 'manual' | 'oldest' | 'newest' | 'title'
}

export interface DB {
  version: 1
  songs: Record<string, Song>
  lists: SongList[]
  /**
   * Tempo praticado por dia ("AAAA-MM-DD" local -> ms), somando todas as
   * músicas. É o que permite meta semanal e sequência de dias
   * (store/practiceGoals.ts) — `Song.practice` só guarda totais e o último dia.
   */
  practiceDays: Record<string, number>
  /** meta de prática da semana, em minutos; 0 = sem meta */
  weeklyGoalMin: number
}

const KEY = 'cifrasgroup:v1'

export const DEFAULT_SETTINGS: SongSettings = {
  transpose: 0,
  capo: 0,
  simplifyLevel: 0,
  threshold: 0.8,
  paletteId: 'original',
  rhythmId: null,
  bpm: 90,
  playPattern: true,
  playClick: true,
  overrides: {},
  overridesInOriginalKey: true,
  scrollSpeed: 0,
  scrollSyncBpm: false,
  tuning: 'standard',
  preferredVoicings: {},
  manualChordTokens: [],
}

export const DEFAULT_PRACTICE: PracticeStats = { count: 0, totalMs: 0, lastPlayedAt: null }

// nenhuma lista de fábrica: a "Favoritas" que era semeada aqui nunca teve como
// ser preenchida (não existe botão de favoritar em lugar nenhum do app) e ainda
// era protegida contra apagar, então ficava para sempre vazia na tela de Listas
function emptyDB(): DB {
  return { version: 1, songs: {}, lists: [], practiceDays: {}, weeklyGoalMin: 0 }
}

function normalize(db: DB): DB {
  // backfill para bancos salvos antes da meta semanal existir
  if (typeof db.practiceDays !== 'object' || db.practiceDays === null) db.practiceDays = {}
  if (typeof db.weeklyGoalMin !== 'number' || !Number.isFinite(db.weeklyGoalMin)) db.weeklyGoalMin = 0
  for (const s of Object.values(db.songs)) {
    const overridesMigrated = s.settings?.overridesInOriginalKey === true
    s.settings = { ...DEFAULT_SETTINGS, ...s.settings }
    s.notes ??= ''
    s.tags ??= []
    if (!overridesMigrated) {
      // traz as trocas antigas para o tom original, mantendo na tela o mesmo acorde
      if (Object.keys(s.settings.overrides).length > 0) {
        const { move, effectiveTranspose } = buildView(s.raw, s.settings)
        s.settings.overrides = Object.fromEntries(Object.entries(s.settings.overrides).map(([from, to]) => [from, move(to, -effectiveTranspose)]))
      }
      s.settings.overridesInOriginalKey = true
    }
    // bancos salvos antes do campo `meta` existir ou com a leitura de uma versão anterior
    if (s.meta?.v !== META_VERSION) s.meta = computeSongMeta(s.raw)
    // backfill para bancos salvos antes das estatísticas de prática existirem
    s.practice ??= { ...DEFAULT_PRACTICE }
  }
  return db
}

function parseLegacy(raw: string): DB | null {
  try {
    const db = JSON.parse(raw) as DB
    if (!db.songs || !db.lists) return null
    return normalize(db)
  } catch {
    return null
  }
}

/**
 * Carrega o banco do IndexedDB, migrando do localStorage legado na primeira vez.
 * Falha de leitura é propagada: devolver um banco vazio fazia o app abrir "zerado"
 * e a primeira mudança gravar esse vazio por cima da biblioteca de verdade.
 */
export async function loadDBAsync(): Promise<DB> {
  const fromIdb = await idbGet<DB>(KEY)
  if (fromIdb && fromIdb.songs && fromIdb.lists) return normalize(fromIdb)

  const legacyRaw = localStorage.getItem(KEY)
  if (legacyRaw) {
    const migrated = parseLegacy(legacyRaw)
    if (migrated) {
      await idbSet(KEY, migrated)
      localStorage.removeItem(KEY)
      return migrated
    }
  }
  return emptyDB()
}

/** Retorna true se salvou; false se o navegador recusou a gravação. */
export async function saveDBAsync(db: DB): Promise<boolean> {
  try {
    await idbSet(KEY, db)
    return true
  } catch {
    return false
  }
}

export function newId(): string {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4)
}

export function exportDB(db: DB): string {
  return JSON.stringify(db, null, 2)
}

export function importDB(json: string): DB | null {
  return parseLegacy(json)
}

/**
 * Mescla um backup importado com a biblioteca atual, em vez de substituir tudo.
 * Músicas com título+artista já existentes são consideradas duplicadas e
 * mantidas como estão (a versão atual prevalece); as demais entram com IDs
 * novos, para nunca colidir com os IDs da biblioteca atual. Listas com o
 * mesmo nome (ex.: "Favoritas") recebem as músicas que faltam; as demais
 * entram como listas novas.
 *
 * Devolve também o mapa "id no backup -> id nesta biblioteca": as gravações de
 * prática ficam fora do documento (store/recordings.ts) e só podem ser
 * restauradas depois com esse mapa em mãos (store/backup.ts).
 */
export function mergeDB(current: DB, incoming: DB): { db: DB; idMap: Map<string, string> } {
  const norm = (t: string) => t.trim().toLowerCase()
  const songs = { ...current.songs }
  const idMap = new Map<string, string>()

  for (const [oldId, song] of Object.entries(incoming.songs)) {
    const dup = Object.values(songs).find((s) => norm(s.title) === norm(song.title) && norm(s.artist) === norm(song.artist))
    if (dup) {
      idMap.set(oldId, dup.id)
      continue
    }
    const id = newId()
    songs[id] = { ...song, id }
    idMap.set(oldId, id)
  }

  const lists = current.lists.map((l) => ({ ...l, songIds: [...l.songIds] }))
  // o mesmo dia pode estar nos dois (backup feito deste aparelho): fica o maior,
  // para reimportar não dobrar o tempo praticado
  const practiceDays = { ...current.practiceDays }
  for (const [day, ms] of Object.entries(incoming.practiceDays ?? {})) practiceDays[day] = Math.max(practiceDays[day] ?? 0, ms)
  return { db: { ...current, songs, lists: mergeLists(lists, incoming.lists, idMap), practiceDays }, idMap }
}

function mergeLists(lists: SongList[], incomingLists: SongList[], idMap: Map<string, string>): SongList[] {
  const norm = (t: string) => t.trim().toLowerCase()
  const out = lists
  for (const incList of incomingLists) {
    const mappedIds = incList.songIds.map((id) => idMap.get(id)).filter((x): x is string => !!x)
    const existing = out.find((l) => norm(l.name) === norm(incList.name))
    // datas de entrada na lista seguem as músicas para os ids novos
    const mappedAdded: Record<string, number> = {}
    for (const [oldId, t] of Object.entries(incList.addedAt ?? {})) {
      const id = idMap.get(oldId)
      if (id) mappedAdded[id] = t
    }
    if (existing) {
      for (const id of mappedIds) {
        if (existing.songIds.includes(id)) continue
        existing.songIds.push(id)
        existing.addedAt = { ...existing.addedAt, [id]: mappedAdded[id] ?? Date.now() }
      }
    } else {
      out.push({ ...incList, id: newId(), songIds: mappedIds, addedAt: mappedAdded })
    }
  }
  return out
}
