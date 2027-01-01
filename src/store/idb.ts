/**
 * Wrapper mínimo e promisificado sobre IndexedDB — só o que o app precisa:
 * um único object store chave-valor. Sem dependências externas.
 */

const DB_NAME = 'cifrasgroup'
const STORE = 'kv'
const DB_VERSION = 1

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE)
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

let dbPromise: Promise<IDBDatabase> | null = null
function getDB(): Promise<IDBDatabase> {
  if (!dbPromise) {
    const opening = openDatabase()
    dbPromise = opening
    const forget = () => { if (dbPromise === opening) dbPromise = null }
    opening.then(
      (db) => {
        // o sistema pode fechar a conexão (memória, app muito tempo em segundo plano)
        db.onclose = forget
        db.onversionchange = () => { db.close(); forget() }
      },
      // abertura que falhou não fica guardada: a próxima chamada tenta de novo
      forget,
    )
  }
  return dbPromise
}

/** Abre a transação; se a conexão guardada já estava fechada, reabre uma vez. */
async function openTx(mode: IDBTransactionMode): Promise<IDBTransaction> {
  const db = await getDB()
  try {
    return db.transaction(STORE, mode)
  } catch {
    dbPromise = null
    return (await getDB()).transaction(STORE, mode)
  }
}

async function write(run: (store: IDBObjectStore) => void): Promise<void> {
  const tx = await openTx('readwrite')
  return new Promise((resolve, reject) => {
    run(tx.objectStore(STORE))
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
    // falta de espaço aborta a transação sem passar por onerror
    tx.onabort = () => reject(tx.error)
  })
}

export async function idbGet<T>(key: string): Promise<T | undefined> {
  const tx = await openTx('readonly')
  return new Promise((resolve, reject) => {
    const req = tx.objectStore(STORE).get(key)
    req.onsuccess = () => resolve(req.result as T | undefined)
    req.onerror = () => reject(req.error)
    tx.onabort = () => reject(tx.error)
  })
}

export function idbSet(key: string, value: unknown): Promise<void> {
  return write((store) => { store.put(value, key) })
}

export function idbDelete(key: string): Promise<void> {
  return write((store) => { store.delete(key) })
}
