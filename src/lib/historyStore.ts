import type { WatchEntry } from "@shared/watchHistory.ts";

/** Kept in this browser only: the parents' viewing history is never sent to a server. */
export interface StoredHistory {
  entries: WatchEntry[];
  aiChannels: string[];
  importedAt: string | null;
}

const DB_NAME = "handpicked-history";
const STORE = "state";
const KEY = "history";

export const EMPTY_HISTORY: StoredHistory = { entries: [], aiChannels: [], importedAt: null };

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function loadHistory(): Promise<StoredHistory> {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const request = db.transaction(STORE).objectStore(STORE).get(KEY);
      request.onsuccess = () => resolve((request.result as StoredHistory | undefined) ?? EMPTY_HISTORY);
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}

/** Reads, changes and writes in one transaction, so quick successive edits are not lost. */
export async function updateHistory(change: (current: StoredHistory) => StoredHistory): Promise<StoredHistory> {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE, "readwrite");
      const store = transaction.objectStore(STORE);
      let next = EMPTY_HISTORY;
      const request = store.get(KEY);
      request.onsuccess = () => {
        next = change((request.result as StoredHistory | undefined) ?? EMPTY_HISTORY);
        store.put(next, KEY);
      };
      transaction.oncomplete = () => resolve(next);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}
