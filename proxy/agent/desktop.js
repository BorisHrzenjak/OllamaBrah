'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { check } = require('./files');
const { system32, findProgram, runtimes, registerExecution } = require('./execution');

const apps = { notepad: 'notepad.exe', calculator: 'calc.exe', paint: 'mspaint.exe' };
const canOpen = file => ['.txt', '.md', '.pdf', '.png', '.jpg', '.jpeg', '.webp'].includes(path.extname(file).toLowerCase());

async function processes(filter, signal) {
    // Don't expose process arguments or environment variables to the model.
    const { stdout } = await promisify(execFile)(path.join(system32, 'tasklist.exe'), ['/FO', 'CSV', '/NH'], {
        windowsHide: true, signal, timeout: 8000, maxBuffer: 1024 * 1024,
    });
    const rows = [];
    for (const line of stdout.split(/\r?\n/)) {
        const match = /^"([^"]+)","(\d+)"/.exec(line);
        if (match && (!filter || match[1].toLowerCase().includes(filter.toLowerCase()))) {
            rows.push({ name: match[1].slice(0, 80), pid: Number(match[2]) });
        }
    }
    return { count: rows.length, processes: rows.slice(0, 40), truncated: rows.length > 40 };
}

function registerDesktop(context) {
    const { register, schema, string, access, signal, denied } = context;
    const inspect = () => access.permits('desktop');
    const clipboard = () => access.permits('clipboard');
    const interactive = () => inspect() && !access.readOnly() && !denied.has('execution');
    const reason = { ...string, maxLength: 300 };
    const program = { ...string, maxLength: 100 };

    register(schema('system_info', 'Inspect Windows, memory and CPU. Optionally check for a named command-line utility without running it.',
        { program }, []), null, inspect, ({ program }) => ({
        os: os.type(), release: os.release(), architecture: os.arch(), logicalProcessors: os.cpus().length,
        totalMiB: Math.round(os.totalmem() / 1048576), freeMiB: Math.round(os.freemem() / 1048576),
        ...(program && { program, available: !!findProgram(program) }),
    }));

    register(schema('list_processes', 'Inspect running process names and IDs. Optional name substring.',
        { name: program }, []), null, inspect, ({ name }) => processes(name, signal));

    register(schema('launch_app', 'Launch an installed Windows application after approval.',
        { app: { type: 'string', enum: Object.keys(apps) }, purpose: reason }, ['app', 'purpose']), null,
    interactive, async ({ app, purpose }, approve) => {
        const file = path.join(system32, apps[app]);
        check(fs.existsSync(file), 'Application unavailable: ' + app);
        await approve({ purpose, application: file, risk: 'Starts an application on this PC.' }, 'launch:' + app, false, true);
        const error = await require('electron').shell.openPath(file);
        check(!error, error);
        return { launched: app };
    });

    register(schema('open_item', 'Open a selected folder or a TXT, Markdown, PDF, PNG, JPEG or WebP file after approval.',
        { path: string, purpose: reason }, ['path', 'purpose']), null, () => interactive() && access.valid(),
    async ({ path: name, purpose }, approve) => {
        const file = access.resolve(name);
        const stat = fs.statSync(file, { bigint: true });
        check(stat.isDirectory() || canOpen(file), 'Unsupported item type.');
        await approve({ purpose, item: file, risk: 'Opens this item in Explorer or its associated application.' },
            'open:' + file.toLowerCase(), false, true);
        const now = fs.statSync(access.resolve(name), { bigint: true });
        check(now.dev === stat.dev && now.ino === stat.ino && now.ctimeNs === stat.ctimeNs, 'Item changed after review.');
        const error = await require('electron').shell.openPath(file);
        check(!error, error);
        return { opened: name };
    });

    register(schema('read_clipboard', 'Read clipboard text only after user approval.', { purpose: reason }, ['purpose']),
    'clipboardRead', clipboard, async ({ purpose }, approve) => {
        await approve({ purpose, risk: 'Current clipboard text will be saved in run history and sent to the selected model. Check for secrets.' },
            'clipboard:read', false, true);
        const text = require('electron').clipboard.readText();
        return { text: text.slice(0, 4000), truncated: text.length > 4000 };
    });

    register(schema('write_clipboard', 'Replace the clipboard with reviewed plain text.',
        { text: { ...string, maxLength: 4000 }, purpose: reason }, ['text', 'purpose']),
    'clipboardWrite', () => clipboard() && !access.readOnly(), async ({ purpose, text }, approve) => {
        await approve({ purpose, risk: 'Replaces the current clipboard. No undo.', text }, 'clipboard:write', false, true);
        require('electron').clipboard.writeText(text);
        return { copied: true };
    });

    if (access.permits('execution') && access.canWrite()) {
        register(schema('discover_runtime', 'List installed script runtimes and optionally locate one executable by name.',
            { program }, []), null, () => access.permits('execution') && access.canWrite(), ({ program }) => ({
            runtimes: Object.keys(runtimes()), ...(program && { program, executable: findProgram(program) || null }),
        }));
        registerExecution(context);
    }
}

module.exports = { registerDesktop, canOpen };
