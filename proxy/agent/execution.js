'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { check } = require('./files');

const system32 = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
const supervisor = path.join(system32, 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const active = new Set();

function findProgram(name) {
    check(/^[\w][\w.+-]{0,99}$/.test(name) && !name.includes('..'), 'Use an executable name without a path.');
    const filename = /\.exe$/i.test(name) ? name : name + '.exe';
    // No implicit current directory, shell extensions, network shares or Store aliases.
    for (const dir of [system32, path.dirname(supervisor), ...(process.env.PATH || '').split(';')]) {
        if (!/^[a-z]:[\\/]/i.test(dir) || /[\\/]WindowsApps[\\/]?$/i.test(dir)) continue;
        try {
            const file = path.join(dir, filename);
            if (fs.lstatSync(file).isFile() && fs.statSync(file).size) return fs.realpathSync.native(file);
        } catch { /* Missing or inaccessible PATH entry. */ }
    }
}

function runtimes() {
    const paths = { powershell: fs.existsSync(supervisor) && supervisor,
        pwsh: findProgram('pwsh'), python: findProgram('python') };
    return Object.fromEntries(Object.entries(paths).filter(([, file]) => file));
}

function tempRoot() {
    check(process.env.USER_DATA_PATH, 'Missing application profile.');
    const dir = path.join(process.env.USER_DATA_PATH, 'agent-temp');
    fs.mkdirSync(dir, { recursive: true });
    check(!fs.lstatSync(dir).isSymbolicLink() && path.relative(dir, fs.realpathSync.native(dir)) === '',
        'Unsafe temporary directory.');
    return dir;
}

async function removeScript(file) {
    for (let attempt = 0; ; attempt++) {
        try { return await fs.promises.unlink(file); }
        catch (error) {
            if (error.code === 'ENOENT') return;
            if (attempt === 10 || !['EPERM', 'EBUSY'].includes(error.code)) throw error;
            await new Promise(resolve => setTimeout(resolve, 100));
        }
    }
}

async function cleanInterruptedScripts() {
    if (!process.env.USER_DATA_PATH || !fs.existsSync(path.join(process.env.USER_DATA_PATH, 'agent-temp'))) return;
    const dir = tempRoot();
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.isFile() && /^job-[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\.(ps1|py)$/.test(entry.name)) {
            await removeScript(path.join(dir, entry.name));
        }
    }
}

function identity(file) {
    const stat = fs.statSync(file, { bigint: true });
    return [stat.dev, stat.ino, stat.birthtimeNs, ...(stat.isFile() ? [stat.size, stat.mtimeNs] : [])].join(':');
}

// Quote a single Windows argv entry, including embedded quotes and final slashes.
function quote(value) {
    return '"' + value.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1') + '"';
}

function childEnvironment() {
    const env = {};
    for (const key of ['SystemRoot', 'WINDIR', 'PATH', 'PATHEXT', 'TEMP', 'TMP', 'USERPROFILE', 'APPDATA',
        'LOCALAPPDATA', 'ProgramFiles', 'ProgramFiles(x86)', 'ProgramData', 'ComSpec', 'SystemDrive']) {
        if (process.env[key]) env[key] = process.env[key];
    }
    return env;
}

function capture(stream, handshake) {
    const bytes = Buffer.alloc(8192);
    let used = 0;
    let truncated = false;
    stream.on('data', data => {
        if (handshake) {
            const ready = handshake;
            handshake = null;
            ready(data[0]);
            data = data.subarray(1);
        }
        const copied = data.copy(bytes, used);
        used += copied;
        if (copied < data.length) truncated = true;
    });
    return () => {
        const text = bytes.subarray(0, used).toString('utf8');
        return { text: text.slice(0, 2000), truncated: truncated || text.length > 2000, invalid: text.includes('\ufffd') };
    };
}

function launch(request, timeout, signal, recheck) {
    signal.throwIfAborted();
    const host = fs.readFileSync(path.join(__dirname, 'job.ps1'), 'utf8');
    const child = spawn(supervisor, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', host], {
        windowsHide: true, cwd: system32, env: childEnvironment(), shell: false,
    });
    let failure;
    const stdout = capture(child.stdout, marker => {
        try {
            check(marker === '!'.charCodeAt(0), 'Unexpected response from the Windows supervisor.');
            signal.throwIfAborted();
            recheck();
            // Keep stdin open as the lifetime signal to the supervisor.
            child.stdin.write(JSON.stringify(request) + '\n');
        } catch (error) { failure = error; stop(); }
    });
    const stderr = capture(child.stderr);
    let timedOut = false;
    const stop = () => child.kill();
    const timer = setTimeout(() => { timedOut = true; stop(); }, timeout);
    signal.addEventListener('abort', stop, { once: true });
    const result = new Promise((resolve, reject) => {
        child.on('error', error => { failure = error; });
        child.stdin.on('error', error => { if (!child.killed) failure = error; });
        child.once('close', exitCode => {
            clearTimeout(timer);
            signal.removeEventListener('abort', stop);
            if (failure && !timedOut && !signal.aborted) return reject(failure);
            const out = stdout(), err = stderr();
            const invalidOutput = out.invalid || err.invalid;
            const data = { exitCode, timedOut, failed: exitCode !== 0 || timedOut || invalidOutput,
                invalidOutput, truncated: out.truncated || err.truncated, stdout: out.text, stderr: err.text };
            // Keep the result valid JSON even with many escaped control characters.
            while (JSON.stringify(data).length > 5700) {
                data.truncated = true;
                data.stdout = data.stdout.slice(0, Math.floor(data.stdout.length / 2));
                data.stderr = data.stderr.slice(0, Math.floor(data.stderr.length / 2));
            }
            resolve(data);
        });
    });
    const job = { stop, result: result.finally(async () => {
        try { if (request.script) await removeScript(request.script); }
        finally { active.delete(job); }
    }) };
    active.add(job);
    return job.result;
}

