'use strict';

const {
    buildAgentModelRequestBody, buildModelStepDiagnostics, buildModelCallErrorDiagnostics, extractResponseDetails,
} = require('../agent-diagnostics');

// Keep provider wire formats out of the execution loop. The original clients own
// loading, endpoints, NDJSON/SSE assembly, timeouts and cancellation.
function createModel(body, clients) {
    const { model, backend = 'ollama', options = {}, think = false, modelTimeouts } = body;
    const cpp = backend === 'llamacpp';
    const call = cpp ? clients.callLlamaCppWithTools : clients.callOllamaWithTools;

    async function prepare() {
        if (!model || !['ollama', 'llamacpp'].includes(backend)) throw new Error('Select a supported model and backend.');
        return cpp ? clients.loadLlama(body._path) : Number(options.num_ctx) || clients.getModelContextLimit(model);
    }

    async function generate(messages, tools, step, retry, signal, emit) {
        const requestBody = buildAgentModelRequestBody({ model, backend, messages, tools, options, think: !retry && think });
        const started = Date.now();
        const diagnostic = () => ({ model, backend, step, requestBody, elapsedMs: Date.now() - started });
        let response;
        let pending = '';
        let last = 0;
        let hidden = false;
        const flush = () => {
            if (pending) emit({ type: 'content', text: pending, streaming: true });
            pending = '';
            last = Date.now();
        };
        try {
            response = await call(messages, tools, model, {
                requestBody, signal, timeouts: modelTimeouts, strict: true,
                onStream(delta) {
                    if (signal.aborted || delta.type !== 'content_delta') return;
                    pending += delta.text;
                    // Some templates put reasoning tags in the content channel.
                    if (pending.includes('<')) hidden = true;
                    if (!hidden && Date.now() - last >= 80) flush();
                },
            });
        } catch (error) {
            emit(buildModelCallErrorDiagnostics({ ...diagnostic(), error }));
            throw error;
        }
        signal.throwIfAborted();
        const details = extractResponseDetails(response, backend);
        const usage = cpp ? response.usage : { prompt: response.prompt_eval_count, completion: response.eval_count };
        emit({ ...buildModelStepDiagnostics({ ...diagnostic(), response }), usage });
        const calls = details.toolCalls || [];
        const finish = details.finishReason || details.doneReason;
        const raw = cpp ? response.choices[0].message : response.message;
        const broken = details.rawParseError || (cpp && calls.length && !['stop', 'tool_calls'].includes(finish))
            || (calls.length && [details.finishReason, details.doneReason].some(r => r && !['stop', 'tool_calls'].includes(r)))
            || (finish === 'tool_calls' && !calls.length)
            || new Set(calls.map(c => c?.id)).size !== calls.length
            || Array.from(calls).some((c, i) => {
                const args = raw.tool_calls[i]?.function?.arguments;
                return typeof c?.name !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(c.name)
                    || !(typeof args === 'string' ? args.trim() : args && typeof args === 'object')
                    || !c.args || typeof c.args !== 'object' || Array.isArray(c.args);
            });
        if (!broken && !calls.length && details.content.trim()) {
            if (hidden) pending = pending.replace(/<\s*think\b[^>]*>[\s\S]*?(?:<\/\s*think\s*>|$)/gi, '');
            flush();
        }
        return { calls, broken, finish, content: details.content, reasoning: !!details.thinking.trim() };
    }

    function pair({ calls, content }, results) {
        const tool_calls = calls.map(({ id, name, args }, index) => cpp
            ? { id, type: 'function', function: { name, arguments: JSON.stringify(args) } }
            : { function: { index, name, arguments: args } });
        const replies = calls.map(({ id, name }, i) => ({
            role: 'tool', ...(cpp ? { tool_call_id: id } : { tool_name: name }), content: results[i],
        }));
        return [{ role: 'assistant', content, tool_calls }, ...replies];
    }

    return { prepare, generate, pair };
}

module.exports = { createModel };
