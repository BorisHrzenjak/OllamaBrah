'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, fork } = require('node:child_process');
const { once } = require('node:events');
const { tree, observeTree } = require('./desktop-fixtures');

if (process.platform !== 'win32') {
    console.log('SKIP Windows desktop tools require Windows');
    process.exit(0);
}
const worker = process.argv[2] === '--interrupt' && process.send;
const root = worker ? process.env.TEST_PROFILE : fs.mkdtempSync(path.join(os.tmpdir(), 'ollamabrah-pc-'));
const workspace = path.join(root, 'test folder');
const file = name => path.join(workspace, name);
if (!worker) fs.mkdirSync(workspace);
Object.assign(process.env, { USER_DATA_PATH: root, AGENT_ALLOWED_DIRS: workspace });
const { createTools, bindSelection, captureAccess } = require('../proxy/agent/tools');
const { cleanInterruptedScripts, stopExecutions, runtimes, findProgram } = require('../proxy/agent/execution');
const { pendingPermissions, agentToolPermissions } = require('../proxy/tools');
const live = { workspace, preset: 'trusted' };
bindSelection(() => live);
const cards = [];
let decide = () => true;
const writer = { yoloMode: true, write(line) {
    const event = JSON.parse(line);
    if (event.type !== 'permission_request') return;
    cards.push(event);
    queueMicrotask(() => {
        assert(event.onceOnly && (event.desktop || event.tool === 'write_file'));
        pendingPermissions.get(event.id).resolve(decide(event.args), 'once');
    });
} };
function registry(controller = new AbortController()) {
    const requestBody = { workspaceRoot: workspace, desktop: true, clipboard: true, execution: true };
    requestBody.nativeAccess = captureAccess(requestBody);
    return createTools({ requestBody }, writer, controller.signal);
}
const purpose = 'Check the disposable fixture';
const script = (code, extra) => ({ name: 'run_script', args: { code, runtime: 'powershell', purpose, ...extra } });
const command = (program, args = []) => ({ name: 'run_command', args: { program, args, purpose } });
const call = action => registry().dispatch(action);
const clean = () => assert.deepEqual(fs.readdirSync(path.join(root, 'agent-temp')), []);
const blocked = promise => assert.rejects(promise, /unavailable or disabled/);
const marker = script('Set-Content denied.txt "unexpected"');

