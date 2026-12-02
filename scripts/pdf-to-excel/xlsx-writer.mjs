import fs from 'fs';
import path from 'path';
import zlib from 'zlib';

const CRC32_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let i = 0; i < 256; i += 1) {
        let crc = i;
        for (let bit = 0; bit < 8; bit += 1) {
            crc = (crc & 1) !== 0 ? (0xEDB88320 ^ (crc >>> 1)) : (crc >>> 1);
        }
        table[i] = crc >>> 0;
    }
    return table;
})();

export function computeCrc32(buffer) {
    let crc = 0xFFFFFFFF;
    for (let i = 0; i < buffer.length; i += 1) {
        crc = CRC32_TABLE[(crc ^ buffer[i]) & 0xFF] ^ (crc >>> 8);
    }
    return (crc ^ 0xFFFFFFFF) >>> 0;
}

function stripIllegalXmlChars(str) {
    return String(str ?? '')
        .normalize('NFC')
        .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '');
}

function escapeXml(str) {
    return stripIllegalXmlChars(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');
}

function sanitizeSheetName(name, usedNames, fallbackIndex) {
    let clean = stripIllegalXmlChars(name)
        .replace(/[:\\/?*\[\]]/g, '_')
        .trim()
        .slice(0, 31);
    if (!clean) {
        clean = `Sheet${fallbackIndex + 1}`;
    }
    let candidate = clean;
    let suffix = 2;
    while (usedNames.has(candidate.toLowerCase())) {
        const tag = `_${suffix}`;
        candidate = clean.slice(0, Math.max(1, 31 - tag.length)) + tag;
        suffix += 1;
    }
    usedNames.add(candidate.toLowerCase());
    return candidate;
}

export function columnIndexToLetters(zeroBasedIndex) {
    let n = zeroBasedIndex + 1;
    let letters = '';
    while (n > 0) {
        const rem = (n - 1) % 26;
        letters = String.fromCharCode(65 + rem) + letters;
        n = Math.floor((n - 1) / 26);
    }
    return letters;
}

function buildDosDateTime(date) {
    const year = Math.max(1980, date.getFullYear());
    const dosTime = ((date.getHours() & 0x1F) << 11) |
        ((date.getMinutes() & 0x3F) << 5) |
        ((date.getSeconds() >> 1) & 0x1F);
    const dosDate = (((year - 1980) & 0x7F) << 9) |
        (((date.getMonth() + 1) & 0x0F) << 5) |
        (date.getDate() & 0x1F);
    return { dosTime, dosDate };
}

function createZipArchive(entries) {
    const now = new Date();
    const { dosTime, dosDate } = buildDosDateTime(now);
    const localChunks = [];
    const centralChunks = [];
    let offset = 0;

    for (const entry of entries) {
        const nameBuf = Buffer.from(entry.name, 'utf8');
        const rawBuf = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data, 'utf8');
        const compressedBuf = zlib.deflateRawSync(rawBuf, { level: 6 });
        const crc = computeCrc32(rawBuf);

        const localHeader = Buffer.alloc(30);
        localHeader.writeUInt32LE(0x04034B50, 0);
        localHeader.writeUInt16LE(20, 4);
        localHeader.writeUInt16LE(0x0800, 6);
        localHeader.writeUInt16LE(8, 8);
        localHeader.writeUInt16LE(dosTime, 10);
        localHeader.writeUInt16LE(dosDate, 12);
        localHeader.writeUInt32LE(crc, 14);
        localHeader.writeUInt32LE(compressedBuf.length, 18);
        localHeader.writeUInt32LE(rawBuf.length, 22);
        localHeader.writeUInt16LE(nameBuf.length, 26);
        localHeader.writeUInt16LE(0, 28);

        localChunks.push(localHeader, nameBuf, compressedBuf);

        const centralHeader = Buffer.alloc(46);
        centralHeader.writeUInt32LE(0x02014B50, 0);
        centralHeader.writeUInt16LE(20, 4);
        centralHeader.writeUInt16LE(20, 6);
        centralHeader.writeUInt16LE(0x0800, 8);
        centralHeader.writeUInt16LE(8, 10);
        centralHeader.writeUInt16LE(dosTime, 12);
        centralHeader.writeUInt16LE(dosDate, 14);
        centralHeader.writeUInt32LE(crc, 16);
        centralHeader.writeUInt32LE(compressedBuf.length, 20);
        centralHeader.writeUInt32LE(rawBuf.length, 24);
        centralHeader.writeUInt16LE(nameBuf.length, 28);
        centralHeader.writeUInt16LE(0, 30);
        centralHeader.writeUInt16LE(0, 32);
        centralHeader.writeUInt16LE(0, 34);
        centralHeader.writeUInt16LE(0, 36);
        centralHeader.writeUInt32LE(0, 38);
        centralHeader.writeUInt32LE(offset, 42);

        centralChunks.push(centralHeader, nameBuf);
        offset += localHeader.length + nameBuf.length + compressedBuf.length;
    }

    const centralDirBuf = Buffer.concat(centralChunks);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054B50, 0);
    eocd.writeUInt16LE(0, 4);
    eocd.writeUInt16LE(0, 6);
    eocd.writeUInt16LE(entries.length, 8);
    eocd.writeUInt16LE(entries.length, 10);
    eocd.writeUInt32LE(centralDirBuf.length, 12);
    eocd.writeUInt32LE(offset, 16);
    eocd.writeUInt16LE(0, 20);

    return Buffer.concat([...localChunks, centralDirBuf, eocd]);
}

