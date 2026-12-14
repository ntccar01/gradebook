// =========================================================================
//   PURE-JS OFFLINE .XLSX READER (Multi-Sheet ZIP + DecompressionStream)
// =========================================================================
async function parseAllXlsxSheetsOffline(arrayBuffer) {
  const entries = await unzipEntriesOffline(arrayBuffer);
  const decoder = new TextDecoder('utf-8');
  const parser = new DOMParser();

  // Read sharedStrings.xml if present
  const sharedStrings = [];
  if (entries['xl/sharedStrings.xml']) {
    const xmlStr = decoder.decode(entries['xl/sharedStrings.xml']);
    const doc = parser.parseFromString(xmlStr, 'application/xml');
    const siNodes = doc.getElementsByTagName('si');
    for (let i = 0; i < siNodes.length; i++) {
      const tNodes = siNodes[i].getElementsByTagName('t');
      let txt = '';
      for (let j = 0; j < tNodes.length; j++) txt += tNodes[j].textContent || '';
      sharedStrings.push(txt);
    }
  }

  // Resolve worksheet names via workbook.xml + workbook.xml.rels when available
  const sheetTargets = [];
  if (entries['xl/workbook.xml'] && entries['xl/_rels/workbook.xml.rels']) {
    const relDoc = parser.parseFromString(decoder.decode(entries['xl/_rels/workbook.xml.rels']), 'application/xml');
    const relMap = {};
    const relNodes = relDoc.getElementsByTagName('Relationship');
    for (let i = 0; i < relNodes.length; i++) {
      const id = relNodes[i].getAttribute('Id');
      let target = relNodes[i].getAttribute('Target') || '';
      if (target.startsWith('/')) target = target.slice(1);
      else if (!target.startsWith('xl/')) target = 'xl/' + target;
      relMap[id] = target;
    }
    const wbDoc = parser.parseFromString(decoder.decode(entries['xl/workbook.xml']), 'application/xml');
    const sNodes = wbDoc.getElementsByTagName('sheet');
    for (let i = 0; i < sNodes.length; i++) {
      const nm = sNodes[i].getAttribute('name') || `工作表${i + 1}`;
      const rId = sNodes[i].getAttribute('r:id') || sNodes[i].getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
      const path = relMap[rId];
      if (path && entries[path]) sheetTargets.push({ name: nm, path });
    }
  }

  if (sheetTargets.length === 0) {
    Object.keys(entries).sort().forEach((k, idx) => {
      if (/^xl\/worksheets\/sheet\d+\.xml$/i.test(k)) {
        sheetTargets.push({ name: `工作表${idx + 1}`, path: k });
      }
    });
  }
  if (sheetTargets.length === 0) throw new Error('找不到 Excel 工作表內容');

  return sheetTargets.map(st => {
    const sheetXml = decoder.decode(entries[st.path]);
    const doc = parser.parseFromString(sheetXml, 'application/xml');
    const rowNodes = doc.getElementsByTagName('row');
    const matrix = [];

    for (let i = 0; i < rowNodes.length; i++) {
      const cNodes = rowNodes[i].getElementsByTagName('c');
      const rowArr = [];
      for (let j = 0; j < cNodes.length; j++) {
        const c = cNodes[j];
        const ref = c.getAttribute('r') || '';
        const colLetters = ref.replace(/\d+/g, '');
        const colIdx = colLetters ? excelColToIndex(colLetters) : j;
        const t = c.getAttribute('t') || '';
        let val = '';

        if (t === 'inlineStr') {
          const tEl = c.getElementsByTagName('t')[0];
          val = tEl ? tEl.textContent : '';
        } else {
          const vEl = c.getElementsByTagName('v')[0];
          const rawV = vEl ? vEl.textContent : '';
          val = (t === 's' && rawV !== '') ? (sharedStrings[Number(rawV)] ?? '') : rawV;
        }
        while (rowArr.length <= colIdx) rowArr.push('');
        rowArr[colIdx] = val;
      }
      matrix.push(rowArr);
    }
    return { name: st.name, matrix };
  });
}

async function parseXlsxFirstSheetOffline(arrayBuffer) {
  const sheets = await parseAllXlsxSheetsOffline(arrayBuffer);
  return sheets[0].matrix;
}

function excelColToIndex(letters) {
  let n = 0;
  for (let i = 0; i < letters.length; i++) {
    n = n * 26 + (letters.toUpperCase().charCodeAt(i) - 64);
  }
  return n - 1;
}

function indexToExcelCol(idx0) {
  let n = idx0 + 1;
  let s = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

async function unzipEntriesOffline(arrayBuffer) {
  const view = new DataView(arrayBuffer);
  const bytes = new Uint8Array(arrayBuffer);

  // Locate End of Central Directory (EOCD) signature 0x06054b50
  let eocdPos = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdPos = i;
      break;
    }
  }
  if (eocdPos < 0) throw new Error('非有效的 .xlsx (ZIP) 檔案');

  const totalEntries = view.getUint16(eocdPos + 10, true);
  let cdOffset = view.getUint32(eocdPos + 16, true);
  const decName = new TextDecoder('utf-8');
  const out = {};

  for (let i = 0; i < totalEntries; i++) {
    if (view.getUint32(cdOffset, true) !== 0x02014b50) break;
    const method = view.getUint16(cdOffset + 10, true);
    const compSize = view.getUint32(cdOffset + 20, true);
    const nameLen = view.getUint16(cdOffset + 28, true);
    const extraLen = view.getUint16(cdOffset + 30, true);
    const commentLen = view.getUint16(cdOffset + 32, true);
    const localHeaderOffset = view.getUint32(cdOffset + 42, true);

    const fileName = decName.decode(bytes.subarray(cdOffset + 46, cdOffset + 46 + nameLen));
    cdOffset += 46 + nameLen + extraLen + commentLen;

    if (fileName.endsWith('/')) continue;
    const lhNameLen = view.getUint16(localHeaderOffset + 26, true);
    const lhExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + lhNameLen + lhExtraLen;
    const compSlice = bytes.subarray(dataStart, dataStart + compSize);

    if (method === 0) {
      out[fileName] = compSlice;
    } else if (method === 8) {
      const ds = new DecompressionStream('deflate-raw');
      const writer = ds.writable.getWriter();
      writer.write(compSlice);
      writer.close();
      const decompBuf = await new Response(ds.readable).arrayBuffer();
      out[fileName] = new Uint8Array(decompBuf);
    }
  }
  return out;
}

