'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { homedir } = require('node:os');
const { isPathAllowed } = require('../tools');
const { setImmediate: yieldTurn } = require('node:timers/promises');

let getSelection;
function bindSelection(read) { getSelection = read; }

function check(condition, message) {
    if (!condition) throw new Error(message);
}

function localPath(value) {
    check(typeof value === 'string' && value.trim() && !/^[\\/]{2}|[\x00-\x1f]/.test(value), 'Invalid local path.');
    const tail = value.replace(/^[a-z]:[\\/]/i, '');
    check(!tail.includes(':') && !tail.split(/[\\/]/).some(s =>
        s === '..' || (s !== '.' && /[. ]$/.test(s)) || /^(con|nul|prn|aux|com\d|lpt\d)(\.|$)/i.test(s)),
    'Path not allowed. Use a relative path inside the selected folder.');
}

function workspaceRoot(selected, full = false) {
    if (!selected) return null;
    localPath(selected);
    check(path.isAbsolute(selected) && isPathAllowed(selected, full), 'Selected folder is not allowed.');
    const root = fs.realpathSync.native(selected);
    check(path.relative(selected, root) === '' && !fs.lstatSync(selected).isSymbolicLink(), 'Select a real folder, not a link.');
    check(fs.statSync(root).isDirectory() && isPathAllowed(root, full), 'Select an allowed directory.');
    return root;
}

function inside(root, target) {
    const rel = path.relative(root, target);
    return rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel);
}

function allowed(target, full) {
    const profile = process.env.USER_DATA_PATH || process.cwd();
    return isPathAllowed(target, full) && !['agent-undo', 'agent-runs', 'agent-temp', 'config.json', '.env', 'ollamabrah.db']
        .some(entry => inside(path.join(profile, entry), target));
}

// Only the desktop picker can supply extra folders or authorize trusted changes.
// A saved M1 run has just its original workspace, even if folders were added later.
function selection(body) {
    const live = getSelection?.() || { workspace: body.workspaceRoot, research: body._researchPolicy };
    const roots = live.workspace ? [{ path: live.workspace, readOnly: !!live.readOnly }, ...(live.extra || [])] : [];
    return { roots, preset: live.preset || 'ask', research: live.research,
        desktop: live.desktop === true, clipboard: live.clipboard === true, execution: live.execution === true };
}

function captureAccess(body, desktopFull = false) {
    const current = selection(body);
    // The local HTTP API never receives the desktop's remembered grant.
    if (current.preset === 'full') {
        if (desktopFull !== true) current.preset = 'ask';
        else check((body.workspaceRoot || null) === (current.roots[0]?.path || null), 'Working folder changed.');
    }
    if (!body.workspaceRoot || current.roots[0]?.path !== body.workspaceRoot) current.roots = [];
    if (current.research !== body._researchPolicy) current.research = 'off';
    return current;
}

