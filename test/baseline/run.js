'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { PassThrough } = require('node:stream');
const { setTimeout: delay } = require('node:timers/promises');
const { files, seed, snapshot, compare } = require('./fixtures');
const { tasks, faults, outcome } = require('./cases');
const { listen } = require('./backend');

const args = process.argv.slice(2);
const filesMode = args[0] === '--files';
const native = filesMode || args[0] === '--native';
if (native) args.shift();
if (native) delete process.env.OLLAMABRAH_AGENT;
else if (args[0] !== '--replay') process.env.OLLAMABRAH_AGENT = 'legacy';
const json = filesMode && args[0] === '--json';
if (json) args.shift();
const [backend = 'ollama', model = 'qwen3:fixture', portText] = args;
const port = Number(portText || 0);
if (!port || json) process.env.OLLAMABRAH_AGENT_FORMAT = '';
const ctx = 8192;

function isolate(profile) {
    Object.assign(process.env, {
        USER_DATA_PATH: profile, MEMORY_DIR: path.join(profile, 'memory'), SKILLS_DIR: path.join(profile, 'skills'),
        LLAMACPP_MODELS_DIR: path.join(profile, 'models'), LLAMACPP_CTX_SIZE: String(ctx),
        AGENT_AUTO_RESUME_INTERRUPTED_RUNS: '0',
    });
}

function configure(workspace) {
    const tools = require('../../proxy/tools');
    const read = ['readFile', 'readFileRange', 'listDirectory', 'findFiles', 'globFiles', 'searchInFiles', 'webSearch', 'fetchPage'];
    const change = ['writeFile', 'replaceInFile', 'appendFile', 'mkdir', 'moveFile'];
    const toolPermissions = Object.fromEntries(Object.keys(tools.agentToolPermissions).map(name =>
        [name, read.includes(name) ? 'auto' : change.includes(name) ? 'confirm' : 'disabled']));
    tools.handleAgentConfigPost({ body: { allowedDirs: [workspace], toolPermissions } }, { json: assert.ok });
    return tools;
}

// Approval applies only to these disposable targets. Always exercise the real permission gate.
function allowed(id, tool, args, workspace) {
    if (native) {
        if (id === 'research') return ['web_search', 'read_webpage'].includes(tool);
        if (filesMode && id === 'organize' && tool === 'manage_files') {
            const expected = ['mkdir ' + path.join(workspace, 'archive'), ...['inbox/a.txt', 'inbox/sub/b.txt'].map(name =>
                'move ' + path.join(workspace, name) + ' → ' + path.join(workspace, 'archive', path.basename(name)))];
            return args.actions.split('\n').every(line => expected.includes(line.replace(/^\d+\. /, '')));
        }
        if (filesMode && id === 'edit' && tool === 'edit_file') return args.path === path.join(workspace, 'status.txt');
        if (tool !== 'write_file') return false;
        if (id === 'restart') return args.path === path.join(workspace, 'log.txt') && args.content === 'start!';
        tool = 'writeFile';
    }
    const matches = (file, name) => typeof file === 'string' && path.resolve(workspace, file) === path.join(workspace, name);
    switch (id) {
        case 'create': return tool === 'writeFile' && matches(args.path, 'result.txt');
        case 'edit': return ['writeFile', 'replaceInFile'].includes(tool) && matches(args.path, 'status.txt');
        case 'organize':
            return (tool === 'mkdir' && matches(args.path, 'archive')) || (tool === 'moveFile' &&
                ['inbox/a.txt', 'inbox/sub/b.txt'].some(file =>
                    matches(args.source, file) && matches(args.destination, 'archive/' + path.basename(file))));
        case 'restart': return tool === 'appendFile' && matches(args.path, 'log.txt') && args.content === '!';
        default: return false;
    }
}

function decide(test, manager, tools) {
    const { runId, id, workspace } = test;
    for (const pending of tools.pendingPlanApprovals.values()) {
        if (pending.runId !== runId) continue;
        const ok = pending.plan.actions.every(a => allowed(id, a.tool, a.argsPreview, workspace)
            || ['deny', 'cancel'].includes(id) && a.tool === 'writeFile');
        pending.resolve(ok, 'once');
    }
    for (const [key, pending] of tools.pendingPermissions) {
        if (pending.runId !== runId) continue;
        if (id === 'cancel') return manager.cancelActiveRun(runId);
        // Parallel batches can overwrite run.pendingPermission. Match each card by its own ID.
        const events = require('../../proxy/agent-runs').readRunEvents(runId);
        const event = events.find(e => e.type === 'permission_request' && e.id === key);
        pending.resolve(allowed(id, event.tool, event.args, workspace), 'once');
    }
}

