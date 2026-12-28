'use strict';

const pdfParse = require('pdf-parse');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createWorker } = require('tesseract.js');

const DEFAULT_OCR_LANGUAGE = 'eng';
const DEFAULT_MAX_PAGES = 200;
const DEFAULT_DPI = 150;
const OCR_CACHE_DIR = path.join(process.env.USER_DATA_PATH || process.cwd(), 'tesseract-cache');

let liteParseModulePromise = null;
const liteParseInstancePromises = new Map();

function now() {
    return Date.now();
}

function logPdfParseEvent(stage, details = {}) {
    const parts = Object.entries(details)
        .filter(([, value]) => value !== undefined && value !== null && value !== '')
        .map(([key, value]) => `${key}=${String(value)}`);
    console.log(`[pdf-parser] ${stage}${parts.length ? ' | ' + parts.join(' | ') : ''}`);
}

function clonePdfBuffer(buffer) {
    return Buffer.from(buffer);
}

function createTempPdfPath() {
    const token = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    return path.join(os.tmpdir(), `ollamabrah-liteparse-${token}.pdf`);
}

async function getLiteParseModule() {
    if (!liteParseModulePromise) {
        liteParseModulePromise = import('@llamaindex/liteparse');
    }
    return liteParseModulePromise;
}

async function getLiteParseInstance({ ocrLanguage = DEFAULT_OCR_LANGUAGE, maxPages = DEFAULT_MAX_PAGES, offline = false } = {}) {
    const cacheKey = `${ocrLanguage}:${maxPages}:${offline}`;
    if (!liteParseInstancePromises.has(cacheKey)) {
        liteParseInstancePromises.set(cacheKey, getLiteParseModule().then(({ LiteParse }) => new LiteParse({
            outputFormat: 'json',
            ocrEnabled: !offline,
            ocrLanguage,
            dpi: DEFAULT_DPI,
            maxPages,
        })));
    }
    return liteParseInstancePromises.get(cacheKey);
}

function getFriendlyPdfError(err) {
    const message = String(err && err.message ? err.message : err || '').trim();
    const lower = message.toLowerCase();

    if (lower.includes('password') || lower.includes('encrypted') || lower.includes('protected')) {
        return 'This PDF appears to be protected and could not be opened.';
    }

    if (
        lower.includes('tesseract')
        || lower.includes('ocr')
        || lower.includes('traineddata')
        || lower.includes('fetch failed')
        || lower.includes('network')
        || lower.includes('download')
    ) {
        return 'This PDF appears to be scan-based. No readable text could be extracted on this device yet.';
    }

    return 'No readable text could be extracted from this PDF.';
}

async function parseWithLiteParse(buffer, { fileName, ocrLanguage, maxPages, source }) {
    const startedAt = now();
    const parser = await getLiteParseInstance({ ocrLanguage, maxPages });
    const result = await parser.parse(clonePdfBuffer(buffer), true);
    const text = String(result && result.text ? result.text : '');
    const pageCount = Array.isArray(result && result.pages) ? result.pages.length : null;
    const truncated = Boolean(pageCount && maxPages && pageCount === maxPages);
    const elapsedMs = now() - startedAt;

    logPdfParseEvent('liteparse_success', {
        source,
        fileName,
        elapsedMs,
        pageCount,
        textLength: text.length,
        truncated,
        ocrLanguage,
    });

    return {
        text,
        pageCount,
        parser: 'liteparse',
        truncated,
    };
}

async function parseWithPdfParse(buffer, { fileName, source, reason, maxPages = 0 }) {
    const startedAt = now();
    // pdf-parse may read the entire backing store of a pooled Node Buffer.
    // Give it an exact, zero-offset copy so cross-reference offsets stay valid.
    const result = await pdfParse(new Uint8Array(buffer), { max: maxPages });
    const text = String(result && result.text ? result.text : '');
    const pageCount = result && result.numpages ? result.numpages : null;
    const elapsedMs = now() - startedAt;

    logPdfParseEvent('pdf_parse_fallback_success', {
        source,
        fileName,
        reason,
        elapsedMs,
        pageCount,
        textLength: text.length,
    });

    return {
        text,
        pageCount,
        parser: 'pdf-parse-fallback',
        truncated: maxPages > 0 && pageCount > maxPages,
    };
}

function requireLocalOcr(language) {
    if (language !== DEFAULT_OCR_LANGUAGE || !fs.existsSync(path.join(OCR_CACHE_DIR, language + '.traineddata'))) {
        throw new Error('Offline OCR unavailable. English language data is missing from the local cache.');
    }
}

async function createOcrWorker(ocrLanguage, offline = false) {
    if (offline) requireLocalOcr(ocrLanguage);
    return createWorker(ocrLanguage, undefined, {
        cachePath: OCR_CACHE_DIR,
        gzip: !offline,
        ...(offline && { langPath: OCR_CACHE_DIR, cacheMethod: 'readOnly', errorHandler: () => {} }),
    });
}

async function ocrImageBuffer(worker, imageBuffer, { fileName, source, pageNum, ocrLanguage }) {
    const startedAt = now();
    const result = await worker.recognize(imageBuffer);
    const text = String(result && result.data && result.data.text ? result.data.text : '');
    const elapsedMs = now() - startedAt;

    logPdfParseEvent('screenshot_ocr_page', {
        source,
        fileName,
        pageNum,
        elapsedMs,
        textLength: text.trim().length,
        ocrLanguage,
    });

    return text;
}