function accessFor(body) {
    const saved = body.nativeAccess || {
        roots: body.workspaceRoot ? [{ path: body.workspaceRoot }] : [], preset: 'ask', research: body._researchPolicy,
    };
    const wide = saved.preset === 'full';
    const grants = saved.roots.map(({ path, readOnly }) => ({ path, readOnly: !!readOnly }));
    if (wide && !grants.length) grants.push({ path: homedir() });
    const live = () => selection(body);
    const full = () => wide && live().preset === 'full';
    const web = () => ['web', 'deep'].includes(saved.research) && live().research === saved.research;
    const valid = () => {
        const current = live();
        if (wide && current.preset !== 'full') return false;
        if (wide && !current.roots.length) current.roots.push({ path: homedir() });
        return grants.length > 0 && grants.every((g, i) => {
            const now = current.roots[i];
            if (!now || now.path !== g.path) return false;
            try { return path.relative(workspaceRoot(now.path, wide), g.path) === '' && allowed(g.path, wide); }
            catch { return false; }
        });
    };
    const writable = file => {
        const current = live();
        if (saved.preset === 'read' || current.preset === 'read') return false;
        // A narrower read-only grant also protects files reached through an ancestor.
        return ![...grants, ...current.roots].some(g => g.readOnly && inside(g.path, file));
    };
    function resolvePath(name, mode, planned) {
        const alias = /^@(\d+)(?:[\\/]|$)/.exec(name);
        let root = grants[alias ? Number(alias[1]) - 1 : 0]?.path;
        check(root, 'Unknown folder. Use a selected folder.');
        const value = alias ? name.slice(alias[0].length) || '.' : name;
        localPath(value);
        const target = path.resolve(root, value);
        // Walk from the volume root for absolute local paths so that every
        // ancestor, including links outside the working folder, is checked.
        if (wide && !alias && path.isAbsolute(value)) {
            root = path.parse(target).root;
            check(allowed(root, true) && (mode === 'read' || target !== root), 'Path not allowed.');
        }
        check(inside(root, target), 'Path not allowed. Stay in the selected folder.');
        if (mode !== 'read') {
            check(writable(target), 'Read-only folder. Changes are blocked.');
            check(!grants.some(g => inside(target, g.path)), 'Cannot change a granted folder.');
        }
        let current = root;
        for (const segment of path.relative(root, target).split(path.sep).filter(Boolean)) {
            current = path.join(current, segment);
            check(allowed(current, wide), 'Path not allowed.');
            const stat = fs.lstatSync(current, { throwIfNoEntry: false });
            if (!stat && mode === 'new' && (current === target || planned?.has(current))) continue;
            check(stat, 'File or directory not found: ' + name);
            check(!stat.isSymbolicLink() && (stat.isDirectory() || (stat.isFile() && stat.nlink === 1)),
                'Path not allowed. Links and special files are unsupported.');
            check(path.relative(current, fs.realpathSync.native(current)) === '', 'Path not allowed.');
        }
        return target;
    }
    function resolve(name, mode = 'read', planned) {
        check(valid(), 'Folder access changed. Start a new run.');
        return resolvePath(name, mode, planned);
    }
    const canWrite = () => valid() && grants.some(g => writable(g.path));
    const trusted = () => saved.preset === 'trusted' && live().preset === 'trusted';
    const permits = capability => (capability === 'execution' && full()) ||
        (saved[capability] === true && live()[capability] === true);
    const readOnly = () => saved.preset === 'read' || live().preset === 'read';
    const folders = grants.map((g, i) => '@' + (i + 1) + '/ ' + path.basename(g.path) +
        (writable(g.path) ? ' (writable)' : ' (read only)'));
    // Scans check the live desktop selection once per synchronous chunk.
    // Each entry still gets its own canonical path and blocked-path checks.
    return { resolve, scanEntry: name => resolvePath(name, 'read'), valid, canWrite, trusted, full, web, folders,
        workspace: grants[0]?.path, research: saved.research, permits, readOnly, writable };
}

function readText(file) {
    const stat = fs.statSync(file);
    check(stat.isFile() && stat.size <= 256 * 1024, 'Expected a regular text file up to 256 KiB.');
    const bytes = fs.readFileSync(file);
    const text = bytes.toString('utf8');
    check(!text.startsWith('%PDF-') && !text.includes('\0') && Buffer.from(text).equals(bytes),
        'Unsupported document. Expected UTF-8 text.');
    return text;
}

