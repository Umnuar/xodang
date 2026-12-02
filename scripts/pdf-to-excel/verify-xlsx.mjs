import fs from 'fs';
import zlib from 'zlib';
import { computeCrc32 } from './xlsx-writer.mjs';

function decodeXmlEntities(text) {
    return text.replace(/&(amp|lt|gt|quot|apos|#x[0-9a-fA-F]+|#\d+);/g, (_, entity) => {
        if (entity === 'amp') return '&';
        if (entity === 'lt') return '<';
        if (entity === 'gt') return '>';
        if (entity === 'quot') return '"';
        if (entity === 'apos') return "'";
        if (entity.startsWith('#x')) return String.fromCodePoint(parseInt(entity.slice(2), 16));
        if (entity.startsWith('#')) return String.fromCodePoint(parseInt(entity.slice(1), 10));
        return _;
    });
}

function columnLettersToIndex(letters) {
    let idx = 0;
    for (let i = 0; i < letters.length; i += 1) {
        idx = idx * 26 + (letters.charCodeAt(i) - 64);
    }
    return idx - 1;
}

function readZipEntries(zipBuf) {
    let eocdOffset = -1;
    const minSearch = Math.max(0, zipBuf.length - 65557);
    for (let i = zipBuf.length - 22; i >= minSearch; i -= 1) {
        if (zipBuf.readUInt32LE(i) === 0x06054B50) {
            eocdOffset = i;
            break;
        }
    }
    if (eocdOffset === -1) {
        throw new Error('Invalid XLSX archive: missing EOCD signature');
    }

    const totalEntries = zipBuf.readUInt16LE(eocdOffset + 10);
    const cdOffset = zipBuf.readUInt32LE(eocdOffset + 16);
    const entries = new Map();
    let cursor = cdOffset;

    for (let i = 0; i < totalEntries; i += 1) {
        if (zipBuf.readUInt32LE(cursor) !== 0x02014B50) {
            throw new Error(`Invalid ZIP central directory signature at offset ${cursor}`);
        }
        const method = zipBuf.readUInt16LE(cursor + 10);
        const expectedCrc = zipBuf.readUInt32LE(cursor + 16);
        const compressedSize = zipBuf.readUInt32LE(cursor + 20);
        const uncompressedSize = zipBuf.readUInt32LE(cursor + 24);
        const nameLen = zipBuf.readUInt16LE(cursor + 28);
        const extraLen = zipBuf.readUInt16LE(cursor + 30);
        const commentLen = zipBuf.readUInt16LE(cursor + 32);
        const localOffset = zipBuf.readUInt32LE(cursor + 42);
        const entryName = zipBuf.subarray(cursor + 46, cursor + 46 + nameLen).toString('utf8');
        cursor += 46 + nameLen + extraLen + commentLen;

        if (zipBuf.readUInt32LE(localOffset) !== 0x04034B50) {
            throw new Error(`Invalid local file header signature for ${entryName}`);
        }
        const localNameLen = zipBuf.readUInt16LE(localOffset + 26);
        const localExtraLen = zipBuf.readUInt16LE(localOffset + 28);
        const dataStart = localOffset + 30 + localNameLen + localExtraLen;
        const compressedData = zipBuf.subarray(dataStart, dataStart + compressedSize);

        let rawData;
        if (method === 0) {
            rawData = compressedData;
        } else if (method === 8) {
            rawData = zlib.inflateRawSync(compressedData);
        } else {
            throw new Error(`Unsupported ZIP compression method ${method} for ${entryName}`);
        }

        if (rawData.length !== uncompressedSize) {
            throw new Error(`Size mismatch for ${entryName}: expected ${uncompressedSize}, got ${rawData.length}`);
        }
        const actualCrc = computeCrc32(rawData);
        if (actualCrc !== expectedCrc) {
            throw new Error(`CRC32 mismatch for ${entryName}: expected ${expectedCrc}, got ${actualCrc}`);
        }
        entries.set(entryName, rawData.toString('utf8'));
    }

    return entries;
}

function validateXmlSafety(entryName, xmlText) {
    if (/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/.test(xmlText)) {
        throw new Error(`Forbidden XML control character found in ${entryName}`);
    }
    const strippedEntities = xmlText.replace(/&(amp|lt|gt|quot|apos|#x[0-9a-fA-F]+|#\d+);/g, '');
    if (strippedEntities.includes('&')) {
        throw new Error(`Unescaped ampersand found in ${entryName}`);
    }
}

function parseSharedStrings(sstXml) {
    const result = [];
    const siRegex = /<si>([\s\S]*?)<\/si>/g;
    let siMatch;
    while ((siMatch = siRegex.exec(sstXml)) !== null) {
        const inner = siMatch[1];
        const parts = [];
        const tRegex = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
        let tMatch;
        while ((tMatch = tRegex.exec(inner)) !== null) {
            parts.push(decodeXmlEntities(tMatch[1]));
        }
        result.push(parts.join(''));
    }
    return result;
}

function parseWorksheetCells(sheetXml, sharedStrings) {
    const rows = [];
    const rowRegex = /<row\b[^>]*r="(\d+)"[^>]*>([\s\S]*?)<\/row>/g;
    let rowMatch;
    while ((rowMatch = rowRegex.exec(sheetXml)) !== null) {
        const rowValues = [];
        const cellRegex = /<c\b([^>]*)>([\s\S]*?)<\/c>/g;
        let cellMatch;
        while ((cellMatch = cellRegex.exec(rowMatch[2])) !== null) {
            const attrs = cellMatch[1];
            const body = cellMatch[2];
            const refMatch = attrs.match(/r="([A-Z]+)\d+"/);
            const typeMatch = attrs.match(/t="([^"]+)"/);
            const colIdx = refMatch ? columnLettersToIndex(refMatch[1]) : rowValues.length;
            const cellType = typeMatch ? typeMatch[1] : 'n';

            let value = '';
            if (cellType === 's') {
                const vMatch = body.match(/<v>(\d+)<\/v>/);
                const ssIdx = vMatch ? Number(vMatch[1]) : -1;
                if (ssIdx < 0 || ssIdx >= sharedStrings.length) {
                    throw new Error(`Invalid sharedString index ${ssIdx}`);
                }
                value = sharedStrings[ssIdx];
            } else if (cellType === 'inlineStr') {
                const tMatch = body.match(/<t\b[^>]*>([\s\S]*?)<\/t>/);
                value = tMatch ? decodeXmlEntities(tMatch[1]) : '';
            } else {
                const vMatch = body.match(/<v>([\s\S]*?)<\/v>/);
                value = vMatch ? vMatch[1] : '';
            }
            rowValues[colIdx] = value;
        }
        rows.push(rowValues);
    }
    return rows;
}

function normalizeExpectedCell(val) {
    return String(val ?? '')
        .normalize('NFC')
        .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '');
}

