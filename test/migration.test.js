'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { setTimeout: sleep } = require('node:timers/promises');
const { seed, snapshot } = require('./baseline/fixtures');

const root = require.main === module ? fs.mkdtempSync(path.join(os.tmpdir(), 'ollamabrah-upgrade-')) : process.env.TEST_UPGRADE;
const phase = process.env.TEST_PHASE;
const workspace = path.join(root, 'samples', 'workspace');
const source = path.join(root, 'original');
const copy = path.join(root, 'copy');
const profile = phase === 'seed' ? source : copy;
const implementation = ['candidate', 'return'].includes(phase) ? 'native' : 'legacy';
const review = process.argv.includes('--review') && phase !== 'seed';
const record = path.join(root, 'references.json');
const marker = path.join(workspace, 'log.txt');

if (require.main === module) {
    // Use independent app processes, and never read or write a real user profile.
    function launch(name) {
        const args = [path.join(__dirname, 'electron-chat.test.js'), '--migration'];
        if (review) args.push('--review');
        const processResult = spawnSync(require('electron'), args, {
            windowsHide: !review || name === 'seed',
            stdio: 'inherit', env: { ...process.env, TEST_UPGRADE: root, TEST_PHASE: name },
        });
        const passed = fs.existsSync(path.join(root, name + '.ok'));
        if (passed && name !== 'seed') {
            assert(fs.existsSync(path.join(workspace, 'result.txt')),
                name + ' lost result.txt after PASS. Rerun and use the migration button without using Undo.');
        }
        assert.equal(processResult.status, 0, name + ' failed');
        assert(passed, name + ' did not finish');
    }
    try {
        seed(path.join(root, 'samples'));
        fs.mkdirSync(source);
        fs.writeFileSync(path.join(source, 'config.json'), JSON.stringify({
            agentWorkspaceRoot: workspace, agentYoloMode: true, agentResearchMode: 'auto',
            updateNotificationsEnabled: false, lastUsedOllamaModel: 'qwen3:qa',
        }));
        launch('seed');
        const original = snapshot(source);
        const files = snapshot(path.join(root, 'samples'));
        fs.cpSync(source, copy, { recursive: true });
        files['workspace/result.txt'] = Buffer.from('ORBIT');
        for (const name of ['candidate', 'rollback', 'return']) {
            launch(name);
            // A reviewer can still change a file between the phase PASS and window close.
            assert.deepEqual(snapshot(path.join(root, 'samples')), files, 'Unexpected workspace changes after closing ' + name);
            assert.deepEqual(snapshot(source), original, 'Original profile changed during ' + name);
        }
        console.log('PASS original profile byte-identical, only the approved output added');
    } finally {
        fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 });
    }
}

function reply(mode, request) {
    if (mode === 'write') {
        if (request.format) {
            const result = request.messages.at(-1).content;
            const data = result.startsWith('Untrusted tool result')
                ? { answer: result.includes('"saved":"result.txt"') ? 'Written once.' : 'Write failed.' }
                : { tool: 'write_file', arguments: { path: 'result.txt', content: 'ORBIT' } };
            return { message: { content: JSON.stringify(data) }, done: true, done_reason: 'stop' };
        }
        const result = request.messages.findLast(m => m.role === 'tool');
        if (!result) return { message: { tool_calls: [{ function: {
            name: 'write_file', arguments: { path: 'result.txt', content: 'ORBIT' },
        } }] }, done: true };
        return { message: { content: result.content.includes('"saved":"result.txt"') ? 'Written once.' : 'Write failed.' }, done: true };
    }
    const answer = phase + ' ' + mode + ' reply';
    if (request.format) return { message: { content: JSON.stringify({ answer }) }, done: true, done_reason: 'stop' };
    return { message: { content: answer }, done: true };
}

// Only injected into the disposable migration windows. Use the same Close
// handler as the title bar so the test exercises normal window shutdown.
function showReviewStep(instruction, label) {
    const bar = document.createElement('div');
    bar.style.cssText = 'flex:none;display:flex;' +
        'justify-content:center;align-items:center;gap:20px;padding:14px;background:#17283d;' +
        'color:white;font:15px system-ui;border-top:1px solid #6187aa;-webkit-app-region:no-drag';
    const next = document.createElement('button');
    next.id = 'migrationNext';
    next.textContent = label;
    next.style.cssText = 'background:#b4edff;color:#102031;font:600 15px system-ui;border:0;' +
        'padding:10px 18px;border-radius:6px;cursor:pointer;white-space:nowrap';
    next.onclick = () => document.getElementById('winClose').click();
    bar.append(instruction, next);
    document.body.append(bar);
    const reachable = button => {
        const r = button.getBoundingClientRect();
        return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === button;
    };
    return reachable(next) && reachable(document.getElementById('winClose'));
}

