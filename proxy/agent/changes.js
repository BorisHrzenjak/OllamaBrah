'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID, createHash } = require('node:crypto');
const { setImmediate: yieldTurn } = require('node:timers/promises');
const { createFileDiffPreview, agentToolPermissions } = require('../tools');
const { check, readText } = require('./files');

const permissions = {
    mkdir: 'mkdir', copy: 'copyFile', move: 'moveFile', rename: 'moveFile', recycle: 'deleteFile',
    replace: 'replaceInFile', append: 'appendFile', write: 'writeFile',
};
const enabled = action => agentToolPermissions[permissions[action]] !== 'disabled';
const managerActions = ['mkdir', 'copy', 'move', 'rename', 'recycle'];

function fingerprint(file) {
    const stat = fs.lstatSync(file, { throwIfNoEntry: false });
    if (!stat) return null;
    check(stat.isFile() && stat.nlink === 1 && stat.size <= 32 * 1024 * 1024,
        'Expected a regular file up to 32 MiB.');
    return [stat.dev, stat.ino, stat.mtimeMs, createHash('sha256').update(fs.readFileSync(file)).digest('hex')].join(':');
}

function prepare(access, args, directories) {
    const { operation, path: name, destination } = args;
    check(enabled(operation), 'Disabled operation: ' + operation);
    const transfer = ['copy', 'move', 'rename'].includes(operation);
    check(transfer === !!destination, transfer ? 'Destination required.' : 'Unexpected destination.');
    const create = operation === 'write' || operation === 'mkdir';
    const file = access.resolve(name, create ? 'new' : operation === 'copy' ? 'read' : 'change', directories);
    const target = transfer ? access.resolve(destination, 'new', directories) : file;
    if (transfer || operation === 'mkdir') {
        check(!fs.existsSync(target), 'Destination already exists.');
        check(!directories.has(target), 'Duplicate destination.');
    }
    const beforeId = fingerprint(file);
    const entry = { operation, path: name, destination, file, target, beforeId };
    if (operation === 'mkdir') directories.add(file);
    if (operation === 'recycle') check(process.versions.electron, 'Recycle Bin unavailable outside Electron.');
    if (managerActions.includes(operation)) return entry;

    const before = beforeId ? readText(file) : '';
    check(before.length <= 16000, 'Existing text is too large to preview safely.');
    let content = args.content;
    if (operation === 'replace') {
        check(args.search, 'Specify the exact text to replace.');
        const index = before.indexOf(args.search);
        check(index >= 0, 'No matching text.');
        check(before.indexOf(args.search, index + 1) < 0, 'Ambiguous text. Include more context.');
        content = before.slice(0, index) + content + before.slice(index + args.search.length);
    } else if (operation === 'append') {
        check(args.search == null, 'Append takes no search text.');
        content = before + content;
    }
    check(content.length <= 16000 && !content.includes('\0') && Buffer.from(content).toString('utf8') === content,
        'Expected up to 16000 characters of UTF-8 text.');
    return { ...entry, before: beforeId ? before : null, content, unchanged: !!beforeId && before === content,
        diff: createFileDiffPreview(file, before, content) || '(empty file)' };
}

// One private, bounded journal. Persist intent before each change and its outcome
// before starting the next item. Never replay a pending operation on startup.
const history = path.join(process.env.USER_DATA_PATH || process.cwd(), 'agent-undo', 'history.json');
function records() {
    if (!fs.existsSync(history)) return [];
    check(!fs.lstatSync(path.dirname(history)).isSymbolicLink() && !fs.lstatSync(history).isSymbolicLink(),
        'Unsafe undo storage.');
    return JSON.parse(fs.readFileSync(history, 'utf8'));
}

function store(record) {
    const dir = path.dirname(history);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    check(!fs.lstatSync(dir).isSymbolicLink(), 'Unsafe undo storage.');
    const rows = records().filter(r => r.id !== record.id && Date.now() - r.time < 7 * 86400000);
    rows.push(record);
    while (rows.length > 20 || Buffer.byteLength(JSON.stringify(rows)) > 2 * 1024 * 1024) rows.shift();
    const temp = history + '.' + randomUUID();
    fs.writeFileSync(temp, JSON.stringify(rows), { mode: 0o600, flag: 'wx' });
    fs.renameSync(temp, history);
}

function checkSource(access, item) {
    const mode = item.operation === 'copy' ? 'read' : item.beforeId ? 'change' : 'new';
    check(enabled(item.operation), 'Operation disabled.');
    check(access.resolve(item.path, mode) === item.file && fingerprint(item.file) === item.beforeId,
        'Target changed since preview. Request a new review.');
    if (item.destination) {
        check(access.resolve(item.destination, 'new') === item.target && !fs.existsSync(item.target),
            'Destination changed since preview.');
    }
}

function label(item) {
    return item.operation + ' ' + item.file + (item.destination ? ' → ' + item.target : '');
}