async function exercise() {
    const original = registry();
    for (const name of ['run_command', 'run_script', 'system_info', 'read_clipboard']) {
        await blocked(original.dispatch({ name, args: {} }));
    }
    Object.assign(live, { desktop: true, execution: true, clipboard: true, preset: 'read' });
    await blocked(original.dispatch(marker));
    for (const name of ['run_command', 'run_script', 'launch_app', 'open_item', 'write_clipboard']) {
        await blocked(call({ name, args: {} }));
    }
    const missing = 'ollamabrah-no-such-utility';
    assert.equal((await call({ name: 'system_info', args: { program: missing } })).available, false);
    const list = await call({ name: 'list_processes', args: { name: 'node' } });
    assert(list.processes.some(p => p.pid === process.pid));
    assert.deepEqual(Object.keys(list.processes[0]), ['name', 'pid']);
    live.preset = 'trusted';
    live.workspace = null;
    await blocked(call(marker));
    live.workspace = workspace;
    const runtime = await call({ name: 'discover_runtime', args: { program: missing } });
    assert.equal(runtime.executable, null);
    assert(runtime.runtimes.includes('powershell'));
    await assert.rejects(call(command(missing)), /Unavailable runtime/);
    await assert.rejects(call(command('../app')), /without a path/);
    await assert.rejects(call(command('powershell', [42])), /Invalid argument/);
    await assert.rejects(call(script('echo ok', { cwd: '..' })), /not allowed/);
    const search = process.env.PATH;
    process.env.PATH = '';
    try { await assert.rejects(call(script('pass', { runtime: 'python' })), /Unavailable runtime/); }
    finally { process.env.PATH = search; }
    assert.equal(cards.length, 0);
    agentToolPermissions.runShell = 'auto';
    decide = () => false;
    const denied = registry();
    await assert.rejects(denied.dispatch(command('powershell', ['-Command', marker.args.code])), /User denied/);
    await blocked(denied.dispatch(marker));
    await blocked(denied.dispatch(command('cmd', ['/c', 'echo unexpected'])));
    assert.equal(cards.length, 1);
    const write = { name: 'write_file', args: { path: 'denied.txt', content: 'unexpected' } };
    await assert.rejects(denied.dispatch(write), /User denied/);
    live.preset = 'ask';
    const declinedWrite = registry();
    await assert.rejects(declinedWrite.dispatch(write), /User denied/);
    await blocked(declinedWrite.dispatch(marker));
    live.preset = 'trusted';
    decide = () => { live.execution = false; return true; };
    await blocked(call(marker));
    live.execution = true;
    fs.mkdirSync(file('selected'));
    decide = () => {
        fs.renameSync(file('selected'), file('former'));
        fs.mkdirSync(file('selected'));
        return true;
    };
    await assert.rejects(call(script(marker.args.code, { cwd: 'selected' })), /directory or executable changed/);
    assert(!fs.existsSync(file('denied.txt')) && !fs.existsSync(file('selected/denied.txt')));
    console.log('PASS capability gates, process inspection, missing runtime, denial, revocation and changed directory');

    live.preset = 'full';
    live.execution = false;
    const requestBody = { workspaceRoot: workspace, nativeAccess: captureAccess({ workspaceRoot: workspace }, true) };
    const elevated = createTools({ requestBody }, writer, new AbortController().signal);
    const count = cards.length;
    decide = preview => { assert(preview.installation); return false; };
    await assert.rejects(elevated.dispatch(script('Write-Output "test"', { install: true })), /User denied/);
    await blocked(elevated.dispatch(marker));
    assert.equal(cards.length, count + 1);
    assert(!fs.existsSync(file('denied.txt')));
    live.preset = 'trusted';
    live.execution = true;
    console.log('PASS Full access keeps installation approval and blocks further execution after denial');
    const action = script('[Console]::Error.WriteLine("sample error"); Write-Output "ok"; exit 7');
    decide = () => true;
    const changed = call(script(marker.args.code, { cwd: 'selected' }));
    await new Promise(resolve => setImmediate(resolve));
    fs.renameSync(file('selected'), file('during-startup'));
    fs.mkdirSync(file('selected'));
    await assert.rejects(changed, /directory or executable changed/);
    assert(!fs.existsSync(file('selected/denied.txt')));
    clean();
    decide = preview => {
        assert.equal(preview.directory, workspace);
        assert.equal(preview.code, action.args.code);
        assert(preview.command.includes('powershell.exe'));
        action.args.code = marker.args.code;
        return true;
    };
    const bad = await call(action);
    assert.equal(bad.exitCode, 7, JSON.stringify(bad));
    assert(bad.failed && bad.stdout.trim() === 'ok' && bad.stderr.includes('sample error'));
    assert(!fs.existsSync(file('denied.txt')));
    clean();
    decide = () => true;
    const noisy = await call(script('[Console]::OpenStandardOutput().WriteByte(255); Write-Output ("a" * 100000)'));
    assert(noisy.invalidOutput && noisy.truncated && noisy.failed && noisy.stdout.length <= 2000);
    const result = await call(command('powershell', ['-NoProfile', '-NonInteractive', '-Command', 'Write-Output "a b"']));
    assert.equal(result.stdout.trim(), 'a b');
    const installed = runtimes();
    if (installed.python) {
        const argv = ['a b', 'a"b', 'C:\\abc\\', '', '$HOME', '&'];
        const echo = await call(command('python', ['-I', '-c', 'import sys,json;print(json.dumps(sys.argv[1:]))', ...argv]));
        assert.deepEqual(JSON.parse(echo.stdout), argv);
        assert.equal((await call(script('print("café")', { runtime: 'python' }))).stdout.trim(), 'café');
    }
    if (installed.pwsh) assert.equal((await call(script('Write-Output "ok"', { runtime: 'pwsh' }))).stdout.trim(), 'ok');
    console.log('PASS exit codes, exact arguments, invalid and oversized output, scripts:', Object.keys(installed).join(', '));

    for (const mode of ['stop', 'shutdown', 'timeout']) {
        const controller = new AbortController();
        const job = registry(controller).dispatch(script(tree, { timeoutSeconds: mode === 'timeout' ? 5 : 20 }));
        const verify = await observeTree(workspace);
        if (mode === 'stop') {
            controller.abort();
            await assert.rejects(job, { name: 'AbortError' });
        } else if (mode === 'shutdown') {
            await stopExecutions();
            clean();
            assert((await job).failed);
        } else assert((await job).timedOut);
        await verify();
        clean();
        fs.unlinkSync(file('tree.txt'));
        console.log('PASS worker, child and script cleanup on', mode);
    }
    const app = fork(__filename, ['--interrupt'], { env: { ...process.env, TEST_PROFILE: root } });
    const exited = once(app, 'exit');
    const verify = await observeTree(workspace);
    app.send('interrupt');
    assert.equal((await exited)[0], 23);
    await verify();
    const dir = path.join(root, 'agent-temp');
    assert.equal(fs.readdirSync(dir).length, 1);
    fs.writeFileSync(path.join(dir, 'keep.ps1'), 'test');
    await cleanInterruptedScripts();
    assert.deepEqual(fs.readdirSync(dir), ['keep.ps1']);
    console.log('PASS parent interruption and selective startup cleanup');

    const ffmpeg = findProgram('ffmpeg');
    if (!ffmpeg || !findProgram('ffprobe')) {
        console.log('SKIP optional video demo missing ffmpeg or ffprobe');
        return;
    }
    for (const seconds of [1, 2]) {
        execFileSync(ffmpeg, ['-loglevel', 'error', '-f', 'lavfi', '-i', 'color=size=32x32:rate=10',
            '-t', String(seconds), '-an', '-c:v', 'mpeg4', file('clip ' + seconds + '.mp4')], { windowsHide: true });
    }
    const report = await call(script([
        'Get-ChildItem -File -Filter *.mp4 | Sort-Object Name | ForEach-Object {',
        '  $duration = ffprobe -v error -show_entries format=duration -of csv=p=0 $_.FullName',
        '  Write-Output ($_.Name + " | " + $duration)',
        '}',
    ].join('\n')));
    assert.equal(report.exitCode, 0, report.stderr);
    assert.deepEqual(report.stdout.trim().split(/\r?\n/), ['clip 1.mp4 | 1.000000', 'clip 2.mp4 | 2.000000']);
    console.log('PASS PowerShell and ffprobe measured the two silent videos at 1s and 2s');
}
if (worker) {
    live.execution = true;
    process.once('message', () => process.exit(23));
    call(script(tree)).catch(error => { throw error; });
} else {
    exercise().catch(error => { console.error(error); process.exitCode = 1; })
        .finally(async () => { await stopExecutions(); fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 }); });
}
