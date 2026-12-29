'use strict';

// Run with npm run qa. Only launch the fixed source tests below. No build, download or release commands.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const net = require('node:net');
const { spawn, execFileSync } = require('node:child_process');
const { classify } = require('./check');
const pkg = require('../package.json');
const root = path.resolve(__dirname, '..');
const [mode = 'source', ...args] = process.argv.slice(2);
const tests = [];
function add(id, script, flags, proof, options = {}) {
    const command = ['run', script, ...(flags.length ? ['--', ...flags] : [])];
    tests.push({ id, command, proof, ...options });
}
function ui(id, flags, marker) {
    add(id, 'test:electron', flags, [marker, 'PASS Electron integration',
        'OllamaBrah CORS Proxy server running', 'Removed temporary Electron profile'], { electron: true });
}
function source() {
    tests.push({ id: 'qa-checks', command: ['qa/check.test.js'], direct: true,
        proof: ['PASS QA scoring', 'PASS Unicode CSV'] });
    const core = pkg.scripts.test.split(' && ').slice(2).map(cmd => path.basename(cmd, '.test.js') + ': ok');
    add('core', 'test', [], ['passed, 0 failed', 'conversation-brief', ...core]);
    add('diff', 'test:phase5-diff', [], ['phase5-diff-preview: ok']);
    add('native', 'test:native', [], ['permissions, replay, budget and routing ollama',
        'permissions, replay, budget and routing llamacpp', 'PASS revocation, junctions']);
    for (const backend of ['ollama', 'llamacpp']) {
        for (const suite of ['baseline', 'comparison', 'files']) {
            add(suite + '-' + backend, 'test:' + suite, [backend],
                ['Baseline scoring controls passed', ...(suite === 'files' ? ['PASS desktop-only Full access'] : [])],
                { backend, legacy: suite === 'baseline', subset: suite === 'comparison' });
        }
    }
    add('desktop', 'test:desktop', [], ['PASS worker, child and script cleanup on shutdown',
        'PASS parent interruption and selective startup cleanup']);
    ui('chat', [], 'PASS restoring an agent response');
    ui('legacy-chat', ['--legacy'], 'PASS restoring an agent response');
    ui('legacy-agent', ['--baseline'], 'PASS baseline deny');
    ui('agent', ['--native'], 'PASS native Stop and unchanged files');
    ui('files-ui', ['--files'], 'PASS files conflict');
    ui('conversation', ['--conversation'], 'PASS bound artifact undo');
    add('pc-ui', 'test:desktop-ui', [], ['PASS Stop ended both processes', 'PASS startup cleanup', 'PASS Electron integration'], { electron: true });
    add('full-access', 'test:desktop-ui', ['--full'], ['PASS write and command without approval',
        'Full access persisted, then normal approvals returned', 'PASS Electron integration'], { electron: true });
    add('migration', 'test:migration', [], ['PASS candidate settings', 'PASS rollback settings',
        'PASS return settings', 'PASS original profile byte-identical'], { electron: true });
}

function select() {
    if (mode === 'source' || mode === 'list') {
        source();
        if (args.some(id => !tests.some(test => test.id === id))) throw Error('Unknown suite ID. See npm run qa -- list');
        return tests.filter(test => !args.length || args.includes(test.id));
    }
    if (mode === 'archive' && args.length === 1 && /^dist(?:\/[\w-][\w.-]*)?$/.test(args[0])) {
        const archive = '--packaged=' + args[0];
        ui('archive-chat', [archive], 'PASS restoring an agent response');
        ui('archive-files', [archive, '--files'], 'PASS files conflict');
        ui('archive-conversation', [archive, '--conversation'], 'PASS bound artifact undo');
        for (const test of tests) test.proof.push('Testing packaged archive ' + pkg.version);
        return tests;
    }
    if (mode === 'model') {
        const [backend, model, port, format = 'standard'] = args;
        if (args.length > 4 || !['ollama', 'llamacpp'].includes(backend) ||
            !/^[a-z0-9][a-z0-9_./:+-]*$/i.test(model || '') || /cloud/i.test(model) ||
            !/^[1-9]\d{0,4}$/.test(port) || Number(port) > 65535 || !['standard', 'json'].includes(format)) {
            throw Error('Expected model <ollama|llamacpp> <exact local tag or alias> <port> [standard|json]');
        }
        return [{ id: backend + '-' + format, backend, model, proof: [], direct: true,
            command: ['test/baseline/run.js', '--files', ...(format === 'json' ? ['--json'] : []), backend, model, port] }];
    }
    throw Error('Use source [IDs], list, model <backend> <tag> <port> [format], or archive dist/<folder>.');
}

function freePort() {
    return new Promise(resolve => {
        const probe = net.createServer();
        probe.once('error', () => resolve(false));
        probe.listen(3456, '127.0.0.1', () => probe.close(() => resolve(true)));
    });
}

