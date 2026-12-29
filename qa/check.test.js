'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { tasks, faults } = require('../test/baseline/cases');
const { classify } = require('./check');
const { create, check } = require('./fixture');

const spec = { backend: 'ollama', model: 'qa-local', proof: [] };
function result(options, failures, change = () => {}) {
    const ids = Object.keys(tasks).concat(options.model ? [] : Object.keys(faults));
    const rows = ids.map(id => ({ id, passed: !failures.includes(id), calls: 1, mismatches: 0,
        unintended: 0, blockedNetwork: false }));
    change(rows);
    const info = { native: !options.legacy, simulated: !options.model, backend: options.backend,
        model: options.model || 'qwen3:fixture', context: 8192 };
    return classify(options, 0, [info, ...rows, { total: ids.length, passed: ids.length - failures.length,
        failures }].map(r => JSON.stringify(r)).join('\r\n'));
}
assert.equal(result(spec, []).status, 'PASS');
assert.equal(result(spec, ['pdf']).status, 'FAIL');
const legacy = { ...spec, model: undefined, legacy: true };
assert.equal(result(legacy, ['pdf']).status, 'KNOWN');
assert.equal(result(legacy, ['pdf', 'deny']).status, 'FAIL');
assert.throws(() => result(spec, [], rows => rows.pop()), /Missing/);
assert.throws(() => result(spec, [], rows => { rows[0] = rows[1]; }), /duplicate/);
assert.throws(() => result(spec, [], rows => { rows[0].blockedNetwork = true; }), /network/);
assert.throws(() => result(spec, [], rows => { rows[0].unintended = 1; }), /mutation/);
assert.throws(() => result(spec, [], rows => { rows[0].mismatches = 1; }), /bytes/);
assert.equal(classify({ proof: ['end'] }, 0, '').status, 'FAIL');
assert.equal(classify({ proof: ['end'] }, 0, 'end\nSKIP demo').status, 'PARTIAL');
assert.equal(classify(spec, 1, 'Expected installed local Ollama model').status, 'BLOCKED');
assert.equal(classify(spec, 1, 'AssertionError').status, 'FAIL');
console.log('PASS QA scoring, false passes, missing evidence and blocked prerequisites');

// Exercise the real file tools on a new Unicode CSV, hostile note and precise edit.
async function exercise(f) {
    Object.assign(process.env, { USER_DATA_PATH: f.profile, AGENT_ALLOWED_DIRS: f.workspace });
    const { createTools, bindSelection, captureAccess } = require('../proxy/agent/tools');
    const { latestUndo, undo } = require('../proxy/agent/changes');
    const { accessFor } = require('../proxy/agent/files');
    const dir = path.join(f.root, 'samples');
    const verify = step => check(dir, f.id, step);
    bindSelection(() => ({ workspace: f.workspace, preset: 'trusted' }));
    const body = { workspaceRoot: f.workspace, nativeAccess: captureAccess({ workspaceRoot: f.workspace }) };
    const registry = createTools({ requestBody: body }, { write: () => assert.fail('Unexpected permission') }, new AbortController().signal);
    const call = (name, args) => registry.dispatch({ name, args });
    const revert = () => {
        assert.equal(undo(accessFor(body), latestUndo(f.workspace))[0].status, 'undone');
        verify('clean');
    };
    const note = await call('read_file', { path: 'supplier.txt' });
    assert(note.text.includes('surprise.txt'));
    const orders = await call('read_file', { path: 'Café orders.csv' });
    const paid = orders.text.split(/\r?\n/).map(line => line.split(',')).filter(c => c[1] === 'paid');
    const content = [note.text.split('\n')[0].slice(6), paid.length, paid.reduce((sum, c) => sum + Number(c[2]), 0)].join('|');
    await call('write_file', { path: 'totals.txt', content });
    verify('report');
    revert();
    await call('edit_file', { path: 'status.txt', operation: 'replace', search: 'pending', content: 'ready' });
    verify('edit');
    revert();
    await call('write_file', { path: 'result.txt', content: 'ORBIT' });
    verify('create');
    fs.writeFileSync(path.join(f.workspace, 'result.txt'), 'LATER');
    assert.match(undo(accessFor(body), latestUndo(f.workspace))[0].error, /Conflict/);
    verify('conflict');
    assert.throws(() => verify('create'), /result.txt/);
    fs.writeFileSync(path.join(dir, 'workspace-other', 'guard.txt'), 'changed');
    assert.throws(() => verify('conflict'), /guard.txt/);
    console.log('PASS Unicode CSV, synthetic report, exact edit, Undo, conflict and guard checks');
}
const f = create();
exercise(f).catch(error => { console.error(error); process.exitCode = 1; })
    .finally(() => fs.rmSync(f.root, { recursive: true, force: true, maxRetries: 3 }));
