const lockName = 'skydecor-auth-refresh'

function openLockDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(lockName, 1)
    request.onupgradeneeded = () => request.result.createObjectStore('locks')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(new Error('Unable to coordinate sign-in between tabs'))
    request.onblocked = () => reject(new Error('Unable to coordinate sign-in between tabs'))
  })
}

export async function withRefreshLock<T>(operation: (signal?: AbortSignal) => Promise<T>): Promise<T> {
  if (navigator.locks) return navigator.locks.request(lockName, () => operation())

  // IndexedDB read-write transactions serialize across tabs and release automatically if a tab closes.
  const db = await openLockDatabase()
  return new Promise<T>((resolve, reject) => {
    const controller = new AbortController()
    const transaction = db.transaction('locks', 'readwrite')
    const store = transaction.objectStore('locks')
    let started = false
    let finished = false
    let result: T
    let failure: unknown
    let failed = false
    const keepAlive = () => {
      const request = store.get(lockName)
      request.onsuccess = () => {
        if (!started) {
          started = true
          operation(controller.signal).then((value) => { result = value }, (error) => { failed = true; failure = error }).finally(() => { finished = true })
        }
        if (!finished) keepAlive()
      }
    }
    transaction.oncomplete = () => { db.close(); if (failed) reject(failure); else resolve(result) }
    transaction.onabort = () => { controller.abort(); db.close(); reject(new Error('Unable to coordinate sign-in between tabs')) }
    transaction.onerror = () => { controller.abort() }
    keepAlive()
  })
}
