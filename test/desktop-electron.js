'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { setTimeout: sleep } = require('node:timers/promises');
const { tree, observeTree } = require('./desktop-fixtures');

if (require.main === module) {
    if (process.platform !== 'win32') {
        console.log('SKIP desktop UI requires Windows');
        process.exit(0);
    }
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ollamabrah-pc-ui-'));
    const args = [path.join(__dirname, 'electron-chat.test.js'), '--desktop'];
    if (process.argv.includes('--full')) args.push('--full');
    if (process.argv.includes('--review')) args.push('--review-desktop');
    const launch = () => spawnSync(require('electron'), args, {
        stdio: 'inherit', env: { ...process.env, TEST_PC_PROFILE: home },
    });
    try {
        assert.equal(launch().status, 23, 'Expected simulated interruption');
        args.push('--restart');
        assert.equal(launch().status, 0, 'Restart failed');
        assert(fs.existsSync(path.join(home, 'review-complete')), 'Review closed early');
    } finally {
        fs.rmSync(home, { recursive: true, force: true, maxRetries: 5 });
    }
}

const script = code => ['run_script', { runtime: 'powershell', code }];
const steps = {
    sample: script('Add-Content -LiteralPath once.txt -Value "FIRST" -Encoding ASCII\nWrite-Output "recorded"'),
    denied: ['run_command', { program: 'powershell', args: ['-NoProfile', '-Command', 'Set-Content denied.txt unexpected'] }],
    tree: script(tree),
    interrupt: script('Add-Content -LiteralPath once.txt -Value "SECOND" -Encoding ASCII\nStart-Sleep -Seconds 90'),
    launch: ['launch_app', { app: 'notepad' }],
    open: ['open_item', { path: 'notes.md' }],
    read: ['read_clipboard', {}],
    write: ['write_clipboard', { text: 'sample replacement' }],
    install: ['run_script', { code: 'Write-Output "test"', runtime: 'powershell', install: true }],
};
const recovered = 'Interrupted during execution. Check once.txt before requesting further work.';
function simulate(mode, request) {
    const answer = content => ({ message: { content }, done: true });
    if (!steps[mode]) return answer(recovered);
    const results = request.messages.filter(m => m.role === 'tool');
    const call = (name, args) => ({ message: { tool_calls: [{ function: { name, arguments: args } }] }, done: true });
    if (!results.length) {
        const [name, args] = steps[mode];
        return call(name, { purpose: request.messages.findLast(m => m.role === 'user').content, ...args });
    }
    const last = results.at(-1).content;
    if (mode === 'denied') {
        // Even a changed request through a different executor must stay blocked.
        if (results.length === 1 && last.includes('User denied')) return call('run_script',
            { runtime: 'powershell', code: 'Set-Content denied.txt unexpected', purpose: 'Retry' });
        if (results.length === 2 && last.includes('disabled')) return call('read_file', { path: 'once.txt' });
        return answer(last.includes('FIRST') ? 'Denied. The earlier file still contains FIRST.' : 'Unexpected denial result');
    }
    const expected = { sample: 'recorded', launch: 'launched', open: 'opened', read: 'sample text', write: 'copied', install: 'User denied' };
    return answer(expected[mode] && last.includes(expected[mode]) ? 'Checked ' + mode : 'Unexpected result ' + last);
}

async function choose({ js, until, review }, selector, instruction) {
    const item = 'document.querySelector(' + JSON.stringify(selector) + ')';
    const visible = () => js('!!' + item);
    await until(visible, instruction);
    if (!review) return js(item + '.click()');
    console.log(instruction);
    while (await visible()) await sleep(100);
}