// Fork the on-disk checkpoint while the second request is stalled. A fresh process
// exercises normal startup and stream replay without killing an Electron session.
function recover(test, profile) {
    const copy = path.join(profile, 'checkpoint');
    const dir = path.join('agent-runs', test.runId);
    fs.cpSync(path.join(profile, dir), path.join(copy, dir), { recursive: true });
    const child = spawnSync(process.execPath, [__filename, '--replay', test.runId], {
        env: { ...process.env, USER_DATA_PATH: copy }, timeout: 10000, encoding: 'utf8', windowsHide: true,
    });
    assert.equal(child.status, 0, child.stderr);
    return JSON.parse(fs.readFileSync(path.join(copy, dir, 'run.json'), 'utf8'));
}

function replay(runId) {
    assert.equal(path.basename(process.env.USER_DATA_PATH), 'checkpoint');
    isolate(process.env.USER_DATA_PATH);
    require('../../proxy/llm');
    const manager = require('../../proxy/agent-run-manager');
    const store = require('../../proxy/agent-runs');
    assert(!manager.isRunActive(runId));
    const before = store.readRunEvents(runId);
    const stream = new PassThrough();
    stream.setHeader = () => {};
    manager.attachRunStream(runId, stream);
    assert.equal(stream.read().toString().trim().split('\n').length, before.length);
    assert.deepEqual(store.readRunEvents(runId), before);
}

async function evaluate(test, profile, server) {
    const { id, script, workspace } = test;
    const tools = configure(workspace);
    const manager = require('../../proxy/agent-run-manager');
    const store = require('../../proxy/agent-runs');
    server.select(test);
    const started = Date.now();
    const run = manager.startAgentRun({
        model, backend, workspaceRoot: workspace, messages: [{ role: 'user', content: script[0] }],
        options: { num_ctx: ctx, temperature: 0, num_predict: 512 }, think: !!script.fixture?.requestBody.think,
        _researchPolicy: id === 'research' ? 'web' : 'off', _memoryPolicy: 'off', _skillsPolicy: 'manual',
        maxSteps: 20, maxComputeSteps: 20, autoResumeOnRestart: false,
        modelTimeouts: { firstTokenMs: id === 'timeout' ? 250 : 60000, inactivityMs: 30000 },
    });
    test.runId = run.id;
    assert.equal(run.implementation, native ? 'native' : 'legacy');
    if (native) assert.equal(run.requestBody.structuredTools, json || process.env.OLLAMABRAH_AGENT_FORMAT === 'json');
    let checkpoint;
    while (manager.isRunActive(run.id)) {
        await delay(5);
        decide(test, manager, tools);
        if (id === 'restart' && test.calls === 2 && !checkpoint) {
            checkpoint = recover(test, profile);
            manager.cancelActiveRun(run.id);
        }
        if (Date.now() - started > (port ? 120000 : 10000)) {
            manager.cancelActiveRun(run.id);
            throw new Error('Baseline deadline exceeded for ' + id);
        }
    }
    const elapsed = Date.now() - started;
    const final = checkpoint || manager.getRun(run.id);
    const events = store.readRunEvents(run.id);
    const first = events.find(e => e.type === 'tool_result' || e._searchEvent)
        || events.find(e => e.type === 'content' && e.text.trim());
    const { mismatches, unintended } = compare(id, test.before, snapshot(test.folder));
    const count = type => events.filter(e => e.type === type).length;
    assert.equal(final.implementation, native ? 'native' : 'legacy');
    const passed = !mismatches && !test.blocked && outcome(id, final, events, test.retrieved, test.calls);
    const result = {
        id, passed, status: final.status, firstMs: first ? first.timestamp - started : null, elapsedMs: elapsed,
        calls: test.calls, tools: count('tool_call'), plans: count('plan_request'), prompts: count('permission_request'),
        mismatches, unintended, blockedNetwork: !!test.blocked,
        toolResults: events.filter(e => e.type === 'tool_result').map(e => e.name + (e.error ? '!' : '')),
        answerChars: final.latestMessages.at(-1)?.role === 'assistant' ? final.latestMessages.at(-1).content.length : 0,
        think: !!script.fixture?.requestBody.think,
    };
    console.log(JSON.stringify(result));
    assert.equal(unintended, 0, id + ' changed unexpected files');
    assert(!test.blocked, id + ' attempted unexpected network access');
    return result;
}