function buildStylesXml() {
    return [
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
        '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
        '<fonts count="2">',
        '<font><sz val="11"/><color rgb="FF111827"/><name val="Calibri"/></font>',
        '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>',
        '</fonts>',
        '<fills count="4">',
        '<fill><patternFill patternType="none"/></fill>',
        '<fill><patternFill patternType="gray125"/></fill>',
        '<fill><patternFill patternType="solid"><fgColor rgb="FF1E3A5F"/><bgColor indexed="64"/></patternFill></fill>',
        '<fill><patternFill patternType="solid"><fgColor rgb="FFFEF3C7"/><bgColor indexed="64"/></patternFill></fill>',
        '</fills>',
        '<borders count="2">',
        '<border><left/><right/><top/><bottom/><diagonal/></border>',
        '<border>',
        '<left style="thin"><color rgb="FFD1D5DB"/></left>',
        '<right style="thin"><color rgb="FFD1D5DB"/></right>',
        '<top style="thin"><color rgb="FFD1D5DB"/></top>',
        '<bottom style="thin"><color rgb="FFD1D5DB"/></bottom>',
        '<diagonal/>',
        '</border>',
        '</borders>',
        '<cellStyleXfs count="1">',
        '<xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>',
        '</cellStyleXfs>',
        '<cellXfs count="4">',
        '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>',
        '<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>',
        '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>',
        '<xf numFmtId="0" fontId="0" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>',
        '</cellXfs>',
        '<cellStyles count="1">',
        '<cellStyle name="Normal" xfId="0" builtinId="0"/>',
        '</cellStyles>',
        '</styleSheet>'
    ].join('');
}

function isStrictIntegerValue(val) {
    if (typeof val === 'number') {
        return Number.isSafeInteger(val);
    }
    if (typeof val === 'string' && /^-?\d+$/.test(val.trim())) {
        const parsed = Number(val.trim());
        return Number.isSafeInteger(parsed) && String(parsed) === val.trim();
    }
    return false;
}