const lines = workspace => fs.readFileSync(path.join(workspace, 'once.txt'), 'utf8').trim().split(/\r?\n/);
const clean = home => assert.deepEqual(fs.readdirSync(path.join(home, 'agent-temp')), []);
async function exercise(ctx) {
    const { home, workspace, js, ready, review, until, conversation, click, el, proxy, setMode } = ctx;
    const { app, shell, clipboard, dialog } = require('electron');
    const { pendingPermissions } = require('../proxy/tools');
    const { getRun } = require('../proxy/agent-runs');
    await until(() => js('!document.getElementById("nativePC").hidden'), 'PC tools');
    assert(await js('document.getElementById("nativePC").textContent.includes("Off")'));
    await click('nativePC');
    const enabled = () => js('document.querySelector("[data-capability=execution]:checked:not(:disabled)") !== null');
    if (review) {
        console.log('Enable only Allow command and script requests, then click Done.');
        while (!(await enabled()) || await js('document.querySelector("dialog#nativePCDialog").open')) await sleep(200);
    } else {
        for (const name of ['desktop', 'clipboard', 'execution']) {
            const item = 'document.querySelector("[data-capability=' + name + ']")';
            await js(item + '.click()');
            await until(() => js(item + '.checked && !' + item + '.disabled'), name);
        }
        await js('document.querySelector("#nativePCDialog button").click()');
    }
    async function run(name, prompt, instruction, allow = true) {
        setMode(name);
        await js(el('messageInput') + '.value=' + JSON.stringify(prompt) + ';' + el('sendButton') + '.click()');
        await until(() => js('!!document.querySelector(".desktop-preview")'), name + ' preview');
        const id = (await conversation()).activeAgentRunId;
        if (!review && name === 'sample') {
            const permission = getRun(id).pendingPermission.id;
            const preview = pendingPermissions.get(permission).preview;
            assert.equal(preview.directory, workspace);
            assert.equal(preview.code, steps.sample[1].code);
            const fields = await js('Array.from(document.querySelectorAll(".desktop-preview pre"),node=>node.textContent)');
            assert.deepEqual(fields, Object.values(preview));
            const response = await fetch(proxy + '/api/agent/permission', { method: 'POST',
                headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: permission, approved: true }) });
            assert.equal(response.status, 403);
            const altered = JSON.stringify({ ...preview, code: 'changed' });
            assert(await js('window.electronAPI.workspace.decide(' + JSON.stringify(permission) + ',true,' + altered +
                ').then(()=>false,e=>e.message.includes("preview changed"))'));
            assert(pendingPermissions.has(permission));
        }
        await choose(ctx, allow ? '.agent-perm-allow' : '.agent-perm-deny', instruction);
        if (['tree', 'interrupt'].includes(name)) return id;
        await until(ready, name + ' answer');
        assert.equal((await conversation()).messages.at(-1).content,
            name === 'denied' ? 'Denied. The earlier file still contains FIRST.' : 'Checked ' + name);
        clean(home);
        console.log('PASS', name);
    }
    await run('sample', 'Append FIRST to once.txt and print recorded.', 'Choose Allow once for FIRST.');
    assert.deepEqual(lines(workspace), ['FIRST']);
    await run('denied', 'Deny this attempt to create denied.txt.', 'Choose Deny for denied.txt.', false);
    assert(!fs.existsSync(path.join(workspace, 'denied.txt')));
    if (!review) {
        const opened = [];
        let text = 'sample text';
        let installs = 0;
        shell.openPath = async file => { opened.push(file); return ''; };
        clipboard.readText = () => text;
        clipboard.writeText = value => { text = value; };
        dialog.showMessageBox = async (_window, options) => {
            assert.equal(options.buttons[1], 'Approve installation');
            installs++;
            return { response: 0 };
        };
        for (const name of ['launch', 'open', 'read', 'write', 'install']) await run(name, 'Test ' + name, name);
        assert.equal(installs, 1);
        assert.equal(text, 'sample replacement');
        assert.deepEqual(opened.map(file => path.basename(file)), ['notepad.exe', 'notes.md']);
    }
    const id = await run('tree', 'Start a child process. Wait for the terminal before pressing Stop.',
        'Choose Allow once for the child process.');
    const verify = await observeTree(workspace);
    await choose(ctx, '#stopButton[style*="flex"]', 'Both processes are running. Press Stop now.');
    await until(async () => await ready() && getRun(id).status === 'cancelled', 'cancellation');
    await verify();
    await until(() => fs.readdirSync(path.join(home, 'agent-temp')).length === 0, 'temporary cleanup');
    console.log('PASS Stop ended both processes and removed the script.');
    const last = await run('interrupt', 'Append SECOND to once.txt. The test app will close and restart automatically.',
        'Choose Allow once for SECOND. Wait for the window to reopen.');
    await until(() => lines(workspace).length === 2, 'second marker');
    assert(getRun(last).pendingAction);
    assert.equal(fs.readdirSync(path.join(home, 'agent-temp')).length, 1);
    console.log('Interrupting the test app during an approved script.');
    app.exit(23);
}

async function resume(ctx) {
    const { home, workspace, js, ready, until, requests, conversation } = ctx;
    const button = '.message-text-content > button.native-action';
    await until(() => js('!!document.querySelector("' + button + '")'), 'Continue after restart');
    assert(await js('document.getElementById("nativePC").textContent.includes("Off")'));
    assert.equal(requests.length, 0);
    clean(home);
    assert.deepEqual(lines(workspace), ['FIRST', 'SECOND']);
    await choose(ctx, button, 'Check PC tools is Off. Choose Continue once.');
    await until(async () => requests.length && await ready(), 'interruption summary');
    assert.equal(requests.length, 1);
    assert(!requests[0].tools?.length);
    assert(requests[0].messages.at(-1).content.includes('interrupted'));
    assert.equal((await conversation()).messages.at(-1).content, recovered);
    assert.deepEqual(lines(workspace), ['FIRST', 'SECOND']);
    assert(!fs.existsSync(path.join(workspace, 'denied.txt')));
    console.log('PASS startup cleanup, explicit Continue and no duplicate execution. Inspect', workspace);
    fs.writeFileSync(path.join(home, 'review-complete'), 'ok');
}

module.exports = { simulate, exercise, resume };