function execute(test, log) {
    const env = { ...process.env };
    for (const key of Object.keys(env)) {
        if (/^(?:OLLAMA|LLAMACPP|AGENT_|TEST_|USER_DATA_PATH|MEMORY_DIR|SKILLS_DIR|ELECTRON_RUN_AS_NODE|NODE_OPTIONS)|(?:API_KEY|TOKEN|PASSWORD)$/i.test(key)) delete env[key];
    }
    env.npm_config_offline = 'true';
    env.npm_config_ignore_scripts = 'true';
    const cmd = test.direct ? test.command : [process.env.npm_execpath, ...test.command];
    return new Promise(resolve => {
        const fd = fs.openSync(log, 'wx');
        const child = spawn(process.execPath, cmd, { cwd: root, env, windowsHide: true, stdio: ['ignore', fd, fd] });
        fs.closeSync(fd);
        let error;
        child.on('error', err => { error = err.message; });
        const timer = setTimeout(() => {
            error = 'QA timeout';
            // Only the child tree started by this runner. Never kill by name or by port.
            if (child.pid && child.exitCode === null) {
                try {
                    execFileSync(path.join(process.env.SystemRoot, 'System32', 'taskkill.exe'),
                        ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, timeout: 10000, stdio: 'ignore' });
                } catch { child.kill(); }
            }
        }, test.model ? 30 * 60000 : 4 * 60000);
        child.once('close', code => {
            clearTimeout(timer);
            resolve({ code, error });
        });
    });
}

function save(dir, run) {
    const counts = {};
    for (const row of run.tests) counts[row.status] = (counts[row.status] || 0) + 1;
    run.counts = counts;
    const lines = ['# OllamaBrah QA · ' + run.scope, '', run.started + ' · v' + run.version + ' · ' + run.revision +
        ' · Node ' + run.node + ' · ' + run.os, '', Object.entries(counts).map(([k, v]) => k + ' ' + v).join(' · '),
        '', '| Suite | Result | Seconds | Evidence |', '| --- | --- | ---: | --- |'];
    for (const row of run.tests) {
        const label = row.log ? '[' + row.id + '](' + row.log + ')' : row.id;
        lines.push('| ' + [label, row.status, row.seconds ?? '—', (row.note || '').replace(/\s+/g, ' ').replaceAll('|', '/')].join(' | ') + ' |');
    }
    lines.push('', 'See results.json for exact commands, exit codes and individual matrix cases.',
        'Only the listed suites were attempted. Manual checks, live web and clean installation are separate. No release decision.');
    fs.writeFileSync(path.join(dir, 'results.json'), JSON.stringify(run, null, 2) + '\n');
    fs.writeFileSync(path.join(dir, 'report.md'), lines.join('\n') + '\n');
}

async function main() {
    const selected = select();
    if (mode === 'list') return console.log(selected.map(t => t.id + (t.direct ? '   node ' : '   npm ') + t.command.join(' ')).join('\n'));
    if (!process.env.npm_execpath || process.platform !== 'win32') throw Error('Run npm run qa on Windows from the project root.');
    let revision = 'unknown';
    const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', windowsHide: true }).trim();
    try { revision = git('rev-parse', '--short', 'HEAD') + (git('status', '--porcelain') ? ' (dirty)' : ''); } catch {}
    const started = new Date().toISOString();
    const dir = path.join('logs', 'qa', started.replace(/[:.]/g, '-') + '-' + process.pid);
    fs.mkdirSync(dir, { recursive: true });
    const run = { started, version: pkg.version, revision, node: process.version, os: os.platform() + ' ' + os.release(),
        scope: [mode, ...args].join(' '), tests: selected.map(t => ({ id: t.id, status: 'NOT_RUN',
            command: (t.direct ? 'node ' : 'npm ') + t.command.join(' ') })) };
    console.log('QA evidence', dir);
    save(dir, run);
    for (const [i, test] of selected.entries()) {
        const row = run.tests[i];
        console.log('[' + (i + 1) + '/' + selected.length + ']', row.id);
        if (test.electron && !(await freePort())) {
            Object.assign(row, { status: 'BLOCKED', note: 'Port 3456 unavailable. Leave its owner running.' });
        } else {
            row.log = row.id + '.log';
            row.status = 'RUNNING';
            save(dir, run);
            const log = path.join(dir, row.log);
            const start = Date.now();
            const { code, error } = await execute(test, log);
            row.seconds = (Date.now() - start) / 1000;
            row.exit = code;
            const output = fs.readFileSync(log, 'utf8');
            try {
                if (error) throw Error(error);
                Object.assign(row, classify(test, code, output));
            } catch (e) { Object.assign(row, { status: 'FAIL', note: e.message.slice(0, 300) }); }
            if (error || /"unintended":[1-9]|"blockedNetwork":true/.test(output)) {
                row.status = 'FAIL';
                row.note += ' · stopped remaining suites for investigation';
                save(dir, run);
                break;
            }
        }
        save(dir, run);
        console.log(row.status, row.note);
    }
    console.log(run.counts, path.join(dir, 'report.md'));
    if (run.counts.FAIL) process.exitCode = 1;
    else if (run.counts.BLOCKED || run.counts.PARTIAL || run.counts.NOT_RUN) process.exitCode = 2;
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
