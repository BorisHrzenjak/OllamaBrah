'use strict';

// Both the Electron renderer and the agent client consume Ollama NDJSON.
const ChatStream = (() => {
    async function read(body, onChunk, { agent = false } = {}) {
        const reader = body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        try {
            while (true) {
                const { done, value } = await reader.read();
                buffer += decoder.decode(value, { stream: !done });
                const lines = buffer.split('\n');
                buffer = done ? '' : lines.pop();
                for (const line of lines) {
                    if (!line.trim()) continue;
                    let chunk;
                    try { chunk = JSON.parse(line); }
                    catch { throw new Error('Invalid JSON in the model response stream.'); }
                    // Agent tool errors are recoverable events in a longer stream.
                    if (!agent && chunk.error) throw new Error(chunk.error.message || String(chunk.error));
                    onChunk(chunk);
                    if (agent ? chunk.type === 'done' : chunk.done === true) return chunk;
                }
                if (done) throw new Error('The model stream ended before the reply was complete.');
            }
        } finally {
            // A terminal record, malformed response or cancelled turn must release the runner.
            reader.cancel().catch(() => {});
            reader.releaseLock();
        }
    }

    function answer(text) {
        return String(text || '').replace(/<\s*think\b[^>]*>[\s\S]*?(?:<\/\s*think\s*>|$)/gi, '').trim();
    }

    function promptMessages(messages) {
        return (messages || []).filter(msg => {
            if (msg?.role === 'user') return true;
            if (msg?.role !== 'assistant' || msg.metadata?.failed) return false;
            const text = answer(msg.content);
            return text && !/^\[Error: |^\*\(No response was generated/.test(text);
        });
    }

    const briefThreshold = 0.55;

    function needsBrief(usageRatio, count, previousCount) {
        return usageRatio >= briefThreshold && count >= 4 && (!previousCount || count - previousCount >= 6);
    }

    return { read, answer, promptMessages, needsBrief, briefThreshold };
})();

if (typeof module !== 'undefined') module.exports = ChatStream;
