import { describe, expect, it, vi } from 'vitest'
import { buildView } from '../cifra/view'
import { META_VERSION } from '../cifra/meta'

let read: () => Promise<unknown>
vi.mock('./idb', () => ({ idbGet: () => read(), idbSet: vi.fn(), idbDelete: vi.fn() }))
import { importDB, loadDBAsync } from './db'
import { parseBackup } from './backup'

const oldDb = () => ({
  version: 1, lists: [],
  songs: { a: { id: 'a', title: 'A', artist: '', raw: 'C  Am  C\nla', settings: { transpose: 2, overrides: { Am: 'Bm7' } }, meta: { chordCount: 99, difficulty: 'difícil', topChords: [] } } },
})

describe('carga da biblioteca', () => {
  it('falha de leitura é avisada, não vira biblioteca vazia', async () => {
    read = async () => { throw new Error('disco') }
    await expect(loadDBAsync()).rejects.toThrow('disco')
  })
  it('recalcula os dados derivados de versões antigas', async () => {
    read = async () => oldDb()
    const meta = (await loadDBAsync()).songs.a.meta
    expect(meta).toMatchObject({ v: META_VERSION, chordCount: 2, topChords: ['C', 'Am'] })
  })
  it('troca manual antiga continua mostrando o mesmo acorde e passa a acompanhar o tom', () => {
    const once = importDB(JSON.stringify(oldDb()))!
    const again = importDB(JSON.stringify(once))!
    for (const db of [once, again]) {
      const s = db.songs.a
      expect(s.settings.overrides).toEqual({ Am: 'Am7' })
      expect(buildView(s.raw, s.settings).map.get('Am')).toBe('Bm7')
    }
  })
})

describe('backup ilegível', () => {
  it('gravação corrompida devolve null em vez de lançar', () => {
    const file = { format: 'cifrasgroup-backup', version: 2, db: oldDb(), recordings: { a: [{ id: 'r', data: '%%%', mime: 'audio/webm' }] } }
    expect(parseBackup(JSON.stringify(file))).toBeNull()
  })
})
