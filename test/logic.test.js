'use strict';
const assert = require('assert'), L = require('../lib/logic.js'), fs = require('fs'), path = require('path');
const T = new TextEncoder();
assert.strictEqual(L.md5(T.encode('')), 'd41d8cd98f00b204e9800998ecf8427e');
assert.strictEqual(L.md5(T.encode('abc')), '900150983cd24fb0d6963f7d28e17f72');
assert.strictEqual(L.md5(T.encode('a'.repeat(100))), '36a92cc94a9e0fa21f625f8bfb007adf');
assert.strictEqual(L.b64Decode(L.b64Encode('नमस्ते ✓')), 'नमस्ते ✓');
assert.strictEqual(L.urlDecode('a%20b+c'), 'a b c');
assert.deepStrictEqual(L.jwtDecode('eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig').payload, { sub: '1' });
assert.throws(() => L.jsonFormat('{bad'));
assert.strictEqual(L.jsonFormat('{"a":1}', 0), '{"a":1}');
assert.match(L.uuidV4(), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
assert.deepStrictEqual(L.diffLines('a\nb\nc', 'a\nc\nd').map((x) => x.t + x.s), [' a', '-b', ' c', '+d']);
assert.strictEqual(L.tsToDate(1700000000).getTime(), 1700000000000);
assert.strictEqual(L.textStats('Hello world. Bye!').words, 3);
assert.strictEqual(L.CASES.camel('hello big-world'), 'helloBigWorld');
assert.strictEqual(L.CASES.sentence('hi there. ok'), 'Hi there. Ok');
assert.strictEqual(L.cleanSpaces('a   b \n\n\n\n c '), 'a b\n\nc');
const e = L.emi(1000000, 10, 120); assert(Math.abs(e.emi - 13215.07) < 0.01, e.emi);
const g = L.gst(1180, 18, true); assert(Math.abs(g.base - 1000) < 1e-9 && Math.abs(g.tax - 180) < 1e-9);
const s = L.sip(5000, 12, 10); assert(Math.abs(s.value - 1161695) < 50, s.value); // standard annuity-due value
const a = L.age(new Date(2000, 0, 31), new Date(2026, 2, 1)); assert.deepStrictEqual([a.y, a.m, a.d], [26, 1, 1]); assert.deepStrictEqual(Object.values(L.age(new Date(1990, 4, 15), new Date(2026, 10, 24))).slice(0, 3), [36, 6, 9]);
assert.strictEqual(L.pct.of(10, 250), 25); assert.strictEqual(L.pct.change(50, 75), 50);
assert.strictEqual(L.formatDate(new Date(2026, 11, 5), 'dmy'), '05/12/2026');
assert.strictEqual(L.formatDate(new Date(2026, 11, 5), 'mdy'), '12/05/2026');
assert.strictEqual(L.formatDate(new Date(2026, 11, 5), 'ymd'), '2026-12-05');
assert.strictEqual(L.formatDate(new Date(2026, 11, 5), 'mon'), '5 Dec 2026');
assert.strictEqual(L.formatDate(new Date(2026, 11, 5), 'long'), '5 December 2026');
// viewToPdf: page 200 wide x 100 tall (crop box offset 10,20). Bottom-left of the displayed page maps to the matching page corner for every /Rotate.
{ const b = { cx: 10, cy: 20, cw: 200, ch: 100 }, at = (rot, vx, vy) => { const r = L.viewToPdf({ ...b, rot, vx, vy }); return [r.x, r.y, r.angle]; };
  assert.deepStrictEqual(at(0, 0, 100), [10, 20, 0]);      // view bottom-left = page bottom-left
  assert.deepStrictEqual(at(0, 5, 10), [15, 110, 0]);
  assert.deepStrictEqual(at(90, 0, 200), [210, 20, 90]);   // view is 100x200; its bottom-left = page bottom-right
  assert.deepStrictEqual(at(180, 0, 100), [210, 120, 180]); // view bottom-left = page top-right
  assert.deepStrictEqual(at(270, 0, 200), [10, 120, 270]);  // view bottom-left = page top-left
  assert.strictEqual(L.viewToPdf({ ...b, rot: -90, vx: 0, vy: 200 }).angle, 270); }

assert.strictEqual(L.crc32(T.encode('123456789')), 0xCBF43926);
{ const z = L.zipStore([{ name: 'a.txt', data: T.encode('hello') }, { name: 'b/नाम.txt', data: T.encode('world!') }]), v = new DataView(z.buffer);
  assert.strictEqual(v.getUint32(0, true), 0x04034b50); assert.strictEqual(v.getUint32(z.length - 22, true), 0x06054b50); assert.strictEqual(v.getUint16(z.length - 12, true), 2); // 2 entries
  fs.writeFileSync(require('os').tmpdir() + '/tb-zip-test.zip', z); }

(async () => {
  assert.strictEqual(await L.shaHex('SHA-256', T.encode('abc')), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.strictEqual(await L.shaHex('SHA-1', T.encode('abc')), 'a9993e364706816aba3e25717850c26c9cd0d89d');
  console.log('logic tests ok');
})();
