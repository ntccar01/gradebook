// =========================================================================
//   PURE-JS OFFLINE .XLSX EXPORTER (Styled Borders, Merges, Formulas & A4 Landscape!)
// =========================================================================
function exportExcelWorkbook(exportAllSheets = false) {
  const targetSheets = exportAllSheets ? appState.sheets : [getActiveSheet()];
  const files = [];

  // 1. [Content_Types].xml
  let overrides = '';
  targetSheets.forEach((_, idx) => {
    overrides += `<Override PartName="/xl/worksheets/sheet${idx + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`;
  });

  files.push({
    name: '[Content_Types].xml',
    content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  ${overrides}
</Types>`
  });

  // 2. _rels/.rels
  files.push({
    name: '_rels/.rels',
    content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`
  });

  // 3. xl/workbook.xml & xl/_rels/workbook.xml.rels
  const usedNames = new Set();
  let sheetsXml = '';
  let wbRelsXml = '';
  targetSheets.forEach((s, idx) => {
    let safeName = (s.tabName || `工作表${idx + 1}`).replace(/[\\/?*[\]:]/g, '_').slice(0, 28);
    let base = safeName, c = 2;
    while (usedNames.has(safeName)) { safeName = `${base}_${c++}`; }
    usedNames.add(safeName);

    sheetsXml += `<sheet name="${escXml(safeName)}" sheetId="${idx + 1}" r:id="rId${idx + 1}"/>`;
    wbRelsXml += `<Relationship Id="rId${idx + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${idx + 1}.xml"/>`;
  });
  wbRelsXml += `<Relationship Id="rId${targetSheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`;

  files.push({
    name: 'xl/workbook.xml',
    content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>${sheetsXml}</sheets>
</workbook>`
  });

  files.push({
    name: 'xl/_rels/workbook.xml.rels',
    content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${wbRelsXml}
</Relationships>`
  });

  // 4. xl/styles.xml (0:Default, 1:Title, 2:HeaderCenterWrap, 3:DataCenterBorder, 4:Subtotal1Dec, 5:FinalIntBold, 6:ClassLeftBold)
  files.push({
    name: 'xl/styles.xml',
    content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="2">
    <numFmt numFmtId="164" formatCode="0.0"/>
    <numFmt numFmtId="165" formatCode="0"/>
  </numFmts>
  <fonts count="4">
    <font><sz val="11"/><name val="新細明體"/></font>
    <font><b/><sz val="14"/><name val="標楷體"/></font>
    <font><b/><sz val="10"/><name val="新細明體"/></font>
    <font><b/><sz val="11"/><name val="Arial"/></font>
  </fonts>
  <fills count="3">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color auto="1"/></left>
      <right style="thin"><color auto="1"/></right>
      <top style="thin"><color auto="1"/></top>
      <bottom style="thin"><color auto="1"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="7">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="center"/></xf>
    <xf numFmtId="0" fontId="2" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="164" fontId="0" fillId="2" borderId="1" xfId="0" applyNumberFormat="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="165" fontId="3" fillId="2" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="2" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
  </cellXfs>
  <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`
  });

  // 5. Worksheet XMLs
  targetSheets.forEach((s, idx) => {
    const xml = s.type === 'practical' ? buildPracticalSheetXml(s) : buildAcademicSheetXml(s);
    files.push({ name: `xl/worksheets/sheet${idx + 1}.xml`, content: xml });
  });

  const zipBytes = buildStoreZip(files);
  const blob = new Blob([zipBytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const first = getActiveSheet();
  const fname = exportAllSheets
    ? `${first.meta.academicYear || ''}學年度_成績登錄總冊_${todaySlash().replace(/\//g, '')}.xlsx`
    : `${first.tabName || '成績冊'}.xlsx`;
  triggerBlobDownload(blob, fname);
}

function escXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function xmlStrCell(colIdx0, row1, text, styleId) {
  const ref = `${indexToExcelCol(colIdx0)}${row1}`;
  return `<c r="${ref}" s="${styleId}" t="inlineStr"><is><t>${escXml(text)}</t></is></c>`;
}

function xmlNumOrStrCell(colIdx0, row1, rawVal, styleId) {
  const ref = `${indexToExcelCol(colIdx0)}${row1}`;
  const s = String(rawVal ?? '').trim();
  if (s === '') return `<c r="${ref}" s="${styleId}"/>`;
  const num = Number(s);
  if (!Number.isNaN(num) && Number.isFinite(num)) {
    return `<c r="${ref}" s="${styleId}"><v>${num}</v></c>`;
  }
  return xmlStrCell(colIdx0, row1, s, styleId);
}

function xmlFormulaCell(colIdx0, row1, formula, cachedVal, styleId) {
  const ref = `${indexToExcelCol(colIdx0)}${row1}`;
  const vTag = (cachedVal !== null && cachedVal !== '' && Number.isFinite(Number(cachedVal)))
    ? `<v>${Number(cachedVal)}</v>` : '';
  return `<c r="${ref}" s="${styleId}"><f>${escXml(formula)}</f>${vTag}</c>`;
}

function fillMergedBorderCells(startCol0, endCol0, row1, styleId, firstCellXml) {
  let out = firstCellXml;
  for (let c = startCol0 + 1; c <= endCol0; c++) {
    out += `<c r="${indexToExcelCol(c)}${row1}" s="${styleId}"/>`;
  }
  return out;
}

function buildPracticalSheetXml(sheet) {
  const m = sheet.meta;
  const c0 = sheet.categories[0]; // E..P (4..15), Q (16)
  const c1 = sheet.categories[1]; // R..Y (17..24), Z (25)
  const c2 = sheet.categories[2]; // AA..AH (26..33), AI (34)
  // AJ (35) = 學期成績, AK (36) = 備註 (total 37 cols: 0..36)

  let colsXml = '<cols>';
  colsXml += '<col min="1" max="1" width="9" customWidth="1"/>';
  colsXml += '<col min="2" max="2" width="5.5" customWidth="1"/>';
  colsXml += '<col min="3" max="3" width="6.5" customWidth="1"/>';
  colsXml += '<col min="4" max="4" width="11" customWidth="1"/>';
  colsXml += '<col min="5" max="35" width="5.8" customWidth="1"/>';
  colsXml += '<col min="36" max="36" width="7.5" customWidth="1"/>';
  colsXml += '<col min="37" max="37" width="10" customWidth="1"/>';
  colsXml += '</cols>';

  const merges = [
    'A1:Q1', 'R1:S1', 'T1:Z1', 'AA1:AB1', 'AC1:AK1',
    'A2:D3', 'E2:Q2', 'R2:Z2', 'AA2:AI2', 'AJ2:AJ4', 'AK2:AK4',
    'E3:Q3', 'R3:Z3', 'AA3:AI3'
  ];

  let rowsXml = '';
  // Row 1
  const titleStr = `${m.schoolName || DEFAULT_SCHOOL}${m.academicYear || 'OO'}學年度第${m.semester || 'O'}學期實習成績表`;
  rowsXml += `<row r="1" ht="22" customHeight="1">` +
    xmlStrCell(0, 1, titleStr, 1) +
    xmlStrCell(17, 1, '教師：', 1) +
    xmlStrCell(19, 1, m.teacherName || '', 1) +
    xmlStrCell(26, 1, '科目：', 1) +
    xmlStrCell(28, 1, m.courseName || '', 1) +
    `</row>`;

  // Row 2
  rowsXml += `<row r="2" ht="20" customHeight="1">` +
    fillMergedBorderCells(0, 3, 2, 6, xmlStrCell(0, 2, `班級：${m.className || ''}`, 6)) +
    fillMergedBorderCells(4, 16, 2, 2, xmlStrCell(4, 2, `${c0.title}（佔${c0.weight}％）`, 2)) +
    fillMergedBorderCells(17, 25, 2, 2, xmlStrCell(17, 2, `${c1.title}（佔${c1.weight}％）`, 2)) +
    fillMergedBorderCells(26, 34, 2, 2, xmlStrCell(26, 2, `${c2.title}（佔${c2.weight}％）`, 2)) +
    xmlStrCell(35, 2, '學期成績', 2) +
    xmlStrCell(36, 2, '備註', 2) +
    `</row>`;

  // Row 3
  rowsXml += `<row r="3" ht="28" customHeight="1">` +
    fillMergedBorderCells(0, 3, 3, 6, `<c r="A3" s="6"/>`) +
    fillMergedBorderCells(4, 16, 3, 2, xmlStrCell(4, 3, c0.desc, 2)) +
    fillMergedBorderCells(17, 25, 3, 2, xmlStrCell(17, 3, c1.desc, 2)) +
    fillMergedBorderCells(26, 34, 3, 2, xmlStrCell(26, 3, c2.desc, 2)) +
    `<c r="AJ3" s="2"/><c r="AK3" s="2"/></row>`;

  // Row 4
  let r4 = `<row r="4" ht="36" customHeight="1">`;
  r4 += xmlStrCell(0, 4, '學號', 2) + xmlStrCell(1, 4, '座號', 2) + xmlStrCell(2, 4, '身分註記', 2) + xmlStrCell(3, 4, '學生姓名', 2);
  let colCur = 4;
  for (const cat of sheet.categories) {
    for (const col of cat.cols) r4 += xmlStrCell(colCur++, 4, col.name || '', 2);
    r4 += xmlStrCell(colCur++, 4, '平均', 2);
  }
  r4 += `<c r="AJ4" s="2"/><c r="AK4" s="2"/></row>`;
  rowsXml += r4;

  // Student rows starting at Row 5
  sheet.students.forEach((stu, idx) => {
    const r = idx + 5;
    const g = computeStudentGrades(sheet, stu);
    let rowStr = `<row r="${r}" ht="19" customHeight="1">`;
    rowStr += xmlStrCell(0, r, stu.studentId, 3);
    rowStr += xmlStrCell(1, r, stu.seatNo, 3);
    rowStr += xmlStrCell(2, r, stu.identityNote, 3);
    rowStr += xmlStrCell(3, r, stu.name, 3);

    let cPos = 4;
    sheet.categories.forEach((cat, cIdx) => {
      const startLetter = indexToExcelCol(cPos);
      for (const col of cat.cols) {
        const exportVal = normalizeScoreForExcelExport(stu.scores[col.id]);
        rowStr += xmlNumOrStrCell(cPos++, r, exportVal, 3);
      }
      const endLetter = indexToExcelCol(cPos - 1);
      const wDec = Number(((Number(cat.weight) || 0) / 100).toFixed(4));
      const f = `IF(COUNT(${startLetter}${r}:${endLetter}${r})=0,"",AVERAGE(${startLetter}${r}:${endLetter}${r})*${wDec})`;
      const cached = g.catResults[cIdx].hasScore ? round1(g.catResults[cIdx].weightedExact) : '';
      rowStr += xmlFormulaCell(cPos++, r, f, cached, 4);
    });

    if (!g.isBanned && stu.adjustment?.mode === 'override' && g.finalScore !== null) {
      rowStr += xmlNumOrStrCell(35, r, g.finalScore, 5);
    } else {
      const fTotal = `IF(AK${r}="扣考",0,IF(COUNT(Q${r},Z${r},AI${r})=0,"",ROUND(SUM(Q${r},Z${r},AI${r}),0)))`;
      rowStr += xmlFormulaCell(35, r, fTotal, g.finalScore ?? '', 5);
    }
    rowStr += xmlStrCell(36, r, stu.remark, 3);
    rowStr += `</row>`;
    rowsXml += rowStr;
  });

  const mergeXml = `<mergeCells count="${merges.length}">${merges.map(m => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>`;
  return wrapWorksheetXml(colsXml, rowsXml, mergeXml);
}

function buildAcademicSheetXml(sheet) {
  const m = sheet.meta;
  const c0 = sheet.categories[0]; // E,F (4,5), G=平均(6), H=加權(7)
  const c1 = sheet.categories[1]; // I (8), J=加權(9)
  const c2 = sheet.categories[2]; // K..R (10..17), S=平均(18), T=加權(19)
  // U (20) = 學期總分, V (21) = 備註 (Total 22 cols: 0..21)

  let colsXml = '<cols>';
  colsXml += '<col min="1" max="1" width="10" customWidth="1"/>';
  colsXml += '<col min="2" max="2" width="5.5" customWidth="1"/>';
  colsXml += '<col min="3" max="3" width="7" customWidth="1"/>';
  colsXml += '<col min="4" max="4" width="11" customWidth="1"/>';
  colsXml += '<col min="5" max="21" width="8" customWidth="1"/>';
  colsXml += '<col min="22" max="22" width="9" customWidth="1"/>';
  colsXml += '</cols>';

  const merges = ['A1:V1', 'A2:D2', 'E2:H2', 'I2:J2', 'K2:R2', 'S2:T2', 'U2:U3', 'V2:V3'];
  let rowsXml = '';

  const titleStr = `${m.schoolName || DEFAULT_SCHOOL}  ${m.academicYear || 'OOO'}學年度 第${m.semester || 'O'}學期    課程：${m.courseName || ''}      教師：${m.teacherName || ''}`;
  rowsXml += `<row r="1" ht="22" customHeight="1">${xmlStrCell(0, 1, titleStr, 1)}</row>`;

  rowsXml += `<row r="2" ht="20" customHeight="1">` +
    fillMergedBorderCells(0, 3, 2, 6, xmlStrCell(0, 2, `班級：${m.className || ''}`, 6)) +
    fillMergedBorderCells(4, 7, 2, 2, xmlStrCell(4, 2, `${c0.title}（${c0.weight}%）`, 2)) +
    fillMergedBorderCells(8, 9, 2, 2, xmlStrCell(8, 2, `${c1.title}（${c1.weight}%）`, 2)) +
    fillMergedBorderCells(10, 17, 2, 2, xmlStrCell(10, 2, c2.title, 2)) +
    fillMergedBorderCells(18, 19, 2, 2, xmlStrCell(18, 2, `平時成績（${c2.weight}%）`, 2)) +
    xmlStrCell(20, 2, '學期總分', 2) +
    xmlStrCell(21, 2, '備註', 2) +
    `</row>`;

  let r3 = `<row r="3" ht="26" customHeight="1">`;
  r3 += xmlStrCell(0, 3, '學號', 2) + xmlStrCell(1, 3, '座號', 2) + xmlStrCell(2, 3, '身分註記', 2) + xmlStrCell(3, 3, '姓名', 2);
  r3 += xmlStrCell(4, 3, c0.cols[0]?.name || '1', 2) + xmlStrCell(5, 3, c0.cols[1]?.name || '2', 2);
  r3 += xmlStrCell(6, 3, '平均', 2) + xmlNumOrStrCell(7, 3, Number((c0.weight / 100).toFixed(2)), 2);
  r3 += xmlStrCell(8, 3, c1.cols[0]?.name || '成績', 2) + xmlNumOrStrCell(9, 3, Number((c1.weight / 100).toFixed(2)), 2);
  for (let i = 0; i < 8; i++) r3 += xmlStrCell(10 + i, 3, c2.cols[i]?.name || '', 2);
  r3 += xmlStrCell(18, 3, '平均', 2) + xmlNumOrStrCell(19, 3, Number((c2.weight / 100).toFixed(2)), 2);
  r3 += `<c r="U3" s="2"/><c r="V3" s="2"/>`;
  r3 += `</row>`;
  rowsXml += r3;

  sheet.students.forEach((stu, idx) => {
    const r = idx + 4;
    const g = computeStudentGrades(sheet, stu);
    const w0 = Number((c0.weight / 100).toFixed(4));
    const w1 = Number((c1.weight / 100).toFixed(4));
    const w2 = Number((c2.weight / 100).toFixed(4));

    let rowStr = `<row r="${r}" ht="19" customHeight="1">`;
    rowStr += xmlStrCell(0, r, stu.studentId, 3);
    rowStr += xmlStrCell(1, r, stu.seatNo, 3);
    rowStr += xmlStrCell(2, r, stu.identityNote, 3);
    rowStr += xmlStrCell(3, r, stu.name, 3);

    // E, F (4, 5), G=avg(6), H=weighted(7)
    const vE = normalizeScoreForExcelExport(stu.scores[c0.cols[0].id]);
    const vF = normalizeScoreForExcelExport(stu.scores[c0.cols[1].id]);
    rowStr += xmlNumOrStrCell(4, r, vE, 3);
    rowStr += xmlNumOrStrCell(5, r, vF, 3);
    rowStr += xmlFormulaCell(6, r, `IF(COUNT(E${r}:F${r})=0,"",AVERAGE(E${r}:F${r}))`, g.catResults[0].rawAvg ?? '', 4);
    rowStr += xmlFormulaCell(7, r, `IF(G${r}="","",G${r}*${w0})`, g.catResults[0].hasScore ? g.catResults[0].weightedExact : '', 4);

    // I (8), J=weighted(9)
    const vI = normalizeScoreForExcelExport(stu.scores[c1.cols[0].id]);
    rowStr += xmlNumOrStrCell(8, r, vI, 3);
    rowStr += xmlFormulaCell(9, r, `IF(COUNT(I${r})=0,"",I${r}*${w1})`, g.catResults[1].hasScore ? g.catResults[1].weightedExact : '', 4);

    // K..R (10..17), S=avg(18), T=weighted(19)
    for (let i = 0; i < 8; i++) {
      const v = normalizeScoreForExcelExport(stu.scores[c2.cols[i].id]);
      rowStr += xmlNumOrStrCell(10 + i, r, v, 3);
    }
    rowStr += xmlFormulaCell(18, r, `IF(COUNT(K${r}:R${r})=0,"",AVERAGE(K${r}:R${r}))`, g.catResults[2].rawAvg ?? '', 4);
    rowStr += xmlFormulaCell(19, r, `IF(S${r}="","",S${r}*${w2})`, g.catResults[2].hasScore ? g.catResults[2].weightedExact : '', 4);

    if (!g.isBanned && stu.adjustment?.mode === 'override' && g.finalScore !== null) {
      rowStr += xmlNumOrStrCell(20, r, g.finalScore, 5);
    } else {
      rowStr += xmlFormulaCell(20, r, `IF(V${r}="扣考",0,IF(COUNT(H${r},J${r},T${r})=0,"",ROUND(SUM(H${r},J${r},T${r}),0)))`, g.finalScore ?? '', 5);
    }
    rowStr += xmlStrCell(21, r, stu.remark || '', 3);
    rowStr += `</row>`;
    rowsXml += rowStr;
  });

  const mergeXml = `<mergeCells count="${merges.length}">${merges.map(m => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>`;
  return wrapWorksheetXml(colsXml, rowsXml, mergeXml);
}

function wrapWorksheetXml(colsXml, rowsXml, mergeXml) {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>
  <sheetViews><sheetView workbookViewId="0"/></sheetViews>
  ${colsXml}
  <sheetData>${rowsXml}</sheetData>
  ${mergeXml}
  <pageMargins left="0.28" right="0.28" top="0.3" bottom="0.3" header="0.15" footer="0.15"/>
  <pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>
</worksheet>`;
}

// Pure-JS Uncompressed ZIP Builder with CRC32
const CRC32_TABLE = (() => {
  const tbl = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    tbl[i] = c >>> 0;
  }
  return tbl;
})();

function crc32Bytes(u8) {
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < u8.length; i++) {
    crc = CRC32_TABLE[(crc ^ u8[i]) & 0xFF] ^ (crc >>> 8);
  }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

function buildStoreZip(files) {
  const enc = new TextEncoder();
  const localChunks = [];
  const centralChunks = [];
  let offset = 0;

  for (const f of files) {
    const nameBytes = enc.encode(f.name);
    const dataBytes = enc.encode(f.content);
    const crc = crc32Bytes(dataBytes);

    // Local file header (30 bytes + name + data)
    const lh = new Uint8Array(30 + nameBytes.length);
    const lhv = new DataView(lh.buffer);
    lhv.setUint32(0, 0x04034b50, true);
    lhv.setUint16(4, 20, true);
    lhv.setUint16(6, 0x0800, true); // UTF-8 flag
    lhv.setUint16(8, 0, true);      // STORE
    lhv.setUint16(10, 0, true);
    lhv.setUint16(12, 0x5821, true);
    lhv.setUint32(14, crc, true);
    lhv.setUint32(18, dataBytes.length, true);
    lhv.setUint32(22, dataBytes.length, true);
    lhv.setUint16(26, nameBytes.length, true);
    lhv.setUint16(28, 0, true);
    lh.set(nameBytes, 30);

    localChunks.push(lh, dataBytes);

    // Central directory header (46 bytes + name)
    const cd = new Uint8Array(46 + nameBytes.length);
    const cdv = new DataView(cd.buffer);
    cdv.setUint32(0, 0x02014b50, true);
    cdv.setUint16(4, 20, true);
    cdv.setUint16(6, 20, true);
    cdv.setUint16(8, 0x0800, true);
    cdv.setUint16(10, 0, true);
    cdv.setUint16(12, 0, true);
    cdv.setUint16(14, 0x5821, true);
    cdv.setUint32(16, crc, true);
    cdv.setUint32(20, dataBytes.length, true);
    cdv.setUint32(24, dataBytes.length, true);
    cdv.setUint16(28, nameBytes.length, true);
    cdv.setUint16(30, 0, true);
    cdv.setUint16(32, 0, true);
    cdv.setUint16(34, 0, true);
    cdv.setUint16(36, 0, true);
    cdv.setUint32(38, 0, true);
    cdv.setUint32(42, offset, true);
    cd.set(nameBytes, 46);
    centralChunks.push(cd);

    offset += lh.length + dataBytes.length;
  }

  const cdSize = centralChunks.reduce((a, b) => a + b.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);

  const totalLen = offset + cdSize + 22;
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const ch of localChunks) { out.set(ch, pos); pos += ch.length; }
  for (const ch of centralChunks) { out.set(ch, pos); pos += ch.length; }
  out.set(eocd, pos);
  return out;
}

