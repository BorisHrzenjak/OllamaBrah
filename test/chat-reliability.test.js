'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const ChatStream = require('../renderer/chat-stream');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ollamabrah-chat-'));
process.env.USER_DATA_PATH = root;
process.env.OLLAMA_CHAT_INACTIVITY_TIMEOUT_MS = '150';
process.env.OLLAMA_CHAT_FIRST_TOKEN_TIMEOUT_MS = '500';

const requests = [];
const disconnected = new Set();
const mock = http.createServer(async (req, res) => {
    if (req.url === '/api/tags') return res.end('{"models":[]}');
    if (req.url === '/api/ps') return res.end('{"models":[{"name":"local","context_length":65536}]}');
    let body = '';
    req.setEncoding('utf8');
    for await (const chunk of req) body += chunk;
    const input = JSON.parse(body);
    requests.push(input);
    res.on('close', () => disconnected.add(input.model));
    const send = message => res.write(JSON.stringify({ message, done: false }) + '\n');
    const end = () => res.end('{"done":true,"eval_count":9}');
    const math = expression => ({ function: { name: 'math', arguments: { expression } } });
    if (req.url === '/v1/chat/completions') {
        res.write('data: {"choices":[{"delta":{"reasoning_content":"plan"}}]}\n\n');
        res.write('data: {"choices":[{"delta":{"content":"reply"},"finish_reason":"stop"}]}\n\n');
        res.write('data: {"choices":[],"usage":{"prompt_tokens":12,"completion_tokens":8}}\n\n');
        return res.end('data: [DONE]');
    }
    switch (input.model) {
        case 'stall':
        case 'cancel':
        case 'agent-cancel':
            send({ content: 'partial' });
            return;
        case 'cold':
            return;
        case 'cut':
            send({ content: 'partial' });
            return res.end();
        case 'failure':
            send({ content: 'partial' });
            return res.end('{"error":"runner stopped"}');
        case 'broken':
            return res.end('invalid json\n');
        case 'loop':
            if (input.tools.length) send({ tool_calls: [math('7*6')] });
            else send({ content: '42' });
            return end();
        case 'multiple':
            send({ tool_calls: [math('2+2')] });
            send({ tool_calls: [math('3+3')] });
            return end();
        case 'reason':
            if (input.think) send({ thinking: 'reasoning' });
            else send({ content: 'answer' });
            return end();
        default: {
            const bytes = Buffer.from('{"message":{"content":"ž🎵"}}\n');
            const split = bytes.indexOf(Buffer.from('🎵')) + 1;
            res.write(bytes.subarray(0, split));
            await delay(5);
            res.write(bytes.subarray(split));
            return end();
        }
    }
});

async function listen(server) {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    return 'http://127.0.0.1:' + server.address().port;
}

async function until(test) {
    for (let i = 0; i < 200; i++) {
        if (test()) return;
        await delay(10);
    }
    assert.fail('Timed out waiting for ' + test);
}

