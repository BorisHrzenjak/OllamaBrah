'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { isIP } = require('node:net');
const { isPathAllowed, agentToolPermissions, promptPermission, createFileDiffPreview } = require('../tools');
const { fetchPageViaJina, fetchTavilyResults } = require('../search');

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

function workspaceRoot(selected) {
    if (!selected) return null;
    localPath(selected);
    check(path.isAbsolute(selected) && isPathAllowed(selected), 'Selected folder is not allowed.');
    const root = fs.realpathSync.native(selected);
    check(fs.statSync(root).isDirectory() && isPathAllowed(root), 'Select an allowed directory.');
    return root;
}

function resolveTarget(root, name, create = false) {
    localPath(name);
    const target = path.resolve(root, name);
    const relative = path.relative(root, target);
    check(relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative), 'Path not allowed.');
    let current = root;
    for (const segment of relative.split(path.sep).filter(Boolean)) {
        current = path.join(current, segment);
        check(isPathAllowed(current), 'Path not allowed.');
        const stat = fs.lstatSync(current, { throwIfNoEntry: false });
        if (!stat && create && current === target) break;
        check(stat, 'File or directory not found: ' + name);
        check(!stat.isSymbolicLink() && (stat.isDirectory() || (stat.isFile() && stat.nlink === 1)),
            'Path not allowed. Links and special files are unsupported.');
        const canonical = fs.realpathSync.native(current);
        check(path.relative(current, canonical) === '' && isPathAllowed(canonical), 'Path not allowed.');
    }
    return target;
}

function readText(file) {
    const stat = fs.statSync(file);
    check(stat.isFile() && stat.size <= 256 * 1024, 'Expected a regular text file up to 256 KiB.');
    const bytes = fs.readFileSync(file);
    const text = bytes.toString('utf8');
    check(!text.startsWith('%PDF-') && !text.includes('\0') && Buffer.from(text).equals(bytes),
        'Unsupported document. This prototype reads UTF-8 text only.');
    return text;
}

function list(root, args) {
    const directory = resolveTarget(root, args.path || '.');
    const entries = [];
    let visited = 0;
    let skipped = 0;
    function scan(dir, depth) {
        const handle = fs.opendirSync(dir);
        try {
            let item;
            while ((item = handle.readSync())) {
                if (++visited > 2000) return;
                const name = path.relative(root, path.join(dir, item.name));
                let child;
                try { child = resolveTarget(root, name); }
                catch { skipped++; continue; }
                if (item.isDirectory()) {
                    if (!args.extension) entries.push(name + '/');
                    if (args.recursive && depth < 16) scan(child, depth + 1);
                    else if (args.recursive) skipped++;
                    if (visited > 2000) return;
                } else if (item.isFile() && (!args.extension ||
                    path.extname(name).toLowerCase() === '.' + args.extension.replace(/^\./, '').toLowerCase())) {
                    entries.push(name);
                }
            }
        } finally { handle.closeSync(); }
    }
    scan(directory, 0);
    const start = args.offset || 0;
    return { count: entries.length, entries: entries.sort().slice(start, start + 40), skipped,
        truncated: visited > 2000, nextOffset: entries.length > start + 40 ? start + 40 : null };
}

function publicUrl(input) {
    const url = new URL(input);
    const host = url.hostname.replace(/\.$/, '');
    check(['http:', 'https:'].includes(url.protocol) && !url.username && !url.password && !url.port &&
        host.includes('.') && !isIP(host) && !/(^|\.)(localhost|local|internal|lan|home|arpa)$/i.test(host),
    'Use a public HTTP(S) URL without credentials or a custom port.');
    return url.href;
}

const string = { type: 'string', minLength: 1, maxLength: 1024 };
const offset = { type: 'integer', minimum: 0 };
function schema(name, description, properties, required) {
    return { type: 'function', function: { name, description,
        parameters: { type: 'object', properties, required, additionalProperties: false } } };
}

function validate({ properties, required }, args) {
    for (const key of required) check(Object.hasOwn(args, key), 'Missing argument: ' + key);
    for (const [key, value] of Object.entries(args)) {
        check(Object.hasOwn(properties, key), 'Unknown argument: ' + key);
        const field = properties[key];
        const valid = field.type === 'integer' ? Number.isSafeInteger(value) && value >= field.minimum
            : field.type === 'boolean' ? typeof value === 'boolean'
                : typeof value === 'string' && value.length >= field.minLength && value.length <= field.maxLength;
        check(valid, 'Invalid argument: ' + key);
    }
}

