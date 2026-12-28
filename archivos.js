'use strict';
/* Genera Excel y PDF en el propio equipo, sin enviar datos a otros servicios. */
const Archivos = (() => {
  const enc = new TextEncoder();
  const T = (() => { const t = new Uint32Array(256); for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[i] = c >>> 0; } return t; })();
  const crc = b => { let c = ~0; for (const x of b) c = T[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };
  function zip(files) {
    const parts = [], dir = []; let off = 0;
    for (const [n, s] of files) {
      const nb = enc.encode(n), d = enc.encode(s), h = new DataView(new ArrayBuffer(30)), c = crc(d);
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x800, true); h.setUint16(12, 0x5A21, true);
      h.setUint32(14, c, true); h.setUint32(18, d.length, true); h.setUint32(22, d.length, true); h.setUint16(26, nb.length, true);
      parts.push(new Uint8Array(h.buffer), nb, d);
      const e = new DataView(new ArrayBuffer(46));
      e.setUint32(0, 0x02014b50, true); e.setUint16(4, 20, true); e.setUint16(6, 20, true); e.setUint16(8, 0x800, true); e.setUint16(14, 0x5A21, true);
      e.setUint32(16, c, true); e.setUint32(20, d.length, true); e.setUint32(24, d.length, true); e.setUint16(28, nb.length, true); e.setUint32(42, off, true);
      dir.push(new Uint8Array(e.buffer), nb); off += 30 + nb.length + d.length;
    }
    const tam = dir.reduce((a, b) => a + b.length, 0), f = new DataView(new ArrayBuffer(22));
    f.setUint32(0, 0x06054b50, true); f.setUint16(8, files.length, true); f.setUint16(10, files.length, true); f.setUint32(12, tam, true); f.setUint32(16, off, true);
    return new Blob([...parts, ...dir, new Uint8Array(f.buffer)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }
  const X = s => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const L = i => { let s = ''; for (i++; i; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + (i - 1) % 26) + s; return s; };
  const serie = f => Math.round(Date.parse(f + 'T00:00:00Z') / 864e5) + 25569;
  // hojas: [{n, anchos, cab, tipos:['t','f','n','m'], filas, total}]
  function excel(hojas) {
    const est = { t: 0, f: 2, n: 3, m: 4 };
    const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', ns = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
    const cel = (v, r, c, t, neg) => {
      const ref = L(c) + r;
      if (v === null || v === undefined || v === '') return '';
      if (typeof v === 'object') return `<c r="${ref}" s="${neg ? 5 : est[t]}"><f>${X(v.f)}</f><v>${v.v}</v></c>`;
      if (t === 't' || typeof v === 'string' && !/^\d{4}-\d\d-\d\d$/.test(v)) return `<c r="${ref}" s="0" t="inlineStr"><is><t xml:space="preserve">${X(v)}</t></is></c>`;
      return `<c r="${ref}" s="${est[t]}"><v>${t === 'f' ? serie(v) : v}</v></c>`;
    };
    const fs = [
      ['[Content_Types].xml', xml + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' + hojas.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') + '</Types>'],
      ['_rels/.rels', xml + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
      ['xl/workbook.xml', xml + `<workbook ${ns} xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>` + hojas.map((h, i) => `<sheet name="${X(h.n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') + '</sheets></workbook>'],
      ['xl/_rels/workbook.xml.rels', xml + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + hojas.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('') + `<Relationship Id="rId${hojas.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
      ['xl/styles.xml', xml + `<styleSheet ${ns}><numFmts count="2"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/><numFmt numFmtId="165" formatCode="&quot;S/&quot;\\ #,##0.00"/></numFmts><fonts count="3"><font><sz val="10"/><name val="Arial"/></font><font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Arial"/></font><font><b/><sz val="10"/><name val="Arial"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF14283A"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="6"><xf applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf><xf fontId="1" fillId="2" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf><xf numFmtId="164" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="center" vertical="top"/></xf><xf numFmtId="3" applyNumberFormat="1" applyAlignment="1"><alignment vertical="top"/></xf><xf numFmtId="165" applyNumberFormat="1" applyAlignment="1"><alignment vertical="top"/></xf><xf numFmtId="165" fontId="2" applyFont="1" applyNumberFormat="1"/></cellXfs></styleSheet>`]
    ];
    hojas.forEach((h, i) => {
      let r = 1;
      const f = [`<row r="1" ht="26" customHeight="1">` + h.cab.map((c, k) => `<c r="${L(k)}1" s="1" t="inlineStr"><is><t>${X(c)}</t></is></c>`).join('') + '</row>'];
      h.filas.forEach(x => { r++; f.push(`<row r="${r}">` + x.map((v, k) => cel(v, r, k, h.tipos[k])).join('') + '</row>'); });
      const fin = r;
      if (h.total) { r++; f.push(`<row r="${r}">` + h.total.map((v, k) => cel(v, r, k, h.tipos[k], true)).join('') + '</row>'); }
      fs.push([`xl/worksheets/sheet${i + 1}.xml`, xml + `<worksheet ${ns}><sheetViews><sheetView workbookViewId="0" showGridLines="0"${i ? '' : ' tabSelected="1"'}><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>` + h.anchos.map((a, k) => `<col min="${k + 1}" max="${k + 1}" width="${a}" customWidth="1"/>`).join('') + `</cols><sheetData>${f.join('')}</sheetData><autoFilter ref="A1:${L(h.cab.length - 1)}${fin}"/></worksheet>`]);
    });
    return zip(fs);
  }

  /* ---- PDF A4 horizontal ---- */
  const W1252 = { '€': 128, '‚': 130, '„': 132, '…': 133, '‘': 145, '’': 146, '“': 147, '”': 148, '•': 149, '–': 150, '—': 151 };
  const lat = s => { let o = ''; for (const ch of String(s)) { let c = ch.codePointAt(0); c = W1252[ch] || (c < 256 ? c : 0); if (c < 32) continue; o += (c === 40 || c === 41 || c === 92) ? '\\' + String.fromCharCode(c) : c < 127 ? String.fromCharCode(c) : '\\' + c.toString(8).padStart(3, '0'); } return o; };
  let cx;
  const med = (s, t, b) => { cx = cx || document.createElement('canvas').getContext('2d'); cx.font = (b ? 'bold ' : '') + '100px Helvetica, Arial, "Liberation Sans", sans-serif'; return cx.measureText(s).width * t / 100; };
  function partir(s, ancho, t) {
    const o = []; let l = '';
    for (let p of String(s || '').split(/\s+/).filter(Boolean)) {
      while (med(p, t) > ancho) { let k = p.length - 1; while (k > 1 && med(p.slice(0, k), t) > ancho) k--; if (l) { o.push(l); l = ''; } o.push(p.slice(0, k)); p = p.slice(k); }
      const n = l ? l + ' ' + p : p;
      if (med(n, t) > ancho) { o.push(l); l = p; } else l = n;
    }
    if (l || !o.length) o.push(l);
    return o;
  }
  // d: {titulo, sub, kpis:[[t,v]], cols:[{t,w,d}], filas}
  function pdf(d) {
    const W = 842, H = 595, M = 32, pag = []; let p, y;
    const tx = (s, x, yy, t, b, col) => p.push(`BT /${b ? 'F2' : 'F1'} ${t} Tf ${col || '0.10 0.15 0.20'} rg ${x.toFixed(1)} ${yy.toFixed(1)} Td (${lat(s)}) Tj ET`);
    const rc = (x, yy, w, h, c) => p.push(`${c} rg ${x} ${yy.toFixed(1)} ${w} ${h} re f`);
    const cab = () => { rc(M, y - 18, W - 2 * M, 20, '0.08 0.16 0.23'); let x = M; d.cols.forEach(c => { tx(c.t, c.d ? x + c.w - 4 - med(c.t, 8, 1) : x + 4, y - 12, 8, 1, '1 1 1'); x += c.w; }); y -= 20; };
    const nueva = () => { p = []; pag.push(p); y = H - M; };
    nueva();
    rc(M, y - 40, W - 2 * M, 44, '0.08 0.16 0.23'); tx(d.titulo, M + 10, y - 16, 16, 1, '1 1 1'); tx(d.sub, M + 10, y - 32, 9, 0, '0.80 0.85 0.89'); y -= 58;
    d.kpis.forEach(([t, v], i) => { tx(t, M + i * 150, y, 8, 0, '0.36 0.42 0.47'); tx(v, M + i * 150, y - 16, 13, 1); }); y -= 28; cab();
    d.filas.forEach(f => {
      const ls = f.map((v, i) => partir(v, d.cols[i].w - 8, 8)), h = Math.max(...ls.map(l => l.length)) * 10 + 6;
      if (y - h < M + 14) { nueva(); cab(); }
      let x = M; ls.forEach((l, i) => { const c = d.cols[i]; l.forEach((s, k) => tx(s, c.d ? x + c.w - 4 - med(s, 8) : x + 4, y - 10 - k * 10, 8, 0)); x += c.w; });
      y -= h; p.push(`0.85 0.88 0.90 RG 0.5 w ${M} ${y.toFixed(1)} m ${W - M} ${y.toFixed(1)} l S`);
    });
    pag.forEach((q, i) => { p = q; const s = `Página ${i + 1} de ${pag.length}`; tx(s, W - M - med(s, 8), 18, 8, 0, '0.36 0.42 0.47'); });
    const o = [], n = pag.length;
    o.push('<</Type/Catalog/Pages 2 0 R>>', `<</Type/Pages/Count ${n}/Kids[${pag.map((_, i) => 5 + i * 2 + ' 0 R').join(' ')}]>>`,
      '<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>', '<</Type/Font/Subtype/Type1/BaseFont/Helvetica-Bold/Encoding/WinAnsiEncoding>>');
    pag.forEach((q, i) => { const s = q.join('\n'); o.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${W} ${H}]/Resources<</Font<</F1 3 0 R/F2 4 0 R>>>>/Contents ${6 + i * 2} 0 R>>`, `<</Length ${s.length}>>stream\n${s}\nendstream`); });
    let s = '%PDF-1.4\n'; const pos = [];
    o.forEach((x, i) => { pos.push(s.length); s += `${i + 1} 0 obj\n${x}\nendobj\n`; });
    const ini = s.length; s += `xref\n0 ${o.length + 1}\n0000000000 65535 f \n` + pos.map(v => String(v).padStart(10, '0') + ' 00000 n \n').join('') + `trailer<</Size ${o.length + 1}/Root 1 0 R>>\nstartxref\n${ini}\n%%EOF`;
    return new Blob([s], { type: 'application/pdf' });
  }
  return { excel, pdf };
})();