(async () => {
    let proxy;
    try {
        process.env.OLLAMA_API_BASE_URL = await listen(mock);
        process.env.LLAMACPP_PORT = String(mock.address().port);
        const { app } = require('../proxy/router');
        const { callOllamaWithTools, getModelContextLimit, streamLlamaCppChat } = require('../proxy/llm');
        const { buildAgentModelRequestBody } = require('../proxy/agent-diagnostics');
        const { startAgentRun, cancelActiveRun, isRunActive, getRun } = require('../proxy/agent-run-manager');
        const { readRunEvents } = require('../proxy/agent-runs');
        proxy = http.createServer(app);
        const base = await listen(proxy);
        const messages = [{ role: 'user', content: 'hello 🎵' }];
        const chat = model => fetch(base + '/proxy/api/chat', {
            method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8' },
            body: JSON.stringify({ model, messages, _webSearch: false, think: false }),
        });
        assert.equal(await getModelContextLimit('local'), 65536);
        const chunks = [];
        const terminal = await ChatStream.read((await chat('local')).body, c => chunks.push(c));
        assert.equal(terminal.eval_count, 9);
        assert.equal(chunks.find(c => c.message).message.content, 'ž🎵');
        assert.equal(chunks.filter(c => c.done).length, 1);
        assert(!('_webSearch' in requests[0]));
        assert.deepEqual(requests[0].messages, messages);
        assert.equal(requests[0].stream, true);
        assert.equal((await chat('cold')).status, 504);
        for (const [model, pattern] of [
            ['failure', /runner stopped/], ['cut', /before the reply/],
            ['broken', /Invalid JSON/], ['stall', /timed out/],
        ]) {
            await assert.rejects(ChatStream.read((await chat(model)).body, () => {}), pattern);
        }
        const response = await chat('cancel');
        await response.body.cancel();
        await until(() => disconnected.has('cancel'));
        assert.equal((await chat('local')).status, 200);
        assert.equal(ChatStream.needsBrief(0.1, 25, 0), false);
        assert.equal(ChatStream.needsBrief(0.7, 12, 10), false);
        assert.equal(ChatStream.needsBrief(0.7, 16, 10), true);
        assert.equal(ChatStream.answer('<think>old</think> final'), 'final');
        assert.equal(ChatStream.answer('<think>unfinished'), '');
        const history = [...messages, { role: 'assistant', content: 'failure', metadata: { failed: true } },
            { role: 'assistant', content: '<think>only</think>' }, { role: 'assistant', content: '[Error: 500]' }];
        assert.deepEqual(ChatStream.promptMessages(history), messages);

        await assert.rejects(callOllamaWithTools(messages, [], 'cut'), /before the reply/);
        const multi = await callOllamaWithTools(messages, [], 'multiple');
        assert.deepEqual(multi.message.tool_calls.map(tc => tc.function.arguments.expression), ['2+2', '3+3']);
        const output = new (require('node:stream').PassThrough)();
        output.setHeader = () => {};
        let rawOutput = '';
        output.on('data', data => { rawOutput += data; });
        await streamLlamaCppChat(output, { model: 'local', messages }, 'fixture', { sourcesBlock: 'sources' });
        const records = rawOutput.trim().split('\n').map(line => JSON.parse(line));
        assert.equal(records.at(-1).eval_count, 8);
        assert.equal(records.at(-1).prompt_eval_count, 12);
        assert.equal(records.at(-2).message.content, 'sources');
        assert.equal(records.filter(c => c.done).length, 1);
        assert.equal(records.find(c => c.message?.thinking)?.message.thinking, 'plan');
        const prior = { role: 'assistant', content: '', tool_calls: [{ id: 'tc', function: { name: 'math', arguments: '{}' } }] };
        const cpp = buildAgentModelRequestBody({ backend: 'llamacpp', messages: [prior, { role: 'tool', tool_call_id: 'tc', content: '42' }] });
        assert.deepEqual(cpp.messages[0], prior);
        assert.equal(cpp.chat_template_kwargs.enable_thinking, false);

        const run = model => startAgentRun({
            model, messages, _researchPolicy: 'off', _memoryPolicy: 'off',
            maxComputeSteps: 5, think: true, options: { num_predict: 512 },
        });
        // This fixture exercises legacy math, which is not a native file or PC tool.
        process.env.OLLAMABRAH_AGENT = 'legacy';
        const loop = run('loop');
        delete process.env.OLLAMABRAH_AGENT;
        assert.equal(loop.implementation, 'legacy');
        await until(() => !isRunActive(loop.id));
        const calls = requests.filter(r => r.model === 'loop');
        assert.equal(getRun(loop.id).status, 'completed');
        assert.equal(getRun(loop.id).latestMessages.at(-1).content, '42');
        assert.equal(readRunEvents(loop.id).filter(e => e.type === 'tool_call').length, 1);
        assert.equal(calls.length, 3);
        assert(!calls[0].tools.some(t => t.function.name === 'webSearch'));
        assert.equal(calls[1].messages.at(-1).tool_name, 'math');
        assert.equal(calls[2].tools.length, 0);
        const direct = run('loop');
        await until(() => !isRunActive(direct.id));
        assert.equal(direct.implementation, 'native');
        assert.equal(getRun(direct.id).latestMessages.at(-1).content, '42');
        assert.equal(readRunEvents(direct.id).filter(e => e.type === 'tool_call').length, 0);
        const retry = run('reason');
        await until(() => !isRunActive(retry.id));
        assert.equal(getRun(retry.id).latestMessages.at(-1).content, 'answer');
        assert.deepEqual(requests.filter(r => r.model === 'reason').map(r => [r.think, r.options.num_predict]),
            [[true, 512], [false, 512]]);
        const cancelled = run('agent-cancel');
        await until(() => requests.some(r => r.model === 'agent-cancel'));
        cancelActiveRun(cancelled.id);
        await until(() => disconnected.has('agent-cancel') && !isRunActive(cancelled.id));
        assert.equal(getRun(cancelled.id).status, 'cancelled');
        console.log('chat-reliability: ok');
    } finally {
        for (const server of [proxy, mock]) {
            server?.closeAllConnections();
            server?.close();
        }
        fs.rmSync(root, { recursive: true, force: true });
    }
})().catch(err => { console.error(err); process.exitCode = 1; });
