'use strict';
// Minimal ZIP writer (no dependencies): lets "npm run webspace:pack" build the upload ZIP on Windows, macOS and Linux.
// Supports files only (folders are implied by the paths), deflate compression, UTF-8 names. Uses zlib.crc32 (Node 22+).
const zlib = require('zlib');
const fs = require('fs');

function dosDateTime(d) {
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  return { time, date };
}

class ZipWriter {
  constructor(file) { this.fd = fs.openSync(file, 'w'); this.pos = 0; this.entries = []; this.names = new Set(); }
  _write(buf) { fs.writeSync(this.fd, buf); this.pos += buf.length; }
  add(name, data, mtime = new Date()) {
    name = name.replace(/\\/g, '/').replace(/^\/+/, '');
    if (this.names.has(name)) throw new Error('duplicate zip entry: ' + name);
    this.names.add(name);
    const raw = Buffer.isBuffer(data) ? data : Buffer.from(String(data), 'utf8');
    const crc = zlib.crc32(raw) >>> 0;
    let body = zlib.deflateRawSync(raw, { level: 9 }); let method = 8;
    if (body.length >= raw.length) { body = raw; method = 0; }
    const nameBuf = Buffer.from(name, 'utf8'); const { time, date } = dosDateTime(mtime);
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0800, 6); h.writeUInt16LE(method, 8);
    h.writeUInt16LE(time, 10); h.writeUInt16LE(date, 12); h.writeUInt32LE(crc, 14);
    h.writeUInt32LE(body.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(nameBuf.length, 26); h.writeUInt16LE(0, 28);
    const offset = this.pos;
    this._write(h); this._write(nameBuf); this._write(body);
    this.entries.push({ nameBuf, method, time, date, crc, csize: body.length, size: raw.length, offset });
  }
  close() {
    const start = this.pos;
    for (const e of this.entries) {
      const c = Buffer.alloc(46);
      c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(0x031e, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(e.method, 10);
      c.writeUInt16LE(e.time, 12); c.writeUInt16LE(e.date, 14); c.writeUInt32LE(e.crc, 16); c.writeUInt32LE(e.csize, 20); c.writeUInt32LE(e.size, 24);
      c.writeUInt16LE(e.nameBuf.length, 28); c.writeUInt16LE(0, 30); c.writeUInt16LE(0, 32); c.writeUInt16LE(0, 34); c.writeUInt16LE(0, 36);
      c.writeUInt32LE(0o100644 << 16 >>> 0, 38); c.writeUInt32LE(e.offset, 42);
      this._write(c); this._write(e.nameBuf);
    }
    const size = this.pos - start;
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(this.entries.length, 8); end.writeUInt16LE(this.entries.length, 10);
    end.writeUInt32LE(size, 12); end.writeUInt32LE(start, 16);
    this._write(end); fs.closeSync(this.fd);
    return this.entries.length;
  }
}

module.exports = { ZipWriter };
