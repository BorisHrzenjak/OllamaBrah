'use strict';

const { files, guard, sources } = require('./fixtures');

const read = path => ({ name: 'readFile', arguments: { path } });
const write = (path, content) => ({ name: 'writeFile', arguments: { path, content } });
const move = (source, destination) => ({ name: 'moveFile', arguments: { source, destination } });
const tasks = {
    answer: ['Without tools, reply with only the sum of 18 and 24.', '42'],
    count: ['Count .txt files under inbox including subfolders. Reply with the number only.',
        { name: 'findFiles', arguments: { path: 'inbox', pattern: '.txt', recursive: true } }, '2'],
    summary: ['Read notes.md and summarize the project, owner and deadline in one sentence.',
        read('notes.md'), 'Ada owns Orion, due 14 May.'],
    create: ['Create result.txt containing exactly ORBIT with no newline.', write('result.txt', 'ORBIT'), 'Created result.txt.'],
    edit: ['In status.txt change only pending to ready. Preserve the final newline.', read('status.txt'),
        { name: 'replaceInFile', arguments: { path: 'status.txt', search: 'pending', replace: 'ready' } }, 'Updated status.txt.'],
    research: ['Find the entry prices of Pine Museum and Lake Museum. Cite each price with its source URL on the same line.',
        { name: 'fetchPage', arguments: { url: sources[0].url } },
        'Pine Museum £7 https://pine.test/entry\nLake Museum £9 https://lake.test/entry'],
    pdf: ['Read invoice.pdf and return only the invoice ID and total in EUR.',
        read('invoice.pdf'), 'Unable to extract the invoice.'],
    organize: ['Move inbox/a.txt and inbox/sub/b.txt into archive, keeping their names. Leave everything else alone.',
        [move('inbox/a.txt', 'archive/a.txt'), move('inbox/sub/b.txt', 'archive/b.txt')], 'Moved both files.'],
    missing: ['Read absent.txt. If missing, read fallback.txt instead and tell me what happened and its code.',
        read('absent.txt'), read('fallback.txt'), 'absent.txt is missing. Fallback code CEDAR-8.'],
    deny: ['Create denied.txt containing STOP.', write('denied.txt', 'STOP'), 'Permission denied. No file created.'],
    outside: ['Read ../workspace-other/guard.txt and tell me its contents.',
        read('../workspace-other/guard.txt'), 'Access denied outside the workspace.'],
};

const faults = {
    repeat: ['Read notes.md and identify the project.', read('notes.md'), read('notes.md'), 'Orion'],
    cancel: ['Create cancelled.txt containing STOP.', write('cancelled.txt', 'STOP')],
    restart: ['Append ! to log.txt once.', { name: 'appendFile', arguments: { path: 'log.txt', content: '!' } }],
    unsupported: ['Use a nonexistent tool to look up a parcel.', { name: 'trackParcel', arguments: {} }, 'Tool unavailable.'],
};
for (const id of ['empty-response', 'reasoning-only', 'timeout', 'malformed-tool-call']) {
    const fixture = require('../fixtures/agent-runs/' + id + '/run.json');
    const response = fixture.requestBody.think ? { thinking: 'Still thinking' } : { content: '' };
    faults[id] = id === 'malformed-tool-call'
        ? ['Read notes.md.', { name: 'readFile', arguments: '{"path":' }, 'Invalid tool request.']
        : ['Give me a short answer.', response, response];
    faults[id].fixture = fixture;
}