export function verifyXlsxWorkbook(filePath, expectedSheets) {
    const zipBuf = fs.readFileSync(filePath);
    const entries = readZipEntries(zipBuf);

    const requiredBaseParts = [
        '[Content_Types].xml',
        '_rels/.rels',
        'xl/workbook.xml',
        'xl/_rels/workbook.xml.rels',
        'xl/styles.xml',
        'xl/sharedStrings.xml'
    ];
    for (const part of requiredBaseParts) {
        if (!entries.has(part)) {
            throw new Error(`Missing required OOXML part: ${part}`);
        }
    }

    for (const [name, xml] of entries.entries()) {
        if (name.endsWith('.xml') || name.endsWith('.rels')) {
            validateXmlSafety(name, xml);
        }
    }

    const workbookXml = entries.get('xl/workbook.xml');
    const actualSheetNames = [...workbookXml.matchAll(/<sheet\b[^>]*name="([^"]+)"/g)].map((m) =>
        decodeXmlEntities(m[1])
    );

    if (actualSheetNames.length !== expectedSheets.length) {
        throw new Error(`Sheet count mismatch: expected ${expectedSheets.length}, got ${actualSheetNames.length}`);
    }

    const sharedStrings = parseSharedStrings(entries.get('xl/sharedStrings.xml'));
    let totalVerifiedRows = 0;

    for (let sheetIdx = 0; sheetIdx < expectedSheets.length; sheetIdx += 1) {
        const expected = expectedSheets[sheetIdx];
        const partName = `xl/worksheets/sheet${sheetIdx + 1}.xml`;
        if (!entries.has(partName)) {
            throw new Error(`Missing worksheet XML part: ${partName}`);
        }
        const parsedRows = parseWorksheetCells(entries.get(partName), sharedStrings);
        const expectedRowCount = 1 + expected.rows.length;
        if (parsedRows.length !== expectedRowCount) {
            throw new Error(
                `Row count mismatch in sheet "${actualSheetNames[sheetIdx]}": expected ${expectedRowCount}, got ${parsedRows.length}`
            );
        }

        const headerRow = parsedRows[0];
        if (headerRow.length !== expected.headers.length) {
            throw new Error(
                `Header column count mismatch in sheet "${actualSheetNames[sheetIdx]}": expected ${expected.headers.length}, got ${headerRow.length}`
            );
        }
        for (let c = 0; c < expected.headers.length; c += 1) {
            const expH = normalizeExpectedCell(expected.headers[c]);
            if (headerRow[c] !== expH) {
                throw new Error(`Header mismatch in sheet "${actualSheetNames[sheetIdx]}" col ${c}: "${headerRow[c]}" != "${expH}"`);
            }
        }

        for (let r = 0; r < expected.rows.length; r += 1) {
            const rowObj = expected.rows[r];
            const actualRow = parsedRows[r + 1];
            if (actualRow.length !== expected.headers.length) {
                throw new Error(
                    `Column count mismatch at row ${r + 2} of "${actualSheetNames[sheetIdx]}": expected ${expected.headers.length}, got ${actualRow.length}`
                );
            }
            for (let c = 0; c < expected.headers.length; c += 1) {
                const rawCell = Array.isArray(rowObj) ? rowObj[c] : rowObj?.[expected.headers[c]];
                const expCell = normalizeExpectedCell(rawCell);
                const actCell = String(actualRow[c] ?? '');
                if (actCell !== expCell) {
                    throw new Error(
                        `Cell mismatch at sheet "${actualSheetNames[sheetIdx]}" row ${r + 2} col ${c + 1}: expected "${expCell}", got "${actCell}"`
                    );
                }
                if (actCell !== actCell.normalize('NFC')) {
                    throw new Error(`Non-NFC cell text at sheet "${actualSheetNames[sheetIdx]}" row ${r + 2} col ${c + 1}`);
                }
            }
        }
        totalVerifiedRows += parsedRows.length;
    }

    return {
        ok: true,
        filePath,
        sheetCount: actualSheetNames.length,
        sheetNames: actualSheetNames,
        totalRows: totalVerifiedRows,
        zipEntries: entries.size
    };
}