async function apply(item, access) {
    const { operation, file, target, content } = item;
    if (operation === 'mkdir') return fs.mkdirSync(file);
    if (operation === 'recycle') return require('electron').shell.trashItem(file);
    if (item.destination) {
        fs.copyFileSync(file, target, fs.constants.COPYFILE_EXCL);
        if (operation !== 'copy') {
            try {
                check(access.resolve(item.path, 'change') === file && fingerprint(file) === item.beforeId,
                    'Source changed during move.');
                fs.unlinkSync(file);
            } catch (error) {
                // A failed move can still leave a real, undoable copy.
                item.operation = 'copy';
                item.warning = 'Destination copied, source retained. ' + error.message;
            }
        }
        return;
    }
    fs.writeFileSync(file, content, { encoding: 'utf8', flag: item.beforeId ? 'w' : 'wx' });
}

function directoryId(file) {
    const stat = fs.lstatSync(file);
    check(stat.isDirectory() && !stat.isSymbolicLink(), 'Directory changed.');
    return stat.dev + ':' + stat.ino + ':' + stat.birthtimeMs;
}

async function change(access, actions, approve, signal, report, batch = false) {
    const directories = new Set();
    const items = actions.map(args => {
        try { return prepare(access, args, directories); }
        catch (err) {
            if (!batch) throw err;
            return { operation: args.operation, path: args.path, error: err.message };
        }
    });
    const ready = items.filter(item => !item.error);
    const first = ready[0];
    if (!first) return { items, completed: 0, failed: items.length };
    if (first.unchanged) return { unchanged: first.path };
    const recycle = ready.some(item => item.operation === 'recycle');
    const preview = batch ? {
        actions: items.map((item, i) => (i + 1) + '. ' + (item.error ? 'Skip ' + item.path + ' — ' + item.error : label(item))).join('\n'),
        ...(recycle && { warning: 'Recycled files must be restored manually from the Recycle Bin.' }),
    } : { path: first.file, operation: first.operation === 'write' ? first.beforeId ? 'Replace' : 'Create' : first.operation,
        diff: first.diff, content: first.content };
    const approval = await approve(preview, ready.map(item => item.target), !recycle);

    const record = { id: randomUUID(), workspace: access.workspace, time: Date.now(), items: [] };
    const results = [];
    for (const item of items) {
        await yieldTurn();
        signal.throwIfAborted();
        const result = { operation: item.operation, path: item.path, destination: item.destination };
        results.push(result);
        if (item.error) { result.error = item.error; continue; }
        try {
            check(approval !== 'trusted' || access.trusted(), 'Trusted mode ended. Request a new review.');
            checkSource(access, item);
        } catch (error) {
            if (!batch) throw error;
            result.error = error.message;
            continue;
        }
        const { diff, content, ...entry } = item;
        entry.state = 'pending';
        record.items.push(entry);
        store(record);
        try {
            await apply(item, access);
            entry.operation = item.operation;
            entry.afterId = item.operation === 'mkdir' ? directoryId(item.target)
                : item.operation === 'recycle' ? null : fingerprint(item.target);
            entry.state = item.operation === 'recycle' ? 'recycled' : 'done';
            result.status = entry.state;
            if (item.warning) result.error = item.warning;
        } catch (error) {
            entry.state = 'uncertain';
            result.error = error.message;
            store(record);
            if (!batch) throw error;
            continue;
        }
        store(record);
        const affected = ['move', 'rename'].includes(item.operation) ? [item.file, item.target] : [item.target];
        report({ affected, diff, result, undo: entry.state === 'done' ? record.id : null });
    }
    const undo = record.items.some(i => i.state === 'done') ? record.id : null;
    return batch ? { items: results, completed: results.filter(r => r.status).length, failed: results.filter(r => r.error).length, undo }
        : { saved: first.path, undo };
}

function latestUndo(workspace) {
    const row = records().reverse().find(r => r.workspace === workspace &&
        Date.now() - r.time < 7 * 86400000 && r.items.some(i => i.state === 'done'));
    return row && { id: row.id, actions: row.items.filter(i => i.state === 'done').map(label).reverse() };
}

// Only a desktop user can request undo. Bind the confirmation to the exact
// remaining entries and require current grants, original paths and unchanged bytes.
function undo(access, preview) {
    check(preview && JSON.stringify(latestUndo(access.workspace)) === JSON.stringify(preview), 'Undo history changed. Review again.');
    const row = records().find(r => r.id === preview.id);
    const results = [];
    for (const item of [...row.items].reverse()) {
        if (item.state !== 'done') continue;
        try {
            check(enabled(item.operation), 'Operation disabled.');
            const file = access.resolve(item.destination || item.path, 'change');
            const dir = item.operation === 'mkdir';
            check(file === item.target && (dir ? directoryId(file) : fingerprint(file)) === item.afterId,
                'Conflict. The target changed after the Agent action.');
            if (dir) fs.rmdirSync(file);
            else if (['move', 'rename'].includes(item.operation)) {
                const original = access.resolve(item.path, 'new');
                check(original === item.file && !fs.existsSync(original), 'Conflict. Original location is occupied.');
                fs.copyFileSync(file, original, fs.constants.COPYFILE_EXCL);
                fs.unlinkSync(file);
            } else if (typeof item.before === 'string') fs.writeFileSync(file, item.before, 'utf8');
            else fs.unlinkSync(file);
            item.state = 'undone';
            store(row);
            results.push({ action: label(item), status: 'undone' });
        } catch (error) { results.push({ action: label(item), error: error.message }); }
    }
    return results;
}

module.exports = { change, latestUndo, undo, enabled, managerActions };
