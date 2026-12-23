import { DisposableBag } from '@engine/core/disposable';

type Progress = (ratio: number) => void;

interface Entry<T> {
  readonly bag: DisposableBag;
  readonly ready: Promise<T>;
  users: number;
  value?: T;
}

export function createAirframeCache<Id, T>(
  lifetime: DisposableBag,
  load: (id: Id, bag: DisposableBag, progress?: Progress) => Promise<T>,
  capacity = 2,
) {
  const entries = new Map<Id, Entry<T>>();
  lifetime.add(() => {
    for (const { bag } of entries.values()) bag.dispose();
    entries.clear();
  });

  function trim() {
    for (const [id, entry] of entries) {
      if (entries.size <= capacity) break;
      if (entry.users) continue;
      entries.delete(id);
      entry.bag.dispose();
    }
  }

  function start(id: Id, progress?: Progress): Entry<T> {
    const bag = new DisposableBag();
    async function assemble() {
      const value = await load(id, bag, progress);
      if (bag.isDisposed) throw new Error('Aircraft released during assembly');
      entry.value = value;
      return value;
    }
    const ready = assemble().catch((error: unknown) => {
      if (entries.get(id) === entry) entries.delete(id);
      bag.dispose();
      throw error;
    });
    const entry: Entry<T> = { bag, ready, users: 0 };
    return entry;
  }

  function acquire(id: Id, progress?: Progress) {
    if (lifetime.isDisposed) throw new Error('Flight closed');
    const entry = entries.get(id) ?? start(id, progress);
    entries.delete(id);
    entries.set(id, entry);
    entry.users++;
    trim();
    let released = false;
    return {
      ready: entry.ready,
      release() {
        if (released) return;
        released = true;
        entry.users--;
        trim();
      },
    };
  }

  return { acquire, peek: (id: Id) => entries.get(id)?.value };
}
