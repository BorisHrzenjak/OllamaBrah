'use strict';

const { agentToolPermissions, promptPermission } = require('../tools');
const { check, bindSelection, captureAccess, accessFor, readFile, scan } = require('./files');
const { change, enabled, managerActions } = require('./changes');
const { fetchPageViaJina, fetchTavilyResults, fetchExaResearch } = require('../search');
const { isIP } = require('node:net');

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
    check(args && typeof args === 'object' && !Array.isArray(args), 'Expected an argument object.');
    for (const key of required) check(Object.hasOwn(args, key), 'Missing argument: ' + key);
    for (const [key, value] of Object.entries(args)) {
        check(Object.hasOwn(properties, key), 'Unknown argument: ' + key);
        const field = properties[key];
        if (field.type === 'array') {
            check(Array.isArray(value) && value.length >= field.minItems && value.length <= field.maxItems, 'Invalid batch size.');
            for (const item of value) {
                if (field.items.type === 'string') {
                    check(typeof item === 'string' && item.length <= field.items.maxLength, 'Invalid argument: ' + key);
                } else validate(field.items, item);
            }
            continue;
        }
        const valid = field.type === 'integer' ? Number.isSafeInteger(value) && value >= field.minimum && value <= (field.maximum ?? Number.MAX_SAFE_INTEGER)
            : field.type === 'boolean' ? typeof value === 'boolean'
                : field.enum ? field.enum.includes(value)
                    : typeof value === 'string' && value.length >= field.minLength && value.length <= field.maxLength;
        check(valid, 'Invalid argument: ' + key);
    }
}