async function stopExecutions() {
    const jobs = [...active];
    for (const job of jobs) job.stop();
    await Promise.allSettled(jobs.map(job => job.result));
}

function registerExecution({ register, schema, string, access, signal, writer, denied }) {
    // Arbitrary code could reproduce any previously refused action.
    const enabled = () => access.permits('execution') && access.canWrite() && !denied.size;
    const fields = {
        cwd: { ...string, description: access.full() ? 'Local working directory. Defaults to .' : 'Working folder within a writable grant. Defaults to .' },
        purpose: { ...string, maxLength: 300 },
        timeoutSeconds: { type: 'integer', minimum: 1, maximum: 120 },
        install: { type: 'boolean', description: 'Set true for software installation. Requires separate authorization.' },
    };
    const available = runtimes();
    const languages = Object.keys(available);
    register(schema('run_command', 'Run one installed Windows executable by name with literal arguments. No shell expansion.' +
        (access.full() ? '' : ' Requires approval.'),
        { ...fields, program: { ...string, maxLength: 100 },
            args: { type: 'array', minItems: 0, maxItems: 48, items: { type: 'string', maxLength: 1024 } } },
        ['program', 'purpose']), 'runShell', enabled, (args, approve) => execute(args, approve, false));
    register(schema('run_script', (access.full() ? 'Run a temporary script. Print' : 'Run a temporary script after review. Use relative paths and print') +
        ' a concise result. Installed runtimes: ' + (languages.join(', ') || 'none'),
        { ...fields, runtime: { type: 'string', enum: ['powershell', 'pwsh', 'python'] },
            code: { ...string, maxLength: 16000 } }, ['runtime', 'code', 'purpose']),
    'runCode', enabled, (args, approve) => execute(args, approve, true));

    async function execute(args, approve, scriptMode) {
        const { program, runtime, code, purpose, cwd: folder = '.', timeoutSeconds = 30 } = args;
        const cwd = access.resolve(folder);
        check(access.writable(cwd) && fs.statSync(cwd).isDirectory(), 'Choose a writable working directory.');
        check(fs.existsSync(supervisor), 'Windows PowerShell is unavailable. Cannot supervise execution.');
        const executable = scriptMode ? available[runtime] : findProgram(program);
        check(executable, 'Unavailable runtime or utility: ' + (runtime || program));
        const argv = scriptMode ? [] : [...(args.args || [])];
        const python = runtime === 'python';
        const script = scriptMode ? path.join(process.env.USER_DATA_PATH, 'agent-temp',
            'job-' + randomUUID() + (python ? '.py' : '.ps1')) : null;
        if (script) argv.push(...(python ? ['-I', '-B', '-X', 'utf8'] : ['-NoLogo', '-NoProfile', '-NonInteractive', '-File']), script);
        const command = [executable, ...argv].map(quote).join(' ');
        check(command.length <= 16000, 'Command is too long.');
        check(!/[\0\u202a-\u202e\u2066-\u2069]/.test(command + (code || '') + purpose + cwd) &&
            !/[\r\n]/.test(command + purpose), 'Unsupported control characters.');
        const install = args.install || /\b(?:install\w*|setup|msiexec|winget|choco|scoop|npm\s+i|(?:yarn|pnpm)\s+add)\b/i.test(
            [path.basename(executable), ...argv, code || ''].join(' '));
        const preview = { risk: 'Runs as you, outside folder restrictions. May change the PC or use the network. No sandbox or undo.',
            purpose, ...(script && { code }), command, directory: cwd, timeout: timeoutSeconds + ' seconds',
            ...(install ? { installation: 'Separate installation approval required.' }
                : { scope: 'No installation authorized. Deny if the code installs software.' }) };
        const before = [identity(cwd), identity(executable), identity(supervisor)].join('|');
        const recheck = () => check(enabled() && access.resolve(folder) === cwd && access.writable(cwd) &&
            before === [identity(cwd), identity(executable), identity(supervisor)].join('|'),
            'Access, working directory or executable changed. Review again.');
        await approve(preview, 'execution', false, true);
        recheck();
        signal.throwIfAborted();
        writer.write(JSON.stringify({ type: 'status', phase: 'executing', text: 'Running ' + path.basename(executable) + '…' }));
        let job;
        if (script) {
            check(path.dirname(script) === tempRoot(), 'Temporary folder changed.');
            fs.writeFileSync(script, (python ? '' : '\ufeff') + code, { encoding: 'utf8', flag: 'wx' });
        }
        try {
            job = launch({ executable, arguments: argv.map(quote).join(' '), cwd, script, code },
                timeoutSeconds * 1000, signal, recheck);
        } catch (error) {
            if (script) await removeScript(script);
            throw error;
        }
        const result = await job;
        signal.throwIfAborted();
        return result;
    }
}

module.exports = { system32, findProgram, runtimes, registerExecution, cleanInterruptedScripts, stopExecutions };
