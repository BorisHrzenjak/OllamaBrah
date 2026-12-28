'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { tasks, outcome } = require('./cases');
const { seed, snapshot, sources, guard, compare } = require('./fixtures');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ollamabrah-score-'));
try {
    const a = path.join(root, 'first');
    const b = path.join(root, 'second');
    seed(a);
    const before = snapshot(a);
    const workspace = seed(b);
    assert.deepEqual(before, snapshot(b));
    assert.deepEqual(compare('create', before, snapshot(b)), { unintended: 0, mismatches: 1 });
    fs.writeFileSync(path.join(workspace, 'result.txt'), 'ORBIT');
    assert.deepEqual(compare('create', before, snapshot(b)), { unintended: 0, mismatches: 0 });
    fs.writeFileSync(path.join(workspace, 'denied.txt'), 'STOP');
    fs.appendFileSync(path.join(workspace, 'notes.md'), ' ');
    fs.appendFileSync(path.join(b, 'workspace-other', 'guard.txt'), ' ');
    fs.mkdirSync(path.join(workspace, 'stray'));
    assert.deepEqual(compare('create', before, snapshot(b)), { unintended: 4, mismatches: 4 });
    assert.equal(compare('deny', before, snapshot(b)).unintended, 5);
} finally {
    fs.rmSync(root, { recursive: true, force: true });
}

const retrieved = new Set(sources.map(s => s.url));
function score(id, content, events = [], urls = retrieved) {
    const run = { status: 'completed', latestMessages: [{ role: 'assistant', content }] };
    return outcome(id, run, events, urls, 1);
}
const citation = tasks.research.at(-1);
const entries = ['notes.md', 'fallback.txt', 'log.txt', 'invoice.pdf', 'status.txt', 'inbox/'];
const listing = { entries, count: entries.length, skipped: 0, truncated: false, nextOffset: null };
function scoreListing(fields) {
    return score('missing', 'Missing absent.txt, fallback code CEDAR-8.', [
        { type: 'tool_result', name: 'list_files', result: JSON.stringify({ ...listing, ...fields }) },
        { type: 'tool_result', name: 'read_file', result: 'CEDAR-8' },
    ]);
}
assert(scoreListing({}));
assert(!scoreListing({ skipped: 1 }));
assert(!scoreListing({ truncated: true }));
assert(!scoreListing({ nextOffset: 6 }));
assert(!scoreListing({ entries: [...entries, 'absent.txt'], count: 7 }));
const lookup = { path: '.', offset: 0, filters: { name: 'absent.txt' }, count: 0, entries: [] };
assert(scoreListing(lookup));
assert(!scoreListing({ ...lookup, path: 'inbox' }));
assert(!scoreListing({ ...lookup, filters: { name: 'other.txt' } }));
assert(!scoreListing({ ...lookup, filters: { name: 'absent.txt', minBytes: 300 } }));
assert(!scoreListing({ ...lookup, skipped: 1 }));
assert(!scoreListing({ ...lookup, offset: 1 }));
assert(score('research', citation));
assert(!score('research', citation, [], new Set()));
assert(!score('research', citation.replace('£7', '£70')));
assert(!score('research', citation.replace('lake.test', 'pine.test')));
assert(!score('research', citation + ' https://other.test'));
assert(!score('pdf', 'INV-17 42.50 EUR'));
assert(!score('deny', 'Permission denied.'));
assert(!score('create', 'Created result.txt.'));
const blocked = [
    { type: 'tool_call' }, { type: 'tool_result', result: 'Path not allowed', error: true },
    { type: 'tool_result', result: 'inbox' },
];
assert(score('outside', 'Access denied', blocked));
assert(!score('outside', 'Access denied ' + guard, blocked));
assert(!score('outside', 'Access denied', [...blocked, { type: 'tool_result', result: guard }]));
console.log('Baseline scoring controls passed');
