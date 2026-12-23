type Addresses = readonly [current: string, ...older: string[]];

const session = new Map<string, string>();

function readJson([current, ...older]: Addresses): unknown {
  const pending = session.get(current);
  if (pending !== undefined) return JSON.parse(pending);
  try {
    for (const name of [current, ...older]) {
      const value = localStorage.getItem(name);
      if (value != null) return JSON.parse(value);
    }
  } catch {}
  return null;
}

export function jsonSlot<T>(addresses: Addresses, decode: (raw: unknown) => T) {
  const [current] = addresses;
  return {
    read: (): T => decode(readJson(addresses)),
    write(value: T): boolean {
      const snapshot = JSON.stringify(decode(value));
      try {
        localStorage.setItem(current, snapshot);
        session.delete(current);
        return true;
      } catch {
        session.set(current, snapshot);
        return false;
      }
    },
  };
}

export function forget(addresses: Addresses) {
  const [current] = addresses;
  try {
    for (const name of addresses.toReversed()) localStorage.removeItem(name);
    session.delete(current);
    return true;
  } catch {
    return false;
  }
}

export function estimatedBytes(entries: readonly Addresses[]): number | null {
  try {
    let bytes = 0;
    for (const key of new Set(entries.flat())) {
      const value = localStorage.getItem(key);
      if (value != null) bytes += (key.length + value.length) * 2;
    }
    return bytes;
  } catch {
    return null;
  }
}
