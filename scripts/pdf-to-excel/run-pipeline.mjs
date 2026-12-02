import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { processSedangBook, processVietXoDangBook } from './stitch-and-validate.mjs';
import { writeXlsxWorkbook } from './xlsx-writer.mjs';
import { verifyXlsxWorkbook } from './verify-xlsx.mjs';

function parseCliArgs(argv) {
    const parsed = {
        book: 'all',
        cache: '',
        out: 'docs',
        csv: path.resolve('doc/Từ Điển - Tu_Dien.csv'),
        maxPage: null
    };
    for (let i = 0; i < argv.length; i += 1) {
        const arg = argv[i];
        if (arg === '--book' && argv[i + 1]) {
            parsed.book = argv[i + 1];
            i += 1;
        } else if (arg === '--cache' && argv[i + 1]) {
            parsed.cache = argv[i + 1];
            i += 1;
        } else if (arg === '--out' && argv[i + 1]) {
            parsed.out = argv[i + 1];
            i += 1;
        } else if (arg === '--csv' && argv[i + 1]) {
            parsed.csv = argv[i + 1];
            i += 1;
        } else if (arg === '--max-page' && argv[i + 1]) {
            parsed.maxPage = Number(argv[i + 1]);
            i += 1;
        }
    }
    if (!parsed.cache) {
        throw new Error('Missing required --cache <scratchDir> argument');
    }
    return parsed;
}

function runSingleBook(bookKey, cacheDir, outDir, csvPath, maxPage) {
    if (bookKey === 'sedang') {
        const batchDir = path.join(cacheDir, 'batches', 'sedang');
        const overridesPath = path.join(cacheDir, 'sedang_corrections.json');
        const qaPath = path.join(cacheDir, 'sedang_qa_report.json');
        const xlsxPath = path.join(outDir, 'bai-hoc-tieng-se-dang-1976.xlsx');

        const result = processSedangBook(batchDir, overridesPath, csvPath);
        fs.mkdirSync(cacheDir, { recursive: true });
        fs.writeFileSync(qaPath, JSON.stringify(result.qaReport, null, 2) + '\n', 'utf8');

        const writeInfo = writeXlsxWorkbook(xlsxPath, result.sheets);
        const verifyInfo = verifyXlsxWorkbook(xlsxPath, result.sheets);
        return { book: 'sedang', qa: result.qaReport, writeInfo, verifyInfo };
    }

    if (bookKey === 'vxd') {
        const batchDir = path.join(cacheDir, 'batches', 'vxd');
        const overridesPath = path.join(cacheDir, 'vxd_corrections.json');
        const qaPath = path.join(cacheDir, 'vxd_qa_report.json');
        const xlsxPath = path.join(outDir, 'tu-dien-viet-xo-dang-2008.xlsx');

        const options = maxPage ? { maxPage } : {};
        const result = processVietXoDangBook(batchDir, overridesPath, csvPath, options);
        fs.mkdirSync(cacheDir, { recursive: true });
        fs.writeFileSync(qaPath, JSON.stringify(result.qaReport, null, 2) + '\n', 'utf8');

        const writeInfo = writeXlsxWorkbook(xlsxPath, result.sheets);
        const verifyInfo = verifyXlsxWorkbook(xlsxPath, result.sheets);
        return { book: 'vxd', qa: result.qaReport, writeInfo, verifyInfo };
    }

    throw new Error(`Unsupported --book value: ${bookKey}`);
}

function isDirectRun() {
    if (!process.argv[1]) {
        return false;
    }
    return path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
}

if (isDirectRun()) {
    const args = parseCliArgs(process.argv.slice(2));
    const targets = args.book === 'all' ? ['sedang', 'vxd'] : [args.book];
    const results = [];

    for (const target of targets) {
        const res = runSingleBook(target, args.cache, args.out, args.csv, args.maxPage);
        results.push({
            book: res.book,
            xlsxPath: res.writeInfo.filePath,
            bytes: res.writeInfo.bytes,
            verifiedOk: res.verifyInfo.ok,
            sheets: res.verifyInfo.sheetNames,
            totalRowsVerified: res.verifyInfo.totalRows,
            errorCount: res.qa.errorCount,
            warnCount: res.qa.warnCount,
            flaggedPages: res.qa.flaggedPages,
            summary: res.qa
        });
    }

    console.log(JSON.stringify(results, null, 2));
}