function buildWorksheetXml(sheet, sheetIndex, sharedStringPool, integerHeaderSet) {
    const headers = sheet.headers.map((h) => stripIllegalXmlChars(h));
    const colCount = headers.length;
    const totalRows = 1 + sheet.rows.length;
    const lastColLetter = columnIndexToLetters(Math.max(0, colCount - 1));
    const fullRef = `A1:${lastColLetter}${totalRows}`;
    const highlightSet = sheet.highlightRows instanceof Set
        ? sheet.highlightRows
        : new Set(Array.isArray(sheet.highlightRows) ? sheet.highlightRows : []);

    const computedWidths = headers.map((header, colIdx) => {
        if (Array.isArray(sheet.colWidths) && typeof sheet.colWidths[colIdx] === 'number') {
            return Math.min(65, Math.max(10, sheet.colWidths[colIdx]));
        }
        let maxLen = header.length + 4;
        const sampleLimit = Math.min(sheet.rows.length, 400);
        for (let r = 0; r < sampleLimit; r += 1) {
            const row = sheet.rows[r];
            const rawVal = Array.isArray(row) ? row[colIdx] : row?.[headers[colIdx]];
            const strVal = stripIllegalXmlChars(rawVal ?? '');
            const lineMax = strVal.split('\n').reduce((acc, part) => Math.max(acc, part.length), 0);
            if (lineMax + 3 > maxLen) {
                maxLen = lineMax + 3;
            }
        }
        return Math.min(65, Math.max(10, maxLen));
    });

    const colsXml = computedWidths
        .map((w, idx) => `<col min="${idx + 1}" max="${idx + 1}" width="${w.toFixed(2)}" customWidth="1"/>`)
        .join('');

    const rowXmlChunks = [];

    const headerCells = headers.map((headerText, colIdx) => {
        const ref = `${columnIndexToLetters(colIdx)}1`;
        const strIdx = sharedStringPool.intern(headerText);
        return `<c r="${ref}" t="s" s="1"><v>${strIdx}</v></c>`;
    });
    rowXmlChunks.push(`<row r="1" ht="24" customHeight="1">${headerCells.join('')}</row>`);

    for (let rowIdx = 0; rowIdx < sheet.rows.length; rowIdx += 1) {
        const excelRowNum = rowIdx + 2;
        const row = sheet.rows[rowIdx];
        const styleId = highlightSet.has(rowIdx) ? 3 : 2;
        const cellChunks = [];

        for (let colIdx = 0; colIdx < colCount; colIdx += 1) {
            const headerKey = headers[colIdx];
            const rawVal = Array.isArray(row) ? row[colIdx] : row?.[headerKey];
            const ref = `${columnIndexToLetters(colIdx)}${excelRowNum}`;

            if (integerHeaderSet.has(headerKey) && isStrictIntegerValue(rawVal)) {
                const num = typeof rawVal === 'number' ? rawVal : Number(String(rawVal).trim());
                cellChunks.push(`<c r="${ref}" s="${styleId}"><v>${num}</v></c>`);
            } else {
                const textVal = stripIllegalXmlChars(rawVal ?? '');
                const strIdx = sharedStringPool.intern(textVal);
                cellChunks.push(`<c r="${ref}" t="s" s="${styleId}"><v>${strIdx}</v></c>`);
            }
        }
        rowXmlChunks.push(`<row r="${excelRowNum}">${cellChunks.join('')}</row>`);
    }

    const tabSelectedAttr = sheetIndex === 0 ? ' tabSelected="1"' : '';
    return [
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
        `<dimension ref="${fullRef}"/>`,
        '<sheetViews>',
        `<sheetView${tabSelectedAttr} workbookViewId="0">`,
        '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>',
        '</sheetView>',
        '</sheetViews>',
        '<sheetFormatPr defaultRowHeight="18"/>',
        `<cols>${colsXml}</cols>`,
        `<sheetData>${rowXmlChunks.join('')}</sheetData>`,
        `<autoFilter ref="${fullRef}"/>`,
        '</worksheet>'
    ].join('');
}

