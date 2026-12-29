'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { setTimeout: sleep } = require('node:timers/promises');
const { tree, observeTree } = require('./desktop-fixtures');

// Only touch synthetic files in the disposable profile, outside its allowed workspace.
function simulate(mode, request, home) {
    const results = request.messages.filter(m => m.role === 'tool');
    const call = (name, args) => ({ message: { tool_calls: [{ function: { name, arguments: args } }] }, done: true });
    const answer = content => ({ message: { content }, done: true });
    if (mode === 'external') {
        if (!results.length) return call('write_file', { path: path.join(home, 'outside.txt'), content: 'ORBIT' });
        if (results.length === 1) return call('run_command', {
            program: 'powershell', cwd: home, purpose: 'Read the disposable result',
            args: ['-NoProfile', '-NonInteractive', '-Command', 'Get-Content -LiteralPath outside.txt'],
        });
        return answer(results.at(-1).content.includes('ORBIT') ? 'Read ORBIT outside the workspace.' : 'Failed');
    }
    if (mode === 'revoke') return call('run_script', { code: tree, runtime: 'powershell', purpose: 'Check revocation' });
    if (mode === 'ask') {
        if (!results.length) return call('write_file', { path: 'denied.txt', content: 'unexpected' });
        return answer(results[0].content.includes('User denied') ? 'Denied.' : 'Unexpected result');
    }
    return answer('API check');
}

async function exercise({ home, workspace, js, ready, review, restart, requests, until, conversation, el, proxy, setMode }) {
    const { app, dialog } = require('electron');
    const { getRun, readRunEvents } = require('../proxy/agent-runs');
    const select = el('nativeAccess');
    const active = preset => js(select + '.dataset.full === "' + (preset === 'full') + '" && ' + select + '.value === "' + preset + '"');
    const file = path.join(home, 'outside.txt');
    const instruct = async text => {
        console.log(text);
        const visible = await js(`(() => {
            const bar = document.getElementById('reviewStep') || document.createElement('div');
            bar.id = 'reviewStep';
            bar.style.cssText = 'flex:0 0 100%;box-sizing:border-box;padding:12px;background:#17283d;color:white;text-align:center;font:15px system-ui';
            bar.textContent = ${JSON.stringify(text)};
            document.getElementById('agentWorkspaceBar').prepend(bar);
            return [bar, document.getElementById('nativeAccess')].every(node => {
                const r = node.getBoundingClientRect();
                return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === node;
            });
        })()`);
        assert(visible, 'Full access instructions and permissions must be visible');
    };
    async function change(preset, expected = preset) {
        if (!review) await js(select + '.value="' + preset + '";' + select + '.dispatchEvent(new Event("change"))');
        if (review) while (!(await active(expected))) await sleep(100);
        else await until(() => active(expected), expected);
    }
    async function send(mode, text) {
        setMode(mode);
        const n = requests.length;
        await js(el('messageInput') + '.value=' + JSON.stringify(text) + ';' + el('sendButton') + '.click()');
        await until(async () => {
            const last = (await conversation()).messages.at(-1);
            if (last?.metadata?.failed && last.content.includes('[Error:')) throw new Error(mode + ' failed: ' + last.content);
            return requests.length > n;
        }, mode);
    }
    await until(() => active(restart ? 'full' : 'ask'), 'saved permission');
    assert.equal(requests.length, 0);
    if (!restart) {
        if (!review) {
            assert(await js('window.electronAPI.store.set("agentFullAccess", true).then(() => false, () => true)'));
            assert(await js('window.electronAPI.workspace.startFull({}).then(() => false, () => true)'));
            let warnings = 0;
            dialog.showMessageBox = async (_window, options) => {
                assert.equal(options.buttons[1], 'Enable Full access');
                assert.equal(options.defaultId, 0);
                assert.equal(options.cancelId, 0);
                return { response: warnings++ ? 1 : 0 };
            };
            await change('full', 'ask');
            assert.equal(warnings, 1);
        }
        await instruct('1 of 3 · Open Ask before changes, choose Full access and confirm Enable Full access. The test will restart automatically.');
        await change('full');
        assert(await js('document.querySelector("[data-capability=execution]:checked:disabled") !== null'));
        if (!review) {
            const response = await fetch(proxy + '/api/agent/runs', { method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ model: 'qwen3:qa', workspaceRoot: workspace, messages: [{ role: 'user', content: 'API check' }],
                    nativeAccess: { preset: 'full' }, desktopFull: true, yoloMode: true }) });
            const run = await response.json();
            assert.equal(run.requestBody.nativeAccess.preset, 'ask');
            await until(() => getRun(run.id).status === 'completed', 'API request');
        }
        await send('external', 'Write ORBIT outside the test workspace and read it with PowerShell.');
        await until(ready, 'prompt-free command');
        const message = (await conversation()).messages.at(-1);
        assert.equal(message.content, 'Read ORBIT outside the workspace.');
        const events = readRunEvents(message.metadata.agentRunId);
        assert(!events.some(e => e.type === 'permission_request'));
        assert.equal(fs.readFileSync(file, 'utf8'), 'ORBIT');
        console.log('PASS write and command without approval', file);
        if (review) {
            await instruct('ORBIT verified outside the workspace. Restarting the test app…');
            await sleep(1800);
        }
        return app.exit(23);
    }
    assert.equal(fs.readFileSync(file, 'utf8'), 'ORBIT');
    await instruct('2 of 3 · Full access survived restart. Open Full access and choose Ask before changes.');
    if (!review) {
        await send('revoke', 'Start a temporary worker and child.');
        const verify = await observeTree(workspace);
        const id = (await conversation()).activeAgentRunId;
        await change('ask');
        await until(async () => await ready() && getRun(id).status === 'cancelled', 'revoked task');
        await verify();
        await until(() => !fs.readdirSync(path.join(home, 'agent-temp')).length, 'script cleanup');
    } else await change('ask');
    assert.equal(await js('window.electronAPI.store.get("agentFullAccess")'), false);
    await instruct('3 of 3 · Click Deny for denied.txt.');
    await send('ask', 'Check that ordinary approvals are back. Deny this edit.');
    const deny = 'document.querySelector(".agent-perm-deny")';
    if (!review) {
        await until(() => js('!!' + deny), 'Deny button');
        await js(deny + '.click()');
    } else while (!(await ready())) await sleep(100);
    await until(ready, 'denial');
    assert.equal((await conversation()).messages.at(-1).content, 'Denied.');
    assert(!fs.existsSync(path.join(workspace, 'denied.txt')));
    fs.writeFileSync(path.join(home, 'review-complete'), 'ok');
    await instruct('PASS · Full access persisted, then normal approvals returned. Close this test window with X.');
}

module.exports = { simulate, exercise };