async function parseImageBuffer(buffer, options = {}) {
    const fileName = options.fileName || 'unknown-image';
    const source = options.source || 'unknown';
    const ocrLanguage = options.ocrLanguage || DEFAULT_OCR_LANGUAGE;
    const worker = await createOcrWorker(ocrLanguage, options.offline);

    try {
        const text = await ocrImageBuffer(worker, clonePdfBuffer(buffer), {
            fileName,
            source,
            pageNum: 1,
            ocrLanguage,
        });

        return {
            text,
            pageCount: 1,
            parser: 'tesseract-image-ocr',
            truncated: false,
        };
    } finally {
        try { await worker.terminate(); } catch (_) {}
    }
}

async function parseWithScreenshotOcr(buffer, { fileName, ocrLanguage, maxPages, source, offline, signal, totalPages }) {
    const startedAt = now();
    const parser = await getLiteParseInstance({ ocrLanguage, maxPages, offline });
    const tempPdfPath = createTempPdfPath();
    fs.writeFileSync(tempPdfPath, clonePdfBuffer(buffer));
    let screenshots;
    try {
        // LiteParse's screenshot API renders all pages unless given explicit page numbers.
        const pages = offline ? Array.from({ length: Math.min(totalPages, maxPages) }, (_, i) => i + 1) : undefined;
        screenshots = await parser.screenshot(tempPdfPath, pages, true);
    } finally {
        try { fs.unlinkSync(tempPdfPath); } catch (_) {}
    }
    const pageCount = Array.isArray(screenshots) ? screenshots.length : 0;
    const pageTexts = [];
    const worker = await createOcrWorker(ocrLanguage, offline);

    try {
        for (const shot of screenshots || []) {
            signal?.throwIfAborted();
            const pageText = await ocrImageBuffer(worker, shot.imageBuffer, {
                fileName,
                source,
                pageNum: shot.pageNum,
                ocrLanguage,
            });
            pageTexts.push(String(pageText || '').trim());
        }
    } finally {
        try { await worker.terminate(); } catch (_) {}
    }

    const text = pageTexts.filter(Boolean).join('\n\n');
    const elapsedMs = now() - startedAt;
    const truncated = offline ? pageCount < totalPages : Boolean(pageCount && maxPages && pageCount === maxPages);

    logPdfParseEvent('screenshot_ocr_complete', {
        source,
        fileName,
        elapsedMs,
        pageCount,
        textLength: text.length,
        truncated,
        ocrLanguage,
    });

    return {
        text,
        pageCount: pageCount || null,
        parser: 'liteparse-screenshot-ocr',
        truncated,
    };
}

async function parsePdfBuffer(buffer, options = {}) {
    const fileName = options.fileName || 'unknown.pdf';
    const source = options.source || 'unknown';
    const ocrLanguage = options.ocrLanguage || DEFAULT_OCR_LANGUAGE;
    const maxPages = Number.isFinite(options.maxPages) ? options.maxPages : DEFAULT_MAX_PAGES;
    // Agent reads must never initialize an OCR engine that may fetch language data.
    if (options.offline) {
        const result = await parseWithPdfParse(buffer, { fileName, source, reason: 'offline', maxPages });
        if (result.text.trim()) return result;
        options.signal?.throwIfAborted();
        requireLocalOcr(ocrLanguage);
        const ocr = await parseWithScreenshotOcr(buffer, {
            fileName, source, ocrLanguage, maxPages: Math.min(maxPages, 10), offline: true,
            totalPages: result.pageCount, signal: options.signal,
        });
        return { ...ocr, truncated: result.truncated || ocr.truncated };
    }
    let liteParseError = null;

    try {
        const liteResult = await parseWithLiteParse(buffer, { fileName, ocrLanguage, maxPages, source });
        if (liteResult.text.trim()) {
            return liteResult;
        }
        logPdfParseEvent('liteparse_empty_result', {
            source,
            fileName,
            pageCount: liteResult.pageCount,
            truncated: liteResult.truncated,
        });
    } catch (err) {
        liteParseError = err;
        logPdfParseEvent('liteparse_failed', {
            source,
            fileName,
            error: err && err.message ? err.message : String(err),
            ocrLanguage,
        });
    }

    try {
        const screenshotOcrResult = await parseWithScreenshotOcr(buffer, {
            fileName,
            ocrLanguage,
            maxPages,
            source,
        });
        if (screenshotOcrResult.text.trim()) {
            return screenshotOcrResult;
        }
        logPdfParseEvent('screenshot_ocr_empty', {
            source,
            fileName,
            pageCount: screenshotOcrResult.pageCount,
            truncated: screenshotOcrResult.truncated,
        });
    } catch (screenshotErr) {
        logPdfParseEvent('screenshot_ocr_failed', {
            source,
            fileName,
            error: screenshotErr && screenshotErr.message ? screenshotErr.message : String(screenshotErr),
            ocrLanguage,
        });
    }

    try {
        const fallbackResult = await parseWithPdfParse(buffer, {
            fileName,
            source,
            reason: liteParseError ? 'liteparse_error_after_screenshot_ocr' : 'liteparse_empty_after_screenshot_ocr',
        });
        if (fallbackResult.text.trim()) {
            return fallbackResult;
        }
        logPdfParseEvent('pdf_parse_fallback_empty', {
            source,
            fileName,
            pageCount: fallbackResult.pageCount,
        });
    } catch (fallbackErr) {
        logPdfParseEvent('pdf_parse_fallback_failed', {
            source,
            fileName,
            error: fallbackErr && fallbackErr.message ? fallbackErr.message : String(fallbackErr),
        });
    }

    throw new Error(getFriendlyPdfError(liteParseError));
}

module.exports = {
    parseImageBuffer,
    parsePdfBuffer,
};
