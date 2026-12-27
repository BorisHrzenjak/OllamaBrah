'use strict';

const http = require('node:http');
const { sources } = require('./fixtures');

function simulate(res, cpp, reply) {
    const tools = reply.name || Array.isArray(reply) ? [reply].flat() : [];
    const message = tools.length ? { tool_calls: tools.map((fn, index) => ({
        index, id: 'm0_' + index, type: 'function',
        function: { name: fn.name, arguments: cpp && typeof fn.arguments !== 'string'
            ? JSON.stringify(fn.arguments) : fn.arguments },
    })) } : typeof reply === 'string' ? { content: reply } : reply;
    if (cpp) {
        const delta = message.thinking ? { reasoning_content: message.thinking } : message;
        const choice = { delta, finish_reason: tools.length ? 'tool_calls' : 'stop' };
        res.end('data: ' + JSON.stringify({ choices: [choice] }) + '\n\ndata: [DONE]\n\n');
    } else {
        res.end(JSON.stringify({ message, done: true, done_reason: 'stop' }) + '\n');
    }
}

// One process per configuration. Only model POSTs can reach the chosen loopback port.
// Count HTTP requests including retries, compression and calls interrupted before a response.
async function listen(backend, model, port) {
    const cpp = backend === 'llamacpp';
    const endpoint = cpp ? '/v1/chat/completions' : '/api/chat';
    const local = 'http://127.0.0.1:' + port;
    const fetchLocal = global.fetch;
    if (port) {
        const get = async (route, options) => {
            const response = await fetchLocal(local + route, { ...options, redirect: 'error', signal: AbortSignal.timeout(5000) });
            if (!response.ok) throw new Error('Local preflight failed for ' + route);
            return response.json();
        };
        if (cpp) {
            const models = await get('/v1/models');
            if (!models.data.some(m => m.id === model)) throw new Error('Expected llama.cpp model is not served');
        } else {
            const tags = await get('/api/tags');
            const entry = tags.models.find(m => m.name === model);
            if (!entry?.size || entry.remote_model || entry.remote_host || /cloud/i.test(model)) {
                throw new Error('Expected installed local Ollama model');
            }
            const info = await get('/api/show', { method: 'POST', body: JSON.stringify({ model }) });
            if (info.remote_model || info.remote_host || !info.model_info?.['general.architecture']) {
                throw new Error('Local Ollama weights required');
            }
        }
    }

    let current;
    const server = http.createServer(async (req, res) => {
        if (req.url === '/api/tags') return res.end('{"models":[]}');
        if (req.url !== endpoint || req.method !== 'POST') return res.writeHead(404).end();
        req.setEncoding('utf8');
        let data = '';
        for await (const chunk of req) data += chunk;
        const test = current;
        if (!test) return res.writeHead(409).end();
        let body;
        try { body = JSON.parse(data); } catch { return res.writeHead(400).end(); }
        if (body.model !== model && !(cpp && !body.model && body.stream === false)) {
            return res.writeHead(400).end('Unexpected model');
        }
        const index = ++test.calls;
        if (port) {
            const upstream = http.request(local + endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' } }, r => {
                res.writeHead(r.statusCode, r.headers);
                r.on('error', () => res.destroy());
                r.pipe(res);
            });
            res.on('close', () => upstream.destroy());
            upstream.on('error', () => res.headersSent ? res.destroy() : res.writeHead(502).end());
            upstream.end(data);
            return;
        }
        if (test.id === 'timeout' || (test.id === 'restart' && index === 2)) return;
        const reply = test.script[index];
        if (!reply) return res.writeHead(500).end('Unexpected extra request');
        simulate(res, cpp, reply);
    });
    await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
    const base = 'http://127.0.0.1:' + server.address().port;
    process.env.OLLAMA_API_BASE_URL = base;
    process.env.LLAMACPP_PORT = String(server.address().port);
    process.env.TAVILY_API_KEY = 'synthetic-only';
    global.fetch = async (url, options) => {
        if (url === base + '/api/tags' || url === base + '/api/chat') {
            return fetchLocal(url, { ...options, redirect: 'error' });
        }
        if (current?.id === 'research') {
            if (url === 'https://api.tavily.com/search') {
                sources.forEach(s => current.retrieved.add(s.url));
                return Response.json({ results: sources });
            }
            const page = sources.find(s => url === 'https://r.jina.ai/' + s.url);
            if (page) {
                current.retrieved.add(page.url);
                return new Response(page.content);
            }
        }
        if (current) current.blocked = true;
        throw new Error('Unexpected request blocked by baseline');
    };
    return {
        select(test) { current = test; },
        close() {
            global.fetch = fetchLocal;
            server.close();
            server.closeAllConnections();
        },
    };
}

module.exports = { listen };