function createTools(run, writer, signal) {
    const { workspaceRoot: selected, _researchPolicy: research } = run.requestBody;
    const root = workspaceRoot(selected);
    const web = ['web', 'deep'].includes(research);
    const denied = new Set(run.deniedTargets || []);
    const selection = () => getSelection ? getSelection() : { workspace: selected, research };
    const hasFiles = () => !!root && selection().workspace === selected && workspaceRoot(selected) === root;
    const hasWeb = () => web && ['web', 'deep'].includes(selection().research);
    const registry = new Map();

    function register(definition, legacy, available, execute) {
        const enabled = () => agentToolPermissions[legacy] !== 'disabled' && available();
        if (enabled()) registry.set(definition.function.name, { definition, enabled, execute, legacy });
    }

    register(schema('list_files', 'List a folder relative to the workspace. Use recursive and extension (e.g. txt) to count files.',
        { path: string, recursive: { type: 'boolean' }, extension: string, offset }, []),
    'findFiles', hasFiles, args => list(root, args));

    register(schema('read_file', 'Read UTF-8 text from a workspace file. Offset is in characters.',
        { path: string, offset }, ['path']), 'readFile', hasFiles, args => {
        const text = readText(resolveTarget(root, args.path));
        const start = args.offset || 0;
        return { path: args.path, text: text.slice(start, start + 4000), nextOffset: text.length > start + 4000 ? start + 4000 : null };
    });

    register(schema('write_file', 'Create or replace one UTF-8 text file in an existing folder after approval. Include the complete content.',
        { path: string, content: { type: 'string', minLength: 0, maxLength: 16000 } }, ['path', 'content']),
    'writeFile', hasFiles, async ({ path: name, content }, approve) => {
        const file = resolveTarget(root, name, true);
        check(!content.includes('\0') && Buffer.from(content).toString('utf8') === content, 'Expected UTF-8 text.');
        const exists = fs.existsSync(file);
        const before = exists ? readText(file) : '';
        if (exists && before === content) return { unchanged: name };
        check(before.length <= 16000, 'Existing text is too large to preview safely.');
        const diff = createFileDiffPreview(file, before, content) || '(empty file)';
        await approve({ path: file, operation: exists ? 'Replace' : 'Create', diff, content }, file);
        check(resolveTarget(root, name, true) === file && fs.existsSync(file) === exists &&
            (!exists || readText(file) === before), 'Target changed since preview. Request a new review.');
        signal.throwIfAborted();
        fs.writeFileSync(file, content, { encoding: 'utf8', flag: exists ? 'w' : 'wx' });
        return { saved: name, file, diff };
    });

    register(schema('web_search', 'Search public sources via Tavily. Return source URLs with the facts.',
        { query: { ...string, maxLength: 300 } }, ['query']), 'webSearch',
    () => hasWeb() && !!process.env.TAVILY_API_KEY && process.env.TAVILY_API_KEY !== 'your_tavily_api_key_here',
    async ({ query }, approve) => {
        await approve({ provider: 'Send search query to Tavily', query }, query);
        const data = await fetchTavilyResults(query, { signal });
        check(Array.isArray(data?.results), 'Search unavailable.');
        return { sources: data.results.slice(0, 5).map(r => ({
            title: String(r.title || '').slice(0, 120), url: String(r.url || '').slice(0, 500),
            text: String(r.content || '').slice(0, 500),
        })) };
    });

    register(schema('read_webpage', 'Send a public URL to the external Jina Reader for text extraction.',
        { url: string }, ['url']), 'fetchPage', hasWeb, async ({ url }, approve) => {
        const source = publicUrl(url);
        await approve({ provider: 'Forward URL to Jina Reader', url: source }, source);
        const text = await fetchPageViaJina(source, 4001, signal);
        check(typeof text === 'string' && text.trim(), 'Page unavailable.');
        return { source, text: text.slice(0, 4000), truncated: text.length > 4000 };
    });

    async function dispatch({ name, args }) {
        const tool = registry.get(name);
        const recheck = () => {
            signal.throwIfAborted();
            check(tool?.enabled(), 'Tool unavailable or disabled: ' + name);
        };
        recheck();
        validate(tool.definition.function.parameters, args);
        async function approve(preview, target) {
            recheck();
            const key = name + ':' + (process.platform === 'win32' ? target.toLowerCase() : target);
            check(!denied.has(key), 'User denied');
            const allowed = await promptPermission(writer, name, preview, 'high');
            if (!allowed) denied.add(key);
            check(allowed, 'User denied');
            recheck();
        }
        if (agentToolPermissions[tool.legacy] === 'confirm' && ['list_files', 'read_file'].includes(name)) {
            await approve(args, args.path || '.');
        }
        return tool.execute(args, approve);
    }
    return { definitions: [...registry.values()].map(t => t.definition), dispatch, denied };
}

module.exports = { createTools, bindSelection };
