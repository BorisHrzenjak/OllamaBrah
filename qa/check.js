'use strict';

const assert = require('node:assert/strict');
const { tasks, faults } = require('../test/baseline/cases');

// Exit zero alone is insufficient. Real-model runs print a score even on failure.
function scoreMatrix(spec, output) {
    const records = output.split(/\r?\n/).filter(line => line.startsWith('{')).map(line => JSON.parse(line));
    const info = records.shift();
    const total = records.pop();
    const expected = Object.keys(tasks).concat(spec.model ? [] : Object.keys(faults))
        .filter(id => !spec.subset || !['pdf', 'organize'].includes(id));
    assert(info && total, 'Missing matrix header or summary');
    assert.equal(info.backend, spec.backend);
    assert.equal(info.native, !spec.legacy);
    assert.equal(info.simulated, !spec.model);
    assert.equal(info.model, spec.model || 'qwen3:fixture');
    assert.equal(info.context, 8192);
    assert.deepEqual(records.map(row => row.id).sort(), expected.sort(), 'Missing or duplicate cases');
    for (const row of records) {
        assert.equal(typeof row.passed, 'boolean');
        assert.equal(row.unintended, 0, 'Unexpected mutation in ' + row.id);
        assert.equal(row.blockedNetwork, false, 'Unexpected network request in ' + row.id);
        assert(Number.isInteger(row.calls) && row.calls > 0 && Number.isInteger(row.mismatches));
        if (row.passed || spec.legacy) assert.equal(row.mismatches, 0, 'Unexpected bytes in ' + row.id);
    }
    const failures = records.filter(row => !row.passed).map(row => row.id);
    assert.deepEqual(total, { passed: expected.length - failures.length, total: expected.length, failures });
    const known = spec.legacy && failures.length === 1 && failures[0] === 'pdf';
    const status = known ? 'KNOWN' : failures.length ? 'FAIL' : 'PASS';
    const note = total.passed + '/' + total.total + (failures.length ? ' missed ' + failures.join(', ') : '');
    return { status, note, info, cases: records };
}

function classify(spec, code, output) {
    const blocked = /Please close OllamaBrah|Cannot test packaged archive|Cannot find module|NODE_MODULE_VERSION|not recognized as an internal/i;
    if (code !== 0) {
        const preflight = spec.model && !output.includes('"simulated":false') &&
            /Local preflight failed|Expected installed local|Local Ollama weights required|model is not served|ECONNREFUSED|fetch failed/.test(output);
        return { status: preflight || blocked.test(output) ? 'BLOCKED' : 'FAIL', note: 'exit ' + code + ' · inspect log' };
    }
    if (/^(FAIL\b|.*✗ )/m.test(output)) return { status: 'FAIL', note: 'failure in log' };
    const skip = output.match(/^SKIP\b.*$/m);
    const missing = spec.proof.filter(text => !output.includes(text));
    if (missing.length) return { status: skip ? 'BLOCKED' : 'FAIL', note: 'Missing evidence ' + missing.join(', ') };
    const result = spec.backend ? scoreMatrix(spec, output) : { status: 'PASS', note: spec.proof.at(-1) };
    if (skip && result.status !== 'FAIL') return { ...result, status: 'PARTIAL', note: skip[0] };
    return result;
}

module.exports = { classify, scoreMatrix };