function createTools(run, writer, signal, report = () => {}) {
    const access = accessFor(run.requestBody);
    const denied = new Set(run.deniedTargets || []);
    const registry = new Map();
    const hasWeb = access.web;
    function register(definition, legacy, available, execute) {
        const enabled = () => (!legacy || agentToolPermissions[legacy] !== 'disabled') && available();
        if (enabled()) registry.set(definition.function.name, { definition, enabled, execute, legacy });
    }
    const filters = { path: string, recursive: { type: 'boolean' }, extension: string, name: string, offset };
    const content = { type: 'string', minLength: 0, maxLength: 16000 };
    register(schema('list_files', 'List a folder. Filter by name, type, extension (txt), size or modifiedSince (epoch ms). Use recursive for subfolders.',
        { ...filters, type: { type: 'string', enum: ['file', 'folder'] }, minBytes: offset, maxBytes: offset, modifiedSince: offset }, []),
    'findFiles', access.valid, args => scan(access, args, signal));

    register(schema('read_file', 'Read UTF-8 text, a PDF or image via offline extraction. Use character offset and limit for ranges.',
        { path: string, offset, limit: { type: 'integer', minimum: 1, maximum: 4000 } }, ['path']),
    'readFile', access.valid, args => readFile(access, args, signal));

    register(schema('search_files', 'Find literal text in UTF-8 files under a folder. Recursive by default. Returns lines and excerpts.',
        { ...filters, query: { ...string, maxLength: 200 } }, ['query']),
    'searchInFiles', access.valid, args => scan(access, args, signal));

    register(schema('write_file', 'Create or replace one UTF-8 file. Include complete content.',
        { path: string, content }, ['path', 'content']), 'writeFile', access.canWrite,
    (args, approve) => change(access, [{ ...args, operation: 'write' }], approve, signal, report));

    const edits = ['replace', 'append'].filter(enabled);
    register(schema('edit_file', 'Replace one exact, unique search string with content, or append content.',
        { path: string, operation: { type: 'string', enum: edits }, search: { ...string, maxLength: 16000 }, content },
        ['path', 'operation', 'content']), null, () => edits.some(enabled) && access.canWrite(),
    (args, approve) => change(access, [args], approve, signal, report));

    const actions = managerActions.filter(action => enabled(action) && (action !== 'recycle' || process.versions.electron));
    register(schema('manage_files', 'Review up to 12 items in order. Use path for source or new folder. Copy, move and rename files require an unused destination. Create missing folders first.',
        { items: { type: 'array', minItems: 1, maxItems: 12, items: { type: 'object', additionalProperties: false,
            properties: { operation: { type: 'string', enum: actions }, path: string, destination: string }, required: ['operation', 'path'] } } },
        ['items']), null, () => actions.some(enabled) && access.canWrite(),
    (args, approve) => change(access, args.items, approve, signal, report, true));

    const providers = access.research === 'deep' ? ['Exa', 'Tavily'] : ['Tavily', 'Exa'];
    const configured = provider => {
        const key = process.env[provider.toUpperCase() + '_API_KEY']?.trim();
        return !!key && !/^your_.*_api_key_here$/i.test(key);
    };
    const provider = providers.find(configured);
    register(schema('web_search', 'Search public sources via ' + provider + '. Cite returned URLs with the facts.',
        { query: { ...string, maxLength: 300 } }, ['query']), 'webSearch',
    () => hasWeb() && !!provider && configured(provider),
    async ({ query }, approve) => {
        await approve({ provider: 'Send search query to ' + provider, query }, query);
        const data = provider === 'Exa' ? await fetchExaResearch(query, signal) : await fetchTavilyResults(query, { signal });
        check(Array.isArray(data?.results), 'Search unavailable.');
        const sources = [];
        for (const result of data.results.slice(0, 5)) {
            let url;
            try { url = publicUrl(result.url); } catch { continue; }
            if (url.length > 1024) continue;
            const excerpt = String(result.content || result.text || result.highlights?.join(' ') || '');
            const source = { title: String(result.title || '').slice(0, 120), url, text: excerpt.slice(0, 500),
                truncated: excerpt.length > 500 };
            if (JSON.stringify([...sources, source]).length > 5600) break;
            sources.push(source);
        }
        return { provider, sources, truncated: sources.length < data.results.length };
    });

    register(schema('read_webpage', 'Send a public URL to the external Jina Reader for text extraction.',
        { url: string }, ['url']), 'fetchPage', hasWeb, async ({ url }, approve) => {
        const source = publicUrl(url);
        await approve({ provider: 'Forward URL to Jina Reader', url: source }, source);
        const text = await fetchPageViaJina(source, 4001, signal);
        check(typeof text === 'string' && text.trim(), 'Page unavailable.');
        return { source, text: text.slice(0, 4000), truncated: text.length > 4000 };
    });

    if (process.platform === 'win32' && ['desktop', 'clipboard', 'execution'].some(access.permits)) {
        require('./desktop').registerDesktop({ register, schema, string, access, signal, writer, denied });
    }

    async function dispatch({ name, args }) {
        if (name === 'web_search' && hasWeb() && !provider) {
            throw new Error('Search unavailable. No Tavily or Exa key is configured. A known public URL can be read separately.');
        }
        const tool = registry.get(name);
        const recheck = () => {
            signal.throwIfAborted();
            check(tool?.enabled(), 'Tool unavailable or disabled: ' + name);
        };
        recheck();
        validate(tool.definition.function.parameters, args);

        async function approve(preview, target, allowTrust = false, desktop = false) {
            recheck();
            const keys = desktop ? [target] : [target].flat().map(value => (Array.isArray(target) ? 'change' : name) + ':' +
                (process.platform === 'win32' ? value.toLowerCase() : value));
            check(!keys.some(key => denied.has(key)), 'User denied');
            if (access.full() && !denied.size && !preview.installation &&
                ['list_files', 'read_file', 'search_files', 'write_file', 'edit_file', 'manage_files',
                    'run_command', 'run_script'].includes(name)) return 'full';
            if (allowTrust && access.trusted() && !denied.has('execution')) return 'trusted';
            const allowed = await promptPermission(writer, name, preview, desktop ? 'critical' : 'high', null, desktop);
            if (!allowed) keys.forEach(key => denied.add(key));
            check(allowed, 'User denied');
            recheck();
        }
        if (agentToolPermissions[tool.legacy] === 'confirm' && ['list_files', 'read_file', 'search_files'].includes(name)) {
            await approve(args, args.path || '.');
        }
        return tool.execute(args, approve);
    }
    return { definitions: [...registry.values()].map(t => t.definition), dispatch, denied, folders: access.folders,
        full: access.full(), workspace: access.workspace,
        missingSearch: hasWeb() && !provider };
}

module.exports = { createTools, bindSelection, captureAccess };
