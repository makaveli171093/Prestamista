'use strict';
(function (root) {
  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      t[i] = c >>> 0;
    }
    return t;
  })();

  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  function u16(v, buf, off) { buf[off] = v & 0xff; buf[off + 1] = (v >>> 8) & 0xff; }
  function u32(v, buf, off) {
    buf[off] = v & 0xff; buf[off + 1] = (v >>> 8) & 0xff;
    buf[off + 2] = (v >>> 16) & 0xff; buf[off + 3] = (v >>> 24) & 0xff;
  }
  function r16(b, off) { return b[off] | (b[off + 1] << 8); }
  function r32(b, off) { return (b[off] | (b[off + 1] << 8) | (b[off + 2] << 16) | (b[off + 3] << 24)) >>> 0; }

  function createZip(entries) {
    const enc = new TextEncoder();
    const parts = [];
    const centrals = [];
    let offset = 0;

    for (const entry of entries) {
      const nameBytes = enc.encode(entry.name);
      const data = entry.data instanceof Uint8Array ? entry.data : new Uint8Array(entry.data);
      const crc = crc32(data);

      const local = new Uint8Array(30 + nameBytes.length);
      u32(0x04034b50, local, 0);
      u16(20, local, 4);
      u16(0x0800, local, 6); // UTF-8 filename
      u16(0, local, 8); // STORE
      u16(0, local, 10);
      u16(0, local, 12);
      u32(crc, local, 14);
      u32(data.length, local, 18);
      u32(data.length, local, 22);
      u16(nameBytes.length, local, 26);
      u16(0, local, 28);
      local.set(nameBytes, 30);

      parts.push(local, data);

      const central = new Uint8Array(46 + nameBytes.length);
      u32(0x02014b50, central, 0);
      u16(20, central, 4);
      u16(20, central, 6);
      u16(0x0800, central, 8);
      u16(0, central, 10);
      u16(0, central, 12);
      u16(0, central, 14);
      u32(crc, central, 16);
      u32(data.length, central, 20);
      u32(data.length, central, 24);
      u16(nameBytes.length, central, 28);
      u16(0, central, 30);
      u16(0, central, 32);
      u16(0, central, 34);
      u16(0, central, 36);
      u32(0, central, 38);
      u32(offset, central, 42);
      central.set(nameBytes, 46);
      centrals.push(central);

      offset += local.length + data.length;
    }

    let cdSize = 0;
    for (const c of centrals) cdSize += c.length;

    const eocd = new Uint8Array(22);
    u32(0x06054b50, eocd, 0);
    u16(0, eocd, 4);
    u16(0, eocd, 6);
    u16(centrals.length, eocd, 8);
    u16(centrals.length, eocd, 10);
    u32(cdSize, eocd, 12);
    u32(offset, eocd, 16);
    u16(0, eocd, 20);

    const total = offset + cdSize + eocd.length;
    const out = new Uint8Array(total);
    let pos = 0;
    for (const p of parts) { out.set(p, pos); pos += p.length; }
    for (const c of centrals) { out.set(c, pos); pos += c.length; }
    out.set(eocd, pos);
    return out;
  }

  async function inflateRaw(compressed) {
    if (typeof DecompressionStream === 'undefined') {
      throw Error('Este navegador no soporta descomprimir archivos ZIP.');
    }
    const ds = new DecompressionStream('deflate-raw');
    const writer = ds.writable.getWriter();
    writer.write(compressed);
    writer.close();
    const chunks = [];
    const reader = ds.readable.getReader();
    let total = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      chunks.push(value);
      total += value.length;
      if (total > 32 * 1024 * 1024) throw Error('Archivo demasiado grande.');
    }
    const out = new Uint8Array(total);
    let off = 0;
    for (const c of chunks) { out.set(c, off); off += c.length; }
    return out;
  }

  async function parseZip(buffer) {
    const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    let eocdPos = -1;
    const minPos = Math.max(0, bytes.length - 65557);
    for (let i = bytes.length - 22; i >= minPos; i--) {
      if (r32(bytes, i) === 0x06054b50) { eocdPos = i; break; }
    }
    if (eocdPos < 0) throw Error('Archivo ZIP inválido.');
    const count = r16(bytes, eocdPos + 10);
    const cdOffset = r32(bytes, eocdPos + 16);
    const dec = new TextDecoder();
    const result = new Map();

    let pos = cdOffset;
    for (let i = 0; i < count; i++) {
      if (r32(bytes, pos) !== 0x02014b50) throw Error('Directorio ZIP corrupto.');
      const method = r16(bytes, pos + 10);
      const compSize = r32(bytes, pos + 20);
      const uncompSize = r32(bytes, pos + 24);
      const nameLen = r16(bytes, pos + 28);
      const extraLen = r16(bytes, pos + 30);
      const commentLen = r16(bytes, pos + 32);
      const localOff = r32(bytes, pos + 42);
      const name = dec.decode(bytes.subarray(pos + 46, pos + 46 + nameLen));
      pos += 46 + nameLen + extraLen + commentLen;

      if (name.includes('..') || name.startsWith('/') || name.includes('\\')) {
        throw Error('Nombre de archivo inválido en la copia.');
      }
      if (uncompSize > 32 * 1024 * 1024) throw Error('Archivo demasiado grande.');
      if (r32(bytes, localOff) !== 0x04034b50) throw Error('Cabecera ZIP inválida.');
      const lNameLen = r16(bytes, localOff + 26);
      const lExtraLen = r16(bytes, localOff + 28);
      const dataStart = localOff + 30 + lNameLen + lExtraLen;
      const slice = bytes.subarray(dataStart, dataStart + compSize);

      let data;
      if (method === 0) data = slice.slice();
      else if (method === 8) data = await inflateRaw(slice);
      else throw Error('Método de compresión ZIP no soportado (' + method + ').');
      result.set(name, data);
    }
    return result;
  }

  const api = { createZip, parseZip, crc32 };
  if (typeof module !== 'undefined') module.exports = api;
  else root.WebZip = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
