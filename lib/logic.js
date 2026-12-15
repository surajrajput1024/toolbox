/* Pure, DOM-free logic for the toolbox tools. Node-testable (see test/logic.test.js). */
(function (g) {
  'use strict';
  const enc = (s) => new TextEncoder().encode(s);
  const dec = (b) => new TextDecoder('utf-8', { fatal: true }).decode(b);

  // ---- Developer ----
  function jsonFormat(s, indent) { return JSON.stringify(JSON.parse(s), null, indent === undefined ? 2 : indent); }
  function b64FromBytes(u8) { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); }
  function b64ToBytes(b64) { const bin = atob(b64.replace(/-/g, '+').replace(/_/g, '/').replace(/\s+/g, '')); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }
  const b64Encode = (s) => b64FromBytes(enc(s));
  const b64Decode = (s) => dec(b64ToBytes(s));
  function urlDecode(s) { return decodeURIComponent(s.replace(/\+/g, ' ')); }
  /** Decode only. Signature is NOT verified. */
  function jwtDecode(t) {
    const p = t.trim().split('.');
    if (p.length < 2) throw new Error('not a JWT');
    return { header: JSON.parse(b64Decode(p[0])), payload: JSON.parse(b64Decode(p[1])), signature: p[2] || '' };
  }
  const hex = (u8) => Array.from(u8, (b) => b.toString(16).padStart(2, '0')).join('');
  async function shaHex(algo, u8) { return hex(new Uint8Array(await crypto.subtle.digest(algo, u8))); }
  /** MD5 (WebCrypto has none). Not for security use. */
  function md5(u8) {
    const K = new Int32Array(64), S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
    for (let i = 0; i < 64; i++) K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) | 0;
    const n = u8.length, len = ((n + 8) >> 6 << 6) + 64, m = new Uint8Array(len); m.set(u8); m[n] = 0x80;
    const dv = new DataView(m.buffer); dv.setUint32(len - 8, (n << 3) >>> 0, true); dv.setUint32(len - 4, Math.floor(n / 536870912), true);
    let a0 = 0x67452301, b0 = 0xefcdab89 | 0, c0 = 0x98badcfe | 0, d0 = 0x10325476;
    for (let o = 0; o < len; o += 64) {
      let A = a0, B = b0, C = c0, D = d0;
      for (let i = 0; i < 64; i++) {
        let F, gi;
        if (i < 16) { F = (B & C) | (~B & D); gi = i; } else if (i < 32) { F = (D & B) | (~D & C); gi = (5 * i + 1) & 15; }
        else if (i < 48) { F = B ^ C ^ D; gi = (3 * i + 5) & 15; } else { F = C ^ (B | ~D); gi = (7 * i) & 15; }
        F = (F + A + K[i] + dv.getUint32(o + gi * 4, true)) | 0; A = D; D = C; C = B;
        const s = S[(i >> 4) * 4 + (i & 3)]; B = (B + ((F << s) | (F >>> (32 - s)))) | 0;
      }
      a0 = (a0 + A) | 0; b0 = (b0 + B) | 0; c0 = (c0 + C) | 0; d0 = (d0 + D) | 0;
    }
    const out = new Uint8Array(16), ov = new DataView(out.buffer);
    [a0, b0, c0, d0].forEach((v, i) => ov.setInt32(i * 4, v, true)); return hex(out);
  }
  function uuidV4(rnd) {
    const b = rnd || crypto.getRandomValues(new Uint8Array(16)); b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
    const h = hex(b); return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  }
  /** Line diff via LCS. Returns [{t:' '|'+'|'-', s}]. shortcut: O(n*m) memory, fine for <3000 lines. */
  function diffLines(a, b) {
    const x = a.split('\n'), y = b.split('\n'), n = x.length, m = y.length;
    const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = x[i] === y[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    const out = []; let i = 0, j = 0;
    while (i < n && j < m) { if (x[i] === y[j]) { out.push({ t: ' ', s: x[i] }); i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) out.push({ t: '-', s: x[i++] }); else out.push({ t: '+', s: y[j++] }); }
    while (i < n) out.push({ t: '-', s: x[i++] }); while (j < m) out.push({ t: '+', s: y[j++] }); return out;
  }
  /** Epoch seconds or ms (auto by magnitude) <-> ISO. */
  function tsToDate(v) { const n = Number(v); if (!isFinite(n)) throw new Error('bad number'); return new Date(Math.abs(n) < 1e11 ? n * 1000 : n); }

  // ---- Text ----
  function textStats(s) {
    const words = (s.trim().match(/\S+/g) || []).length;
    return { chars: s.length, charsNoSpace: s.replace(/\s/g, '').length, words, lines: s ? s.split('\n').length : 0, sentences: (s.match(/[^.!?।]+[.!?।]+/g) || []).length };
  }
  const cap = (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
  const CASES = {
    upper: (s) => s.toUpperCase(), lower: (s) => s.toLowerCase(),
    title: (s) => s.toLowerCase().replace(/\b\p{L}/gu, (c) => c.toUpperCase()),
    sentence: (s) => s.toLowerCase().replace(/(^\s*|[.!?]\s+)(\p{L})/gu, (m, a, c) => a + c.toUpperCase()),
    camel: (s) => { const w = s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean); return w[0] ? w[0] + w.slice(1).map(cap).join('') : ''; },
    snake: (s) => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).join('_'),
    kebab: (s) => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).join('-')
  };
  function cleanSpaces(s) { return s.replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim(); }

  // ---- India calculators ----
  function emi(P, annualPct, months) {
    if (!(P > 0 && months > 0 && annualPct >= 0)) throw new Error('bad input');
    const r = annualPct / 1200, e = r === 0 ? P / months : P * r * Math.pow(1 + r, months) / (Math.pow(1 + r, months) - 1);
    return { emi: e, total: e * months, interest: e * months - P };
  }
  function gst(amount, ratePct, inclusive) {
    if (!(amount >= 0 && ratePct >= 0)) throw new Error('bad input');
    const base = inclusive ? amount / (1 + ratePct / 100) : amount, tax = base * ratePct / 100;
    return { base, tax, cgst: tax / 2, sgst: tax / 2, total: base + tax };
  }
  /** Future value of monthly SIP, payment at start of each month (common calculator convention). */
  function sip(monthly, annualPct, years) {
    if (!(monthly > 0 && years > 0 && annualPct >= 0)) throw new Error('bad input');
    const n = Math.round(years * 12), r = annualPct / 1200, fv = r === 0 ? monthly * n : monthly * ((Math.pow(1 + r, n) - 1) / r) * (1 + r);
    return { invested: monthly * n, value: fv, gain: fv - monthly * n };
  }
  function age(dob, on) {
    if (dob > on) throw new Error('dob after date');
    let tm = (on.getFullYear() - dob.getFullYear()) * 12 + on.getMonth() - dob.getMonth();
    const at = (k) => { const t = dob.getMonth() + k, last = new Date(dob.getFullYear(), t + 1, 0).getDate(); return new Date(dob.getFullYear(), t, Math.min(dob.getDate(), last)); };
    if (at(tm) > on) tm--; // anchor = dob + tm months, day clamped to month end
    const y = Math.floor(tm / 12), m = tm % 12, d = Math.round((on - at(tm)) / 864e5);
    let next = new Date(on.getFullYear(), dob.getMonth(), dob.getDate()); if (next < on) next = new Date(on.getFullYear() + 1, dob.getMonth(), dob.getDate());
    return { y, m, d, days: Math.floor((on - dob) / 864e5), nextBirthdayDays: Math.round((next - on) / 864e5) };
  }
  const pct = {
    of: (p, v) => v * p / 100, is: (a, b) => a / b * 100, change: (a, b) => (b - a) / a * 100
  };
  const inr = (n) => '₹' + Math.round(n).toLocaleString('en-IN');

  // ---- PDF e-sign ----
  const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'], p2 = (n) => String(n).padStart(2, '0');
  /** Date as text for a field. fmt: dmy 15/12/2026, dmy-, mdy, ymd, mon (15 Dec 2026), long (15 December 2026). */
  function formatDate(d, fmt) {
    const D = d.getDate(), M = d.getMonth(), Y = d.getFullYear();
    switch (fmt) {
      case 'dmy-': return `${p2(D)}-${p2(M + 1)}-${Y}`; case 'mdy': return `${p2(M + 1)}/${p2(D)}/${Y}`; case 'ymd': return `${Y}-${p2(M + 1)}-${p2(D)}`;
      case 'mon': return `${D} ${MON[M].slice(0, 3)} ${Y}`; case 'long': return `${D} ${MON[M]} ${Y}`; default: return `${p2(D)}/${p2(M + 1)}/${Y}`;
    }
  }
  /**
   * Map a point on the page AS DISPLAYED (points, origin top-left, y down) to PDF user space for a page with /Rotate = rot (clockwise, multiple of 90)
   * and crop box {cx, cy, cw, ch}. Returns the PDF point plus the counter-clockwise angle to draw upright content so it reads upright in the view.
   */
  function viewToPdf(m) {
    const r = ((Math.round(m.rot / 90) * 90) % 360 + 360) % 360, { cx, cy, cw, ch, vx, vy } = m; let x, y;
    if (r === 90) { x = vy; y = vx; } else if (r === 180) { x = cw - vx; y = vy; } else if (r === 270) { x = cw - vy; y = ch - vx; } else { x = vx; y = ch - vy; }
    return { x: cx + x, y: cy + y, angle: r };
  }

  /** Minimal ZIP writer (method 0 = stored; PDFs are already compressed). files: [{name, data: Uint8Array}] -> Uint8Array. */
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(u8) { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
  function zipStore(files, when) {
    const d = when || new Date(), dt = ((d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)), dd = (((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate());
    const parts = [], cen = []; let off = 0;
    const u16 = (v) => [v & 255, (v >>> 8) & 255], u32 = (v) => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];
    files.forEach((f) => { const nm = enc(f.name), crc = crc32(f.data), sz = f.data.length;
      const lh = Uint8Array.from([0x50, 0x4b, 3, 4, 20, 0, 0, 8, 0, 0, ...u16(dt), ...u16(dd), ...u32(crc), ...u32(sz), ...u32(sz), ...u16(nm.length), 0, 0]);
      parts.push(lh, nm, f.data);
      cen.push(Uint8Array.from([0x50, 0x4b, 1, 2, 20, 0, 20, 0, 0, 8, 0, 0, ...u16(dt), ...u16(dd), ...u32(crc), ...u32(sz), ...u32(sz), ...u16(nm.length), 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ...u32(off)]), nm);
      off += lh.length + nm.length + sz; });
    const cl = cen.reduce((a, b) => a + b.length, 0), end = Uint8Array.from([0x50, 0x4b, 5, 6, 0, 0, 0, 0, ...u16(files.length), ...u16(files.length), ...u32(cl), ...u32(off), 0, 0]);
    const all = parts.concat(cen, [end]), out = new Uint8Array(all.reduce((a, b) => a + b.length, 0)); let o = 0; all.forEach((b) => { out.set(b, o); o += b.length; }); return out;
  }

  const api = { jsonFormat, b64Encode, b64Decode, b64FromBytes, b64ToBytes, urlDecode, jwtDecode, md5, shaHex, hex, uuidV4, diffLines, tsToDate, textStats, CASES, cleanSpaces, emi, gst, sip, age, pct, inr, formatDate, viewToPdf, crc32, zipStore };
  g.Logic = api; if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
