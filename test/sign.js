'use strict';
const path = require('path'), http = require('http'), fs = require('fs'), { chromium } = require('playwright-core');
// Browser test for Sign PDF: type a signature, place it twice, add date + Hindi text, move/resize/delete, export, then render the saved PDF and check the ink is where it was placed (rotation 0/90/270).
const R = path.join(__dirname, '..'), TMP = require('os').tmpdir() + '/tb-sign-';

const { PDFDocument, degrees, rgb } = require('../vendor/pdf-lib.min.js');
const MIME = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json', png: 'image/png' };
const srv = http.createServer((q, r) => { let p = decodeURIComponent(q.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(R, p); if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': MIME[f.split('.').pop()] || 'application/octet-stream' }); r.end(fs.readFileSync(f)); });
(async () => {
  const ctr = (l) => l.evaluate((e) => e.scrollIntoView({ block: 'center' }));
  const mk = async (rot, name) => { const d = await PDFDocument.create(); for (let i = 0; i < 2; i++) { const p = d.addPage([400, 300]); p.drawText('Page ' + (i + 1), { x: 170, y: 150, size: 20 }); if (rot) p.setRotation(degrees(rot)); } fs.writeFileSync(name, await d.save()); };
  const F = { a: TMP + 'a.pdf', r90: TMP + 'r90.pdf', r270: TMP + 'r270.pdf' }; await mk(0, F.a); await mk(90, F.r90); await mk(270, F.r270);
  await new Promise((o) => srv.listen(0, o)); const U = `http://localhost:${srv.address().port}/index.html`;
  const b = await chromium.launch({ executablePath: process.env.CHROME_PATH, headless: true }); let bad = 0; const ok = (c, m) => { if (!c) bad++; console.log(c ? 'ok  ' : 'FAIL', m); };
  for (const [file, label] of [[F.a, 'rot0'], [F.r90, 'rot90'], [F.r270, 'rot270']]) {
    const ctx = await b.newContext({ viewport: { width: 420, height: 900 }, acceptDownloads: true, hasTouch: false }), p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(String(e))); p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
    await p.goto(U + '#/pdf-sign'); await p.waitForSelector('input[type=file]', { state: 'attached' }); await p.setInputFiles('input[type=file]', path.resolve(file)); await p.waitForSelector('.sg-page');
    ok((await p.locator('.sg-page').count()) === 2, label + ' 2 pages');
    await p.waitForFunction(() => document.querySelector('.sg-page canvas').width > 10); ok(true, label + ' page rendered');
    // signature via Type
    await p.click('.btn:has-text("Signature")'); await p.waitForSelector('dialog.sg-dlg[open]'); await p.click('.sg-dlg .seg button:has-text("Type")'); await p.fill('.sg-dlg input.in', 'Suraj Rajput'); await p.waitForSelector('.sg-dlg .sg-prev img'); await p.click('.sg-dlg .btn:has-text("Use this")');
    await p.waitForSelector('.sg-hint:not([hidden])'); ok(true, label + ' armed hint shown');
    const pg1 = p.locator('.sg-page').nth(0); await ctr(pg1); let bb = await pg1.boundingBox(); const fx = 0.7, fy = 0.6;
    await p.mouse.click(bb.x + bb.width * fx, bb.y + bb.height * fy); ok((await p.locator('.sg-it.sig').count()) === 1, label + ' signature placed');
    // second placement of the same signature on page 2 via chip
    await p.click('.sg-chip button:first-child'); const pg2 = p.locator('.sg-page').nth(1); await ctr(pg2); const b2 = await pg2.boundingBox(); await p.mouse.click(b2.x + b2.width * 0.3, b2.y + b2.height * 0.4); ok((await p.locator('.sg-it.sig').count()) === 2, label + ' same signature again on page 2');
    // date on page 1
    await ctr(pg1); bb = await pg1.boundingBox(); await p.click('.btn:has-text("Date")'); await p.mouse.click(bb.x + bb.width * 0.25, bb.y + bb.height * 0.85);
    const dv = await p.locator('.sg-it.text input').first().inputValue(); ok(/^\d\d\/\d\d\/\d{4}$/.test(dv), label + ' date text ' + dv);
    // text with Hindi (canvas fallback path)
    await p.click('.btn:has-text("Text")'); await p.mouse.click(bb.x + bb.width * 0.25, bb.y + bb.height * 0.2); await p.keyboard.type('नमस्ते'); ok((await p.locator('.sg-it.text input').nth(1).inputValue()) === 'नमस्ते', label + ' hindi text typed');
    // resize + drag the first signature
    const sig = p.locator('.sg-it.sig').first(); await sig.locator('img').click(); const w0 = (await sig.boundingBox()).width; const rs = await sig.locator('.rs').boundingBox(); await p.mouse.move(rs.x + 14, rs.y + 14); await p.mouse.down(); await p.mouse.move(rs.x + 54, rs.y + 14, { steps: 4 }); await p.mouse.up(); const w1 = (await sig.boundingBox()).width; ok(w1 > w0 + 20, label + ` resized ${w0.toFixed(0)}->${w1.toFixed(0)}`);
    const before = await sig.boundingBox(); await p.mouse.move(before.x + before.width / 2, before.y + before.height / 2); await p.mouse.down(); await p.mouse.move(before.x + before.width / 2 - 30, before.y + before.height / 2 + 10, { steps: 4 }); await p.mouse.up(); const after = await sig.boundingBox(); ok(Math.abs(after.x - (before.x - 30)) < 3 && Math.abs(after.y - (before.y + 10)) < 3, label + ' dragged');
    // the signature centre in page fractions (after resize+drag) = expected location in output
    const sigBox = await sig.boundingBox(); await ctr(pg1); bb = await pg1.boundingBox(); const cxf = (sigBox.x + sigBox.width / 2 - bb.x) / bb.width, cyf = (sigBox.y + sigBox.height / 2 - bb.y) / bb.height;
    // delete the Hindi item via toolbar to test delete, then re-add count
    const nBefore = await p.locator('.sg-it').count(); const hi = p.locator('.sg-it.text').nth(1); await hi.locator('input').click(); await hi.locator('.tb button[aria-label=Delete]').click(); ok((await p.locator('.sg-it').count()) === nBefore - 1, label + ' delete works');
    await p.click('.btn:has-text("Text")'); const bb3 = await pg1.boundingBox(); await p.mouse.click(bb3.x + bb3.width * 0.6, bb3.y + bb3.height * 0.2); await p.keyboard.type('नमस्ते');
    const [dlp] = await Promise.all([p.waitForEvent('download'), p.click('.btn:has-text("Sign and download")').then(() => p.waitForSelector('.row .btn:text-is("Download")', { timeout: 15000 })).then(() => p.click('.row .btn:text-is("Download")'))]);
    const out = TMP + 'out-' + label + '.pdf'; await dlp.saveAs(out);
    // render result with pdf.js in-page and probe pixels
    const probe = await p.evaluate(async ({ bytes, cxf, cyf }) => { await TB.loadScript('vendor/pdf.min.js'); pdfjsLib.GlobalWorkerOptions.workerSrc = TB.BASE + 'vendor/pdf.worker.min.js'; const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(bytes) }).promise, pg = await pdf.getPage(1), vp = pg.getViewport({ scale: 2 }), c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); await pg.render({ canvasContext: x, viewport: vp }).promise;
      const dark = (fx, fy, r) => { const d = x.getImageData(Math.max(0, fx * c.width - r), Math.max(0, fy * c.height - r), 2 * r, 2 * r).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 140) n++; return n; };
      return { w: c.width, h: c.height, sig: dark(cxf, cyf, 20), ctrl: dark(0.5, 0.97, 10), date: dark(0.25, 0.85, 25), pages: pdf.numPages, bbox: (() => { const x0 = Math.floor(0.08 * c.width), y0 = Math.floor(0.76 * c.height), W = Math.floor(0.4 * c.width), H = Math.floor(0.2 * c.height), d = x.getImageData(x0, y0, W, H).data; let a = W, b = H, e = -1, f = -1; for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) if (d[(j * W + i) * 4] < 140) { a = Math.min(a, i); e = Math.max(e, i); b = Math.min(b, j); f = Math.max(f, j); } return [e - a + 1, f - b + 1]; })() }; }, { bytes: [...fs.readFileSync(out)], cxf, cyf });
    console.log(label, JSON.stringify(probe), 'frac', cxf.toFixed(2), cyf.toFixed(2));
    ok(probe.sig > 60 && probe.ctrl === 0, label + ' signature ink at the same spot in the saved PDF'); ok(probe.date > 30 && probe.bbox[0] > 2 * probe.bbox[1], label + ' date text upright ' + probe.bbox); ok(probe.pages === 2, label + ' 2 pages');
    ok(errs.length === 0, label + ' no console errors ' + errs.join('|')); await ctx.close();
  }

  // ---- batch: two files of different length and page size; same placements on the LAST page of each; per-file date override; ZIP download ----
  {
    const mkb = async (name, n, w, hh) => { const d = await PDFDocument.create(); for (let i = 0; i < n; i++) d.addPage([w, hh]).drawText('P' + (i + 1), { x: w / 2 - 20, y: hh / 2, size: 20 }); fs.writeFileSync(name, await d.save()); };
    const A = TMP + 'bA.pdf', B = TMP + 'bB.pdf'; await mkb(A, 2, 400, 300); await mkb(B, 3, 600, 400);
    const ctx = await b.newContext({ viewport: { width: 420, height: 900 }, acceptDownloads: true }), p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(String(e))); p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
    await p.goto(U + '#/pdf-sign'); await p.waitForSelector('input[type=file]', { state: 'attached' }); await p.setInputFiles('input[type=file]', [A, B]); await p.waitForSelector('.sg-batch:not([hidden])');
    ok((await p.locator('.sg-batch select').inputValue()) === 'end', 'batch: different lengths -> match from the end');
    await p.click('.btn:has-text("Signature")'); await p.waitForSelector('dialog.sg-dlg[open]'); await p.click('.sg-dlg .seg button:has-text("Type")'); await p.fill('.sg-dlg input.in', 'Test Sign'); await p.waitForSelector('.sg-dlg .sg-prev img'); await p.click('.sg-dlg .btn:has-text("Use this")'); await p.waitForSelector('.sg-hint:not([hidden])');
    const pg2 = p.locator('.sg-page').nth(1); await ctr(pg2); let bb = await pg2.boundingBox(); await p.mouse.click(bb.x + bb.width * 0.7, bb.y + bb.height * 0.3);
    await p.click('.btn:has-text("Date")'); await p.mouse.click(bb.x + bb.width * 0.25, bb.y + bb.height * 0.8);
    await p.waitForSelector('.sg-bf input'); ok((await p.locator('.sg-bf').count()) === 1, 'batch: one row for the other file'); await p.fill('.sg-bf input', '20-06-2026');
    await p.click('.btn:has-text("Sign and download")'); await p.waitForSelector('.sg-res', { timeout: 20000 }); ok((await p.locator('.sg-res').count()) === 2, 'batch: two signed files listed');
    const [dlp] = await Promise.all([p.waitForEvent('download'), p.click('.row .btn:text-is("Download") >> nth=0')]); const zp = TMP + 'out.zip'; await dlp.saveAs(zp);
    const dir = TMP + 'unz'; require('child_process').execSync(`rm -rf "${dir}" && mkdir "${dir}" && unzip -q "${zp}" -d "${dir}"`); const names = fs.readdirSync(dir).sort(); const NA = path.basename(A, '.pdf') + '-signed.pdf', NB = path.basename(B, '.pdf') + '-signed.pdf'; ok(names.join() === [NA, NB].sort().join(), 'batch: zip holds both PDFs ' + names);
    const probe = (file, pageNo, spots) => p.evaluate(async ({ bytes, pageNo, spots }) => { await TB.loadScript('vendor/pdf.min.js'); pdfjsLib.GlobalWorkerOptions.workerSrc = TB.BASE + 'vendor/pdf.worker.min.js'; const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(bytes) }).promise, pg = await pdf.getPage(pageNo), vp = pg.getViewport({ scale: 2 }), c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); await pg.render({ canvasContext: x, viewport: vp }).promise;
      return { n: pdf.numPages, ink: spots.map(([fx, fy, r]) => { const d = x.getImageData(Math.max(0, fx * c.width - r), Math.max(0, fy * c.height - r), 2 * r, 2 * r).data; let k = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 140) k++; return k; }) }; }, { bytes: [...fs.readFileSync(file)], pageNo, spots });
    const SIG = [0.7, 0.3, 14], DATE = [0.25, 0.8, 22];
    const ra = await probe(dir + '/' + NA, 2, [SIG, DATE]), rb = await probe(dir + '/' + NB, 3, [SIG, DATE]), rb2 = await probe(dir + '/' + NB, 2, [SIG, DATE]);
    ok(ra.ink[0] > 30 && ra.ink[1] > 30, 'batch: file A last page has signature + date ' + ra.ink); ok(rb.n === 3 && rb.ink[0] > 30 && rb.ink[1] > 30, 'batch: file B (other size/length) last page has them at the same relative spot ' + rb.ink); ok(rb2.ink[0] === 0 && rb2.ink[1] === 0, 'batch: file B middle page untouched');
    ok(errs.length === 0, 'batch: no console errors ' + errs.join('|')); await ctx.close();
  }
  await b.close(); srv.close(); console.log(bad ? bad + ' FAILED' : 'sign tests ok'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