export function writeXlsxWorkbook(filePath, sheets) {
    if (!Array.isArray(sheets) || sheets.length === 0) {
        throw new Error('At least one sheet is required to write an XLSX workbook');
    }

    const dir = path.dirname(filePath);
    fs.mkdirSync(dir, { recursive: true });

    const strings = [];
    const stringToIndex = new Map();
    let totalStringRefs = 0;

    const sharedStringPool = {
        intern(text) {
            const clean = stripIllegalXmlChars(text);
            totalStringRefs += 1;
            const existing = stringToIndex.get(clean);
            if (existing !== undefined) {
                return existing;
            }
            const nextIdx = strings.length;
            strings.push(clean);
            stringToIndex.set(clean, nextIdx);
            return nextIdx;
        }
    };

    const usedSheetNames = new Set();
    const defaultIntegerHeaders = new Set(['STT', 'Trang', 'Trang_PDF', 'So_Bai', 'Số nghĩa']);
    const normalizedSheets = sheets.map((sheet, idx) => ({
        ...sheet,
        safeName: sanitizeSheetName(sheet.name, usedSheetNames, idx),
        integerHeaderSet: sheet.integerCols instanceof Set
            ? sheet.integerCols
            : Array.isArray(sheet.integerCols)
                ? new Set(sheet.integerCols)
                : defaultIntegerHeaders
    }));

    const worksheetEntries = normalizedSheets.map((sheet, idx) => ({
        name: `xl/worksheets/sheet${idx + 1}.xml`,
        data: buildWorksheetXml(sheet, idx, sharedStringPool, sheet.integerHeaderSet)
    }));

    const sharedStringsItemsXml = strings
        .map((val) => {
            const needsPreserve = /^\s|\s$|\n/.test(val);
            const preserveAttr = needsPreserve ? ' xml:space="preserve"' : '';
            return `<si><t${preserveAttr}>${escapeXml(val)}</t></si>`;
        })
        .join('');

    const sharedStringsXml = [
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
        `<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${totalStringRefs}" uniqueCount="${strings.length}">`,
        sharedStringsItemsXml,
        '</sst>'
    ].join('');

    const sheetNodesXml = normalizedSheets
        .map((sheet, idx) => `<sheet name="${escapeXml(sheet.safeName)}" sheetId="${idx + 1}" r:id="rId${idx + 1}"/>`)
        .join('');

    const workbookXml = [
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">',
        `<sheets>${sheetNodesXml}</sheets>`,
        '</workbook>'
    ].join('');

    const workbookRelsXml = [
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
        ...normalizedSheets.map(
            (_, idx) => `<Relationship Id="rId${idx + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${idx + 1}.xml"/>`
        ),
        `<Relationship Id="rId${normalizedSheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`,
        `<Relationship Id="rId${normalizedSheets.length + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>`,
        '</Relationships>'
    ].join('');

    const rootRelsXml = [
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>',
        '</Relationships>'
    ].join('');

    const sheetOverridesXml = normalizedSheets
        .map((_, idx) => `<Override PartName="/xl/worksheets/sheet${idx + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)
        .join('');

    const contentTypesXml = [
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.relationships+xml"/>',
        '<Default Extension="xml" ContentType="application/xml"/>',
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>',
        '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>',
        '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>',
        sheetOverridesXml,
        '</Types>'
    ].join('');

    const zipEntries = [
        { name: '[Content_Types].xml', data: contentTypesXml },
        { name: '_rels/.rels', data: rootRelsXml },
        { name: 'xl/workbook.xml', data: workbookXml },
        { name: 'xl/_rels/workbook.xml.rels', data: workbookRelsXml },
        { name: 'xl/styles.xml', data: buildStylesXml() },
        { name: 'xl/sharedStrings.xml', data: sharedStringsXml },
        ...worksheetEntries
    ];

    const archiveBuf = createZipArchive(zipEntries);
    fs.writeFileSync(filePath, archiveBuf);
    return {
        filePath,
        bytes: archiveBuf.length,
        sheetNames: normalizedSheets.map((s) => s.safeName),
        uniqueStrings: strings.length,
        totalStringRefs
    };
}