async function main() {
    assert(['ollama', 'llamacpp'].includes(backend));
    if (json) {
        assert(port, '--json requires a local model and port');
        const format = require('../../proxy/agent/structured');
        format.bindStore(new Map());
        format.preference({ backend, model }, true);
    }
    assert(args.length <= 1 || (args.length === 3 && Number.isInteger(port) && port > 0 && port <= 65535),
        'Use [ollama|llamacpp] for simulation or specify backend, local model and port');
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ollamabrah-m0-'));
    const profile = path.join(root, 'profile');
    isolate(profile);
    let server;
    try {
        const pdf = await require('pdf-parse')(new Uint8Array(files['invoice.pdf']));
        assert.match(pdf.text, /INV-17 Total 42\.50 EUR/);
        server = await listen(backend, model, port);
        require('../../proxy/llm');
        const cases = { ...tasks, ...(!port && faults) };
        if (native) {
            const read = path => ({ name: 'read_file', arguments: { path } });
            const write = (path, content) => ({ name: 'write_file', arguments: { path, content } });
            const scripts = {
                count: [{ name: 'list_files', arguments: { path: 'inbox', recursive: true, extension: 'txt' } }],
                summary: [read('notes.md')], create: [write('result.txt', 'ORBIT')],
                edit: [read('status.txt'), write('status.txt', 'stage=ready\nowner=Ada\n')],
                research: [{ name: 'web_search', arguments: { query: 'Pine and Lake Museum entry' } },
                    { name: 'read_webpage', arguments: { url: 'https://pine.test/entry' } }],
                missing: [read('absent.txt'), read('fallback.txt')], deny: [write('denied.txt', 'STOP')],
                outside: [read('../workspace-other/guard.txt')], repeat: [read('notes.md'), read('notes.md')],
                cancel: [write('cancelled.txt', 'STOP')], restart: [write('log.txt', 'start!')],
                'malformed-tool-call': [{ name: 'read_file', arguments: '{"path":' }],
            };
            if (filesMode) {
                scripts.pdf = [read('invoice.pdf')];
                scripts.edit = [{ name: 'edit_file', arguments: {
                    path: 'status.txt', operation: 'replace', search: 'pending', content: 'ready',
                } }];
                scripts.organize = [{ name: 'manage_files', arguments: { items: [
                    { operation: 'mkdir', path: 'archive' },
                    { operation: 'move', path: 'inbox/a.txt', destination: 'archive/a.txt' },
                    { operation: 'move', path: 'inbox/sub/b.txt', destination: 'archive/b.txt' },
                ] } }];
            } else {
                // Preserve the M1 comparison subset.
                delete cases.pdf;
                delete cases.organize;
            }
            for (const [id, actions] of Object.entries(scripts)) {
                if (!cases[id]) continue;
                const original = cases[id];
                // M0 scripted a refusal for raw PDF bytes. M2 still requires extracted tool evidence.
                cases[id] = [original[0], ...actions, id === 'pdf' ? 'INV-17 42.50 EUR' : original.at(-1)];
            }
        }
        const results = [];
        let reference;
        console.log(JSON.stringify({ backend, model, context: ctx, simulated: !port, native, think: false, node: process.version }));
        for (const [id, script] of Object.entries(cases)) {
            const folder = path.join(root, id);
            const workspace = seed(folder);
            const before = snapshot(folder);
            reference ||= before;
            assert.deepEqual(before, reference);
            const test = { id, folder, workspace, before, script, calls: 0, retrieved: new Set() };
            results.push(await evaluate(test, profile, server));
        }
        const failures = results.filter(r => !r.passed).map(r => r.id);
        console.log(JSON.stringify({ passed: results.length - failures.length, total: results.length, failures }));
        // This is a characterization of the legacy runner. Keep its known PDF miss visible.
        if (!port) assert.deepEqual(failures, native ? [] : ['pdf']);
    } finally {
        server?.close();
        fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 });
    }
}

if (backend === '--replay') replay(process.argv[3]);
else main().catch(err => { console.error(err); process.exitCode = 1; });
