/* PDF tools. pdf-lib (edit) and pdf.js (render) are vendored and lazy-loaded; nothing leaves the device. */
(function () {
  'use strict';
  const { h, tr, fmtSize, drop, delta, actions, errBox, field, num, seg, icon, loadImage, canvasBlob, readBytes, baseName } = TB;
  const lib = () => TB.loadScript('vendor/pdf-lib.min.js').then(() => window.PDFLib);
  const pjs = () => TB.loadScript('vendor/pdf.min.js').then(() => { pdfjsLib.GlobalWorkerOptions.workerSrc = TB.BASE + 'vendor/pdf.worker.min.js'; return pdfjsLib; });
  const PDF_ERR = () => tr('This PDF could not be read (damaged or password-protected).', 'यह PDF पढ़ी नहीं जा सकी (खराब या पासवर्ड वाली)।');

  /** Ordered multi-file list with remove / move up. Returns {el, files(), add(fs)}. */
  function fileList(onChange) {
    let fs = []; const ul = h('ul', { class: 'files' });
    const paint = () => { ul.replaceChildren(...fs.map((f, i) => h('li', {}, h('span', { class: 'n' }, f.name), h('span', { class: 'z' }, fmtSize(f.size)),
      i ? h('button', { 'aria-label': 'Move up', onclick: () => { [fs[i - 1], fs[i]] = [fs[i], fs[i - 1]]; paint(); } }, '↑') : null, h('button', { 'aria-label': 'Remove', onclick: () => { fs.splice(i, 1); paint(); } }, '✕')))); onChange(fs); };
    return { el: ul, files: () => fs, add: (n) => { fs = fs.concat(n); paint(); } };
  }
  const resultBox = () => h('div', {});
  const done = (box, before, blob, name, extra) => { box.replaceChildren(delta(before, blob.size), extra || null, actions(blob, name)); box.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  const busy = (box) => box.replaceChildren(h('progress'));

  function multiTool(body, { accept, hint, button, run, options }) {
    const out = resultBox(), go = h('button', { class: 'btn block', type: 'button', disabled: true }, button);
    const L = fileList((fs) => { go.disabled = !fs.length; out.replaceChildren(); });
    go.onclick = async () => { go.disabled = true; busy(out); try { await run(L.files(), out); } catch (e) { out.replaceChildren(errBox(e)); } go.disabled = !L.files().length; };
    body.append(drop({ accept, multiple: true, hint, onFiles: L.add }), L.el, options ? h('div', { class: 'panel' }, options) : null, go, out);
  }

  TB.register('pdf-from-images', (body) => { let size = 'a4';
    multiTool(body, { accept: 'image/*', hint: tr('Add photos in the order you want. Use ↑ to reorder.', 'फोटो क्रम से जोड़ें। ↑ से क्रम बदलें।'), button: tr('Make PDF', 'PDF बनाएँ'),
      options: field(tr('Page size', 'पेज साइज़'), seg([['a4', 'A4'], ['fit', tr('Fit photo', 'फोटो जितना')]], size, (v) => { size = v; })),
      run: async (fs, out) => { const { PDFDocument } = await lib(), doc = await PDFDocument.create(); let total = 0;
        for (const f of fs) { total += f.size; let bytes = await readBytes(f), im;
          if (f.type === 'image/png') im = await doc.embedPng(bytes); else if (f.type === 'image/jpeg') im = await doc.embedJpg(bytes);
          else { const i = await loadImage(f), c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; c.getContext('2d').drawImage(i, 0, 0); im = await doc.embedJpg(new Uint8Array(await (await canvasBlob(c, 'image/jpeg', 0.92)).arrayBuffer())); }
          let [pw, ph] = size === 'a4' ? [595.28, 841.89] : [im.width, im.height]; const p = doc.addPage([pw, ph]), m = size === 'a4' ? 24 : 0, s = Math.min((pw - 2 * m) / im.width, (ph - 2 * m) / im.height), w = im.width * s, hh = im.height * s;
          p.drawImage(im, { x: (pw - w) / 2, y: (ph - hh) / 2, width: w, height: hh }); }
        done(out, total, new Blob([await doc.save()], { type: 'application/pdf' }), 'photos.pdf'); } });
  });

  TB.register('pdf-merge', (body) => multiTool(body, { accept: 'application/pdf', hint: tr('Add 2 or more PDFs. Use ↑ to reorder.', '2 या ज़्यादा PDF जोड़ें। ↑ से क्रम बदलें।'), button: tr('Merge', 'जोड़ें'),
    run: async (fs, out) => { if (fs.length < 2) throw new Error(tr('Add at least 2 PDFs', 'कम से कम 2 PDF जोड़ें')); const { PDFDocument } = await lib(), doc = await PDFDocument.create(); let total = 0;
      for (const f of fs) { total += f.size; let src; try { src = await PDFDocument.load(await readBytes(f)); } catch (e) { throw new Error(f.name + ': ' + PDF_ERR()); } (await doc.copyPages(src, src.getPageIndices())).forEach((p) => doc.addPage(p)); }
      done(out, total, new Blob([await doc.save()], { type: 'application/pdf' }), 'merged.pdf', h('div', { class: 'msg info' }, doc.getPageCount() + tr(' pages', ' पेज'))); } }));

  /** "1-3, 5" -> [0,1,2,4] (0-based, validated against n). */
  function parseRanges(s, n) { const out = []; for (const part of s.split(',').map((x) => x.trim()).filter(Boolean)) { const m = part.match(/^(\d+)(?:\s*-\s*(\d+))?$/); if (!m) throw new Error(tr('Write pages like 1-3, 5', 'पेज ऐसे लिखें: 1-3, 5')); const a = +m[1], b = +(m[2] || m[1]); if (a < 1 || b < a || b > n) throw new Error(tr(`Pages must be between 1 and ${n}`, `पेज 1 से ${n} के बीच हों`)); for (let i = a; i <= b; i++) out.push(i - 1); } if (!out.length) throw new Error(tr('Enter pages to keep', 'रखने वाले पेज लिखें')); return out; }

  TB.register('pdf-split', (body) => { const box = h('div', {}), out = resultBox(); let doc, file;
    const pg = h('input', { class: 'in', placeholder: '1-3, 5', inputMode: 'text' }), info = h('div', { class: 'msg info' }), go = h('button', { class: 'btn block', type: 'button' }, tr('Extract pages', 'पेज निकालें'));
    const panel = h('div', { class: 'panel', hidden: true }, info, field(tr('Pages to keep', 'रखने वाले पेज'), pg), go);
    go.onclick = async () => { go.disabled = true; busy(out); try { const { PDFDocument } = await lib(), idx = parseRanges(pg.value, doc.getPageCount()), nd = await PDFDocument.create(); (await nd.copyPages(doc, idx)).forEach((p) => nd.addPage(p));
      done(out, file.size, new Blob([await nd.save()], { type: 'application/pdf' }), baseName(file.name) + '-pages.pdf', h('div', { class: 'msg info' }, idx.length + tr(' pages kept', ' पेज रखे'))); } catch (e) { out.replaceChildren(errBox(e)); } go.disabled = false; };
    body.append(drop({ accept: 'application/pdf', hint: tr('Choose one PDF, then type the pages to keep.', 'एक PDF चुनें, फिर रखने वाले पेज लिखें।'), onFiles: async ([f]) => { out.replaceChildren(); try { const { PDFDocument } = await lib(); doc = await PDFDocument.load(await readBytes(f)); file = f; info.textContent = `${f.name} · ${doc.getPageCount()} ${tr('pages', 'पेज')} · ${fmtSize(f.size)}`; pg.value = '1'; panel.hidden = false; } catch (e) { out.replaceChildren(errBox(PDF_ERR())); } } }), panel, out);
  });

  /** Render every page of pdf bytes to canvases at scale. */
  async function renderPages(bytes, scale, onPage) { const pdf = await (await pjs()).getDocument({ data: bytes.slice() }).promise, cs = [];
    for (let i = 1; i <= pdf.numPages; i++) { const pg = await pdf.getPage(i), vp = pg.getViewport({ scale }), c = document.createElement('canvas'); c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height); const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); await pg.render({ canvasContext: x, viewport: vp }).promise; cs.push(c); if (onPage) onPage(i, pdf.numPages); }
    return cs; }

  TB.register('pdf-compress', (body, o) => { const kb = num((o && o.kb) || 200, { min: 10 }), out = resultBox(), go = h('button', { class: 'btn block', type: 'button' }, tr('Compress', 'छोटी करें')); let file;
    const panel = h('div', { class: 'panel', hidden: true }, field(tr('Target size (KB)', 'टारगेट साइज़ (KB)'), kb), h('div', { class: 'msg info' }, tr('Best effort: pages are re-saved as images, so text will not be selectable.', 'कोशिश के आधार पर: पेज फोटो बनकर सेव होते हैं, टेक्स्ट सेलेक्ट नहीं होगा।')), go);
    go.onclick = async () => { go.disabled = true; const target = kb.value * 1024; try { const { PDFDocument } = await lib(), bytes = await readBytes(file); let best = null, hit = false;
      for (const scale of [1.4, 1.1, 0.85, 0.65, 0.5]) { out.replaceChildren(h('progress'), h('p', { class: 'msg info' }, tr('Trying quality level…', 'क्वालिटी आज़मा रहे हैं…'))); const cs = await renderPages(bytes, scale);
        for (const q of [0.7, 0.5, 0.35, 0.22]) { const doc = await PDFDocument.create(); for (const c of cs) { const im = await doc.embedJpg(new Uint8Array(await (await canvasBlob(c, 'image/jpeg', q)).arrayBuffer())); const p = doc.addPage([c.width / scale, c.height / scale]); p.drawImage(im, { x: 0, y: 0, width: c.width / scale, height: c.height / scale }); }
          const u = await doc.save(); if (!best || u.length < best.length) best = u; if (u.length <= target) { best = u; hit = true; break; } } if (hit) break; }
      if (best.length >= file.size) { out.replaceChildren(h('div', { class: 'msg info' }, tr('This PDF is already small; re-saving did not make it smaller.', 'यह PDF पहले से छोटी है; दोबारा सेव करने से छोटी नहीं हुई।'))); }
      else done(out, file.size, new Blob([best], { type: 'application/pdf' }), baseName(file.name) + '-small.pdf', best.length > target ? h('div', { class: 'msg err' }, tr('Could not reach ' + kb.value + ' KB; this is the smallest we could make.', kb.value + ' KB तक नहीं पहुँचे; यह सबसे छोटी बनी।')) : null);
    } catch (e) { out.replaceChildren(errBox(e)); } go.disabled = false; };
    body.append(drop({ accept: 'application/pdf', hint: tr('Choose a PDF, set the size you need.', 'PDF चुनें, चाहिए वाला साइज़ लिखें।'), onFiles: ([f]) => { file = f; panel.hidden = false; out.replaceChildren(h('div', { class: 'msg info' }, `${f.name} · ${fmtSize(f.size)}`)); } }), panel, out);
  });

  TB.register('pdf-to-images', (body) => { let fmt = 'jpg'; const out = resultBox();
    body.append(h('div', { class: 'panel' }, field(tr('Format', 'फॉर्मेट'), seg([['jpg', 'JPG'], ['png', 'PNG']], fmt, (v) => { fmt = v; }))),
      drop({ accept: 'application/pdf', hint: tr('Each page becomes a photo.', 'हर पेज एक फोटो बनेगा।'), onFiles: async ([f]) => { busy(out); try { const type = fmt === 'png' ? 'image/png' : 'image/jpeg', cs = await renderPages(await readBytes(f), 1.6), items = [];
        for (let i = 0; i < cs.length; i++) { const b = await canvasBlob(cs[i], type, 0.9), n = `${baseName(f.name)}-p${i + 1}.${fmt}`; items.push([b, n]); }
        out.replaceChildren(h('div', { class: 'msg info' }, `${cs.length} ${tr('pages', 'पेज')} · ${fmtSize(items.reduce((s, x) => s + x[0].size, 0))}`), h('div', { class: 'pages' }, items.map(([b, n], i) => h('figure', {}, h('img', { src: URL.createObjectURL(b), alt: 'p' + (i + 1) }), h('button', { class: 'btn sec sm block', onclick: () => { const a = h('a', { href: URL.createObjectURL(b), download: n }); a.click(); } }, icon('down', 18), i + 1)))));
      } catch (e) { out.replaceChildren(errBox(PDF_ERR())); } } }), out);
  });
  TB.register('pdf-rotate', (body) => { let deg = 90; const out = resultBox();
    body.append(h('div', { class: 'panel' }, field(tr('Rotate every page', 'हर पेज घुमाएँ'), seg([['90', '⟳ 90°'], ['180', '180°'], ['270', '⟲ 90°']], '90', (v) => { deg = +v; }))),
      drop({ accept: 'application/pdf', hint: tr('Choose a PDF. Sideways scans get fixed in one go.', 'PDF चुनें। तिरछे स्कैन एक बार में सीधे।'), onFiles: async ([f]) => { busy(out); try { const { PDFDocument, degrees } = await lib(); let doc; try { doc = await PDFDocument.load(await readBytes(f)); } catch (e) { throw new Error(PDF_ERR()); }
        doc.getPages().forEach((pg) => pg.setRotation(degrees((pg.getRotation().angle + deg) % 360)));
        done(out, f.size, new Blob([await doc.save()], { type: 'application/pdf' }), baseName(f.name) + '-rotated.pdf', h('div', { class: 'msg info' }, doc.getPageCount() + tr(' pages rotated', ' पेज घुमाए'))); } catch (e) { out.replaceChildren(errBox(e)); } } }), out);
  });

  // ---------------------------------------------------------------- Sign PDF (e-sign)
  // Pages render lazily with pdf.js; signatures / dates / text are overlay items stored in PDF "view points" (origin top-left of the page AS DISPLAYED),
  // then written with pdf-lib via Logic.viewToPdf so rotated pages come out upright. This is a visual e-signature, not a certificate-based digital signature.
  const SIGFONTS = ['"Snell Roundhand","Segoe Script","Brush Script MT","Apple Chancery","Lucida Handwriting",cursive', '"Bradley Hand","Segoe Print","Marker Felt","Comic Sans MS",cursive', '"Zapfino","Lucida Calligraphy","Monotype Corsiva","URW Chancery L",cursive'];
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  /** Crop a canvas to its non-transparent pixels (+pad). Returns a new canvas, or null when nothing is drawn. */
  function trimCanvas(src, pad) {
    const w = src.width, ht = src.height, d = src.getContext('2d').getImageData(0, 0, w, ht).data; let x0 = w, y0 = ht, x1 = -1, y1 = -1;
    for (let y = 0; y < ht; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 < 0) return null;
    x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(w - 1, x1 + pad); y1 = Math.min(ht - 1, y1 + pad);
    const c = document.createElement('canvas'); c.width = x1 - x0 + 1; c.height = y1 - y0 + 1; c.getContext('2d').drawImage(src, x0, y0, c.width, c.height, 0, 0, c.width, c.height); return c;
  }

  /** Modal to create a signature: draw, type or upload. Resolves {url, blob, w, h} or null. */
  function signatureDialog() {
    return new Promise((resolve) => {
      let ink = '#111111', result = null, refresh = () => {}, fin = false;
      const dlg = h('dialog', { class: 'sg-dlg', 'aria-label': tr('Create signature', 'हस्ताक्षर बनाएँ') }), area = h('div', {});
      const use = h('button', { class: 'btn', type: 'button', disabled: true }, tr('Use this signature', 'यह हस्ताक्षर इस्तेमाल करें')), cancel = h('button', { class: 'btn sec', type: 'button' }, tr('Cancel', 'रद्द करें'));
      const setResult = (c) => { result = c; use.disabled = !c; };
      const finish = (v) => { if (fin) return; fin = true; if (dlg.open) dlg.close(); dlg.remove(); resolve(v); };
      const inkSeg = () => field(tr('Ink', 'स्याही'), seg([['#111111', tr('Black', 'काला')], ['#1a3fb5', tr('Blue', 'नीला')]], ink, (v) => { ink = v; refresh(); }));

      function drawPane() {
        const cv = h('canvas', { class: 'sg-pad', width: 900, height: 300, 'aria-label': tr('Draw your signature here', 'यहाँ हस्ताक्षर बनाएँ') }), x = cv.getContext('2d'); let last = null, mid = null;
        x.lineCap = x.lineJoin = 'round'; x.lineWidth = 5; refresh = () => {};
        const pt = (e) => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) * cv.width / r.width, (e.clientY - r.top) * cv.height / r.height]; };
        cv.onpointerdown = (e) => { e.preventDefault(); cv.setPointerCapture(e.pointerId); x.strokeStyle = x.fillStyle = ink; last = mid = pt(e); x.beginPath(); x.arc(last[0], last[1], 2.5, 0, 7); x.fill(); };
        cv.onpointermove = (e) => { if (!last) return; const p = pt(e), m = [(last[0] + p[0]) / 2, (last[1] + p[1]) / 2]; x.beginPath(); x.moveTo(mid[0], mid[1]); x.quadraticCurveTo(last[0], last[1], m[0], m[1]); x.stroke(); last = p; mid = m; };
        cv.onpointerup = cv.onpointercancel = () => { if (last) { last = null; setResult(trimCanvas(cv, 12)); } };
        return h('div', {}, cv, h('div', { class: 'row' }, inkSeg(), h('button', { class: 'btn sec', type: 'button', onclick: () => { x.clearRect(0, 0, cv.width, cv.height); setResult(null); } }, tr('Clear', 'मिटाएँ'))));
      }
      function typePane() {
        let fi = 0; const inp = h('input', { class: 'in', maxLength: 60, autocomplete: 'off', placeholder: tr('Type your name', 'अपना नाम लिखें'), oninput: () => refresh() }), prev = h('div', { class: 'sg-prev' }), size = 150;
        const styles = h('div', { class: 'seg sg-fonts', role: 'group' }, SIGFONTS.map((f, i) => h('button', { type: 'button', style: 'font-family:' + f, 'aria-pressed': i === fi, 'aria-label': tr('Style ', 'स्टाइल ') + (i + 1), onclick: () => { fi = i; [...styles.children].forEach((b, j) => b.setAttribute('aria-pressed', j === i)); refresh(); } }, 'Aa')));
        refresh = () => { const t = inp.value.trim(); if (!t) { prev.replaceChildren(); return setResult(null); }
          const c = document.createElement('canvas'), f = `${size}px ${SIGFONTS[fi]}`, m = c.getContext('2d'); m.font = f; c.width = Math.min(3000, Math.ceil(m.measureText(t).width) + 80); c.height = Math.round(size * 1.8);
          const x = c.getContext('2d'); x.font = f; x.fillStyle = ink; x.fillText(t, 40, size * 1.2); const tc = trimCanvas(c, 10); setResult(tc); prev.replaceChildren(tc ? h('img', { src: tc.toDataURL(), alt: '' }) : ''); };
        return h('div', {}, field(tr('Your name', 'आपका नाम'), inp), field(tr('Style', 'स्टाइल'), styles), prev, inkSeg());
      }
      function uploadPane() {
        let img = null, bg = true; const prev = h('div', { class: 'sg-prev chk' }), cb = h('input', { type: 'checkbox', checked: true, onchange: () => { bg = cb.checked; refresh(); } });
        refresh = () => { if (!img) return; const k = Math.min(1, 900 / img.naturalWidth), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
          const x = c.getContext('2d'); x.drawImage(img, 0, 0, c.width, c.height);
          if (bg) { const im = x.getImageData(0, 0, c.width, c.height), d = im.data; for (let i = 0; i < d.length; i += 4) { const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; if (lum >= 225) d[i + 3] = 0; else if (lum > 150) d[i + 3] = Math.min(d[i + 3], Math.round(255 * (225 - lum) / 75)); } x.putImageData(im, 0, 0); }
          const tc = trimCanvas(c, 6); setResult(tc); prev.replaceChildren(tc ? h('img', { src: tc.toDataURL(), alt: '' }) : tr('Nothing found in this image.', 'इस फोटो में कुछ नहीं मिला।')); };
        return h('div', {}, drop({ accept: 'image/*', hint: tr('Photo or scan of your signature on white paper.', 'सफेद कागज़ पर हस्ताक्षर की फोटो या स्कैन।'), onFiles: async ([f]) => { try { img = await loadImage(f); refresh(); } catch (e) { prev.replaceChildren(tr('This image could not be read.', 'यह फोटो पढ़ी नहीं जा सकी।')); } } }),
          h('label', { class: 'sg-chk' }, cb, tr('Remove white background', 'सफेद बैकग्राउंड हटाएँ')), prev);
      }
      const panes = { draw: drawPane, type: typePane, upload: uploadPane };
      const show = (m) => { setResult(null); area.replaceChildren(panes[m]()); };
      use.onclick = async () => { if (!result) return; const blob = await canvasBlob(result, 'image/png'); finish({ url: URL.createObjectURL(blob), blob, w: result.width, h: result.height }); };
      cancel.onclick = () => finish(null); dlg.addEventListener('close', () => finish(null));
      dlg.append(h('h2', { class: 'sg-h' }, tr('Create signature', 'हस्ताक्षर बनाएँ')), seg([['draw', tr('Draw', 'बनाएँ')], ['type', tr('Type', 'टाइप')], ['upload', tr('Upload', 'अपलोड')]], 'draw', show), area, h('div', { class: 'row' }, cancel, use));
      document.body.append(dlg); show('draw'); dlg.showModal();
    });
  }

  TB.register('pdf-sign', (body) => {
    const Lg = window.Logic, out = resultBox(), pagesEl = h('div', { class: 'sg-pages' }), scroller = h('div', { class: 'sg-scroll' }, pagesEl), editor = h('div', { hidden: true });
    let file = null, bytes = null, extras = [], skipped = [], ov = new Map(), pages = [], items = [], sigs = [], armed = null, sel = null, zoom = 1, io = null, queue = Promise.resolve(), uid = 0;
    const mctx = document.createElement('canvas').getContext('2d');
    const textW = (t, fs) => { mctx.font = `${fs}px Helvetica, Arial, sans-serif`; return mctx.measureText(t || ' ').width + fs * 0.3; };
    const dfmt = h('select', { class: 'in', 'aria-label': tr('Date format', 'तारीख का फॉर्मेट') }, ['dmy', 'dmy-', 'mon', 'long', 'mdy', 'ymd'].map((v) => h('option', { value: v }, Lg.formatDate(new Date(), v))));
    const hint = h('div', { class: 'msg info sg-hint', hidden: true }), chips = h('div', { class: 'sg-chips' }), count = h('span', { class: 'sg-count' });
    const dl = h('button', { class: 'btn block', type: 'button', disabled: true, onclick: exportPdf }, icon('down', 20), tr('Sign and download', 'साइन करके डाउनलोड करें'));

    // ---- page rendering (lazy, only near the viewport) ----
    function draw(P) {
      if (P.drawn || P.busy) return; P.busy = true;
      queue = queue.then(async () => { try { if (P.seen) { const w = Math.min(2400, Math.round(P.el.clientWidth * (window.devicePixelRatio || 1))), vp = P.page.getViewport({ scale: w / P.vw });
        P.cv.width = Math.ceil(vp.width); P.cv.height = Math.ceil(vp.height); const x = P.cv.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, P.cv.width, P.cv.height); await P.page.render({ canvasContext: x, viewport: vp }).promise; P.drawn = true; } } catch (e) { /* page stays blank; export still works */ } P.busy = false; if (!P.seen) free(P); });
    }
    function free(P) { if (P.drawn) { P.cv.width = P.cv.height = 0; P.drawn = false; } }

    async function load(fl) {
      const f = fl[0]; out.replaceChildren(h('progress'));
      try {
        const data = await readBytes(f), doc = await (await pjs()).getDocument({ data: data.slice() }).promise, ps = [];
        for (let i = 1; i <= doc.numPages; i++) { const page = await doc.getPage(i), vp = page.getViewport({ scale: 1 }); ps.push({ i: i - 1, page, vw: vp.width, vh: vp.height, s: 1, seen: false, drawn: false, busy: false }); }
        reset(); file = f; bytes = data; pages = ps;
        io = new IntersectionObserver((es) => es.forEach((en) => { const P = pages.find((q) => q.el === en.target); if (!P) return; P.seen = en.isIntersecting; if (P.seen) draw(P); else free(P); }), { rootMargin: '1200px 0px' });
        pages.forEach((P) => { P.cv = h('canvas', {}); P.el = h('div', { class: 'sg-page', style: `aspect-ratio:${P.vw}/${P.vh}` }, P.cv);
          new ResizeObserver(() => { P.s = P.el.clientWidth / P.vw; P.el.style.setProperty('--s', P.s); }).observe(P.el);
          P.el.addEventListener('click', (e) => onPageClick(e, P)); io.observe(P.el); pagesEl.append(h('div', {}, h('div', { class: 'sg-n' }, (P.i + 1) + ' / ' + pages.length), P.el)); });
        picker.hidden = true; editor.hidden = false; out.replaceChildren(); paintBar();
        h0.textContent = f.name; await setBatch(fl.slice(1));
      } catch (e) { out.replaceChildren(errBox(PDF_ERR())); }
    }
    /** Other files of a batch: same placements are applied to each (page n from the start, or from the end for different lengths). */
    async function setBatch(list) {
      const { PDFDocument } = await lib(); extras = []; skipped = []; ov = new Map();
      for (const f of list) { try { const data = await readBytes(f), d = await PDFDocument.load(data); extras.push({ f, data, n: d.getPageCount() }); } catch (e) { skipped.push(f.name); } }
      modeSel.value = extras.every((x) => x.n === pages.length) ? 'start' : 'end'; paintBatch();
    }
    function paintBatch() {
      batch.hidden = !extras.length && !skipped.length; if (batch.hidden) return;
      const texts = items.filter((i) => i.kind === 'text');
      batch.replaceChildren(h('b', {}, tr(`Apply to ${extras.length + 1} files`, `${extras.length + 1} फाइलों पर लगाएँ`)),
        h('p', { class: 'sg-note' }, tr('Everything you place on the first PDF is copied to the same spot in every other file. Fill the boxes below only where a text or date must differ per file; empty = same as the first file.', 'पहली PDF पर जो भी लगाएँगे वही बाकी सभी फाइलों में उसी जगह लगेगा। जिस फाइल में तारीख या टेक्स्ट अलग चाहिए, वहीं नीचे लिखें; खाली = पहली फाइल जैसा।')),
        field(tr('Match pages by', 'पेज ऐसे मिलाएँ'), modeSel),
        skipped.length ? h('div', { class: 'msg err' }, tr('Skipped (unreadable or password-protected): ', 'छोड़ी गईं (पढ़ी नहीं गईं या पासवर्ड वाली): ') + skipped.join(', ')) : null,
        ...extras.map((x, k) => h('div', { class: 'sg-bf' }, h('b', {}, x.f.name), h('small', {}, ` · ${x.n} ${tr('pages', 'पेज')}`),
          ...texts.map((t) => { const cur = (ov.get(k) || {})[t.id] || ''; return h('input', { class: 'in', value: cur, placeholder: t.text, 'aria-label': `${x.f.name}: ${t.text}`, oninput: (e) => { const o = ov.get(k) || {}; o[t.id] = e.target.value; ov.set(k, o); } }); }))));
    }
    function reset() { extras = []; skipped = []; ov = new Map(); batch.hidden = true; if (io) io.disconnect(); pagesEl.replaceChildren(); pages = []; items = []; sel = null; armed = null; zoom = 1; pagesEl.style.width = ''; zoomLbl.textContent = '100%'; out.replaceChildren(); }

    // ---- items ----
    const layout = (it) => { const st = it.el.style; st.left = `calc(var(--s) * ${it.x}px)`; st.top = `calc(var(--s) * ${it.y}px)`; st.width = `calc(var(--s) * ${it.w}px)`; st.height = `calc(var(--s) * ${it.h}px)`; if (it.kind === 'text') st.fontSize = `calc(var(--s) * ${it.fs}px)`; };
    const fit = (it) => { it.x = clamp(it.x, 0, Math.max(0, it.P.vw - it.w)); it.y = clamp(it.y, 0, Math.max(0, it.P.vh - it.h)); };
    function select(it) { if (sel && sel.el) sel.el.classList.remove('sel'); sel = it; if (it) it.el.classList.add('sel'); }
    function remove(it) { items = items.filter((q) => q !== it); it.el.remove(); if (sel === it) sel = null; paintBar(); }
    function dragger(handle, it, move) {
      handle.addEventListener('pointerdown', (e) => { if (e.button) return; e.preventDefault(); e.stopPropagation(); select(it); handle.setPointerCapture(e.pointerId);
        const sx = e.clientX, sy = e.clientY, o = { x: it.x, y: it.y, w: it.w, h: it.h, fs: it.fs }, mv = (ev) => { move(o, (ev.clientX - sx) / it.P.s, (ev.clientY - sy) / it.P.s); layout(it); };
        const up = () => { handle.removeEventListener('pointermove', mv); handle.removeEventListener('pointerup', up); handle.removeEventListener('pointercancel', up); };
        handle.addEventListener('pointermove', mv); handle.addEventListener('pointerup', up); handle.addEventListener('pointercancel', up); });
    }
    function mount(it) {
      const el = it.el = h('div', { class: 'sg-it ' + it.kind, tabindex: 0, onpointerdown: () => select(it), onkeydown: (e) => { if (e.target === el && (e.key === 'Delete' || e.key === 'Backspace')) { e.preventDefault(); remove(it); } } });
      const mv = h('button', { type: 'button', class: 'mv', 'aria-label': tr('Move', 'खिसकाएँ') }, '✥'), rs = h('div', { class: 'rs', 'aria-label': tr('Resize', 'साइज़ बदलें') });
      const tb = h('div', { class: 'tb' }, mv, h('button', { type: 'button', 'aria-label': tr('Duplicate', 'कॉपी') , onclick: () => dup(it) }, '⧉'), h('button', { type: 'button', 'aria-label': tr('Delete', 'हटाएँ'), onclick: () => remove(it) }, '✕'));
      const moveFn = (o, dx, dy) => { it.x = o.x + dx; it.y = o.y + dy; fit(it); };
      if (it.kind === 'sig') { const im = h('img', { src: it.sig.url, alt: tr('Signature', 'हस्ताक्षर'), ondragstart: (e) => e.preventDefault() }); el.append(im, tb, rs); dragger(im, it, moveFn);
        dragger(rs, it, (o, dx) => { const r = it.sig.h / it.sig.w; let w = clamp(o.w + dx, 24, it.P.vw - o.x); w = Math.min(w, (it.P.vh - o.y) / r); it.w = w; it.h = w * r; }); }
      else { const inp = h('input', { class: 'tx', value: it.text, 'aria-label': tr('Text', 'टेक्स्ट'), spellcheck: false, oninput: () => { it.text = inp.value; it.w = textW(it.text, it.fs); fit(it); layout(it); } }); it.inp = inp; el.append(inp, tb, rs);
        dragger(rs, it, (o, dx, dy) => { it.fs = clamp(o.fs + (dx + dy) / 4, 6, 96); it.w = textW(it.text, it.fs); it.h = it.fs * 1.2; fit(it); }); }
      dragger(mv, it, moveFn); layout(it); it.P.el.append(el); select(it);
    }
    function addItem(P, kind, cx, cy, extra) {
      const it = Object.assign({ id: ++uid, P, kind, x: 0, y: 0 }, extra);
      if (kind === 'sig') { it.w = clamp(P.vw * 0.24, 60, 220); it.h = it.w * it.sig.h / it.sig.w; } else { it.fs = Math.max(8, Math.round(12 * P.vw / 595 * 10) / 10); it.w = textW(it.text, it.fs); it.h = it.fs * 1.2; }
      it.x = cx - it.w / 2; it.y = cy - it.h / 2; fit(it); items.push(it); mount(it); paintBar(); return it;
    }
    function dup(it) { const c = addItem(it.P, it.kind, it.x + it.w / 2 + 12, it.y + it.h / 2 + 12, it.kind === 'sig' ? { sig: it.sig } : { text: it.text }); if (it.kind === 'text') { c.fs = it.fs; c.w = textW(c.text, c.fs); c.h = c.fs * 1.2; fit(c); layout(c); } }

    // ---- arm → tap page to place ----
    function arm(a) { armed = a; pagesEl.classList.toggle('armed', !!a); paintBar(); if (a) hint.scrollIntoView({ block: 'nearest' }); }
    function onPageClick(e, P) {
      if (!armed) { if (e.target === P.el || e.target === P.cv) select(null); return; }
      if (e.target.closest('.sg-it')) return;
      const r = P.el.getBoundingClientRect(), cx = (e.clientX - r.left) / P.s, cy = (e.clientY - r.top) / P.s, a = armed; arm(null);
      if (a.kind === 'sig') addItem(P, 'sig', cx, cy, { sig: a.sig });
      else { const it = addItem(P, 'text', cx, cy, { text: a.kind === 'date' ? Lg.formatDate(new Date(), dfmt.value) : tr('Text', 'टेक्स्ट') }); if (a.kind === 'text') { it.inp.focus(); it.inp.select(); } }
    }
    async function newSig() { const s = await signatureDialog(); if (s) { sigs.push(s); arm({ kind: 'sig', sig: s }); } }
    function paintBar() {
      hint.hidden = !armed; hint.replaceChildren(tr('Tap the page where it should go. ', 'जहाँ लगाना है, पेज पर वहाँ टैप करें। '), h('button', { class: 'btn sec sm', type: 'button', onclick: () => arm(null) }, tr('Cancel', 'रद्द करें')));
      chips.hidden = !!armed || !sigs.length; chips.replaceChildren(...sigs.map((s) => h('span', { class: 'sg-chip' }, h('button', { type: 'button', 'aria-label': tr('Place this signature', 'यह हस्ताक्षर लगाएँ'), onclick: () => arm({ kind: 'sig', sig: s }) }, h('img', { src: s.url, alt: '' })),
        h('button', { type: 'button', class: 'rm', 'aria-label': tr('Remove from list', 'सूची से हटाएँ'), onclick: () => { sigs = sigs.filter((q) => q !== s); paintBar(); } }, '✕'))));
      paintBatch(); dl.disabled = !items.length; count.textContent = items.length + tr(' placed', ' लगे हैं');
    }
    function setZoom(z) { zoom = clamp(z, 1, 3); pagesEl.style.width = zoom * 100 + '%'; zoomLbl.textContent = Math.round(zoom * 100) + '%'; pages.forEach((P) => { free(P); if (P.seen) draw(P); }); }

    // ---- export ----
    /** Stamp every item onto one PDF. Positions scale by page size, so batch files with other page sizes still line up. textOf(item) gives the text to write. */
    async function stamp(srcBytes, textOf) {
      const { PDFDocument, StandardFonts, rgb, degrees } = await lib(); let doc; try { doc = await PDFDocument.load(srcBytes); } catch (e) { throw new Error(PDF_ERR()); }
      const font = await doc.embedFont(StandardFonts.Helvetica), pgs = doc.getPages(), n = pgs.length, emb = new Map(), used = new Set(), byEnd = modeSel.value === 'end'; let miss = 0;
      for (const it of items) {
        const idx = byEnd ? n - (pages.length - it.P.i) : it.P.i; if (idx < 0 || idx >= n) { miss++; continue; }
        const pg = pgs[idx], cb = pg.getCropBox(), rot = ((pg.getRotation().angle % 360) + 360) % 360, sideways = rot === 90 || rot === 270, vw = sideways ? cb.height : cb.width, sx = vw / it.P.vw, sy = (sideways ? cb.width : cb.height) / it.P.vh;
        const base = { cx: cb.x, cy: cb.y, cw: cb.width, ch: cb.height, rot, vx: it.x * sx }; let img = null, w = it.w * sx, ht = it.h * sx;
        if (it.kind === 'sig') { if (!emb.has(it.sig)) emb.set(it.sig, await doc.embedPng(await readBytes(it.sig.blob))); img = emb.get(it.sig); }
        else { const text = textOf(it), fs = it.fs * sx; if (!text.trim()) continue;
          let ok = true; try { font.encodeText(text); } catch (e) { ok = false; }
          if (ok) { const q = Lg.viewToPdf({ ...base, vy: it.y * sy + fs * 0.93 }); pg.drawText(text, { x: q.x, y: q.y, size: fs, font, color: rgb(0, 0, 0), rotate: degrees(q.angle) }); used.add(idx); continue; }
          // glyphs Helvetica cannot encode (Hindi etc.): draw the text as a transparent image instead
          const k = 4, c = document.createElement('canvas'), f = `${fs * k}px Helvetica, Arial, "Noto Sans Devanagari", sans-serif`, m = c.getContext('2d'); m.font = f; c.width = Math.ceil(m.measureText(text).width) + 4; c.height = Math.ceil(fs * 1.2 * k);
          const x = c.getContext('2d'); x.font = f; x.fillStyle = '#000'; x.fillText(text, 0, fs * 0.93 * k); img = await doc.embedPng(await readBytes(await canvasBlob(c, 'image/png'))); w = c.width / k; ht = c.height / k; }
        const q = Lg.viewToPdf({ ...base, vy: it.y * sy + ht }); pg.drawImage(img, { x: q.x, y: q.y, width: w, height: ht, rotate: degrees(q.angle) }); used.add(idx);
      }
      return { blob: new Blob([await doc.save()], { type: 'application/pdf' }), pagesUsed: used.size, miss };
    }
    async function exportPdf() {
      if (!items.length) return;
      dl.disabled = true; out.replaceChildren(h('progress'));
      try {
        const r = await stamp(bytes, (it) => it.text); const jobs = [{ name: baseName(file.name) + '-signed.pdf', ...r }], fails = [];
        for (let k = 0; k < extras.length; k++) { const x = extras[k], o = ov.get(k) || {};
          try { jobs.push({ name: baseName(x.f.name) + '-signed.pdf', ...(await stamp(x.data, (it) => (o[it.id] && o[it.id].trim()) || it.text)) }); } catch (e) { fails.push(x.f.name); } }
        const note = (j) => j.miss ? h('div', { class: 'msg err' }, tr(`${j.miss} item(s) skipped: that file has no such page.`, `${j.miss} चीज़ें छूटीं: उस फाइल में वह पेज नहीं है।`)) : null;
        if (jobs.length === 1) { out.replaceChildren(h('div', { class: 'msg info' }, `${items.length} ${tr('items on', 'चीज़ें,')} ${r.pagesUsed} ${tr('page(s). Check the result, then download.', 'पेज पर। देखकर डाउनलोड करें।')}`), note(r), actions(r.blob, jobs[0].name)); }
        else {
          const seen = new Set(), uniq = jobs.map((j, i) => { let nm = j.name; while (seen.has(nm)) nm = nm.replace(/\.pdf$/, `-${i + 1}.pdf`); seen.add(nm); return { ...j, name: nm }; });
          const zip = new Blob([Lg.zipStore(await Promise.all(uniq.map(async (j) => ({ name: j.name, data: await readBytes(j.blob) }))))], { type: 'application/zip' });
          out.replaceChildren(h('div', { class: 'msg info' }, tr(`${uniq.length} signed PDFs ready. Check them, then download.`, `${uniq.length} साइन की हुई PDF तैयार हैं। देखकर डाउनलोड करें।`)), actions(zip, 'signed-pdfs.zip'),
            fails.length ? h('div', { class: 'msg err' }, tr('Could not sign: ', 'साइन नहीं हो सकीं: ') + fails.join(', ')) : null,
            ...uniq.map((j) => h('div', { class: 'sg-res' }, h('b', {}, j.name), note(j), actions(j.blob, j.name)))); }
        out.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } catch (e) { out.replaceChildren(errBox(e)); }
      dl.disabled = !items.length;
    }

    // ---- UI ----
    const zoomLbl = h('b', { class: 'sg-z' }, '100%'), h0 = h('b', { class: 'sg-file' }), batch = h('div', { class: 'panel sg-batch', hidden: true }),
      modeSel = h('select', { class: 'in', onchange: () => {} }, h('option', { value: 'start' }, tr('Page number from the start', 'शुरू से पेज नंबर')), h('option', { value: 'end' }, tr('Page number from the end (files of different length)', 'आखिर से पेज नंबर (अलग लंबाई की फाइलें)')));
    const bar = h('div', { class: 'sg-bar' }, h('div', { class: 'row' },
      h('button', { class: 'btn', type: 'button', onclick: newSig }, icon('pen', 20), tr('Signature', 'हस्ताक्षर')),
      h('button', { class: 'btn sec', type: 'button', onclick: () => arm({ kind: 'date' }) }, icon('clock', 20), tr('Date', 'तारीख')),
      h('button', { class: 'btn sec', type: 'button', onclick: () => arm({ kind: 'text' }) }, icon('case', 20), tr('Text', 'टेक्स्ट'))), hint, chips);
    const picker = drop({ accept: 'application/pdf', hint: tr('Choose one PDF, or several to sign them all the same way. Nothing is uploaded.', 'एक PDF चुनें, या कई एक साथ साइन करने के लिए। कुछ अपलोड नहीं होता।'), multiple: true, onFiles: (fl) => load(fl) });
    const opts = h('div', { class: 'panel sg-opts' }, h('div', { class: 'row' }, field(tr('Date format', 'तारीख का फॉर्मेट'), dfmt), field(tr('Zoom', 'ज़ूम'), h('div', { class: 'sg-zoom' }, h('button', { class: 'btn sec sm', type: 'button', 'aria-label': tr('Zoom out', 'छोटा'), onclick: () => setZoom(zoom - 0.5) }, '−'), zoomLbl, h('button', { class: 'btn sec sm', type: 'button', 'aria-label': tr('Zoom in', 'बड़ा'), onclick: () => setZoom(zoom + 0.5) }, '+')))),
      h('p', { class: 'sg-note' }, tr('Add as many signatures, dates and text boxes as you need. Drag to move, use the corner dot to resize. Date and text boxes stay editable as plain text. This puts your signature image on the PDF; it is not a certificate-based digital signature.',
        'जितने चाहें हस्ताक्षर, तारीख और टेक्स्ट जोड़ें। खिसकाने के लिए खींचें, कोने के बिंदु से साइज़ बदलें। तारीख और टेक्स्ट को आप सादे टेक्स्ट की तरह बदल सकते हैं। यह PDF पर आपके हस्ताक्षर की फोटो लगाता है; यह सर्टिफिकेट वाला डिजिटल सिग्नेचर नहीं है।')));
    editor.append(h('div', { class: 'row sg-top' }, h0, h('button', { class: 'btn sec sm', type: 'button', onclick: () => { reset(); editor.hidden = true; picker.hidden = false; } }, tr('Another PDF', 'दूसरी PDF'))), bar, opts, batch, scroller, count, dl);
    editor.addEventListener('keydown', (e) => { if (e.key === 'Escape' && armed) arm(null); });
    body.append(picker, editor, out); bar.style.top = ((document.querySelector('.top') || {}).offsetHeight || 68) + 'px';
  });
})();
