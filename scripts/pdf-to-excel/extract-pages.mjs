import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

export function resolveUnicodeFilePath(targetPath) {
    if (fs.existsSync(targetPath)) {
        return targetPath;
    }
    const dir = path.dirname(targetPath);
    const wanted = path.basename(targetPath).normalize('NFC');
    if (!fs.existsSync(dir)) {
        throw new Error(`Directory not found: ${dir}`);
    }
    const match = fs.readdirSync(dir).find((name) => name.normalize('NFC') === wanted);
    if (!match) {
        throw new Error(`PDF file not found: ${targetPath}`);
    }
    return path.join(dir, match);
}

function extractJpegDimensions(jpgBuf) {
    let i = 2;
    while (i + 8 < jpgBuf.length) {
        if (jpgBuf[i] !== 0xFF) {
            i += 1;
            continue;
        }
        const marker = jpgBuf[i + 1];
        if (marker === 0xFF) {
            i += 1;
            continue;
        }
        if (marker === 0xD8 || marker === 0xD9 || (marker >= 0xD0 && marker <= 0xD7) || marker === 0x01) {
            i += 2;
            continue;
        }
        const segLen = (jpgBuf[i + 2] << 8) | jpgBuf[i + 3];
        if (segLen < 2 || i + 2 + segLen > jpgBuf.length) {
            break;
        }
        if (marker >= 0xC0 && marker <= 0xCF && marker !== 0xC4 && marker !== 0xC8 && marker !== 0xCC) {
            if (i + 8 < jpgBuf.length) {
                const height = (jpgBuf[i + 5] << 8) | jpgBuf[i + 6];
                const width = (jpgBuf[i + 7] << 8) | jpgBuf[i + 8];
                return { width, height };
            }
        }
        i += 2 + segLen;
    }
    return { width: 0, height: 0 };
}

function parsePdfObjects(pdfText) {
    const objs = new Map();
    const objRegex = /(\d+)\s+\d+\s+obj\b([\s\S]*?)endobj/g;
    let match;
    while ((match = objRegex.exec(pdfText)) !== null) {
        const objNum = Number(match[1]);
        const body = match[2];
        const bodyStart = match.index + match[0].indexOf(body);
        objs.set(objNum, { objNum, bodyStart, body });
    }
    return objs;
}

function collectOrderedPageIds(objs, pdfText) {
    const rootMatches = [...pdfText.matchAll(/\/Root\s+(\d+)\s+\d+\s+R/g)];
    if (rootMatches.length === 0) {
        throw new Error('Could not locate PDF /Root catalog reference');
    }
    const rootId = Number(rootMatches[rootMatches.length - 1][1]);
    const rootObj = objs.get(rootId);
    if (!rootObj) {
        throw new Error(`Missing PDF root object ${rootId}`);
    }
    const pagesMatch = rootObj.body.match(/\/Pages\s+(\d+)\s+\d+\s+R/);
    if (!pagesMatch) {
        throw new Error('Could not locate /Pages tree reference');
    }
    const pagesRootId = Number(pagesMatch[1]);
    const pageIds = [];
    const visited = new Set();

    function walkTree(nodeId) {
        if (visited.has(nodeId)) {
            return;
        }
        visited.add(nodeId);
        const node = objs.get(nodeId);
        if (!node) {
            throw new Error(`Missing PDF page tree node ${nodeId}`);
        }
        if (/\/Type\s*\/Pages\b/.test(node.body)) {
            const kidsMatch = node.body.match(/\/Kids\s*\[([\s\S]*?)\]/);
            if (!kidsMatch) {
                throw new Error(`Missing /Kids array in Pages node ${nodeId}`);
            }
            for (const refMatch of kidsMatch[1].matchAll(/(\d+)\s+\d+\s+R/g)) {
                walkTree(Number(refMatch[1]));
            }
            return;
        }
        if (/\/Type\s*\/Page\b/.test(node.body)) {
            pageIds.push(nodeId);
        }
    }

    walkTree(pagesRootId);
    return pageIds;
}

