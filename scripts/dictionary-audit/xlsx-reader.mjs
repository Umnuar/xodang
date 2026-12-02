import fs from 'fs';
import zlib from 'zlib';
import { computeCrc32 } from '../pdf-to-excel/xlsx-writer.mjs';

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

function readZipTextMap(zipBuf) {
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

        if (!entryName.endsWith('.xml') && !entryName.endsWith('.rels')) {
            continue;
        }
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
        if (computeCrc32(rawData) !== expectedCrc) {
            throw new Error(`CRC32 mismatch for ${entryName}`);
        }
        entries.set(entryName, rawData.toString('utf8'));
    }

    return entries;
}

function parseSharedStrings(sstXml) {
    if (!sstXml) {
        return [];
    }
    const result = [];
    const siRegex = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
    let siMatch;
    while ((siMatch = siRegex.exec(sstXml)) !== null) {
        const inner = siMatch[1];
        const parts = [];
        const tRegex = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
        let tMatch;
        while ((tMatch = tRegex.exec(inner)) !== null) {
            parts.push(decodeXmlEntities(tMatch[1]));
        }
        result.push(parts.join('').normalize('NFC'));
    }
    return result;
}

function parseWorkbookRelationships(relsXml) {
    const map = new Map();
    if (!relsXml) {
        return map;
    }
    const relRegex = /<Relationship\b([^>]+)\/?>/g;
    let match;
    while ((match = relRegex.exec(relsXml)) !== null) {
        const attrs = match[1];
        const idMatch = attrs.match(/Id="([^"]+)"/);
        const targetMatch = attrs.match(/Target="([^"]+)"/);
        if (idMatch && targetMatch) {
            let target = targetMatch[1].replace(/^\/+/, '');
            if (!target.startsWith('xl/')) {
                target = `xl/${target}`;
            }
            map.set(idMatch[1], target);
        }
    }
    return map;
}

function parseWorksheetRows(sheetXml, sharedStrings) {
    const rows = [];
    const rowRegex = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
    let rowMatch;
    while ((rowMatch = rowRegex.exec(sheetXml)) !== null) {
        const rowBody = rowMatch[1];
        const rowValues = [];
        const cellRegex = /<c\b([^>]*)(?:\/>|>([\s\S]*?)<\/c>)/g;
        let cellMatch;
        while ((cellMatch = cellRegex.exec(rowBody)) !== null) {
            const attrs = cellMatch[1];
            const body = cellMatch[2] || '';
            const refMatch = attrs.match(/r="([A-Z]+)\d+"/);
            const typeMatch = attrs.match(/t="([^"]+)"/);
            const colIdx = refMatch ? columnLettersToIndex(refMatch[1]) : rowValues.length;
            const cellType = typeMatch ? typeMatch[1] : 'n';

            let value = '';
            if (cellType === 's') {
                const vMatch = body.match(/<v>(\d+)<\/v>/);
                const ssIdx = vMatch ? Number(vMatch[1]) : -1;
                if (ssIdx >= 0 && ssIdx < sharedStrings.length) {
                    value = sharedStrings[ssIdx];
                }
            } else if (cellType === 'inlineStr') {
                const tMatches = [...body.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)];
                value = tMatches.map((m) => decodeXmlEntities(m[1])).join('').normalize('NFC');
            } else {
                const vMatch = body.match(/<v>([\s\S]*?)<\/v>/);
                value = vMatch ? decodeXmlEntities(vMatch[1]).normalize('NFC') : '';
            }
            while (rowValues.length <= colIdx) {
                rowValues.push('');
            }
            rowValues[colIdx] = value;
        }
        rows.push(rowValues);
    }
    return rows;
}

export function readXlsxWorkbook(filePath) {
    const zipBuf = fs.readFileSync(filePath);
    const entries = readZipTextMap(zipBuf);
    const workbookXml = entries.get('xl/workbook.xml');
    if (!workbookXml) {
        throw new Error(`Missing xl/workbook.xml in ${filePath}`);
    }
    const sharedStrings = parseSharedStrings(entries.get('xl/sharedStrings.xml'));
    const relMap = parseWorkbookRelationships(entries.get('xl/_rels/workbook.xml.rels'));

    const sheets = new Map();
    const sheetOrder = [];
    const sheetRegex = /<sheet\b([^>]+)\/?>/g;
    let sheetMatch;
    while ((sheetMatch = sheetRegex.exec(workbookXml)) !== null) {
        const attrs = sheetMatch[1];
        const nameMatch = attrs.match(/name="([^"]+)"/);
        const ridMatch = attrs.match(/r:id="([^"]+)"/);
        if (!nameMatch || !ridMatch) {
            continue;
        }
        const name = decodeXmlEntities(nameMatch[1]).normalize('NFC');
        const target = relMap.get(ridMatch[1]);
        const sheetXml = target ? entries.get(target) : undefined;
        if (!sheetXml) {
            throw new Error(`Missing worksheet XML ${target} for sheet "${name}"`);
        }
        sheetOrder.push(name);
        sheets.set(name, parseWorksheetRows(sheetXml, sharedStrings));
    }

    return {
        filePath,
        sheetOrder,
        sheets
    };
}