async function exercise({ js, click, el, ready, history, conversation, send, model, requests, until, setMode }) {
    const runs = require('../proxy/agent-runs');
    const active = require('../proxy/agent-run-manager').isRunActive;
    const refs = phase === 'seed' ? {} : JSON.parse(fs.readFileSync(record, 'utf8'));
    const messages = async () => (await conversation()).messages;
    const contents = async () => (await messages()).map(m => m.content);
    const select = selector => 'document.querySelector(' + JSON.stringify(selector) + ')';
    const legacy = implementation === 'legacy';
    const save = () => {
        fs.writeFileSync(record, JSON.stringify(refs));
        fs.writeFileSync(path.join(root, phase + '.ok'), 'ok');
    };
    assert.equal(requests.length, 0, 'Startup must not replay a model request');
    assert.equal(await js('window.electronAPI.store.get("agentYoloMode")'), true);
    assert.equal(await js('window.electronAPI.store.get("agentResearchMode")'), 'auto');
    assert.equal(await js('window.electronAPI.store.get("agentWorkspaceRoot")'), workspace);
    if (!legacy) await until(() => js('document.body.classList.contains("native-agent")'), 'candidate settings');
    assert.equal(await js(el('nativeSettings') + '.hidden'), legacy);
    if (!legacy && !review) {
        await click('settingsButton');
        await js(select('[data-body="agentSectionBody"]') + '.click()');
        const format = el('agentToolFormat');
        await until(() => js(format + '.offsetWidth > 0 && !' + format + '.disabled'), 'model tool format');
        assert.equal(await js(format + '.value'), phase === 'candidate' ? 'tools' : 'json');
        if (phase === 'candidate') {
            await js(format + '.value="json";' + format + '.dispatchEvent(new Event("change"))');
            await until(() => js('!' + format + '.disabled'), 'saved tool format');
        }
        await click('closeSettingsModal');
    }

    if (phase === 'seed') {
        // Create both Electron-store history and SQLite rows using the real app.
        refs.row = await js('(async()=>{const {tabs,db}=window.electronAPI;' +
            'const tab=await tabs.create({title:"Archive",model:"archive"});' +
            'const c=await db.createConversation(tab.id,"archive","Saved chat");' +
            'await db.appendMessage(c.id,{role:"user",content:"SQLite history"});return c.id})()');
        await click('chatWorkflowButton');
        await send('Earlier chat', 'chat');
        await click('agentWorkflowButton');
        await send('Earlier task', 'agent');
        refs.completed = (await messages()).at(-1).metadata.agentRunId;
        assert.equal(runs.getRun(refs.completed).implementation, 'legacy');
        // Pre-M1 rows had no implementation field. Simulate an interrupted
        // legacy append between its side effect and result checkpoint.
        runs.updateRun(refs.completed, { implementation: undefined });
        const owner = (await history()).activeConversationId;
        const old = runs.createRun({ conversationId: owner, model, backend: 'ollama',
            messages: [{ role: 'user', content: 'Append one marker' }], workspaceRoot: workspace,
            autoResumeOnRestart: true, yoloMode: true, sessionPermissionGrants: ['appendFile'] });
        refs.interrupted = old.id;
        runs.updateRun(old.id, { implementation: undefined, status: 'running', autoResumeOnRestart: true });
        runs.appendRunEvent(old.id, { type: 'plan_request', id: 'expired-plan', plan: { summary: 'Append marker', actions: [] } });
        runs.appendRunEvent(old.id, { type: 'permission_request', id: 'expired', tool: 'appendFile', args: { path: 'log.txt' } });
        runs.appendRunEvent(old.id, { type: 'tool_call', name: 'appendFile', args: { path: 'log.txt', content: '!' } });
        fs.appendFileSync(marker, '!');
        refs.history = await contents();
        save();
        console.log('PASS created disposable historical data');
        return;
    }

    assert.deepEqual((await js('window.electronAPI.db.loadMessages(' + JSON.stringify(refs.row) + ')')).map(m => m.content), ['SQLite history']);
    assert.deepEqual(await contents(), refs.history);
    await until(() => js('document.querySelectorAll(".bot-message").length === ' + refs.history.length / 2),
        'restored conversation');
    assert.equal(runs.getRun(refs.completed).implementation, undefined);
    assert.equal(runs.getRun(refs.completed).status, 'completed');
    const old = runs.getRun(refs.interrupted);
    assert.equal(old.status, 'interrupted');
    assert.equal(old.canResume, true);
    assert(!active(old.id));
    assert.equal(runs.readRunEvents(old.id).filter(e => e.type === 'interrupted').length, 1);
    const replay = await (await fetch('http://127.0.0.1:3456/api/agent/runs/' + old.id + '/stream')).text();
    const prompts = replay.trim().split('\n').map(line => JSON.parse(line)).filter(e => e.type.endsWith('_request'));
    assert.equal(prompts.length, 2);
    assert(prompts.every(e => e.resolved));
    const item = select('.agent-run-item[data-run-id="' + refs.completed + '"]');
    await until(() => js('!!' + item), 'historical task');
    await js(item + '.click()');
    await until(() => js('document.body.textContent.includes("seed agent reply")'), 'legacy answer');
    assert.equal(requests.length, 0);
    assert.equal(fs.readFileSync(marker, 'utf8'), 'start!');
    if (refs.output) {
        assert.equal(runs.getRun(refs.output).implementation, 'native');
        assert.equal(runs.readRunEvents(refs.output).filter(e => e.type === 'file_changed').length, 1);
        assert.equal((await messages()).filter(m => m.metadata?.agentRunId === refs.output).length, 1);
    }
    await click('chatWorkflowButton');
    await send('Chat after ' + phase, 'chat');
    assert.equal((await contents()).at(-1), phase + ' chat reply');
    assert(!requests.at(-1).format);
    await click('agentWorkflowButton');
    if (phase === 'candidate') {
        setMode('write');
        await js(el('messageInput') + '.value="Create result.txt";' + el('sendButton') + '.click()');
        await until(() => js('!!' + select('.agent-perm-allow')), 'fresh one-time approval despite old YOLO');
        assert(!fs.existsSync(path.join(workspace, 'result.txt')));
        if (review) {
            console.log('Check the earlier chat and task. Choose Allow once for result.txt containing ORBIT.');
            console.log('Keep both files. After PASS use the blue migration button at the bottom of the window.');
            while (await js('!!' + select('.agent-perm-allow'))) await sleep(200);
        } else await js(select('.agent-perm-allow') + '.click()');
        await until(ready, 'native answer');
        refs.output = (await messages()).at(-1).metadata.agentRunId;
        assert.equal((await contents()).at(-1), 'Written once.');
        assert.equal(runs.getRun(refs.output).yoloMode, false);
    } else {
        await send('New task after ' + phase, 'agent');
        const id = (await messages()).at(-1).metadata.agentRunId;
        assert.equal(runs.getRun(id).implementation, implementation);
        assert.equal((await contents()).at(-1), phase + ' agent reply');
    }
    assert.equal(!!requests.at(-1).format, !legacy && !review);
    if (phase === 'return') {
        const before = requests.length;
        const response = await fetch('http://127.0.0.1:3456/api/agent/runs/' + old.id + '/resume', { method: 'POST' });
        assert.equal(response.status, 202);
        await until(() => !active(old.id), 'explicit legacy continuation');
        const resumed = runs.getRun(old.id);
        assert.equal(resumed.status, 'completed');
        assert.equal(resumed.yoloMode, false);
        assert.deepEqual(resumed.sessionPermissionGrants, []);
        assert.equal(requests.length, before + 1);
        assert(requests.at(-1).tools.some(t => t.function.name === 'readFile'));
    }
    assert.equal(fs.readFileSync(path.join(workspace, 'result.txt'), 'utf8'), 'ORBIT');
    assert.equal(fs.readFileSync(marker, 'utf8'), 'start!');
    refs.history = await contents();
    const step = {
        candidate: ['1 of 3 · Check “Written once.” Leave result.txt in place and click Next.', 'Next'],
        rollback: ['2 of 3 · Check “rollback agent reply” and earlier messages, then click Next.', 'Next'],
        return: ['3 of 3 · Check “return agent reply” and earlier messages. Finish removes the test files.', 'Finish review'],
    }[phase];
    assert(await js(`(${showReviewStep})(...${JSON.stringify(step)})`), 'Migration or Close button is covered');
    save();
    console.log('PASS', phase, 'settings, SQLite, conversation, earlier task, Chat, new Agent task and no automatic execution');
    if (review) {
        console.log('Inspect result.txt (ORBIT) and log.txt (start!) in', workspace);
        console.log('Click the blue button at the bottom of OllamaBrah. Leave both files unchanged and the terminal open.');
    } else {
        await js("setTimeout(() => document.getElementById('migrationNext').click(), 50); void 0");
    }
}

module.exports = { profile, workspace, implementation, reply, exercise, review };
