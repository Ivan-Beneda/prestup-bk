// Read only the flat, UTF-8 timetable text entries we support. Nothing is
// extracted to disk. Files, row counts, expansion and downloads are bounded.
const MiB = 1024 * 1024;
const zipLimit = 18 * MiB;
const decoder = new TextDecoder('utf-8', { fatal: true });
const supported =
  /^(?:agency|calendar|calendar_dates|routes|trips|stops|stop_times|transfers|feed_info|frequencies)\.txt$/;
const checksums = Uint32Array.from({ length: 256 }, (_, i) => {
  for (let bit = 0; bit < 8; bit++) i = (i >>> 1) ^ (i & 1 ? 0xedb88320 : 0);
  return i;
});
export function crc32(bytes) {
  let sum = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) sum = checksums[(sum ^ bytes[i]) & 255] ^ (sum >>> 8);
  return (sum ^ -1) >>> 0;
}

async function collect(stream, limit, exact, notify) {
  const reader = stream.getReader();
  const chunks = [];
  const target = exact === undefined ? null : new Uint8Array(exact);
  let size = 0,
    last = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) throw Error('limit');
      if (notify && size - last >= 256 * 1024) {
        notify(size);
        last = size;
      }
      if (target) target.set(value, size - value.length);
      else chunks.push(value);
    }
    if (exact !== undefined && exact !== size) throw Error('length');
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
  if (target) return target;
  const bytes = new Uint8Array(size);
  let i = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, i);
    i += chunk.length;
  }
  return bytes;
}

export async function fetchArchive(url, signal, notify) {
  const response = await fetch(url, {
    signal,
    mode: 'cors',
    credentials: 'omit',
    cache: 'no-store',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
  });
  if (!response.ok || !response.body) throw Error('network');
  if (Number(response.headers.get('Content-Length')) > zipLimit) throw Error('limit');
  const total = Number(response.headers.get('Content-Length'));
  const bytes = await collect(response.body, zipLimit, undefined, (n) => notify?.(n, total));
  return { bytes, fetched: Math.floor(Date.now() / 1000) };
}

export function archive(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 22 || bytes.length > zipLimit) throw Error('zip');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (i) => view.getUint16(i, true);
  const u32 = (i) => view.getUint32(i, true);
  let end = bytes.length - 22;
  while (
    end >= 0 &&
    bytes.length - end <= 65557 &&
    (u32(end) !== 0x06054b50 || end + 22 + u16(end + 20) !== bytes.length)
  )
    end--;
  if (end < 0 || bytes.length - end > 65557 || u16(end + 4) || u16(end + 6)) throw Error('zip');
  const count = u16(end + 10);
  let i = u32(end + 16),
    total = 0;
  const boundary = i,
    entries = new Map();
  if (!count || count > 120 || u16(end + 8) !== count || i + u32(end + 12) !== end) throw Error('zip');
  for (let n = 0; n < count; n++) {
    if (i + 46 > end || u32(i) !== 0x02014b50) throw Error('directory');
    const label = decoder.decode(bytes.subarray(i + 46, i + 46 + u16(i + 28)));
    const next = i + 46 + u16(i + 28) + u16(i + 30) + u16(i + 32);
    if (next > end) throw Error('directory');
    if (supported.test(label)) {
      const size = u32(i + 24),
        length = u32(i + 20),
        checksum = u32(i + 16),
        method = u16(i + 10),
        header = u32(i + 42);
      total += size;
      if (
        entries.has(label) ||
        u16(i + 8) & 1 ||
        u16(i + 34) ||
        ![0, 8].includes(method) ||
        total > 100 * MiB ||
        size > (label === 'stop_times.txt' ? 78 : 9) * MiB
      )
        throw Error('entry');
      if (
        header + 30 > boundary ||
        u32(header) !== 0x04034b50 ||
        u16(header + 6) & 1 ||
        u16(header + 8) !== method
      )
        throw Error('header');
      const nameEnd = header + 30 + u16(header + 26);
      const from = nameEnd + u16(header + 28);
      if (from + length > boundary || decoder.decode(bytes.subarray(header + 30, nameEnd)) !== label)
        throw Error('entry');
      entries.set(label, { size, length, from, method, checksum });
    }
    i = next;
  }
  if (i !== end) throw Error('directory');
  return async (name) => {
    const entry = entries.get(name + '.txt');
    if (!entry) return null;
    const { size, length, from, method, checksum } = entry;
    const compressed = bytes.subarray(from, from + length);
    let raw = compressed;
    if (method === 8) {
      if (typeof DecompressionStream !== 'function') throw Error('unsupported');
      let inflate;
      try {
        inflate = new DecompressionStream('deflate-raw');
      } catch {
        throw Error('unsupported');
      }
      raw = await collect(new Blob([compressed]).stream().pipeThrough(inflate), size, size);
    }
    if (raw.length !== size || crc32(raw) !== checksum) throw Error('checksum');
    return decoder.decode(raw);
  };
}