async function readFile(access, args, signal) {
    const file = access.resolve(args.path);
    const stat = fs.statSync(file);
    check(stat.isFile() && stat.size <= 8 * 1024 * 1024, 'Expected a file up to 8 MiB.');
    const ext = path.extname(file).toLowerCase();
    const options = { fileName: path.basename(file), source: 'native', maxPages: 40, offline: true, signal };
    let data;
    if (stat.size === 0) data = { text: '', parser: 'empty' };
    else if (['.pdf', '.jpg', '.jpeg', '.png', '.bmp', '.tiff', '.tif', '.webp'].includes(ext)) {
        const parser = require('../document-parser');
        const parse = ext === '.pdf' ? parser.parsePdfBuffer : parser.parseImageBuffer;
        try {
            data = await parse(fs.readFileSync(file), options);
        } catch (error) {
            signal.throwIfAborted();
            return { path: args.path, status: 'unreadable', failed: true,
                reason: error.message?.startsWith('Offline OCR') ? error.message : 'Document extraction failed.' };
        }
        signal.throwIfAborted();
        check(access.resolve(args.path) === file && fs.statSync(file).mtimeMs === stat.mtimeMs,
            'Document changed during extraction.');
    } else {
        try { data = { text: readText(file), parser: 'utf8' }; }
        catch (error) {
            return { path: args.path, status: 'unsupported', failed: true, reason: error.message };
        }
    }
    const start = args.offset || 0;
    let chunk = data.text.slice(start, start + (args.limit || 4000));
    while (JSON.stringify(chunk).length > 4500) chunk = chunk.slice(0, Math.floor(chunk.length * 0.8));
    const end = start + chunk.length;
    const truncated = !!data.truncated || end < data.text.length;
    return { path: args.path, parser: data.parser, pages: data.pageCount, offset: start,
        status: !data.text.trim() ? 'empty' : truncated ? 'truncated' : 'ok',
        text: chunk, truncated, nextOffset: end < data.text.length ? end : null };
}

async function scan(access, args, signal) {
    const directory = access.resolve(args.path || '.');
    const base = (args.path || '.').replace(/[\\/]+$/, '');
    const entries = [];
    let visited = 0, skipped = 0, bytes = 0, truncated = false;
    const query = args.query?.toLowerCase();
    const start = args.offset || 0;
    async function walk(dir, relative, depth) {
        const handle = fs.opendirSync(dir);
        try {
            let item;
            while (!truncated && (item = handle.readSync())) {
                if (++visited > 2000) { truncated = true; break; }
                if (visited % 32 === 0) {
                    await yieldTurn();
                    signal.throwIfAborted();
                    check(access.valid(), 'Folder access changed.');
                }
                const name = relative ? relative + '/' + item.name : item.name;
                const ref = base === '.' && !/^@\d+(\/|$)/.test(name) ? name : base + '/' + name;
                let file;
                try { file = access.scanEntry(ref); }
                catch { skipped++; continue; }
                const matches = !args.name || item.name.toLowerCase().includes(args.name.toLowerCase());
                if (item.isDirectory()) {
                    if (!query && !args.extension && matches && args.type !== 'file') entries.push(name + '/');
                    if ((args.recursive ?? !!query) && depth < 16) await walk(file, name, depth + 1);
                    else if (args.recursive ?? !!query) skipped++;
                    continue;
                }
                if (!item.isFile() || !matches || args.type === 'folder' ||
                    (args.extension && path.extname(name).toLowerCase() !== '.' + args.extension.replace(/^\./, '').toLowerCase())) continue;
                let stat;
                try { stat = fs.statSync(file); }
                catch { skipped++; continue; }
                if (stat.size < args.minBytes || stat.size > args.maxBytes || stat.mtimeMs < args.modifiedSince) continue;
                if (!query) { entries.push(name); continue; }
                let text;
                try { text = readText(file); }
                catch { skipped++; continue; }
                bytes += stat.size;
                if (bytes > 8 * 1024 * 1024) { truncated = true; break; }
                let line = 0;
                for (const value of text.split(/\r?\n/)) {
                    line++;
                    const hit = value.toLowerCase().indexOf(query);
                    if (hit < 0) continue;
                    entries.push({ path: ref, line, excerpt: value.slice(Math.max(0, hit - 60), hit + 140) });
                    if (entries.length >= 1000) { truncated = true; break; }
                }
            }
        } finally { handle.closeSync(); }
    }
    await walk(directory, '', 0);
    if (!query) entries.sort();
    const page = [];
    let used = 0;
    for (const entry of entries.slice(start, start + (query ? 12 : 40))) {
        used += JSON.stringify(entry).length;
        if (used > 5000) break;
        page.push(entry);
    }
    const { path: folder = '.', offset = 0, ...filters } = args;
    return { path: folder, offset, filters, count: entries.length, entries: page, skipped, truncated,
        nextOffset: entries.length > start + page.length ? start + page.length : null };
}

module.exports = { check, bindSelection, captureAccess, accessFor, readText, readFile, scan, workspaceRoot };