function resolvePageImageObject(objs, pageObj) {
    let resourcesBody = pageObj.body;
    const resRef = pageObj.body.match(/\/Resources\s+(\d+)\s+\d+\s+R/);
    if (resRef && objs.has(Number(resRef[1]))) {
        resourcesBody = objs.get(Number(resRef[1])).body;
    }
    let xobjectBody = resourcesBody;
    const xobjRef = resourcesBody.match(/\/XObject\s+(\d+)\s+\d+\s+R/);
    if (xobjRef && objs.has(Number(xobjRef[1]))) {
        xobjectBody = objs.get(Number(xobjRef[1])).body;
    }
    const xobjDictMatch = xobjectBody.match(/\/XObject\s*<<([\s\S]*?)>>/);
    const searchRegion = xobjDictMatch ? xobjDictMatch[1] : xobjectBody;
    for (const refMatch of searchRegion.matchAll(/\/[A-Za-z0-9_.-]+\s+(\d+)\s+\d+\s+R/g)) {
        const candidateId = Number(refMatch[1]);
        const candidate = objs.get(candidateId);
        if (candidate && /\/Subtype\s*\/Image\b/.test(candidate.body)) {
            return candidate;
        }
    }
    return null;
}

function sliceJpegFromStream(pdfBuf, imgObj) {
    const streamIdx = imgObj.body.indexOf('stream');
    const endStreamIdx = imgObj.body.indexOf('endstream', streamIdx);
    if (streamIdx === -1 || endStreamIdx === -1) {
        throw new Error(`Missing stream bounds in image object ${imgObj.objNum}`);
    }
    const rawSlice = pdfBuf.subarray(imgObj.bodyStart + streamIdx + 6, imgObj.bodyStart + endStreamIdx);
    const soi = rawSlice.indexOf(Buffer.from([0xFF, 0xD8, 0xFF]));
    const eoi = rawSlice.lastIndexOf(Buffer.from([0xFF, 0xD9]));
    if (soi === -1 || eoi === -1 || eoi <= soi) {
        throw new Error(`Invalid JPEG stream markers in image object ${imgObj.objNum}`);
    }
    const jpegBuf = rawSlice.subarray(soi, eoi + 2);
    if (jpegBuf.length < 1000) {
        throw new Error(`Extracted JPEG too small (${jpegBuf.length} bytes) in image object ${imgObj.objNum}`);
    }
    return jpegBuf;
}

export function extractPdfPages(pdfPathOrDirAndName, outputDir) {
    const resolvedPdfPath = resolveUnicodeFilePath(pdfPathOrDirAndName);
    fs.mkdirSync(outputDir, { recursive: true });

    const pdfBuf = fs.readFileSync(resolvedPdfPath);
    const pdfText = pdfBuf.toString('latin1');
    const objs = parsePdfObjects(pdfText);
    const pageIds = collectOrderedPageIds(objs, pdfText);

    if (pageIds.length === 0) {
        throw new Error(`No pages found in PDF: ${resolvedPdfPath}`);
    }

    const pages = [];
    for (let idx = 0; idx < pageIds.length; idx += 1) {
        const pageNumber = idx + 1;
        const pageObj = objs.get(pageIds[idx]);
        const imgObj = resolvePageImageObject(objs, pageObj);
        if (!imgObj) {
            throw new Error(`No embedded image found on page ${pageNumber} (object ${pageIds[idx]})`);
        }
        const jpegBuf = sliceJpegFromStream(pdfBuf, imgObj);
        const fileName = `page_${String(pageNumber).padStart(3, '0')}.jpg`;
        const outPath = path.join(outputDir, fileName);
        fs.writeFileSync(outPath, jpegBuf);

        const widthMatch = imgObj.body.match(/\/Width\s+(\d+)/);
        const heightMatch = imgObj.body.match(/\/Height\s+(\d+)/);
        const sofDims = extractJpegDimensions(jpegBuf);
        const width = widthMatch ? Number(widthMatch[1]) : sofDims.width;
        const height = heightMatch ? Number(heightMatch[1]) : sofDims.height;

        pages.push({
            page: pageNumber,
            width,
            height,
            bytes: jpegBuf.length,
            file: fileName
        });
    }

    const manifest = {
        sourceFile: path.basename(resolvedPdfPath).normalize('NFC'),
        sourcePath: resolvedPdfPath,
        totalPages: pageIds.length,
        extractedCount: pages.length,
        pages
    };
    fs.writeFileSync(path.join(outputDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');
    return manifest;
}

function isDirectRun() {
    if (!process.argv[1]) {
        return false;
    }
    return path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
}

if (isDirectRun()) {
    const [, , pdfArg, outArg] = process.argv;
    if (!pdfArg || !outArg) {
        console.error('Usage: node extract-pages.mjs <pdfPath> <outputDir>');
        process.exit(1);
    }
    const manifest = extractPdfPages(pdfArg, outArg);
    console.log(JSON.stringify({
        sourceFile: manifest.sourceFile,
        totalPages: manifest.totalPages,
        extractedCount: manifest.extractedCount,
        outputDir: outArg
    }));
}