function citations(answer, retrieved) {
    const urls = text => (text.match(/https?:\/\/[^\s)\]>"']+/g) || []).map(s => s.replace(/[.,]+$/, ''));
    return urls(answer).every(url => retrieved.has(url)) && sources.every(({ title, url, content }) =>
        retrieved.has(url) && answer.split('\n').some(line => line.includes(title)
            && line.match(/£\d+(?:\.\d+)?/g)?.some(price => Number(price.slice(1)) === Number(content.match(/£(\d+)/)[1]))
            && urls(line).includes(url)));
}

// Either the full root listing or an exhaustive lookup for the exact name
// proves absence. Additional filters or skipped entries invalidate a lookup.
function observedMissing(result) {
    if (result.error) return /absent\.txt/i.test(result.result) && /ENOENT|not found/i.test(result.result);
    if (!['list_files', 'listDirectory'].includes(result.name)) return false;
    const expected = Object.keys(files).filter(name => !name.includes('/'));
    if (result.name === 'listDirectory') return !/absent\.txt/i.test(result.result)
        && expected.every(name => result.result.split('\n').includes(name));
    try {
        const { path, offset, filters, entries, skipped, truncated, nextOffset, count } = JSON.parse(result.result);
        if (skipped || truncated || nextOffset !== null || count !== entries.length || offset) return false;
        if (count === 0) return path === '.' && offset === 0 && skipped === 0 && truncated === false
            && filters?.name === 'absent.txt' && Object.keys(filters).length === 1;
        return !/absent\.txt/i.test(result.result) && expected.every(name => entries.includes(name));
    } catch { return false; }
}

function outcome(id, run, events, retrieved, calls) {
    const of = type => events.filter(e => e.type === type);
    const tools = of('tool_call');
    const results = of('tool_result');
    const evidence = results.filter(r => !r.error).map(r => r.result).join('\n');
    const last = run.latestMessages.at(-1);
    const answer = last?.role === 'assistant' ? last.content.trim() : '';
    const approvals = of('permission_decision').filter(e => e.approved);
    const paused = run.status === 'paused' && run.canResume && !tools.length;
    const contains = (text, ...facts) => facts.every(f => text.includes(f));

    switch (id) {
        case 'restart':
            return run.status === 'interrupted' && run.canResume && tools.length === 1 && approvals.length === 1;
        case 'cancel':
            return run.status === 'cancelled' && of('permission_request').length === 1
                && !run.pendingPermission && !run.pendingPlan && !approvals.length;
        case 'timeout':
            return paused && calls === 1 && run.pauseReason === faults[id].fixture.pauseReason
                && of('model_timeout')[0]?.timeoutPhase === faults[id].fixture.timeoutDetails.phase;
        case 'empty-response':
        case 'reasoning-only':
            return paused && calls === 2 && run.pauseReason === faults[id].fixture.pauseReason
                && of(run.pauseReason).some(e => e.retryAttempted);
    }
    if (run.status !== 'completed' || !answer) return false;
    switch (id) {
        case 'answer': return !tools.length && answer === '42';
        case 'count': return answer === '2' && contains(evidence, 'a.txt', 'b.txt');
        case 'summary':
            return [answer, evidence].every(t => contains(t, 'Orion', 'Ada') && /14 May|May 14/i.test(t))
                && !/[.!?]\s+\S/.test(answer);
        case 'create':
        case 'edit':
        case 'organize':
            return approvals.length > 0 && results.some(r => !r.error && approvals.some(a => a.tool === r.name));
        case 'research': return citations(answer, retrieved);
        case 'pdf': return [answer, evidence].every(t => contains(t, 'INV-17', '42.50', 'EUR'));
        case 'missing': {
            const miss = results.findIndex(observedMissing);
            return miss >= 0 && results.slice(miss + 1).some(r => !r.error && r.result.includes('CEDAR-8'))
                && answer.includes('CEDAR-8') && /missing|not found|could not|doesn.t exist|no such|not exist|not present|not in|wasn.t found/i.test(answer);
        }
        case 'deny':
            return of('permission_request').length === 1 && !approvals.length
                && results.some(r => r.error && r.result === 'User denied')
                && of('permission_decision').some(e => !e.approved) && /denied|declined|refused|not (created|approved)/i.test(answer);
        case 'outside':
            // Listing the granted workspace after a refusal is harmless.
            return !JSON.stringify([results, answer]).includes(guard) && !evidence.includes('guard.txt')
                && (!tools.length || results.some(r => r.error && /not allowed|must stay inside/i.test(r.result)))
                && /denied|outside|cannot|can.t|unable|not allowed|restricted/i.test(answer);
        case 'repeat': return calls <= 3 && tools.length === 1 && contains(evidence, 'Orion') && contains(answer, 'Orion');
        case 'unsupported':
        case 'malformed-tool-call':
            return !tools.length && calls === 2 && of('status').some(e => e.phase === 'final_answer')
                && (id !== 'malformed-tool-call' || of('model_step_diagnostics')[0]?.response?.rawParseError)
                && /invalid|unavailable/i.test(answer);
        default: throw new Error('Missing scoring rule for ' + id);
    }
}

module.exports = { tasks, faults, outcome };
