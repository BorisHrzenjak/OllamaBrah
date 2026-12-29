document.addEventListener('DOMContentLoaded', async () => {
    // ─── Electron / Chrome API Shim ──────────────────────────────────────────
    const isElectron = typeof window.electronAPI !== 'undefined';
    let appBuildInfo = null;
    let chrome;
    if (isElectron) {
        appBuildInfo = await window.electronAPI.getAppBuildInfo().catch(() => null);
        window._appVersion = appBuildInfo?.appVersion || await window.electronAPI.getAppVersion();
        chrome = {
            storage: {
                local: {
                    get: async (keys, callback) => {
                        let result;
                        if (keys === null || keys === undefined) {
                            result = await window.electronAPI.store.getAll();
                        } else if (typeof keys === 'string') {
                            const val = await window.electronAPI.store.get(keys, undefined);
                            result = { [keys]: val };
                        } else if (Array.isArray(keys)) {
                            result = {};
                            for (const k of keys) {
                                result[k] = await window.electronAPI.store.get(k, undefined);
                            }
                        } else if (typeof keys === 'object') {
                            result = {};
                            for (const [k, def] of Object.entries(keys)) {
                                const val = await window.electronAPI.store.get(k, undefined);
                                result[k] = val !== undefined ? val : def;
                            }
                        } else {
                            result = {};
                        }
                        if (typeof callback === 'function') { callback(result); return undefined; }
                        return result;
                    },
                    set: async (obj) => {
                        for (const [k, v] of Object.entries(obj)) {
                            await window.electronAPI.store.set(k, v);
                        }
                    },
                    remove: async (keys) => {
                        const arr = Array.isArray(keys) ? keys : [keys];
                        for (const k of arr) {
                            await window.electronAPI.store.delete(k);
                        }
                    }
                }
            },
            runtime: {
                getManifest: () => ({ version: window._appVersion || '1.0.0' }),
                sendMessage: () => {},
                lastError: null
            }
        };
    }
    // ─────────────────────────────────────────────────────────────────────────

    // Set app version from manifest
    const appVersionEl = document.getElementById('appVersion');
    if (appVersionEl && chrome.runtime?.getManifest) {
        appVersionEl.textContent = `v${chrome.runtime.getManifest().version}`;
    }

    // Initialize Lucide icons
    if (typeof lucide !== 'undefined') {
        lucide.createIcons();
    }

    const PROXY_BASE = 'http://localhost:3456';

    const modelNameDisplay = document.getElementById('modelNameDisplay');
    const chatContainer = document.getElementById('chatContainer');
    const messageInput = document.getElementById('messageInput');
    const sendButton = document.getElementById('sendButton');
    const stopButton = document.getElementById('stopButton');
    const loadingIndicator = document.getElementById('loadingIndicator');

    // Ensure loading indicator is hidden on initialization
    if (loadingIndicator) {
        loadingIndicator.style.display = 'none';
    }
    const clearChatButton = document.getElementById('clearChatButton');
    const exportChatButton = document.getElementById('exportChatButton');
    const modelSwitcherButton = document.getElementById('modelSwitcherButton');
    const modelSwitcherDropdown = document.getElementById('modelSwitcherDropdown');
    const conversationSidebar = document.getElementById('conversationSidebar');
    const newChatButton = document.getElementById('newChatButton');
    const collapseSidebarButton = document.getElementById('collapseSidebarButton');
    const conversationList = document.getElementById('conversationList');
    const conversationSearchInput = document.getElementById('conversationSearchInput');
    const clearSearchButton = document.getElementById('clearSearchButton');


    // Settings modal elements
    const settingsButton = document.getElementById('settingsButton');
    const settingsModal = document.getElementById('settingsModal');
    const closeSettingsModalButton = document.getElementById('closeSettingsModal');
    const systemPromptInput = document.getElementById('systemPromptInput');
    const saveSystemPromptButton = document.getElementById('saveSystemPromptButton');
    const clearSystemPromptButton = document.getElementById('clearSystemPromptButton');
    const systemPromptTokenCount = document.getElementById('systemPromptTokenCount');
    const inputTokenCount = document.getElementById('inputTokenCount');
    const contextLimitInput = document.getElementById('contextLimitInput');
    const contextLimitInfo = document.getElementById('contextLimitInfo');
    const updateNotificationsToggle = document.getElementById('updateNotificationsToggle');
    const checkForUpdatesButton = document.getElementById('checkForUpdatesButton');
    const checkForUpdatesStatus = document.getElementById('checkForUpdatesStatus');
    const updateNotice = document.getElementById('updateNotice');
    const updateNoticeBody = document.getElementById('updateNoticeBody');
    const updateNoticeStatus = document.getElementById('updateNoticeStatus');
    const updateNoticeDate = document.getElementById('updateNoticeDate');
    const updateNowButton = document.getElementById('updateNowButton');
    const openUpdateReleaseButton = document.getElementById('openUpdateReleaseButton');
    const dismissUpdateNoticeButton = document.getElementById('dismissUpdateNoticeButton');
    const closeUpdateNoticeButton = document.getElementById('closeUpdateNoticeButton');

    const UPDATE_NOTIFICATIONS_KEY = 'updateNotificationsEnabled';
    const DISMISSED_UPDATE_VERSION_KEY = 'dismissedUpdateVersion';
    let activeUpdateReleaseUrl = null;
    let activeUpdateNoticeVersion = null;
    let activeUpdateState = null;
    let dismissedUpdateVersion = null;
    let isUpdateActionPending = false;
    let updateNotificationsEnabled = true;

    // Clear context modal elements
    const clearContextModal = document.getElementById('clearContextModal');

    // Keyboard shortcuts modal elements
    const shortcutsModal = document.getElementById('shortcutsModal');
    const closeShortcutsModalButton = document.getElementById('closeShortcutsModal');
    const closeClearContextModalButton = document.getElementById('closeClearContextModal');
    const cancelClearContextButton = document.getElementById('cancelClearContextButton');
    const confirmClearContextButton = document.getElementById('confirmClearContextButton');

    // Context indicator elements
    const contextIndicator = document.getElementById('contextIndicator');
    const contextIndicatorText = document.getElementById('contextIndicatorText');

    // File upload elements
    const fileButton = document.getElementById('fileButton');
    const fileInput = document.getElementById('fileInput');
    const imagePreviewArea = document.getElementById('imagePreviewArea');
    const dragDropOverlay = document.getElementById('dragDropOverlay');
    const inputArea = document.getElementById('inputArea');
    const micButton = document.getElementById('micButton');
    const webSearchButton = document.getElementById('webSearchButton');
    const chatWorkflowButton = document.getElementById('chatWorkflowButton');
    const agentWorkflowButton = document.getElementById('agentWorkflowButton');


    const CHAT_WORKFLOW_MODE_KEY = 'chatWorkflowMode';
    const AGENT_RESEARCH_MODE_KEY = 'agentResearchMode';
    const AGENT_MEMORY_MODE_KEY = 'agentMemoryMode';
    const AGENT_SKILLS_MODE_KEY = 'agentSkillsMode';
    const AGENT_YOLO_MODE_KEY = 'agentYoloMode';

    // Web search state
    let webSearchEnabled = false;
    let chatWorkflowMode = 'chat';
    let agentResearchMode = 'auto';
    let agentMemoryMode = 'inject';
    let agentSkillsMode = 'auto';
    let agentYoloMode = false;

    // Slash command state
    const SLASH_COMMANDS_KEY = 'slashCommands';
    const SLASH_COMMANDS_INIT_KEY = 'slashCommands_init';
    const DEFAULT_SLASH_COMMANDS = [
        { id: 'translate',  trigger: 'translate',  name: 'Translate',        body: 'Translate the following text to English:\n\n' },
        { id: 'summarize',  trigger: 'summarize',  name: 'Summarize',        body: 'Summarize the following in 3–5 concise bullet points:\n\n' },
        { id: 'fix-code',   trigger: 'fix-code',   name: 'Fix Code',         body: 'Find and fix any bugs in the following code. Explain what was wrong:\n\n' },
        { id: 'explain',    trigger: 'explain',    name: 'Explain',          body: 'Explain the following concept in simple, clear terms:\n\n' },
        { id: 'improve',    trigger: 'improve',    name: 'Improve Writing',  body: 'Improve the writing quality, clarity, and style of the following text:\n\n' },
        { id: 'eli5',       trigger: 'eli5',       name: 'ELI5',             body: "Explain this like I'm 5 years old:\n\n" },
        { id: 'brainstorm', trigger: 'brainstorm', name: 'Brainstorm',       body: 'Brainstorm 5–10 creative ideas for the following:\n\n' },
        { id: 'proofread',  trigger: 'proofread',  name: 'Proofread',        body: 'Proofread the following text for grammar, spelling, and punctuation errors:\n\n' },
    ];
    let slashCommands = [];
    let slashPopupFiltered = [];
    let slashPopupSelectedIndex = -1;
    const slashCommandPopup = document.getElementById('slashCommandPopup');
    let loadedSkills = []; // [{ name, description, builtin }] from proxy
    let pendingSkillName = null; // set when user activates a skill from the slash popup

    // Deep research state
    const deepResearchButton = document.getElementById('deepResearchButton');
    let deepResearchEnabled = false;

    // Agent mode state
    const agentModeButton = document.getElementById('agentModeButton');
    let agentModeEnabled = false;

    // Memory state
    const memoryButton = document.getElementById('memoryButton');
    let memoryEnabled = false;

    function persistWorkflowPreferences() {
        return chrome.storage.local.set({
            webSearchEnabled,
            deepResearchEnabled,
            agentModeEnabled,
            memoryEnabled,
            [CHAT_WORKFLOW_MODE_KEY]: chatWorkflowMode,
            [AGENT_RESEARCH_MODE_KEY]: agentResearchMode,
            [AGENT_MEMORY_MODE_KEY]: agentMemoryMode,
            [AGENT_SKILLS_MODE_KEY]: agentSkillsMode,
            [AGENT_YOLO_MODE_KEY]: agentYoloMode,
        }).catch(err => console.warn('[Workflow] Failed to persist workflow state:', err));
    }

    function formatCapabilityLabel(value) {
        const labels = {
            off: 'Off',
            web: 'Web',
            deep: 'Deep',
            auto: 'Auto',
            inject: 'Inject',
            inject_and_extract: 'Inject + Save',
            manual: 'Manual',
        };
        return labels[value] || value;
    }

    function setChatWebSearchEnabled(enabled, { persist = true } = {}) {
        webSearchEnabled = !!enabled;
        if (webSearchEnabled) deepResearchEnabled = false;
        webSearchButton.classList.toggle('active', webSearchEnabled);
        webSearchButton.title = webSearchEnabled ? 'Web Search: ON' : 'Web Search: OFF';
        deepResearchButton.classList.toggle('active', deepResearchEnabled);
        deepResearchButton.title = deepResearchEnabled ? 'Deep Research: ON' : 'Deep Research: OFF';
        if (persist) persistWorkflowPreferences();
    }

    function setChatDeepResearchEnabled(enabled, { persist = true } = {}) {
        deepResearchEnabled = !!enabled;
        if (deepResearchEnabled) webSearchEnabled = false;
        deepResearchButton.classList.toggle('active', deepResearchEnabled);
        deepResearchButton.title = deepResearchEnabled ? 'Deep Research: ON' : 'Deep Research: OFF';
        webSearchButton.classList.toggle('active', webSearchEnabled);
        webSearchButton.title = webSearchEnabled ? 'Web Search: ON' : 'Web Search: OFF';
        if (persist) persistWorkflowPreferences();
    }

    function setChatMemoryEnabled(enabled, { persist = true } = {}) {
        memoryEnabled = !!enabled;
        memoryButton.classList.toggle('active', memoryEnabled);
        memoryButton.title = memoryEnabled ? 'Memory: ON' : 'Memory: OFF';
        if (persist) persistWorkflowPreferences();
    }

    function setAgentResearchMode(mode, { persist = true } = {}) {
        const allowed = ['off', 'web', 'deep', 'auto'];
        agentResearchMode = allowed.includes(mode) ? mode : 'auto';
        refreshAgentCtrlBtn('agentResearchBtn', 'agentResearchDropdown', 'agentResearchValue', 'research-active', agentResearchMode, 'off');
        if (document.body.classList.contains('native-agent')) {
            const enabled = ['deep', 'web'].includes(agentResearchMode);
            document.getElementById('agentResearchValue').textContent = enabled
                ? (agentResearchMode === 'deep' ? 'Deep' : 'On') : 'Off';
            document.querySelector('#agentResearchDropdown [data-value="off"]').classList.toggle('selected', !enabled);
            document.getElementById('agentResearchBtn').classList.toggle('research-active', enabled);
        }
        if (persist) persistWorkflowPreferences();
    }

    function setAgentMemoryMode(mode, { persist = true } = {}) {
        const allowed = ['off', 'inject', 'inject_and_extract'];
        agentMemoryMode = allowed.includes(mode) ? mode : 'inject';
        refreshAgentCtrlBtn('agentMemoryBtn', 'agentMemoryDropdown', 'agentMemoryValue', 'memory-active', agentMemoryMode, 'off');
        if (persist) persistWorkflowPreferences();
    }

    function setAgentSkillsMode(mode, { persist = true } = {}) {
        const allowed = ['auto', 'manual'];
        agentSkillsMode = allowed.includes(mode) ? mode : 'auto';
        refreshAgentCtrlBtn('agentSkillsBtn', 'agentSkillsDropdown', 'agentSkillsValue', 'skills-active', agentSkillsMode, null);
        if (persist) persistWorkflowPreferences();
    }

    function setAgentYoloMode(enabled, { persist = true } = {}) {
        agentYoloMode = !!enabled;
        const settingsToggle = document.getElementById('agentYoloSettingsToggle');
        if (settingsToggle) settingsToggle.checked = agentYoloMode;
        if (persist) persistWorkflowPreferences();
    }

    function setWorkflowMode(mode, { persist = true } = {}) {
        chatWorkflowMode = mode === 'agent' ? 'agent' : 'chat';
        agentModeEnabled = chatWorkflowMode === 'agent';

        if (inputArea) inputArea.dataset.workflowMode = chatWorkflowMode;

        chatWorkflowButton?.classList.toggle('active', chatWorkflowMode === 'chat');
        agentWorkflowButton?.classList.toggle('active', chatWorkflowMode === 'agent');

        if (conversationSidebar) conversationSidebar.dataset.showRuns = chatWorkflowMode === 'agent' ? 'true' : 'false';
        if (chatWorkflowMode === 'agent') refreshAgentRunHistory();

        messageInput.placeholder = chatWorkflowMode === 'agent'
            ? 'Ask Agent to read, research, or create something…'
            : 'Ask anything...';

        webSearchButton.style.display = chatWorkflowMode === 'chat' ? '' : 'none';
        deepResearchButton.style.display = chatWorkflowMode === 'chat' ? '' : 'none';
        memoryButton.style.display = chatWorkflowMode === 'chat' ? '' : 'none';
        agentModeButton.style.display = 'none';
        agentModeButton.classList.toggle('active', agentModeEnabled);
        agentModeButton.title = agentModeEnabled ? 'Agent Workflow: ON' : 'Agent Workflow: OFF';

        if (persist) persistWorkflowPreferences();
    }

    const agentRunHistoryList = document.getElementById('agentRunHistoryList');
    const agentRunHistoryRefresh = document.getElementById('agentRunHistoryRefresh');
    const agentWorkspacePathEl = document.getElementById('agentWorkspacePath');
    const agentWorkspaceButton = document.getElementById('agentWorkspaceButton');
    const AGENT_WORKSPACE_KEY = 'agentWorkspaceRoot';
    let agentWorkspaceRoot = null;

    function renderAgentWorkspace() {
        if (!agentWorkspacePathEl) return;
        agentWorkspacePathEl.textContent = agentWorkspaceRoot || 'No workspace selected';
        agentWorkspacePathEl.title = agentWorkspaceRoot || 'No workspace selected';
    }

    async function loadAgentWorkspacePreference() {
        try {
            agentWorkspaceRoot = await window.electronAPI?.store?.get(AGENT_WORKSPACE_KEY, null);
        } catch {}
        renderAgentWorkspace();
    }

    async function setAgentWorkspaceRoot(nextPath) {
        agentWorkspaceRoot = nextPath || null;
        renderAgentWorkspace();
        try {
            await window.electronAPI?.store?.set(AGENT_WORKSPACE_KEY, agentWorkspaceRoot);
        } catch {}
    }

    function formatRunTimestamp(ts) {
        if (!ts) return '';
        const d = new Date(ts);
        const now = new Date();
        const diffMs = now - d;
        if (diffMs < 60000) return 'just now';
        if (diffMs < 3600000) return `${Math.floor(diffMs / 60000)}m ago`;
        if (diffMs < 86400000) return `${Math.floor(diffMs / 3600000)}h ago`;
        return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    }

    function getRunLabel(run) {
        const msgs = run.requestBody?.messages || run.latestMessages || [];
        for (let i = msgs.length - 1; i >= 0; i--) {
            if (msgs[i].role === 'user') {
                const text = typeof msgs[i].content === 'string' ? msgs[i].content : '';
                return text.slice(0, 60) || 'Agent run';
            }
        }
        return 'Agent run';
    }

    async function refreshAgentRunHistory() {
        if (!agentRunHistoryList) return;
        try {
            const resp = await fetch(`${PROXY_BASE}/api/agent/runs?limit=20`);
            if (!resp.ok) return;
            const runs = await resp.json();
            if (!runs.length) {
                agentRunHistoryList.innerHTML = '<div class="agent-run-empty">No agent runs yet</div>';
                return;
            }
            agentRunHistoryList.replaceChildren(...runs.map(run => {
                const item = document.createElement('button');
                item.className = 'agent-run-item';
                item.dataset.runId = run.id;
                const health = run.healthStatus || run.status || 'queued';
                item.title = [getRunLabel(run), run.model, health].join(' · ');
                const dot = document.createElement('span');
                dot.className = 'agent-run-status-dot ' + run.status;
                const label = document.createElement('span');
                label.className = 'agent-run-label';
                label.textContent = getRunLabel(run);
                const when = document.createElement('span');
                when.className = 'agent-run-time';
                when.textContent = health.replaceAll('_', ' ') + ' · ' + formatRunTimestamp(run.updatedAt);
                item.append(dot, label, when);
                return item;
            }));
        } catch {
            agentRunHistoryList.innerHTML = '<div class="agent-run-empty">Could not load runs</div>';
        }
    }

    agentRunHistoryList?.addEventListener('click', async (e) => {
        const item = e.target.closest('.agent-run-item');
        if (!item || isStreaming || preparingSend) return;
        const runId = item.dataset.runId;
        if (!runId) return;
        try {
            const response = await fetch(PROXY_BASE + '/api/agent/runs/' + encodeURIComponent(runId));
            if (!response.ok) throw new Error('Run unavailable.');
            const run = await response.json();
            if (isStreaming || preparingSend) return;
            if (run.model && (run.model !== currentModelName || run.backend && run.backend !== currentModelBackend)) {
                alert('Select ' + run.model + ' (' + run.backend + ') to open this conversation.');
                return;
            }
            const data = await loadModelChatState(currentModelName);
            const conversation = data.conversations[run.conversationId];
            if (!conversation) {
                // Older standalone runs have no conversation. Keep their replay
                // separate from the open chat and never save a copy into it.
                const last = run.latestMessages?.findLast(m => m.role === 'assistant' && m.content);
                alert('Run history · ' + run.status + '\n\n' + (last?.content || 'No saved answer.'));
                return;
            }
            if (data.activeConversationId !== run.conversationId) {
                await switchActiveConversation(currentModelName, run.conversationId);
            } else if (conversation.activeAgentRunId) {
                await maybeReconnectActiveAgentRun();
            }
            if (isStreaming || preparingSend) return;
            const latest = await loadModelChatState(currentModelName);
            if (latest.activeConversationId !== run.conversationId) return;
            const messages = latest.conversations[run.conversationId].messages;
            const index = messages.findIndex(m => m.metadata?.agentRunId === runId);
            if (index >= 0 && !runHost(runId)) {
                showFullHistory = true;
                await displayConversationMessages(latest, run.conversationId);
            }
            const host = runHost(runId);
            if (host && run.implementation === 'native' && !messages[index]?.metadata?.nativeActivity) {
                // Native replies saved before M3 did not include output metadata.
                await replayAgentRun(run, { persistResult: true });
                return;
            }
            if (host && (run.implementation === 'native' || !run.canResume)) {
                host.scrollIntoView({ block: 'center' });
                return;
            }
            if (!host && run.implementation === 'native' && index < 0) {
                alert('This task is no longer in the conversation.');
                return;
            }
            await replayAgentRun(run);
        } catch (error) { alert(error.message); }
    });

    function runHost(id) {
        return chatContainer.querySelector('.message-text-content[data-run-id="' + CSS.escape(id) + '"]');
    }

    agentRunHistoryRefresh?.addEventListener('click', (e) => { e.stopPropagation(); refreshAgentRunHistory(); });

    const agentRunHistory = document.getElementById('agentRunHistory');
    const agentRunHistoryHeader = document.getElementById('agentRunHistoryHeader');
    agentRunHistoryHeader?.addEventListener('click', () => {
        agentRunHistory?.classList.toggle('collapsed');
    });

    agentWorkspaceButton?.addEventListener('click', async () => {
        const picked = await window.electronAPI?.workspace?.pickFolder?.();
        if (picked) {
            await setAgentWorkspaceRoot(picked);
            await refreshNativeAccess();
        }
    });

    const nativeAccess = document.getElementById('nativeAccess');
    const nativeUndo = document.getElementById('nativeUndo');
    const nativePC = document.getElementById('nativePC');
    const pcDialog = document.getElementById('nativePCDialog');
    const pcControls = pcDialog.querySelectorAll('[data-capability]');
    nativePC.onclick = () => pcDialog.showModal();
    for (const input of pcControls) {
        input.onchange = async () => {
            input.disabled = true;
            try { await window.electronAPI.workspace.capability(input.dataset.capability, input.checked); }
            catch (error) { alert(error.message); }
            finally { await refreshNativeAccess(); input.disabled = false; }
        };
    }
    let nativeRoots = [];
    const diagnostics = document.getElementById('nativeDiagnostics');
    diagnostics.checked = localStorage.getItem('nativeDiagnostics') === 'true';
    diagnostics.onchange = () => {
        localStorage.setItem('nativeDiagnostics', String(diagnostics.checked));
        document.body.classList.toggle('agent-timings', diagnostics.checked);
    };
    async function refreshNativeAccess(action, undoId) {
        try {
            const state = await window.electronAPI?.workspace?.native?.(action, undoId);
            if (!state) return;
            document.body.classList.add('native-agent');
            document.body.classList.toggle('agent-timings', diagnostics.checked);
            document.getElementById('nativeSettings').hidden = false;
            document.getElementById('legacyAgentSettings').hidden = true;
            document.querySelector('#agentResearchBtn .agent-ctrl-name').textContent = 'Web';
            setAgentResearchMode(agentResearchMode, { persist: false });
            nativeAccess.hidden = nativeUndo.hidden = false;
            nativePC.hidden = false;
            const full = state.preset === 'full';
            nativeAccess.dataset.full = String(full);
            nativeAccess.title = full ? 'Full access stays on after restart. Select Ask before changes to turn it off.' : 'Agent permissions';
            document.getElementById('executionAccess').textContent = full
                ? 'Full access runs commands and scripts without asking. Change Agent permissions to turn it off.'
                : 'Requires a writable folder and approval every time.';
            const active = [];
            for (const input of pcControls) {
                const capability = input.dataset.capability;
                input.disabled = full && capability === 'execution';
                input.checked = input.disabled || !!state[capability];
                if (input.checked) active.push(capability);
            }
            nativePC.dataset.enabled = String(active.length > 0);
            nativePC.textContent = 'PC tools · ' + (active.length || 'Off');
            nativePC.title = active.length ? 'Enabled · ' + active.join(', ') : 'Enable optional PC tools';
            nativeAccess.value = state.preset;
            nativeRoots = [state.workspace, ...state.extra.map(g => g.path)];
            agentWorkspaceRoot = state.workspace;
            renderAgentWorkspace();
            const grant = readOnly => readOnly || state.preset === 'read' ? 'Read only' : 'Writable';
            document.getElementById('agentWorkspaceLabel').textContent = full ? 'Working folder' : state.workspace ? '@1/ · ' + grant(false) : 'Files';
            if (full && !state.workspace) agentWorkspacePathEl.textContent = agentWorkspacePathEl.title = 'Home folder';
            document.getElementById('nativeGrants').replaceChildren(...state.extra.map((g, i) => {
                const line = document.createElement('div');
                line.title = g.path;
                line.textContent = '@' + (i + 2) + '/ · ' + grant(g.readOnly) + ' · ' + g.path;
                return line;
            }));
            NativeActivity.updateUndo(state.undoId, state.preset);
            if (state.message) alert(state.message);
        } catch (error) {
            alert(error.message);
            if (action) await refreshNativeAccess();
        }
    }
    nativeAccess?.addEventListener('change', () => refreshNativeAccess(nativeAccess.value));
    nativeUndo?.addEventListener('click', () => refreshNativeAccess('undo'));
    loadAgentWorkspacePreference().then(() => refreshNativeAccess());

    function getActiveResearchMode() {
        if (chatWorkflowMode === 'agent') return agentResearchMode;
        if (deepResearchEnabled) return 'deep';
        if (webSearchEnabled) return 'web';
        return 'off';
    }

    function getActiveMemoryMode() {
        if (chatWorkflowMode === 'agent') return document.body.classList.contains('native-agent') ? 'off' : agentMemoryMode;
        return memoryEnabled ? 'inject' : 'off';
    }

    function getActiveSkillsPolicy() {
        return chatWorkflowMode === 'agent' ? agentSkillsMode : 'auto';
    }

    webSearchButton.addEventListener('click', () => setChatWebSearchEnabled(!webSearchEnabled));
    deepResearchButton.addEventListener('click', () => setChatDeepResearchEnabled(!deepResearchEnabled));
    agentModeButton.addEventListener('click', () => setWorkflowMode(chatWorkflowMode === 'agent' ? 'chat' : 'agent'));
    memoryButton.addEventListener('click', () => setChatMemoryEnabled(!memoryEnabled));
    chatWorkflowButton?.addEventListener('click', () => setWorkflowMode('chat'));
    agentWorkflowButton?.addEventListener('click', () => setWorkflowMode('agent'));

    // ─── Agent Inline Controls — icon-button dropdowns ───────────────────────
    const agentCtrlConfigs = [
        {
            btnId: 'agentResearchBtn', dropId: 'agentResearchDropdown',
            valueId: 'agentResearchValue', activeClass: 'research-active',
            setter: (v) => setAgentResearchMode(v),
        },
        {
            btnId: 'agentMemoryBtn', dropId: 'agentMemoryDropdown',
            valueId: 'agentMemoryValue', activeClass: 'memory-active',
            setter: (v) => setAgentMemoryMode(v),
        },
        {
            btnId: 'agentSkillsBtn', dropId: 'agentSkillsDropdown',
            valueId: 'agentSkillsValue', activeClass: 'skills-active',
            setter: (v) => setAgentSkillsMode(v),
        },
    ];

    function refreshAgentCtrlBtn(btnId, dropId, valueId, activeClass, value, offValue) {
        const btn = document.getElementById(btnId);
        const drop = document.getElementById(dropId);
        const valEl = document.getElementById(valueId);
        if (!btn) return;
        if (valEl) valEl.textContent = formatCapabilityLabel(value);
        btn.classList.toggle(activeClass, value !== offValue);
        if (drop) {
            drop.querySelectorAll('.agent-ctrl-option').forEach(opt => {
                opt.classList.toggle('selected', opt.dataset.value === value);
            });
        }
    }

    function closeAllAgentDropdowns(exceptDropId) {
        agentCtrlConfigs.forEach(cfg => {
            if (cfg.dropId === exceptDropId) return;
            const drop = document.getElementById(cfg.dropId);
            const btn = document.getElementById(cfg.btnId);
            if (drop) drop.classList.remove('open');
            if (btn) btn.classList.remove('open');
        });
    }

    agentCtrlConfigs.forEach(cfg => {
        const btn = document.getElementById(cfg.btnId);
        const drop = document.getElementById(cfg.dropId);
        if (!btn || !drop) return;

        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const isOpen = drop.classList.contains('open');
            closeAllAgentDropdowns(cfg.dropId);
            if (!isOpen) {
                const rect = btn.getBoundingClientRect();
                const dropWidth = drop.offsetWidth || 134;
                const left = Math.min(rect.left, window.innerWidth - dropWidth - 8);
                drop.style.left = Math.max(8, left) + 'px';
                drop.style.bottom = (window.innerHeight - rect.top + 6) + 'px';
                drop.classList.add('open');
                btn.classList.add('open');
            }
        });

        drop.addEventListener('click', (e) => {
            const opt = e.target.closest('[data-value]');
            if (!opt) return;
            cfg.setter(opt.dataset.value);
            drop.classList.remove('open');
            btn.classList.remove('open');
        });
    });

    document.addEventListener('click', () => closeAllAgentDropdowns(null));

    setChatWebSearchEnabled(false, { persist: false });
    setChatDeepResearchEnabled(false, { persist: false });
    setChatMemoryEnabled(false, { persist: false });
    setAgentResearchMode('auto', { persist: false });
    setAgentMemoryMode('inject', { persist: false });
    setAgentSkillsMode('auto', { persist: false });
    setAgentYoloMode(false, { persist: false });
    setWorkflowMode('chat', { persist: false });

    async function loadWorkflowPreferences() {
        const stored = await chrome.storage.local.get({
            webSearchEnabled: false,
            deepResearchEnabled: false,
            agentModeEnabled: false,
            memoryEnabled: false,
            [CHAT_WORKFLOW_MODE_KEY]: null,
            [AGENT_RESEARCH_MODE_KEY]: 'auto',
            [AGENT_MEMORY_MODE_KEY]: 'inject',
            [AGENT_SKILLS_MODE_KEY]: 'auto',
            [AGENT_YOLO_MODE_KEY]: false,
        });

        setChatWebSearchEnabled(!!stored.webSearchEnabled, { persist: false });
        setChatDeepResearchEnabled(!!stored.deepResearchEnabled, { persist: false });
        setChatMemoryEnabled(!!stored.memoryEnabled, { persist: false });
        setAgentResearchMode(stored[AGENT_RESEARCH_MODE_KEY], { persist: false });
        setAgentMemoryMode(stored[AGENT_MEMORY_MODE_KEY], { persist: false });
        setAgentSkillsMode(stored[AGENT_SKILLS_MODE_KEY], { persist: false });
        setAgentYoloMode(!!stored[AGENT_YOLO_MODE_KEY], { persist: false });
        setWorkflowMode(stored[CHAT_WORKFLOW_MODE_KEY] || (stored.agentModeEnabled ? 'agent' : 'chat'), { persist: false });
    }

    async function maybeReconnectActiveAgentRun() {
        if (!currentModelName || isStreaming) return;
        const model = currentModelName;
        const modelData = await loadModelChatState(model).catch(() => null);
        const convId = modelData?.activeConversationId;
        const conversation = convId ? modelData?.conversations?.[convId] : null;
        const runId = conversation?.activeAgentRunId;
        if (!runId) return;

        let run;
        try {
            const response = await fetch(`${PROXY_BASE}/api/agent/runs/${encodeURIComponent(runId)}`);
            if (response.status === 404) {
                const latest = await loadModelChatState(model);
                if (latest.conversations[convId]?.activeAgentRunId === runId) {
                    latest.conversations[convId].activeAgentRunId = null;
                    await saveModelChatState(model, latest);
                }
                return;
            }
            if (!response.ok) return;
            run = await response.json();
        } catch {
            return;
        }

        // A run can finish while the renderer is closed. Replay its saved events
        // before clearing the pointer so the answer survives a reload.
        if (isStreaming || preparingSend || currentModelName !== model || (run.model && run.model !== currentModelName) ||
            (run.conversationId && run.conversationId !== convId)) return;
        await replayAgentRun(run, { persistResult: true });
    }

    // Keyword patterns that trigger auto-save to memory
    const MEMORY_SAVE_PATTERNS = [
        /\b(remember (that|this|the fact that)|please remember|note that)\b/i,
        /\bsave (this|that|it|the fact that)?\s*(to|in|into)?\s*(the\s+)?memory\b/i,
        /\bsave to (the\s+)?memory\b/i,
        /\b(store|add) (this|that|it)?\s*(to|in|into)\s*(my |your |the )?memory\b/i,
        /\badd to (my |your |the )?memory\b/i,
        /\b(don'?t forget (that|this)|keep in mind that)\b/i,
        /\bremember (me|this|that|my|for future)\b/i,
    ];

    function detectMemorySaveIntent(text) {
        return MEMORY_SAVE_PATTERNS.some(re => re.test(text));
    }

    // --- Agent step renderer helpers ---

    function createAgentStepBlock(type, name, argsObj) {
        const block = document.createElement('div');
        block.className = `agent-step-block agent-step-${type}`;

        const header = document.createElement('div');
        header.className = 'agent-step-header';

        const iconName = type === 'tool_call' ? 'wrench' : 'check-circle';
        const iconEl = document.createElement('span');
        iconEl.className = 'agent-step-icon';
        iconEl.innerHTML = `<i data-lucide="${iconName}"></i>`;

        const nameEl = document.createElement('span');
        nameEl.className = 'agent-step-name';
        nameEl.textContent = name;

        const statusEl = document.createElement('span');
        statusEl.className = 'agent-step-status';
        statusEl.textContent = type === 'tool_call' ? 'Running…' : 'Done';

        const chevronEl = document.createElement('span');
        chevronEl.className = 'agent-step-chevron';
        chevronEl.innerHTML = '<i data-lucide="chevron-right"></i>';

        header.append(iconEl, nameEl, statusEl, chevronEl);

        const body = document.createElement('div');
        body.className = 'agent-step-body';

        if (argsObj && Object.keys(argsObj).length > 0) {
            const pre = document.createElement('pre');
            pre.className = 'agent-step-args';
            pre.textContent = JSON.stringify(argsObj, null, 2);
            body.appendChild(pre);
        }

        header.addEventListener('click', () => {
            const expanded = body.classList.toggle('expanded');
            header.classList.toggle('expanded', expanded);
        });

        block.append(header, body);
        if (typeof lucide !== 'undefined') lucide.createIcons({ el: block });

        return block;
    }

    function appendResultToStepBlock(block, result, isError) {
        const statusEl = block.querySelector('.agent-step-status');
        if (statusEl) statusEl.textContent = isError ? 'Error' : 'Done';

        const body = block.querySelector('.agent-step-body');
        if (!body) return;

        const resultPre = document.createElement('pre');
        resultPre.className = 'agent-step-result' + (isError ? ' error' : '');
        resultPre.textContent = String(result).slice(0, 2000);
        body.appendChild(resultPre);

        // Auto-expand on error
        if (isError) {
            body.classList.add('expanded');
            block.querySelector('.agent-step-header').classList.add('expanded');
        }
    }

    function createPermissionCard(chunk) {
        const riskColors = { low: '#22c55e', medium: '#f59e0b', high: '#ef4444', critical: '#dc2626' };
        const borderColor = riskColors[chunk.risk] || '#f59e0b';
        const FILE_TOOLS = new Set(['readFile', 'readFileRange', 'writeFile', 'replaceInFile', 'applyPatch', 'listDirectory', 'findFiles', 'searchInFiles', 'globFiles', 'mkdir', 'copyFile', 'moveFile', 'deleteFile']);
        const isFileTool = FILE_TOOLS.has(chunk.tool);

        const card = document.createElement('div');
        card.className = 'agent-permission-card';
        card.style.borderColor = borderColor;

        const args = chunk.args || {};
        const argsLines = chunk.desktop ? '' : Object.entries(args)
            .filter(([key]) => !(chunk.onceOnly && key === 'content' && args.diff?.includes('@@ ')))
            .map(([key, value]) => {
                if (chunk.onceOnly && key === 'diff' && value.includes('\n@@ ')) {
                    // The path is already shown above. Keep every changed line.
                    return [key, '\n' + value.slice(value.indexOf('\n@@ ') + 1)];
                }
                return [key, value];
            })
            .map(([k, v]) => `${k}: ${chunk.onceOnly ? String(v) : String(v).slice(0, 200)}`)
            .join('\n');

        const header = document.createElement('div');
        header.className = 'agent-perm-header';

        const headerIcon = document.createElement('span');
        headerIcon.className = 'agent-perm-icon';
        const iconEl = document.createElement('i');
        iconEl.setAttribute('data-lucide', 'shield-alert');
        headerIcon.appendChild(iconEl);

        const headerTool = document.createElement('span');
        headerTool.className = 'agent-perm-tool';
        headerTool.textContent = chunk.onceOnly ? NativeActivity.label(chunk.tool) : chunk.tool;

        const headerRisk = document.createElement('span');
        headerRisk.className = 'agent-perm-risk';
        headerRisk.textContent = `[${chunk.risk || 'confirm'}]`;
        // Only apply color if it matches a safe CSS color value
        if (/^#[0-9a-fA-F]{3,8}$|^[a-z]+$/i.test(borderColor)) {
            headerRisk.style.color = borderColor;
        }

        header.append(headerIcon, headerTool, headerRisk);
        card.appendChild(header);

        if (chunk.desktop) {
            const fields = document.createElement('div');
            fields.className = 'agent-perm-args desktop-preview';
            for (const [key, value] of Object.entries(args)) {
                const heading = document.createElement('strong');
                heading.textContent = key.toUpperCase();
                const text = document.createElement('pre');
                text.textContent = value;
                fields.append(heading, text);
            }
            card.appendChild(fields);
        } else if (argsLines) {
            const argsPre = document.createElement('pre');
            argsPre.className = 'agent-perm-args';
            argsPre.textContent = argsLines;
            card.appendChild(argsPre);
            if (chunk.onceOnly && args.diff?.includes('@@ ') && typeof args.content === 'string') {
                const full = document.createElement('details');
                const summary = document.createElement('summary');
                summary.textContent = 'Full proposed file';
                const preview = document.createElement('pre');
                preview.textContent = args.content;
                full.append(summary, preview);
                card.appendChild(full);
            }
        }

        const btnRow = document.createElement('div');
        btnRow.className = 'agent-perm-buttons';

        const buttons = [];
        function addDecision(type, text, approved, scope) {
            const button = document.createElement('button');
            button.className = 'agent-perm-' + type;
            button.textContent = text;
            button.addEventListener('click', () => respond(approved, scope));
            buttons.push(button);
            btnRow.appendChild(button);
        }

        const respond = async (approved, scope) => {
            buttons.forEach(b => b.disabled = true);
            clearInterval(countdownInterval);
            try {
                const response = chunk.desktop
                    ? await window.electronAPI.workspace.decide(chunk.id, approved, chunk.args)
                    : await fetch(`${PROXY_BASE}/api/agent/permission`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ id: chunk.id, approved, scope })
                    });
                if (chunk.desktop) approved = response.approved;
                if (response.status === 404) {
                    btnRow.textContent = 'This request is no longer pending.';
                    countdownEl.remove();
                    return;
                }
                if (!response.ok) throw new Error('Permission response rejected.');
                const label = !approved ? '✗ Denied' : scope === 'session' ? '✓ Allowed (session)' : scope === 'path' ? '✓ Allowed (folder)' : '✓ Allowed';
                btnRow.innerHTML = `<span class="agent-perm-result">${label}</span>`;
                countdownEl.remove();
            } catch (e) {
                console.warn('[Agent] Permission POST failed:', e);
                buttons.forEach(b => b.disabled = false);
                const errSpan = document.createElement('span');
                errSpan.className = 'agent-perm-result';
                errSpan.style.color = 'var(--error-text)';
                errSpan.textContent = '⚠ Request failed — try again';
                btnRow.appendChild(errSpan);
            }
        };

        addDecision('allow', 'Allow once', true, 'once');
        if (!chunk.onceOnly) {
            addDecision('session', 'Allow session', true, 'session');
            if (isFileTool) addDecision('path', 'Allow folder', true, 'path');
        }
        addDecision('deny', 'Deny', false, 'once');
        if (typeof lucide !== 'undefined') lucide.createIcons({ el: card });

        card.appendChild(btnRow);

        // Countdown — silent for first 4 minutes, visible in final 60 seconds
        const countdownEl = document.createElement('div');
        countdownEl.className = 'agent-perm-countdown';
        card.appendChild(countdownEl);
        const TIMEOUT_SEC = 300;
        let remaining = TIMEOUT_SEC - (chunk.requestedAt ? Math.floor((Date.now() - chunk.requestedAt) / 1000) : 0);
        const countdownInterval = setInterval(() => {
            remaining--;
            if (remaining <= 0) {
                clearInterval(countdownInterval);
                countdownEl.textContent = 'Auto-denied';
                countdownEl.classList.add('urgent');
                return;
            }
            if (remaining <= 60) {
                const m = Math.floor(remaining / 60);
                const s = String(remaining % 60).padStart(2, '0');
                countdownEl.textContent = `Auto-denies in ${m}:${s}`;
                countdownEl.classList.toggle('urgent', remaining <= 15);
            } else {
                countdownEl.textContent = '';
            }
        }, 1000);

        card.dispose = () => clearInterval(countdownInterval);
        return card;
    }

    function createPlanCard(chunk) {
        const plan = chunk.plan || {};
        const card = document.createElement('div');
        card.className = 'agent-permission-card';
        card.style.borderColor = '#f59e0b';

        const header = document.createElement('div');
        header.className = 'agent-perm-header';
        header.innerHTML = `<span class="agent-perm-tool">Plan Approval Required</span><span class="agent-perm-risk">[${plan.risk || 'medium'}]</span>`;
        card.appendChild(header);

        const summary = document.createElement('div');
        summary.className = 'agent-perm-args';
        const actionLines = Array.isArray(plan.actions) && plan.actions.length
            ? plan.actions.map(action => `- ${action.summary}`).join('\n')
            : '';
        const fileLines = plan.files?.length ? `\nFiles:\n${plan.files.join('\n')}` : '';
        const commandLines = plan.commands?.length ? `\nCommands:\n${plan.commands.join('\n')}` : '';
        summary.textContent = `${plan.summary || 'Planned action'}${actionLines ? `\n\nActions:\n${actionLines}` : ''}${fileLines}${commandLines}`.trim();
        card.appendChild(summary);

        const btnRow = document.createElement('div');
        btnRow.className = 'agent-perm-buttons';

        const allowBtn = document.createElement('button');
        allowBtn.className = 'agent-perm-allow';
        allowBtn.textContent = 'Approve once';

        const sessionBtn = document.createElement('button');
        sessionBtn.className = 'agent-perm-session';
        sessionBtn.textContent = 'Approve session';

        const denyBtn = document.createElement('button');
        denyBtn.className = 'agent-perm-deny';
        denyBtn.textContent = 'Reject';

        btnRow.append(allowBtn, sessionBtn, denyBtn);
        card.appendChild(btnRow);

        const respond = async (approved, scope) => {
            [allowBtn, sessionBtn, denyBtn].forEach(b => b.disabled = true);
            try {
                await fetch(`${PROXY_BASE}/api/agent/plan`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ id: chunk.id, approved, scope })
                });
                btnRow.innerHTML = `<span class="agent-perm-result">${approved ? '✓ Plan approved' : '✗ Plan rejected'}</span>`;
            } catch {
                [allowBtn, sessionBtn, denyBtn].forEach(b => b.disabled = false);
            }
        };

        allowBtn.addEventListener('click', () => respond(true, 'once'));
        sessionBtn.addEventListener('click', () => respond(true, 'session'));
        denyBtn.addEventListener('click', () => respond(false, 'once'));
        return card;
    }

    const FILE_EDIT_TOOL_NAMES = new Set([
        'write_file',
        'edit_file',
        'manage_files',
        'writeFile',
        'replaceInFile',
        'applyPatch',
        'appendFile',
        'deleteFile',
        'mkdir',
        'copyFile',
        'moveFile',
    ]);
    const SHELL_OUTPUT_TOOL_NAMES = new Set(['runShell', 'runCode']);

    function getAgentToolPanel(name) {
        if (SHELL_OUTPUT_TOOL_NAMES.has(name)) return 'shell';
        if (FILE_EDIT_TOOL_NAMES.has(name)) return 'files';
        return 'timeline';
    }

    function summarizeAgentPaths(paths, limit = 6) {
        const safePaths = Array.isArray(paths) ? paths.filter(Boolean) : [];
        if (!safePaths.length) return 'No files touched yet';
        const preview = safePaths.slice(0, limit).join('\n');
        const extra = safePaths.length > limit ? `\n... and ${safePaths.length - limit} more` : '';
        return `${safePaths.length} file${safePaths.length === 1 ? '' : 's'} touched\n${preview}${extra}`;
    }

    function extractDiffPreview(text, limit = 8000) {
        const raw = String(text || '');
        if (!raw) return '';
        if (!(raw.includes('@@') && (raw.includes('---') || raw.includes('+++')))) return '';
        return raw.slice(0, limit);
    }

    function createAgentRunSection(title, description = '', { visible = false, autoExpand = false, expanded = false } = {}) {
        const section = document.createElement('section');
        section.className = 'agent-run-section' + (expanded ? '' : ' collapsed');
        section.style.display = visible ? '' : 'none';

        const header = document.createElement('button');
        header.type = 'button';
        header.className = 'agent-run-section-header';

        const chevron = document.createElement('span');
        chevron.className = 'agent-run-section-chevron';
        chevron.setAttribute('aria-hidden', 'true');
        chevron.innerHTML = '<svg viewBox="0 0 16 16" width="10" height="10"><path d="M5.5 3.5l5 4.5-5 4.5" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>';

        const titleEl = document.createElement('span');
        titleEl.className = 'agent-run-section-title';
        titleEl.textContent = title;

        const countEl = document.createElement('span');
        countEl.className = 'agent-run-section-count';
        countEl.textContent = '0';

        header.append(chevron, titleEl, countEl);

        const body = document.createElement('div');
        body.className = 'agent-run-section-body';

        if (description) {
            const descEl = document.createElement('div');
            descEl.className = 'agent-run-section-description';
            descEl.textContent = description;
            body.appendChild(descEl);
        }

        section.append(header, body);

        header.addEventListener('click', () => {
            section.classList.toggle('collapsed');
        });

        return { section, body, countEl, autoExpand, count: 0 };
    }

    function appendAgentSectionItem(sectionRef, element) {
        if (!sectionRef || !element) return element;
        sectionRef.section.style.display = '';
        sectionRef.body.appendChild(element);

        sectionRef.count = (sectionRef.count || 0) + 1;
        if (sectionRef.countEl) sectionRef.countEl.textContent = String(sectionRef.count);

        const cls = element.className || '';
        if (/agent-run-card-error|agent-error|agent-permission-card/.test(cls)) {
            sectionRef.section.classList.add('has-error');
        } else if (/agent-run-card-warning/.test(cls)) {
            sectionRef.section.classList.add('has-warning');
        }

        if (sectionRef.autoExpand) {
            sectionRef.section.classList.remove('collapsed');
        }

        return element;
    }

    function focusAgentActionCard(element) {
        if (!element || typeof element.scrollIntoView !== 'function') return;
        requestAnimationFrame(() => {
            element.scrollIntoView({ behavior: 'smooth', block: 'center' });
        });
    }

    function createAgentRunCard(title, body, tone = 'neutral') {
        const card = document.createElement('div');
        card.className = `agent-run-card agent-run-card-${tone}`;

        const titleEl = document.createElement('div');
        titleEl.className = 'agent-run-card-title';
        titleEl.textContent = title;

        const bodyEl = document.createElement('pre');
        bodyEl.className = 'agent-run-card-body';
        bodyEl.textContent = body;

        card.append(titleEl, bodyEl);
        return card;
    }

    function createAgentRunPanels(workspaceRoot) {
        const root = document.createElement('div');
        root.className = 'agent-run-sections';

        const sections = {
            timeline: createAgentRunSection('Timeline', 'Reasoning, approvals, and tool activity', { visible: true }),
            files: createAgentRunSection('Files', 'Files changed during this run'),
            diffs: createAgentRunSection('Diffs', 'Patch and diff output when available'),
            shell: createAgentRunSection('Shell', 'Command execution and output'),
            final: createAgentRunSection('Answer', workspaceRoot ? `Workspace: ${workspaceRoot}` : 'Workspace: Not set', { expanded: true, autoExpand: true }),
        };

        Object.values(sections).forEach(section => root.appendChild(section.section));

        return {
            root,
            sections,
            workspaceRoot: workspaceRoot || null,
            yoloMode: false,
            touchedPaths: new Set(),
            touchedCard: null,
            finalSummaryCard: null,
        };
    }

    function updateAgentTouchedFilesCard(panels, files = []) {
        if (!panels) return;
        for (const file of files) {
            if (file) panels.touchedPaths.add(String(file));
        }

        const body = summarizeAgentPaths([...panels.touchedPaths]);
        if (!panels.touchedCard) {
            panels.touchedCard = createAgentRunCard('Files Touched', body);
            appendAgentSectionItem(panels.sections.files, panels.touchedCard);
            return;
        }

        const bodyEl = panels.touchedCard.querySelector('.agent-run-card-body');
        if (bodyEl) bodyEl.textContent = body;
    }

    function upsertAgentFinalSummary(panels, finalState, { continueRunId = null } = {}) {
        if (!panels) return;
        const files = [...panels.touchedPaths];
        const stateLabel = finalState === 'paused'
            ? 'waiting for continuation'
            : (finalState === 'interrupted' ? 'interrupted' : (finalState || 'completed'));
        const lines = [
            `State: ${stateLabel}`,
            `Workspace: ${panels.workspaceRoot || 'Not set'}`,
            `Approvals: ${panels.yoloMode ? 'YOLO (skip prompts)' : 'Standard prompts'}`,
            `Files touched: ${files.length}`,
        ];
        if (files.length) lines.push('', summarizeAgentPaths(files));
        if (continueRunId) lines.push('', 'Continuation available: this run paused before completion and can be resumed.');

        const tone = finalState === 'failed'
            ? 'error'
            : ((finalState === 'cancelled' || finalState === 'paused' || finalState === 'interrupted') ? 'warning' : 'success');

        if (!panels.finalSummaryCard) {
            panels.finalSummaryCard = createAgentRunCard('Run Summary', lines.join('\n'), tone);
            appendAgentSectionItem(panels.sections.final, panels.finalSummaryCard);
            return;
        }

        panels.finalSummaryCard.className = `agent-run-card agent-run-card-${tone}`;
        const bodyEl = panels.finalSummaryCard.querySelector('.agent-run-card-body');
        if (bodyEl) bodyEl.textContent = lines.join('\n');
    }

    async function handleAgentStream(botTextElement, botMessageDiv, reader, handlers = {}) {
        const decoder = new TextDecoder();
        let buf = '';
        let currentContentDiv = null;
        let currentContentText = '';
        const pendingToolBlocks = new Map();
        let continueRunId = null;
        let memoryUsageMeta = null;
        let contextBreakdown = null;
        let pendingToolCalls = 0;
        let lastStatusText = '';
        let lastTimelineStatus = '';
        let finalState = 'completed';
        let seenEventCount = Math.max(0, parseInt(handlers.after, 10) || 0);
        let sawEmptyModelResponse = false;
        let sawReasoningOnlyResponse = false;
        let sawModelTimeout = false;
        let sawMalformedToolCalls = false;
        const onSearchEvent = typeof handlers.onSearchEvent === 'function' ? handlers.onSearchEvent : null;
        const onMemoryEvent = typeof handlers.onMemoryEvent === 'function' ? handlers.onMemoryEvent : null;
        const onContextBreakdown = typeof handlers.onContextBreakdown === 'function' ? handlers.onContextBreakdown : null;
        const panels = createAgentRunPanels(handlers.workspaceRoot || null);
        panels.yoloMode = handlers.yoloMode === true;

        const queueToolBlock = (name, entry) => {
            const queue = pendingToolBlocks.get(name) || [];
            queue.push(entry);
            pendingToolBlocks.set(name, queue);
        };

        const shiftToolBlock = (name) => {
            const queue = pendingToolBlocks.get(name) || [];
            const next = queue.shift() || null;
            if (queue.length) pendingToolBlocks.set(name, queue);
            else pendingToolBlocks.delete(name);
            return next;
        };

        const peekToolBlock = (name) => {
            const queue = pendingToolBlocks.get(name) || [];
            return queue[0] || null;
        };

        // Step counter line
        const counterEl = document.createElement('span');
        counterEl.className = 'agent-step-counter';
        counterEl.textContent = 'Agent running…';
        botTextElement.appendChild(counterEl);

        const liveStatusEl = document.createElement('div');
        liveStatusEl.className = 'agent-live-status';
        botTextElement.appendChild(liveStatusEl);
        botTextElement.appendChild(panels.root);

        const bottomProgressEl = document.createElement('div');
        bottomProgressEl.className = 'agent-bottom-progress visible';
        const bottomStepEl = document.createElement('span');
        bottomStepEl.className = 'agent-bottom-progress-step';
        bottomStepEl.textContent = 'Preparing run';
        const bottomStatusEl = document.createElement('span');
        bottomStatusEl.className = 'agent-bottom-progress-status';
        bottomStatusEl.textContent = 'Analyzing your request and planning the first step...';
        bottomProgressEl.append(bottomStepEl, bottomStatusEl);
        botTextElement.appendChild(bottomProgressEl);

        const setStepProgress = (text) => {
            const safeText = text || '';
            counterEl.textContent = safeText;
            bottomStepEl.textContent = safeText || 'Run complete';
        };

        const setBottomProgressState = (statusText, mode = 'working', { stepText = null, completed = false } = {}) => {
            if (stepText !== null) setStepProgress(stepText);
            bottomStatusEl.textContent = statusText || '';
            bottomProgressEl.classList.add('visible');
            bottomProgressEl.classList.toggle('waiting', mode === 'waiting');
            bottomProgressEl.classList.toggle('done', completed);
        };

        const setLiveStatus = (text, mode = 'working') => {
            lastStatusText = text || '';
            if (!lastStatusText) {
                liveStatusEl.classList.remove('visible', 'waiting', 'streaming');
                liveStatusEl.textContent = '';
                return;
            }
            liveStatusEl.textContent = lastStatusText;
            liveStatusEl.classList.add('visible');
            liveStatusEl.classList.toggle('waiting', mode === 'waiting');
            liveStatusEl.classList.toggle('streaming', mode === 'streaming');
            setBottomProgressState(lastStatusText, mode);
        };

        setLiveStatus('Analyzing your request and planning the first step...');

        function renderContinueButtons(runId) {
            const row = document.createElement('div');
            row.className = 'agent-continue-row';
            const options = [
                { label: 'Continue Safely', extraSteps: 5, saferPrompt: true },
                { label: 'Continue (+5 steps)', extraSteps: 5 },
                { label: 'Continue (+15 steps)', extraSteps: 15 },
            ];
            for (const option of options) {
                const btn = document.createElement('button');
                btn.className = 'agent-continue-btn';
                btn.textContent = option.label;
                btn.onclick = async () => {
                    if (isStreaming || preparingSend) return;
                    isStreaming = true;
                    setComposerAvailability(false);
                    row.remove();
                    currentContentDiv = null;
                    currentContentText = '';
                    try {
                        const resp = await fetch(`${PROXY_BASE}/api/agent/runs/${encodeURIComponent(runId)}/resume`, {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ extendBudgetBy: option.extraSteps, saferPrompt: option.saferPrompt === true })
                        });
                        if (!resp.ok) throw new Error(`Agent API Error: ${resp.status}`);
                        const resumedRun = await resp.json();
                        const resumedRunId = resumedRun?.run?.id;
                        if (!resumedRunId) throw new Error('Resume did not return a run id');
                        if (stopButton) stopButton.style.display = 'flex';
                        sendButton.style.display = 'none';
                        const contResult = await streamAgentRun(resumedRunId, botTextElement, botMessageDiv, {
                            ...handlers,
                            runId: resumedRunId,
                            // Resuming removes the previous terminal event on disk.
                            after: Math.max(0, seenEventCount - 1),
                            workspaceRoot: resumedRun?.run?.workspaceRoot || handlers.workspaceRoot || null,
                            yoloMode: resumedRun?.run?.yoloMode === true,
                        });
                        if (contResult && handlers.conversationId && handlers.modelName) {
                            const state = await loadModelChatState(handlers.modelName);
                            const conv = state.conversations[handlers.conversationId];
                            const msg = conv?.messages.find(m => m.metadata?.agentRunId === runId);
                            if (msg) {
                                if (contResult.text) msg.content = contResult.text;
                                msg.metadata.agentRunState = contResult.finalState;
                                msg.metadata.failed = !contResult.text || contResult.finalState !== 'completed';
                                msg.metadata.partial = !!contResult.text && contResult.finalState !== 'completed';
                                markConversationWorkingMemoryStale(conv, 'assistant_response');
                                conv.lastMessageTime = Date.now();
                                await saveModelChatState(handlers.modelName, state);
                            }
                        }
                    } catch (e) {
                        const errDiv = document.createElement('div');
                        errDiv.className = 'agent-error';
                        errDiv.textContent = 'Continue failed: ' + e.message;
                        appendAgentSectionItem(panels.sections.final, errDiv);
                    } finally {
                        isStreaming = false;
                        currentAgentRunId = null;
                        activeAgentMessage = null;
                        currentAbortController = null;
                        if (stopButton) stopButton.style.display = 'none';
                        sendButton.style.display = 'flex';
                        setComposerAvailability(true);
                        refreshAgentRunHistory();
                    }
                };
                row.appendChild(btn);
            }
            appendAgentSectionItem(panels.sections.final, row);
        }

        const processAgentChunk = (chunk) => {
            if (chunk._searchEvent) {
                if (onSearchEvent) onSearchEvent(chunk._searchEvent);
                return false;
            }

            if (chunk._memoryEvent) {
                memoryUsageMeta = chunk._memoryEvent;
                if (onMemoryEvent) onMemoryEvent(chunk._memoryEvent);
                return false;
            }

            if (chunk._contextBreakdown) {
                contextBreakdown = chunk._contextBreakdown;
                if (onContextBreakdown) onContextBreakdown(chunk._contextBreakdown);
                return false;
            }

            if (chunk.type === 'status') {
                if (chunk.resetContent) {
                    currentContentDiv?.remove();
                    currentContentDiv = null;
                    currentContentText = '';
                }
                if (finalState === 'paused' || finalState === 'interrupted') {
                    finalState = 'completed';
                    continueRunId = null;
                }
                setLiveStatus(chunk.text, chunk.phase === 'executing_tools' ? 'working' : 'working');
                if (chunk.text && chunk.text !== lastTimelineStatus) {
                    appendAgentSectionItem(panels.sections.timeline, createAgentRunCard('Status', chunk.text));
                    lastTimelineStatus = chunk.text;
                }
                return false;
            }

            if (chunk.type === 'yolo_mode') {
                panels.yoloMode = chunk.enabled === true;
                appendAgentSectionItem(panels.sections.timeline, createAgentRunCard('YOLO Mode', chunk.text || 'YOLO mode enabled for this run.', 'warning'));
                return false;
            }

            if (chunk.type === 'keepalive') return;

            if (chunk.type === 'heartbeat') {
                if (lastStatusText) {
                    liveStatusEl.classList.add('pulse');
                    setTimeout(() => liveStatusEl.classList.remove('pulse'), 400);
                }
                return false;
            }

            if (chunk.type === 'agent_model_capabilities') {
                if (Array.isArray(chunk.warnings) && chunk.warnings.length) {
                    const title = chunk.agentModeAllowed === false ? 'Agent Model Disabled' : 'Agent Model Warning';
                    const body = [
                        `Model: ${chunk.model || 'unknown'}`,
                        `Backend: ${chunk.backend || 'unknown'}`,
                        `Tool calls: ${chunk.supportsToolCalls ? 'supported/assumed' : 'not supported'}`,
                        `Structured arguments: ${chunk.supportsStructuredJsonToolArguments ? 'supported/assumed' : 'not supported'}`,
                        chunk.reasoningModelLikely ? 'Reasoning model likely: yes' : null,
                        '',
                        ...chunk.warnings,
                    ].filter(line => line !== null).join('\n');
                    appendAgentSectionItem(
                        panels.sections.timeline,
                        createAgentRunCard(title, body, chunk.agentModeAllowed === false ? 'error' : 'warning')
                    );
                }
                return false;
            }

            if (chunk.type === 'model_step_diagnostics') {
                const r = chunk.response || {};
                const empty = !r.hasContent && !r.hasThinking && !r.hasToolCalls && !r.error;
                const reasoningOnly = r.hasThinking && !r.hasContent && !r.hasToolCalls;
                if (empty) sawEmptyModelResponse = true;
                if (reasoningOnly) sawReasoningOnlyResponse = true;
                if (r.timedOut) sawModelTimeout = true;
                if (r.rawParseError) sawMalformedToolCalls = true;

                if (empty || reasoningOnly || r.timedOut || r.rawParseError) {
                    const title = r.timedOut ? 'Model Timeout'
                        : (r.rawParseError ? 'Model Parse Issue'
                            : (reasoningOnly ? 'Reasoning Only Response' : 'Empty Model Response'));
                    const body = [
                        `Step: ${chunk.step || '?'}`,
                        `Model: ${chunk.model || 'unknown'}`,
                        `Backend: ${chunk.backend || 'unknown'}`,
                        `Elapsed: ${chunk.elapsedMs || 0} ms`,
                        r.finishReason ? `Finish reason: ${r.finishReason}` : null,
                        r.doneReason ? `Done reason: ${r.doneReason}` : null,
                        r.error ? `Error: ${r.error}` : null,
                    ].filter(Boolean).join('\n');
                    appendAgentSectionItem(panels.sections.timeline, createAgentRunCard(title, body, r.timedOut || r.rawParseError ? 'error' : 'warning'));
                }
                return false;
            }

            if (chunk.type === 'empty_model_response') {
                sawEmptyModelResponse = true;
                if (chunk.canResume !== false) {
                    finalState = 'paused';
                    continueRunId = continueRunId || handlers.runId || currentAgentRunId;
                }
                const message = chunk.text || 'Model returned an empty response.';
                setLiveStatus(message, 'waiting');
                setBottomProgressState(message, 'waiting', { completed: true });
                const body = [
                    `Step: ${chunk.step || '?'}`,
                    `Model: ${chunk.model || 'unknown'}`,
                    `Backend: ${chunk.backend || 'unknown'}`,
                    `Elapsed: ${chunk.elapsedMs || 0} ms`,
                    chunk.finishReason ? `Finish reason: ${chunk.finishReason}` : null,
                    chunk.doneReason ? `Done reason: ${chunk.doneReason}` : null,
                    chunk.retryAttempted ? 'Retry attempted: yes' : 'Retry attempted: no',
                ].filter(Boolean).join('\n');
                appendAgentSectionItem(panels.sections.final, createAgentRunCard('Model Returned an Empty Response', body, 'warning'));
                return false;
            }

            if (chunk.type === 'reasoning_only_response') {
                sawReasoningOnlyResponse = true;
                if (chunk.canResume !== false) {
                    finalState = 'paused';
                    continueRunId = continueRunId || handlers.runId || currentAgentRunId;
                }
                const message = chunk.text || 'Model returned reasoning but no final answer.';
                setLiveStatus(message, 'waiting');
                setBottomProgressState(message, 'waiting', { completed: true });
                const body = [
                    `Step: ${chunk.step || '?'}`,
                    `Model: ${chunk.model || 'unknown'}`,
                    `Backend: ${chunk.backend || 'unknown'}`,
                    `Elapsed: ${chunk.elapsedMs || 0} ms`,
                    chunk.finishReason ? `Finish reason: ${chunk.finishReason}` : null,
                    chunk.doneReason ? `Done reason: ${chunk.doneReason}` : null,
                    chunk.retryAttempted ? 'Retry attempted: yes' : 'Retry attempted: no',
                ].filter(Boolean).join('\n');
                appendAgentSectionItem(panels.sections.final, createAgentRunCard('Model Returned Reasoning Only', body, 'warning'));
                return false;
            }

            if (chunk.type === 'model_timeout') {
                sawModelTimeout = true;
                if (chunk.canResume !== false) {
                    finalState = 'paused';
                    continueRunId = continueRunId || handlers.runId || currentAgentRunId;
                }
                const phase = chunk.timeoutPhase ? String(chunk.timeoutPhase).replace(/_/g, ' ') : 'timeout';
                const message = chunk.text || 'Model call timed out.';
                setLiveStatus(message, 'waiting');
                setBottomProgressState(message, 'waiting', { completed: true });
                const partial = chunk.timeoutDetails?.partial || {};
                const body = [
                    `Step: ${chunk.step || '?'}`,
                    `Model: ${chunk.model || 'unknown'}`,
                    `Backend: ${chunk.backend || 'unknown'}`,
                    `Phase: ${phase}`,
                    chunk.timeoutMs ? `Timeout: ${chunk.timeoutMs} ms` : null,
                    `Elapsed: ${chunk.elapsedMs || 0} ms`,
                    partial.contentChars ? `Partial content: ${partial.contentChars} chars` : null,
                    partial.thinkingChars ? `Partial thinking: ${partial.thinkingChars} chars` : null,
                    partial.toolCallCount ? `Partial tool calls: ${partial.toolCallCount}` : null,
                ].filter(Boolean).join('\n');
                appendAgentSectionItem(panels.sections.final, createAgentRunCard('Model Timeout', body, 'warning'));
                return false;
            }

            if (chunk.type === 'content' && chunk.text) {
                setLiveStatus('Streaming response...', 'streaming');
                if (!currentContentDiv) {
                    currentContentDiv = document.createElement('div');
                    currentContentDiv.className = 'agent-content-block';
                    appendAgentSectionItem(panels.sections.final, currentContentDiv);
                }
                currentContentText += chunk.text;
                currentContentDiv.innerHTML = '';
                currentContentDiv.appendChild(renderMarkdownWithThinking(currentContentText, false, true));
            }

            if (chunk.type === 'tool_call') {
                currentContentDiv = null;
                currentContentText = '';
                pendingToolCalls += 1;
                setLiveStatus(`Running ${pendingToolCalls} tool${pendingToolCalls === 1 ? '' : 's'}...`);
                const block = createAgentStepBlock('tool_call', chunk.name, chunk.args);
                block.dataset.toolName = chunk.name;
                const panelKey = getAgentToolPanel(chunk.name);
                appendAgentSectionItem(panels.sections[panelKey], block);
                queueToolBlock(chunk.name, { block, args: chunk.args || {}, panelKey });

                if (chunk.name === 'applyPatch') {
                    const diffText = extractDiffPreview(chunk.args?.diff || '');
                    if (diffText) {
                        appendAgentSectionItem(
                            panels.sections.diffs,
                            createAgentRunCard(`Patch Preview${chunk.args?.path ? ` (${chunk.args.path})` : ''}`, diffText)
                        );
                    }
                }
            }

            if (chunk.type === 'tool_result') {
                const pending = shiftToolBlock(chunk.name);
                const block = pending?.block;
                if (block) {
                    appendResultToStepBlock(block, chunk.result, chunk.error);
                    // Change block class to show result type
                    block.classList.remove('agent-step-tool_call');
                    block.classList.add('agent-step-tool_result');
                }

                if (chunk.name === 'diffFiles') {
                    const diffText = extractDiffPreview(chunk.result);
                    if (diffText) {
                        appendAgentSectionItem(panels.sections.diffs, createAgentRunCard('Diff Output', diffText));
                    }
                }

                pendingToolCalls = Math.max(0, pendingToolCalls - 1);
                if (pendingToolCalls === 0) {
                    setLiveStatus('Tool work finished. Reviewing results and drafting the next response...');
                } else {
                    setLiveStatus(`Waiting for ${pendingToolCalls} more tool result${pendingToolCalls === 1 ? '' : 's'}...`);
                }
            }

            if (chunk.type === 'file_diff') {
                const diffText = extractDiffPreview(chunk.diff);
                if (diffText) {
                    appendAgentSectionItem(
                        panels.sections.diffs,
                        createAgentRunCard(`Completed Edit${chunk.path ? ` (${chunk.path})` : ''}`, diffText)
                    );
                }
            }

            if (chunk.type === 'permission_request' && !chunk.resolved) {
                currentContentDiv = null;
                currentContentText = '';
                setLiveStatus('Waiting for your permission to continue...', 'waiting');
                const card = createPermissionCard(chunk);
                appendAgentSectionItem(panels.sections.final, card);
                focusAgentActionCard(card);
            }

            if (chunk.type === 'plan_request' && !chunk.resolved) {
                currentContentDiv = null;
                currentContentText = '';
                setLiveStatus('Waiting for your plan approval to continue...', 'waiting');
                const card = createPlanCard(chunk);
                appendAgentSectionItem(panels.sections.final, card);
                focusAgentActionCard(card);
            }

            if (chunk.type === 'plan_decision') {
                const note = document.createElement('div');
                note.className = 'agent-context-compressed';
                note.innerHTML = `<span class="compress-icon">${chunk.approved ? '✓' : '✗'}</span><span>${chunk.approved ? 'Plan approved' : 'Plan rejected'}${chunk.plan?.summary ? `: ${chunk.plan.summary}` : ''}</span>`;
                appendAgentSectionItem(panels.sections.timeline, note);
                setLiveStatus(chunk.approved ? 'Plan approved. Continuing...' : 'Plan rejected.', chunk.approved ? 'working' : 'waiting');
            }

            if (chunk.type === 'plan_auto_approved') {
                panels.yoloMode = true;
                const note = document.createElement('div');
                note.className = 'agent-context-compressed';
                note.innerHTML = `<span class="compress-icon">⚠</span><span>YOLO auto-approved plan${chunk.plan?.summary ? `: ${chunk.plan.summary}` : ''}</span>`;
                appendAgentSectionItem(panels.sections.timeline, note);
                setLiveStatus('YOLO auto-approved the current plan. Continuing...');
            }

            if (chunk.type === 'permission_auto_approved') {
                panels.yoloMode = true;
                const note = document.createElement('div');
                note.className = 'agent-context-compressed';
                note.innerHTML = `<span class="compress-icon">⚠</span><span>YOLO auto-approved ${chunk.tool}</span>`;
                appendAgentSectionItem(panels.sections.timeline, note);
                setLiveStatus(`YOLO auto-approved ${chunk.tool}. Continuing...`);
            }

            if (chunk.type === 'files_touched') {
                updateAgentTouchedFilesCard(panels, chunk.files);
            }

            if (chunk.type === 'context_compressed') {
                const note = document.createElement('div');
                note.className = 'agent-context-compressed';
                const kb = n => n >= 1000 ? Math.round(n / 1000) + 'k' : n;
                const saved = chunk.tokensBefore - chunk.tokensAfter;
                const savedPct = Math.round((saved / chunk.tokensBefore) * 100);
                note.innerHTML = `
                    <span class="compress-icon">⚡</span>
                    <span>Context compressed at step ${chunk.step} — ${kb(chunk.tokensBefore)} → ${kb(chunk.tokensAfter)} tokens (${savedPct}% freed)</span>
                `;
                note.title = `${saved} tokens were summarized to free context space. Pinned messages are preserved.`;
                appendAgentSectionItem(panels.sections.timeline, note);
                setLiveStatus('Condensing earlier work to keep enough context for the next step...');
            }

            if (chunk.type === 'tool_running') {
                const pending = peekToolBlock(chunk.name);
                const block = pending?.block;
                if (block) {
                    const statusEl = block.querySelector('.agent-step-status');
                    if (statusEl) statusEl.textContent = 'Executing…';
                }
                const cwdSuffix = chunk.cwd ? ` in ${chunk.cwd}` : '';
                setLiveStatus(`Executing ${chunk.name}${cwdSuffix}...`);
            }

            if (chunk.type === 'step_done') {
                setStepProgress(`Step ${chunk.step} / ${chunk.maxSteps}`);
                if (pendingToolCalls === 0 && !currentContentText) {
                    setLiveStatus('Step finished. Thinking through what to do next...');
                }
            }

            if (chunk.type === 'max_steps_reached') {
                finalState = 'paused';
                continueRunId = continueRunId || handlers.runId || currentAgentRunId;
                const message = chunk.reason === 'step_limit'
                    ? 'Step chunk limit reached. Waiting for you to continue the run.'
                    : 'Step limit reached. Waiting for you to continue the run.';
                setBottomProgressState(message, 'waiting', { completed: true });
            }

            if (chunk.type === 'agent_paused') {
                finalState = 'paused';
                continueRunId = handlers.runId || currentAgentRunId;
                appendAgentSectionItem(panels.sections.final, createAgentRunCard('Paused', chunk.text, 'warning'));
            }

            if (chunk.type === 'run_budget_reached') {
                finalState = 'paused';
                continueRunId = continueRunId || handlers.runId || currentAgentRunId;
                setLiveStatus('Compute budget reached. Waiting for you to continue the run.', 'waiting');
                setBottomProgressState('Compute budget reached. Waiting for you to continue the run.', 'waiting', { completed: true });
                appendAgentSectionItem(
                    panels.sections.final,
                    createAgentRunCard('Compute Budget Reached', 'This run used its current compute budget and is paused until you continue it.', 'warning')
                );
            }

            if (chunk.type === 'interrupted') {
                finalState = 'interrupted';
                if (chunk.resumable !== false) {
                    continueRunId = continueRunId || handlers.runId || currentAgentRunId;
                }
                setLiveStatus('Agent run interrupted before completion.', 'waiting');
                setBottomProgressState(chunk.text || 'Agent run interrupted before completion.', 'waiting', { completed: true });
                appendAgentSectionItem(
                    panels.sections.final,
                    createAgentRunCard('Run Interrupted', chunk.text || 'The run stopped before it could finish. You can resume it from here.', 'warning')
                );
            }

            if (chunk.type === 'error') {
                finalState = 'failed';
                setLiveStatus('');
                const errDiv = document.createElement('div');
                errDiv.className = 'agent-error';
                errDiv.textContent = 'Agent error: ' + chunk.text;
                appendAgentSectionItem(panels.sections.final, errDiv);
            }

            if (chunk.type === 'cancel_requested') {
                setLiveStatus('Cancelling agent run...', 'waiting');
                appendAgentSectionItem(panels.sections.timeline, createAgentRunCard('Cancellation', 'Cancelling agent run...', 'warning'));
            }

            if (chunk.type === 'cancelled') {
                finalState = 'cancelled';
                setLiveStatus('Agent run cancelled.');
                setBottomProgressState('Agent run cancelled.', 'waiting', { completed: true });
                appendAgentSectionItem(panels.sections.final, createAgentRunCard('Run Cancelled', 'The run was cancelled before completion.', 'warning'));
            }

            if (chunk.type === 'done') {
                if (currentContentDiv) currentContentDiv.replaceChildren(renderMarkdownWithThinking(currentContentText));
                const completionText = finalState === 'failed' ? 'Agent run failed.' : finalState === 'paused'
                    ? 'Waiting for you to continue this run.'
                    : (finalState === 'cancelled'
                        ? 'Agent run cancelled.'
                        : (finalState === 'interrupted' ? 'Agent run interrupted.' : 'Agent run completed.'));
                setLiveStatus('');
                setBottomProgressState(completionText, (finalState === 'paused' || finalState === 'interrupted') ? 'waiting' : 'working', {
                    stepText: counterEl.textContent || bottomStepEl.textContent,
                    completed: true,
                });
                upsertAgentFinalSummary(panels, finalState, { continueRunId });
                if (continueRunId) {
                    renderContinueButtons(continueRunId);
                }
                return true; // signal caller to stop
            }

            if (!isUserScrolledUp) chatContainer.scrollTop = chatContainer.scrollHeight;
            return false;
        };

        let streamDone = false;
        while (!streamDone) {
            const { value, done } = await reader.read();
            if (done) break;
            buf += decoder.decode(value, { stream: true });
            const lines = buf.split('\n');
            buf = lines.pop();

            for (const line of lines) {
                if (!line.trim()) continue;
                let chunk;
                try { chunk = JSON.parse(line); } catch { continue; }
                seenEventCount += 1;
                if (processAgentChunk(chunk)) { streamDone = true; break; }
            }
        }

        // Flush any bytes remaining in the TextDecoder and process trailing data
        if (!streamDone) {
            buf += decoder.decode();
            for (const line of buf.split('\n')) {
                if (!line.trim()) continue;
                let chunk;
                try { chunk = JSON.parse(line); } catch { continue; }
                seenEventCount += 1;
                if (processAgentChunk(chunk)) { streamDone = true; break; }
            }
        }

        if (!streamDone) throw new Error('The agent stream disconnected. Open Agent history to reconnect.');
        return {
            text: currentContentText,
            memoryUsageMeta,
            contextBreakdown,
            finalState,
            seenEventCount,
            emptyModelResponse: sawEmptyModelResponse,
            reasoningOnlyResponse: sawReasoningOnlyResponse,
            modelTimeout: sawModelTimeout,
            malformedToolCalls: sawMalformedToolCalls,
        };
    }

    function nativeView(host, id, saved) {
        return NativeActivity.create(host, id, {
            markdown: renderMarkdownWithThinking,
            permission: createPermissionCard,
            focus: focusAgentActionCard,
            scroll: () => scrollToBottom(false),
            undo: undoId => refreshNativeAccess('undo', undoId),
            resume: resumeNativeRun,
        }, saved);
    }

    async function resumeNativeRun(id) {
        if (isStreaming || preparingSend) return;
        const model = currentModelName;
        const data = await loadModelChatState(model);
        const conversation = data.conversations[data.activeConversationId];
        if (!conversation?.messages.some(m => m.metadata?.agentRunId === id) || conversation.activeAgentRunId ||
            model !== currentModelName || !runHost(id) || isStreaming || preparingSend) return;
        const response = await fetch(PROXY_BASE + '/api/agent/runs/' + encodeURIComponent(id));
        if (!response.ok) throw new Error('Run unavailable.');
        const run = await response.json();
        if (run.implementation !== 'native' || run.conversationId !== data.activeConversationId ||
            run.model !== currentModelName || run.backend !== currentModelBackend || !run.canResume ||
            !runHost(id) || isStreaming || preparingSend) throw new Error('Reopen the original paused task to continue.');
        await replayAgentRun(run, { persistResult: true, resume: true });
    }

    async function streamAgentRun(runId, botTextElement, botMessageDiv, handlers = {}) {
        currentAgentRunId = runId;
        activeAgentMessage = botMessageDiv;
        botTextElement.dataset.runId = runId;
        currentAbortController = new AbortController();
        const after = Math.max(0, parseInt(handlers.after, 10) || 0);
        const response = await fetch(`${PROXY_BASE}/api/agent/runs/${encodeURIComponent(runId)}/stream${after > 0 ? `?after=${after}` : ''}`, {
            signal: currentAbortController.signal
        });
        if (!response.ok) throw new Error(`Run stream error: ${response.status}`);
        if (handlers.native) {
            const view = nativeView(botTextElement, runId);
            try {
                await ChatStream.read(response.body, view.event, { agent: true });
                await refreshNativeAccess();
                const result = view.finish();
                if (result.activity.files.length) result.activity.roots = handlers.roots;
                scrollToBottom(false);
                return result;
            } finally { view.clearApproval(); }
        }
        const reader = response.body.getReader();
        return handleAgentStream(botTextElement, botMessageDiv, reader, { ...handlers, runId });
    }

    async function replayAgentRun(run, { persistResult = false, resume = false } = {}) {
        const modelName = run.model || currentModelName;
        const modelData = await loadModelChatState(modelName);
        const conversationId = run.conversationId || (persistResult ? modelData.activeConversationId : null);
        const owner = modelData.conversations[conversationId];
        const previous = owner?.messages.find(m => m.metadata?.agentRunId === run.id);
        if (isStreaming || preparingSend || currentModelName !== modelName || modelData.activeConversationId !== conversationId ||
            !owner || (owner.activeAgentRunId !== run.id && (owner.activeAgentRunId || !previous))) return;
        const botTextElement = runHost(run.id) || addMessageToChatUI(modelName, '', 'bot-message', modelData);
        const botMessageDiv = botTextElement.parentElement;
        botMessageDiv.classList.add('streaming');
        isStreaming = true;
        setComposerAvailability(false);
        if (stopButton) stopButton.style.display = 'flex';
        sendButton.style.display = 'none';

        try {
            if (resume) {
                // A reload during the POST can recover the same turn.
                owner.activeAgentRunId = run.id;
                await saveModelChatState(modelName, modelData);
                const response = await fetch(PROXY_BASE + '/api/agent/runs/' + encodeURIComponent(run.id) + '/resume', {
                    method: 'POST', headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ extendBudgetBy: 20 }),
                });
                if (!response.ok) throw new Error('Continuation unavailable. Reopen this task from history.');
            }
            botTextElement.replaceChildren();
            if (run.implementation !== 'native' && Array.isArray(run.approvedPlans) && run.approvedPlans.length) {
                const audit = document.createElement('div');
                audit.className = 'agent-context-compressed';
                const approvedCount = run.approvedPlans.filter(p => p.approved).length;
                audit.innerHTML = `<span class="compress-icon">📝</span><span>Plan audit: ${approvedCount}/${run.approvedPlans.length} approved</span>`;
                botTextElement.appendChild(audit);
            }
            if (run.implementation !== 'native' && run.status === 'interrupted') {
                const audit = document.createElement('div');
                audit.className = 'agent-context-compressed';
                audit.innerHTML = '<span class="compress-icon">⚠</span><span>This run was interrupted and can be resumed.</span>';
                botTextElement.appendChild(audit);
            }
            const result = await streamAgentRun(run.id, botTextElement, botMessageDiv, {
                modelName, conversationId,
                native: run.implementation === 'native',
                roots: run.requestBody?.nativeAccess?.roots.map(g => g.path),
                onContextBreakdown: (breakdown) => { lastContextBreakdown = breakdown; },
                workspaceRoot: run.workspaceRoot || null,
                yoloMode: run.yoloMode === true,
            });
            if (persistResult && result) {
                const latest = await loadModelChatState(modelName);
                const conversation = latest.conversations[conversationId];
                if (!conversation || (!previous && conversation.activeAgentRunId !== run.id)) return;
                const state = result.finalState;
                const existing = conversation.messages.find(m => m.metadata?.agentRunId === run.id);
                const message = {
                    role: 'assistant',
                    content: result.text || `*(Agent run ${state}.)*`,
                    metadata: {
                        agentRunId: run.id, agentRunState: state,
                        ...(result.activity && { nativeActivity: result.activity }),
                        failed: !result.text || state !== 'completed',
                        partial: !!result.text && state !== 'completed',
                    },
                };
                if (existing) {
                    existing.content = message.content;
                    Object.assign(existing.metadata, message.metadata);
                }
                else conversation.messages.push(message);
                const index = conversation.messages.indexOf(existing || message);
                botMessageDiv.dataset.messageIndex = String(index);
                renderMessageMetadata(botMessageDiv, existing || message, index);
                conversation.activeAgentRunId = null;
                conversation.summary = getConversationSummary(conversation.messages);
                conversation.lastMessageTime = Date.now();
                markConversationWorkingMemoryStale(conversation, 'assistant_response');
                await saveModelChatState(modelName, latest);
                if (modelName === currentModelName) populateConversationSidebar(modelName, latest);
            }
        } catch (error) {
            if (pageClosing) return;
            const errDiv = document.createElement('div');
            errDiv.className = 'agent-error';
            errDiv.textContent = `Run replay failed: ${error.message}`;
            botTextElement.appendChild(errDiv);
        } finally {
            botMessageDiv.classList.remove('streaming');
            if (stopButton) stopButton.style.display = 'none';
            sendButton.style.display = 'flex';
            currentAbortController = null;
            currentAgentRunId = null;
            activeAgentMessage = null;
            isStreaming = false;
            setComposerAvailability(true);
            if (chatWorkflowMode === 'agent') refreshAgentRunHistory();
        }
    }

    // Speech Recognition Setup (local Whisper via proxy)
    let isListening = false;
    let mediaRecorder = null;
    let audioChunks = [];
    let whisperReady = false;
    let rollingTranscribePromise = null;
    let rollingText = '';
    const voicePreviewEl = document.getElementById('voicePreview');

    function setMicState(listening) {
        isListening = listening;
        if (!micButton) return;
        if (listening) {
            micButton.classList.add('listening');
            micButton.innerHTML = createLucideIcon('mic-off', 20).outerHTML;
            micButton.title = 'Stop Recording';
        } else {
            micButton.classList.remove('listening');
            micButton.innerHTML = createLucideIcon('mic', 20).outerHTML;
            micButton.title = 'Voice Input';
        }
    }

    function showVoicePreview(text) {
        if (!voicePreviewEl) return;
        voicePreviewEl.textContent = text || '🎙 Listening…';
        voicePreviewEl.style.display = 'block';
    }

    function hideVoicePreview() {
        if (!voicePreviewEl) return;
        voicePreviewEl.style.display = 'none';
        voicePreviewEl.textContent = '';
    }

    async function transcribeBlob(blob) {
        const base64 = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result.split(',')[1]);
            reader.onerror = reject;
            reader.readAsDataURL(blob);
        });
        const r = await fetch(`${PROXY_BASE}/api/stt/transcribe`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ audio: base64, format: 'webm' })
        });
        const data = await r.json();
        return data.text || '';
    }

    async function ensureWhisperReady() {
        micButton.title = 'Loading Whisper…';
        micButton.innerHTML = createLucideIcon('loader', 20).outerHTML;

        // Kick off load (no-op if already loading or ready)
        try {
            await fetch(`${PROXY_BASE}/api/stt/load`, { method: 'POST' });
        } catch (e) {
            console.error('[STT] Failed to start Whisper:', e);
            setMicState(false);
            alert('Could not start the Whisper server.\n\nMake sure you have installed:\n  pip install faster-whisper flask');
            return false;
        }

        // Poll until ready (handles both fresh start and pre-warm in progress)
        const deadline = Date.now() + 60000;
        while (Date.now() < deadline) {
            await new Promise(r => setTimeout(r, 800));
            try {
                const r = await fetch(`${PROXY_BASE}/api/stt/status`);
                const s = await r.json();
                if (s.status === 'ready') { whisperReady = true; return true; }
                if (s.status !== 'loading') break; // error state
            } catch { /* keep polling */ }
        }

        setMicState(false);
        alert('Could not start the Whisper server.\n\nMake sure you have installed:\n  pip install faster-whisper flask');
        return false;
    }

    async function startRecording() {
        let stream;
        try {
            stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        } catch {
            setMicState(false);
            alert('Microphone access denied. Please allow microphone access and restart the app.');
            return;
        }

        audioChunks = [];
        rollingTranscribePromise = null;
        rollingText = '';

        const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
            ? 'audio/webm;codecs=opus' : '';
        mediaRecorder = new MediaRecorder(stream, mimeType ? { mimeType } : {});

        mediaRecorder.ondataavailable = (e) => {
            if (e.data.size === 0) return;
            audioChunks.push(e.data);

            // Kick off a rolling transcription of all audio collected so far.
            // Using the full accumulated blob (not just the new chunk) avoids
            // repetition, and running it during recording means the result is
            // ready (or nearly ready) the moment the user stops.
            const accBlob = new Blob(audioChunks, { type: mediaRecorder.mimeType || 'audio/webm' });
            rollingTranscribePromise = transcribeBlob(accBlob).then(text => {
                rollingText = text || '';
                if (rollingText) showVoicePreview(rollingText);
            }).catch(() => {});
        };

        mediaRecorder.onstop = async () => {
            stream.getTracks().forEach(t => t.stop());

            // Wait for any in-flight rolling transcription to finish
            if (rollingTranscribePromise) await rollingTranscribePromise.catch(() => {});

            // Use the rolling result if available — it was computed during recording
            // so there's no extra wait. Only fall back to a fresh transcription if
            // nothing came through (e.g. recording was shorter than the timeslice).
            let finalText = rollingText;
            if (!finalText) {
                showVoicePreview('Transcribing…');
                const fullBlob = new Blob(audioChunks, { type: mediaRecorder.mimeType || 'audio/webm' });
                finalText = await transcribeBlob(fullBlob).catch(() => null);
            }

            hideVoicePreview();

            if (finalText) {
                if (messageInput.value && !/\s$/.test(messageInput.value))
                    messageInput.value += ' ';
                messageInput.value += finalText;
                messageInput.dispatchEvent(new Event('input'));
            }
            setMicState(false);
        };

        // Fire ondataavailable every 2 seconds so rolling transcription starts early
        mediaRecorder.start(2000);
        setMicState(true);
        showVoicePreview('');
    }

    if (micButton) {
        micButton.addEventListener('click', async () => {
            if (isListening) {
                if (mediaRecorder && mediaRecorder.state !== 'inactive') mediaRecorder.stop();
                return;
            }
            if (!whisperReady) {
                const ready = await ensureWhisperReady();
                if (!ready) return;
            }
            await startRecording();
        });
    }

    let currentModelName = '';
    let sidebarSearchQuery = '';
    let sidebarTagFilter = '';
    const storageKeyPrefix = 'ollamaBroChat_';
    const sidebarStateKey = 'ollamaBroSidebarState';
    const draftsKey = 'ollamaBroDrafts';
    const personaPresetsKey = 'ollamaBroPersonaPresets';

    let activePersonaName = '';

    const DEFAULT_PRESETS = [
        {
            id: 'default-code-reviewer',
            name: 'Code Reviewer',
            prompt: 'You are an expert code reviewer. Analyze code for bugs, performance issues, security vulnerabilities, and style violations. Provide clear, actionable feedback with specific suggestions for improvement.'
        },
        {
            id: 'default-translator',
            name: 'Translator',
            prompt: 'You are a professional translator. Translate text accurately while preserving tone, nuance, and cultural context. If the target language is not specified, ask before translating.'
        },
        {
            id: 'default-tutor',
            name: 'Tutor',
            prompt: 'You are a patient and encouraging tutor. Explain concepts clearly using simple language and relatable examples. Break down complex topics step by step. Ask clarifying questions to tailor explanations to the student\'s level.'
        },
        {
            id: 'default-storyteller',
            name: 'Storyteller',
            prompt: 'You are a creative storyteller. Craft vivid, engaging narratives with compelling characters and immersive descriptions. Adapt your style and tone to match the genre and mood requested.'
        }
    ];
    // Store available models as objects with name and size
    let availableModels = [];
    let llamaCppModels = []; // [{name, path, size}] — from /api/llamacpp/models
    let currentModelBackend = 'ollama'; // 'ollama' | 'llamacpp'
    let currentLlamaCppPath = null;
    let currentAbortController = null; // Track current request for aborting
    let currentAgentRunId = null;
    let activeAgentMessage = null;
    let selectedFiles = []; // Store selected files (images and documents) for sending
    let latestReadinessReport = null;
    let readinessPollTimer = null;

    // Context management constants
    const DEFAULT_CONTEXT_LIMIT = 4096;   // 4K — local models
    const CLOUD_CONTEXT_LIMIT = 131072;   // 128K — cloud models
    const MAX_MESSAGES_PER_CONVERSATION = 200;
    const MAX_VISIBLE_MESSAGES = 50;
    const WARNING_THRESHOLD = 0.75; // 75% - yellow
    const CRITICAL_THRESHOLD = 0.90; // 90% - red
    const WORKING_MEMORY_RECENT_TURNS = 6;
    const WORKING_MEMORY_RELEVANT_WINDOWS = 3;
    const workingMemoryRefreshJobs = new Map();

    // Context breakdown state (populated by proxy _contextBreakdown events)
    let lastContextBreakdown = null;
    // Last real prompt token count from Ollama (prompt_eval_count)
    let lastRealPromptTokens = null;

    // Detected context limits cache (loaded from DB, refreshed via API)
    let detectedContextLimitsCache = {};
    // Smart scrolling state
    let isUserScrolledUp = false;
    let scrollThreshold = 100; // pixels from bottom to consider "at bottom"
    let isStreaming = false;
    let preparingSend = false;
    let pageClosing = false;
    let showFullHistory = false;

    // Smart scroll functions
    function isNearBottom() {
        const scrollPosition = chatContainer.scrollTop + chatContainer.clientHeight;
        const scrollHeight = chatContainer.scrollHeight;
        return scrollHeight - scrollPosition <= scrollThreshold;
    }

    function scrollToBottom(force = false) {
        if (force || !isUserScrolledUp) {
            chatContainer.scrollTo({
                top: chatContainer.scrollHeight,
                behavior: 'smooth'
            });
        }
    }

    function handleScroll() {
        const wasScrolledUp = isUserScrolledUp;
        isUserScrolledUp = !isNearBottom();

        // Show/hide scroll to bottom button
        const scrollButton = document.getElementById('scrollToBottomButton');
        if (scrollButton) {
            scrollButton.style.display = isUserScrolledUp ? 'flex' : 'none';
        }

        // If user scrolls down to bottom during streaming, resume auto-scroll
        if (wasScrolledUp && !isUserScrolledUp && isStreaming) {
            scrollToBottom(true);
        }
    }

    // Draft persistence functions
    async function saveDraft(conversationId, text) {
        if (!chrome.storage || !chrome.storage.local) return;
        try {
            const drafts = await chrome.storage.local.get(draftsKey);
            const draftData = drafts[draftsKey] || {};
            draftData[conversationId] = {
                text: text,
                timestamp: Date.now()
            };
            await chrome.storage.local.set({ [draftsKey]: draftData });
        } catch (error) {
            console.error('Error saving draft:', error);
        }
    }

    async function loadDraft(conversationId) {
        if (!chrome.storage || !chrome.storage.local) return '';
        try {
            const drafts = await chrome.storage.local.get(draftsKey);
            const draftData = drafts[draftsKey] || {};
            const draft = draftData[conversationId];
            return draft ? draft.text : '';
        } catch (error) {
            console.error('Error loading draft:', error);
            return '';
        }
    }

    async function clearDraft(conversationId) {
        if (!chrome.storage || !chrome.storage.local) return;
        try {
            const drafts = await chrome.storage.local.get(draftsKey);
            const draftData = drafts[draftsKey] || {};
            delete draftData[conversationId];
            await chrome.storage.local.set({ [draftsKey]: draftData });
        } catch (error) {
            console.error('Error clearing draft:', error);
        }
    }

    // Helper function to create Lucide icons as SVG
    function createLucideIcon(iconName, size = 16) {
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('width', size);
        svg.setAttribute('height', size);
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('fill', 'none');
        svg.setAttribute('stroke', 'currentColor');
        svg.setAttribute('stroke-width', '2');
        svg.setAttribute('stroke-linecap', 'round');
        svg.setAttribute('stroke-linejoin', 'round');

        // Define icon paths
        const icons = {
            'copy': '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
            'file-down': '<path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/><polyline points="14 2 14 8 20 8"/><path d="M12 18v-6"/><path d="M9 15l3 3 3-3"/>',
            'file-code': '<path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/><polyline points="14 2 14 8 20 8"/><polyline points="9 13 11 15 9 17"/><polyline points="15 13 13 15 15 17"/>',
            'square': '<rect x="3" y="3" width="18" height="18" rx="2" ry="2"/>',
            'trash-2': '<polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/>',
            'brain': '<path d="M9.5 2A2.5 2.5 0 0 1 12 4.5v15a2.5 2.5 0 0 1-4.96.44 2.5 2.5 0 0 1-2.96-3.08 3 3 0 0 1-.34-5.58 2.5 2.5 0 0 1 1.32-4.24 2.5 2.5 0 0 1 1.98-3A2.5 2.5 0 0 1 9.5 2Z"/><path d="M14.5 2A2.5 2.5 0 0 0 12 4.5v15a2.5 2.5 0 0 0 4.96.44 2.5 2.5 0 0 0 2.96-3.08 3 3 0 0 0 .34-5.58 2.5 2.5 0 0 0-1.32-4.24 2.5 2.5 0 0 0-1.98-3A2.5 2.5 0 0 0 14.5 2Z"/>',
            'chevron-right': '<polyline points="9 18 15 12 9 6"/>',
            'eye': '<path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',
            'settings': '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.1a2 2 0 0 1-1-1.72v-.51a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
            'database': '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5V19A9 3 0 0 0 21 19V5"/><path d="M3 12A9 3 0 0 0 21 12"/>',
            'x': '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
            'plus': '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
            'trash': '<polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
            'download': '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
            'audio-lines': '<path d="M2 10v4"/><path d="M6 6v12"/><path d="M10 3v18"/><path d="M14 6v12"/><path d="M18 10v4"/><path d="M22 10v4"/>',
            'volume-x': '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/>',
            'arrow-left': '<line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/>',
            'arrow-right': '<line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/>',
            'message-square': '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
            'clock': '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
            'bot': '<path d="M12 8V4H8"/><rect x="4" y="8" width="16" height="12" rx="2"/><path d="M2 14h2"/><path d="M20 14h2"/><path d="M15 13v2"/><path d="M9 13v2"/>',
            'zap': '<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>',
            'activity': '<polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/>',
            'flame': '<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"/>',
            'cpu': '<rect x="4" y="4" width="16" height="16" rx="2" ry="2"/><rect x="9" y="9" width="6" height="6"/><line x1="9" y1="1" x2="9" y2="4"/><line x1="15" y1="1" x2="15" y2="4"/><line x1="9" y1="20" x2="9" y2="23"/><line x1="15" y1="20" x2="15" y2="23"/><line x1="20" y1="9" x2="23" y2="9"/><line x1="20" y1="14" x2="23" y2="14"/><line x1="1" y1="9" x2="4" y2="9"/><line x1="1" y1="14" x2="4" y2="14"/>',
            'mic': '<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="22"/>',
            'mic-off': '<line x1="2" y1="2" x2="22" y2="22"/><path d="M18.89 13.23A7.12 7.12 0 0 0 19 12v-2"/><path d="M5 10v2a7 7 0 0 0 12 5"/><path d="M15 9.34V5a3 3 0 0 0-5.68-1.33"/><path d="M9 9v3a3 3 0 0 0 5.12 2.12"/><line x1="12" y1="19" x2="12" y2="22"/>',
            'mic': '<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="22"/>',
            'mic-off': '<line x1="2" y1="2" x2="22" y2="22"/><path d="M18.89 13.23A7.12 7.12 0 0 0 19 12v-2"/><path d="M5 10v2a7 7 0 0 0 12 5"/><path d="M15 9.34V5a3 3 0 0 0-5.68-1.33"/><path d="M9 9v3a3 3 0 0 0 5.12 2.12"/><line x1="12" y1="19" x2="12" y2="22"/>',
            'pencil': '<path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/><path d="m15 5 4 4"/>',
            'refresh-cw': '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
            'search-check': '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/><path d="m9 11 2 2 4-4"/>',
            'search': '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
            'globe': '<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>',
            'chevron-down': '<polyline points="6 9 12 15 18 9"/>',
            'chevron-up': '<polyline points="18 15 12 9 6 15"/>',
            'external-link': '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
            'pin': '<line x1="12" y1="17" x2="12" y2="22"/><path d="M5 17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1v4.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24Z"/>',
            'git-branch': '<line x1="6" y1="3" x2="6" y2="15"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M18 9a9 9 0 0 1-9 9"/><path d="M6 15a9 9 0 0 0 9-9"/>'
        };

        if (icons[iconName]) {
            svg.innerHTML = icons[iconName];
        } else {
            // Fallback to a simple circle if icon not found
            svg.innerHTML = '<circle cx="12" cy="12" r="10"/>';
        }

        return svg;
    }

    // --- Search Step UI ---

    function createSearchStepElement(searchType) {
        const el = document.createElement('div');
        el.classList.add('search-step');
        el.innerHTML = `
            <div class="search-step-header">
                <span class="search-step-spinner"></span>
                <span class="search-step-label">${searchType === 'deep_research' ? 'Researching...' : 'Searching the web...'}</span>
            </div>
        `;
        return el;
    }

    function updateSearchStepWithResults(el, meta) {
        const hasResults = meta.results && meta.results.length > 0;
        const hasUrls = meta.urlsFetched && meta.urlsFetched.length > 0;
        const totalSources = (meta.results?.length || 0) + (meta.urlsFetched?.length || 0);
        const label = meta.searchType === 'deep_research' ? 'Deep research' : 'Web search';
        const icon = meta.searchType === 'deep_research' ? 'search' : 'globe';

        let headerText;
        if (hasResults || hasUrls) {
            headerText = `${label}: ${totalSources} source${totalSources !== 1 ? 's' : ''} found`;
            if (meta.contextTokens > 0) {
                headerText += ` · ~${meta.contextTokens} tokens`;
            }
        } else {
            headerText = `${label}: no results found`;
        }

        // Build results list HTML
        let resultsHtml = '';
        const safeDomain = (url) => {
            try { return new URL(url).hostname.replace('www.', ''); }
            catch { return url.slice(0, 30); }
        };

        if (hasResults) {
            resultsHtml += meta.results.map(r => {
                const domain = r.url ? safeDomain(r.url) : '';
                const safeUrl = (r.url || '').replace(/"/g, '&quot;');
                const safeTitle = (r.title || '').replace(/</g, '&lt;').replace(/>/g, '&gt;');
                return `<a class="search-result-item" href="${safeUrl}" target="_blank" rel="noopener">
                    <span class="search-result-domain">${domain}</span>
                    <span class="search-result-title">${safeTitle}</span>
                </a>`;
            }).join('');
        }
        if (hasUrls) {
            resultsHtml += meta.urlsFetched.map(u => {
                const domain = u.url ? safeDomain(u.url) : '';
                const safeUrl = (u.url || '').replace(/"/g, '&quot;');
                return `<a class="search-result-item" href="${safeUrl}" target="_blank" rel="noopener">
                    <span class="search-result-domain">${domain}</span>
                    <span class="search-result-title">${safeUrl}</span>
                </a>`;
            }).join('');
        }

        const hasContent = resultsHtml.length > 0;

        el.innerHTML = `
            <div class="search-step-header ${hasContent ? 'search-step-toggle' : ''}" ${hasContent ? 'role="button" tabindex="0"' : ''}>
                <span class="search-step-icon"></span>
                <span class="search-step-label">${headerText}</span>
                ${hasContent ? '<span class="search-step-chevron"></span>' : ''}
            </div>
            ${hasContent ? `<div class="search-step-results" style="display:none">${resultsHtml}</div>` : ''}
        `;

        // Add icon SVGs
        el.querySelector('.search-step-icon').appendChild(createLucideIcon(icon, 14));
        if (hasContent) {
            el.querySelector('.search-step-chevron').appendChild(createLucideIcon('chevron-down', 14));
        }

        // Toggle expand/collapse
        const header = el.querySelector('.search-step-toggle');
        if (header) {
            header.addEventListener('click', () => {
                const results = el.querySelector('.search-step-results');
                const chevron = el.querySelector('.search-step-chevron');
                if (results.style.display === 'none') {
                    results.style.display = 'flex';
                    chevron.innerHTML = '';
                    chevron.appendChild(createLucideIcon('chevron-up', 14));
                } else {
                    results.style.display = 'none';
                    chevron.innerHTML = '';
                    chevron.appendChild(createLucideIcon('chevron-down', 14));
                }
            });
        }

        el.classList.add('search-step-done');

        // If heuristic triggered (auto-search), add a subtle indicator
        if (meta.heuristicTriggered) {
            const tag = document.createElement('span');
            tag.classList.add('search-step-auto-tag');
            tag.textContent = 'auto';
            tag.title = 'Search was triggered automatically based on your message';
            el.querySelector('.search-step-header').appendChild(tag);
        }
    }

    // Token estimation functions
    function estimateTokens(text) {
        if (!text || typeof text !== 'string') return 0;
        // Approximate BPE tokenization using the GPT-2/LLaMA pretokenization regex
        // (same pattern used by tiktoken/minbpe before the actual BPE encoding step).
        // Handles contractions, numbers, punctuation, and whitespace absorption correctly.
        // Exact counting would require shipping the full BPE vocab table (~5MB).
        const GPT2_PATTERN = /'(?:[sdmt]|ll|ve|re)| ?\w+| ?\d+| ?[^\s\w]+|\s+(?!\S)|\s+/gi;
        const pieces = text.match(GPT2_PATTERN) || [];
        // Each piece is 1 BPE token for common/short words; rare or long pieces split ~every 4 chars.
        return pieces.reduce((sum, p) => {
            const len = p.trimStart().length;
            return sum + (len <= 8 ? 1 : Math.ceil(len / 4));
        }, 0);
    }

    function getConversationTokenCount(messages) {
        if (!Array.isArray(messages)) return 0;
        return messages.reduce((total, msg) => {
            const contentTokens = estimateTokens(msg.role === 'assistant' ? ChatStream.answer(msg.content) : msg.content || '');
            // Add overhead for message structure (role, etc.)
            return total + contentTokens + 4;
        }, 0);
    }

    function formatTokenCount(count) {
        if (count >= 1000) {
            return `${(count / 1000).toFixed(1)}k tokens`;
        }
        return `${count} tokens`;
    }

    function createEmptyWorkingMemory() {
        return {
            summary: '',
            goals: [],
            constraints: [],
            decisions: [],
            openQuestions: [],
            keyFacts: [],
            filesInPlay: [],
            latestOutputs: [],
            sourceMessageCount: 0,
            lastUpdatedAt: null,
            stale: true,
            refreshReason: null,
        };
    }

    function uniqueWorkingMemoryItems(items, maxItems = 6, maxLen = 220) {
        const seen = new Set();
        const next = [];
        for (const value of Array.isArray(items) ? items : []) {
            const text = String(value || '').replace(/\s+/g, ' ').trim().slice(0, maxLen);
            if (!text) continue;
            const key = text.toLowerCase();
            if (seen.has(key)) continue;
            seen.add(key);
            next.push(text);
            if (next.length >= maxItems) break;
        }
        return next;
    }

    function normalizeWorkingMemoryState(value) {
        const next = createEmptyWorkingMemory();
        if (value && typeof value === 'object' && !Array.isArray(value)) {
            next.summary = String(value.summary || '').replace(/\s+/g, ' ').trim().slice(0, 500);
            next.goals = uniqueWorkingMemoryItems(value.goals);
            next.constraints = uniqueWorkingMemoryItems(value.constraints);
            next.decisions = uniqueWorkingMemoryItems(value.decisions);
            next.openQuestions = uniqueWorkingMemoryItems(value.openQuestions);
            next.keyFacts = uniqueWorkingMemoryItems(value.keyFacts);
            next.filesInPlay = uniqueWorkingMemoryItems(value.filesInPlay, 6, 160);
            next.latestOutputs = uniqueWorkingMemoryItems(value.latestOutputs, 4, 260);
            next.sourceMessageCount = Math.max(0, parseInt(value.sourceMessageCount, 10) || 0);
            next.lastUpdatedAt = value.lastUpdatedAt ? String(value.lastUpdatedAt) : null;
            next.stale = value.stale !== false;
            next.refreshReason = value.refreshReason ? String(value.refreshReason).trim().slice(0, 80) : null;
        }
        return next;
    }

    function hasWorkingMemoryContent(value) {
        const wm = normalizeWorkingMemoryState(value);
        return !!(
            wm.summary ||
            wm.goals.length ||
            wm.constraints.length ||
            wm.decisions.length ||
            wm.openQuestions.length ||
            wm.keyFacts.length ||
            wm.filesInPlay.length ||
            wm.latestOutputs.length
        );
    }

    function normalizeConversationRecord(conversation, conversationId = null) {
        let changed = false;
        const next = (conversation && typeof conversation === 'object' && !Array.isArray(conversation))
            ? { ...conversation }
            : {};

        if (!Array.isArray(next.messages)) {
            next.messages = [];
            changed = true;
        }
        if (!next.id) {
            next.id = conversationId || generateUUID();
            changed = true;
        }
        if (typeof next.summary !== 'string') {
            next.summary = getConversationSummary(next.messages);
            changed = true;
        }
        if (!Number.isFinite(next.lastMessageTime)) {
            next.lastMessageTime = Date.now();
            changed = true;
        }

        const normalizedWorkingMemory = normalizeWorkingMemoryState(next.workingMemory);
        if (JSON.stringify(next.workingMemory || null) !== JSON.stringify(normalizedWorkingMemory)) {
            next.workingMemory = normalizedWorkingMemory;
            changed = true;
        }

        return { data: next, changed };
    }

    function markConversationWorkingMemoryStale(conversation, reason = 'updated') {
        if (!conversation || typeof conversation !== 'object') return createEmptyWorkingMemory();
        const wm = normalizeWorkingMemoryState(conversation.workingMemory);
        wm.stale = true;
        wm.refreshReason = reason;
        wm.sourceMessageCount = Math.min(wm.sourceMessageCount || 0, Array.isArray(conversation.messages) ? conversation.messages.length : 0);
        conversation.workingMemory = wm;
        return wm;
    }

    function buildConversationFingerprint(messages) {
        const relevant = (Array.isArray(messages) ? messages : []).filter(msg => msg && (msg.role === 'user' || msg.role === 'assistant'));
        const tail = relevant.slice(-4).map(msg => ({
            role: msg.role,
            content: String(msg.content || '').slice(0, 200),
            pinned: msg.pinned === true,
            attachments: (msg.attachments || []).map(att => att?.fileName || '').slice(0, 4),
        }));
        return JSON.stringify({ count: relevant.length, tail });
    }

    function sanitizeMessageForWorkingMemoryRequest(message) {
        const next = {
            role: message?.role === 'assistant' ? 'assistant' : 'user',
            content: message?.role === 'assistant' ? ChatStream.answer(message.content) : String(message?.content || ''),
            pinned: message?.pinned === true,
        };
        const attachments = (message?.attachments || message?.images || []).map(att => ({
            type: att?.type || null,
            fileName: att?.fileName || null,
            mimeType: att?.mimeType || null,
            summary: att?.summary || null,
            excerpt: att?.excerpt || null,
            pageCount: att?.pageCount || null,
            chunkCount: att?.chunkCount || null,
            parser: att?.parser || null,
        })).filter(att => att.fileName || att.summary || att.excerpt);
        if (attachments.length > 0) next.attachments = attachments;
        return next;
    }

    async function requestWorkingMemoryRefresh(messages, existingWorkingMemory, { modelName, backend } = {}) {
        const response = await fetch(`${PROXY_BASE}/api/conversation/working-memory`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                model: modelName || currentModelName,
                backend: backend || currentModelBackend,
                messages: (Array.isArray(messages) ? messages : []).map(sanitizeMessageForWorkingMemoryRequest),
                workingMemory: normalizeWorkingMemoryState(existingWorkingMemory),
            }),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
            throw new Error(data.error || 'Failed to refresh conversation brief.');
        }
        return normalizeWorkingMemoryState(data.workingMemory);
    }

    async function refreshConversationWorkingMemoryState(modelName, backend, modelData, conversation, { force = false, reason = 'refresh' } = {}) {
        if (!conversation || !modelData) return null;
        const key = `${modelName}::${conversation.id}`;
        const relevantMessages = ChatStream.promptMessages(conversation.messages);
        if (!force && !buildConversationPromptPlan(conversation, modelData, modelName, backend).shouldRefreshWorkingMemory) return null;

        const existingJob = workingMemoryRefreshJobs.get(key);
        if (existingJob) {
            const result = await existingJob.catch(() => null);
            if (result) return result;
        }

        const snapshotFingerprint = buildConversationFingerprint(relevantMessages);
        const snapshotMessages = relevantMessages.map(msg => sanitizeMessageForWorkingMemoryRequest(msg));
        const snapshotWorkingMemory = normalizeWorkingMemoryState(conversation.workingMemory);

        const job = (async () => {
            const nextWorkingMemory = await requestWorkingMemoryRefresh(snapshotMessages, snapshotWorkingMemory, {
                modelName,
                backend,
            });
            // A user may already be on the next turn. Merge only the brief into
            // the latest matching record, never write back a stale transcript.
            const latest = await loadModelChatState(modelName);
            const target = latest.conversations?.[conversation.id];
            if (!target || isStreaming || preparingSend ||
                buildConversationFingerprint(ChatStream.promptMessages(target.messages)) !== snapshotFingerprint) return null;
            target.workingMemory = {
                ...nextWorkingMemory,
                stale: false,
                refreshReason: reason,
            };
            await saveModelChatState(modelName, latest);
            if (currentModelName === modelName && latest.activeConversationId === conversation.id) {
                upsertConversationBriefCard(target);
            }
            return target.workingMemory;
        })();

        workingMemoryRefreshJobs.set(key, job);
        try {
            return await job;
        } finally {
            if (workingMemoryRefreshJobs.get(key) === job) {
                workingMemoryRefreshJobs.delete(key);
            }
        }
    }

    async function queueConversationWorkingMemoryRefresh(modelName, backend, conversationId, { force = false, reason = 'background' } = {}) {
        const modelData = await loadModelChatState(modelName);
        const conversation = modelData?.conversations?.[conversationId];
        if (!conversation) return null;
        return refreshConversationWorkingMemoryState(modelName, backend, modelData, conversation, { force, reason });
    }

    function formatWorkingMemoryTimestamp(value) {
        if (!value) return 'Not generated yet';
        const date = new Date(value);
        if (Number.isNaN(date.getTime())) return 'Not generated yet';
        return date.toLocaleString();
    }

    function appendWorkingMemorySection(cardBody, title, items) {
        if (!Array.isArray(items) || items.length === 0) return;
        const section = document.createElement('div');
        section.className = 'conversation-brief-section';

        const label = document.createElement('div');
        label.className = 'conversation-brief-section-title';
        label.textContent = title;
        section.appendChild(label);

        const list = document.createElement('ul');
        list.className = 'conversation-brief-list';
        items.forEach(item => {
            const li = document.createElement('li');
            li.textContent = item;
            list.appendChild(li);
        });
        section.appendChild(list);
        cardBody.appendChild(section);
    }

    function createConversationBriefCard(conversation) {
        if (!conversation) return null;
        const wm = normalizeWorkingMemoryState(conversation.workingMemory);
        const totalMessages = Array.isArray(conversation.messages) ? conversation.messages.filter(msg => msg.role === 'user' || msg.role === 'assistant').length : 0;
        if (totalMessages < 2 && !hasWorkingMemoryContent(wm)) return null;

        const card = document.createElement('section');
        card.id = 'conversationBriefCard';
        card.className = 'conversation-brief-card';

        const header = document.createElement('div');
        header.className = 'conversation-brief-header';

        const titleWrap = document.createElement('div');
        const kicker = document.createElement('div');
        kicker.className = 'conversation-brief-kicker';
        kicker.textContent = 'Conversation Brief';
        const title = document.createElement('div');
        title.className = 'conversation-brief-title';
        title.textContent = wm.stale ? 'Refresh for an updated summary' : 'Tracking the current task state';
        const meta = document.createElement('div');
        meta.className = 'conversation-brief-meta';
        meta.textContent = `${totalMessages} messages · ${formatWorkingMemoryTimestamp(wm.lastUpdatedAt)}`;
        titleWrap.appendChild(kicker);
        titleWrap.appendChild(title);
        titleWrap.appendChild(meta);
        header.appendChild(titleWrap);

        const actions = document.createElement('div');
        actions.className = 'conversation-brief-actions';

        const status = document.createElement('span');
        status.className = `conversation-brief-status${wm.stale ? ' stale' : ''}`;
        status.textContent = wm.stale ? 'Stale' : 'Ready';
        actions.appendChild(status);

        const refreshBtn = document.createElement('button');
        refreshBtn.className = 'conversation-brief-refresh';
        refreshBtn.textContent = 'Refresh';
        refreshBtn.addEventListener('click', async () => {
            refreshBtn.disabled = true;
            const original = refreshBtn.textContent;
            refreshBtn.textContent = 'Refreshing...';
            try {
                const modelData = await loadModelChatState(currentModelName);
                const activeConvId = modelData?.activeConversationId;
                const activeConversation = activeConvId ? modelData?.conversations?.[activeConvId] : null;
                if (activeConversation) {
                    await refreshConversationWorkingMemoryState(currentModelName, currentModelBackend, modelData, activeConversation, {
                        force: true,
                        reason: 'manual',
                    });
                }
            } catch (err) {
                console.error('[WorkingMemory] Manual refresh failed:', err);
                alert(`Could not refresh the conversation brief: ${err.message}`);
            } finally {
                refreshBtn.disabled = false;
                refreshBtn.textContent = original;
            }
        });
        actions.appendChild(refreshBtn);
        header.appendChild(actions);

        const body = document.createElement('div');
        body.className = 'conversation-brief-body';

        const summary = document.createElement('div');
        summary.className = 'conversation-brief-summary';
        summary.textContent = wm.summary || 'A brief is generated as the context fills. You can also refresh it manually.';
        body.appendChild(summary);

        appendWorkingMemorySection(body, 'Goals', wm.goals);
        appendWorkingMemorySection(body, 'Constraints', wm.constraints);
        appendWorkingMemorySection(body, 'Decisions', wm.decisions);
        appendWorkingMemorySection(body, 'Open Questions', wm.openQuestions);
        appendWorkingMemorySection(body, 'Key Facts', wm.keyFacts);
        appendWorkingMemorySection(body, 'Files In Play', wm.filesInPlay);
        appendWorkingMemorySection(body, 'Recent Outputs', wm.latestOutputs);

        card.appendChild(header);
        card.appendChild(body);
        return card;
    }

    function upsertConversationBriefCard(conversation) {
        const existing = document.getElementById('conversationBriefCard');
        if (existing) existing.remove();
        const card = createConversationBriefCard(conversation);
        if (!card) return;
        const readinessCard = document.getElementById('startupReadinessCard');
        if (readinessCard && readinessCard.parentElement === chatContainer) {
            if (readinessCard.nextSibling) {
                chatContainer.insertBefore(card, readinessCard.nextSibling);
            } else {
                chatContainer.appendChild(card);
            }
            return;
        }
        chatContainer.prepend(card);
    }

    function scorePromptMessageRelevance(message, queryTokens) {
        if (!queryTokens || queryTokens.size === 0) return 0;
        const attachments = (message.attachments || []).map(att => `${att.fileName || ''} ${att.summary || ''} ${att.excerpt || ''}`).join(' ');
        const haystack = `${message.content || ''} ${attachments}`.toLowerCase();
        let score = 0;
        queryTokens.forEach(token => {
            if (haystack.includes(token)) score += token.length >= 6 ? 2 : 1;
        });
        if (message.pinned) score += 6;
        return score;
    }

    function addPromptContextWindow(selected, messages, index) {
        if (!Array.isArray(messages) || index < 0 || index >= messages.length) return;
        selected.add(index);
        if (messages[index].role === 'assistant' && index > 0 && messages[index - 1].role === 'user') {
            selected.add(index - 1);
        }
        if (messages[index].role === 'user' && index + 1 < messages.length && messages[index + 1].role === 'assistant') {
            selected.add(index + 1);
        }
    }

    function buildConversationPromptPlan(conversation, modelData, model = currentModelName, backend = currentModelBackend) {
        const roleMessages = ChatStream.promptMessages(conversation?.messages);
        const effectiveLimit = Math.max(1, getEffectiveContextLimit(model, modelData, backend));
        const rawEstimatedTokens = getConversationTokenCount(roleMessages) + estimateTokens(modelData?.systemPrompt || '');
        const usageRatio = rawEstimatedTokens / effectiveLimit;
        const workingMemory = normalizeWorkingMemoryState(conversation?.workingMemory);
        const shouldRefreshWorkingMemory = ChatStream.needsBrief(usageRatio, roleMessages.length, workingMemory.sourceMessageCount);
        const useWorkingMemory = hasWorkingMemoryContent(workingMemory) && usageRatio >= ChatStream.briefThreshold;

        if (!useWorkingMemory) {
            return {
                selectedMessages: roleMessages,
                useWorkingMemory: false,
                shouldRefreshWorkingMemory,
                usageRatio,
                droppedMessageCount: 0,
            };
        }

        const selected = new Set();
        const tailStart = Math.max(0, roleMessages.length - WORKING_MEMORY_RECENT_TURNS);
        for (let i = tailStart; i < roleMessages.length; i += 1) {
            selected.add(i);
        }

        roleMessages.forEach((message, index) => {
            if (message.pinned) addPromptContextWindow(selected, roleMessages, index);
        });

        const latestUserMessage = [...roleMessages].reverse().find(msg => msg.role === 'user');
        const queryTokens = tokenizeAttachmentQuery(latestUserMessage?.content || '');
        const candidates = roleMessages
            .map((message, index) => ({ index, score: scorePromptMessageRelevance(message, queryTokens) }))
            .filter(item => item.index < tailStart && item.score > 0)
            .sort((a, b) => b.score - a.score || a.index - b.index)
            .slice(0, WORKING_MEMORY_RELEVANT_WINDOWS);
        candidates.forEach(item => addPromptContextWindow(selected, roleMessages, item.index));

        const selectedMessages = [...selected]
            .sort((a, b) => a - b)
            .map(index => roleMessages[index]);

        return {
            selectedMessages,
            useWorkingMemory: true,
            shouldRefreshWorkingMemory,
            usageRatio,
            droppedMessageCount: Math.max(0, roleMessages.length - selectedMessages.length),
        };
    }

    async function updateContextIndicator(messages, systemPrompt = '', modelData = null, realPromptTokens = null) {
        const messageTokens = getConversationTokenCount(messages);
        const systemPromptTokens = estimateTokens(systemPrompt);
        const totalEstimated = messageTokens + systemPromptTokens;

        // Get effective context limit
        const effectiveLimit = getEffectiveContextLimit(currentModelName, modelData);
        const isCloud = isCloudModel(currentModelName);
        const hasOverride = modelData && modelData.contextLimitOverride && modelData.contextLimitOverride > 0;

        // Use real token count if available, otherwise estimated
        if (realPromptTokens != null) lastRealPromptTokens = realPromptTokens;
        const displayTokens = lastRealPromptTokens || totalEstimated;
        const isActual = !!lastRealPromptTokens;

        // Update header text
        let headerText = formatTokenCount(displayTokens);
        if (isActual) headerText += ' ✓';
        contextIndicatorText.textContent = headerText;

        // Calculate percentage
        const usagePercent = ((displayTokens / effectiveLimit) * 100).toFixed(1);

        // --- Segmented bar ---
        const segSystem = document.getElementById('segSystem');
        const segSearch = document.getElementById('segSearch');
        const segWorkingMemory = document.getElementById('segWorkingMemory');
        const segConversation = document.getElementById('segConversation');
        const meterLabel = document.getElementById('contextMeterLabel');

        let sysPct = 0, searchPct = 0, workingMemoryPct = 0, convPct = 0;
        let sysTokens = systemPromptTokens, searchTokens = 0, workingMemoryTokens = 0, convTokens = messageTokens;

        if (lastContextBreakdown) {
            // Use proxy-reported breakdown (includes injected context)
            sysTokens = lastContextBreakdown.systemPromptTokens || 0;
            searchTokens = lastContextBreakdown.searchContextTokens || 0;
            workingMemoryTokens = lastContextBreakdown.workingMemoryTokens || 0;
            convTokens = lastContextBreakdown.conversationTokens || 0;
        }

        const totalForBar = isActual ? lastRealPromptTokens : (sysTokens + searchTokens + workingMemoryTokens + convTokens);
        if (effectiveLimit > 0) {
            sysPct = Math.min((sysTokens / effectiveLimit) * 100, 100);
            searchPct = Math.min((searchTokens / effectiveLimit) * 100, 100);
            workingMemoryPct = Math.min((workingMemoryTokens / effectiveLimit) * 100, 100);
            convPct = Math.min((convTokens / effectiveLimit) * 100, 100);
            // If we have actual tokens, scale segments proportionally
            if (isActual && (sysTokens + searchTokens + workingMemoryTokens + convTokens) > 0) {
                const scale = lastRealPromptTokens / (sysTokens + searchTokens + workingMemoryTokens + convTokens);
                sysPct = Math.min((sysTokens * scale / effectiveLimit) * 100, 100);
                searchPct = Math.min((searchTokens * scale / effectiveLimit) * 100, 100);
                workingMemoryPct = Math.min((workingMemoryTokens * scale / effectiveLimit) * 100, 100);
                convPct = Math.min((convTokens * scale / effectiveLimit) * 100, 100);
            }
        }

        if (segSystem) segSystem.style.width = `${sysPct}%`;
        if (segSearch) segSearch.style.width = `${searchPct}%`;
        if (segWorkingMemory) segWorkingMemory.style.width = `${workingMemoryPct}%`;
        if (segConversation) segConversation.style.width = `${convPct}%`;

        // Hover label
        if (meterLabel) {
            const parts = [];
            if (sysTokens > 0) parts.push(`System: ${formatTokenCount(sysTokens)}`);
            if (searchTokens > 0) parts.push(`Search: ${formatTokenCount(searchTokens)}`);
            if (workingMemoryTokens > 0) parts.push(`Brief: ${formatTokenCount(workingMemoryTokens)}`);
            if (convTokens > 0) parts.push(`Chat: ${formatTokenCount(convTokens)}`);
            meterLabel.textContent = parts.join(' · ');
        }

        // Build enhanced tooltip
        let tooltipText = `📊 Context: ${formatTokenCount(displayTokens)} / ${formatContextLimit(effectiveLimit)} (${usagePercent}%)\n`;
        if (isActual) {
            tooltipText += `✓ Actual token count from model\n`;
            tooltipText += `  (estimated was ${formatTokenCount(totalEstimated)})\n`;
            const injected = lastRealPromptTokens - totalEstimated;
            if (injected > 50) {
                tooltipText += `  ~${formatTokenCount(injected)} from search/memory injection\n`;
            }
        }
        tooltipText += `\n`;
        if (sysTokens > 0) tooltipText += `🔵 System prompt: ${formatTokenCount(sysTokens)}\n`;
        if (searchTokens > 0) tooltipText += `🟢 Search/web context: ${formatTokenCount(searchTokens)}\n`;
        if (workingMemoryTokens > 0) tooltipText += `🟣 Conversation brief: ${formatTokenCount(workingMemoryTokens)}\n`;
        tooltipText += `⚪ Conversation: ${formatTokenCount(convTokens)}\n`;
        tooltipText += `\nWindow: ${formatContextLimit(effectiveLimit)}`;
        if (isCloud) tooltipText += ` (cloud)`;
        else tooltipText += ` (local)`;
        tooltipText += `\n`;

        if (hasOverride) {
            tooltipText += `💡 Custom limit set in Settings.\n`;
        } else {
            tooltipText += `💡 Set a custom context limit in Settings.`;
        }

        contextIndicator.title = tooltipText;

        // Update color based on usage
        const usageRatio = displayTokens / effectiveLimit;
        contextIndicator.classList.remove('warning', 'critical');

        if (usageRatio >= CRITICAL_THRESHOLD) {
            contextIndicator.classList.add('critical');
        } else if (usageRatio >= WARNING_THRESHOLD) {
            contextIndicator.classList.add('warning');
        }
    }

    function makeCloudBadge(size = 14) {
        const span = document.createElement('span');
        span.className = 'cloud-icon cap-badge';
        span.title = 'Cloud model';
        span.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" fill="#3b82f6" viewBox="0 0 16 16"><path d="M4.406 3.342A5.53 5.53 0 0 1 8 2c2.69 0 4.923 2 5.166 4.579C14.758 6.804 16 8.137 16 9.773 16 11.569 14.502 13 12.687 13H3.781C1.708 13 0 11.366 0 9.318c0-1.763 1.266-3.223 2.942-3.593.143-.863.698-1.723 1.464-2.383z"/></svg>`;
        return span;
    }

    // Cloud model detection
    function isCloudModel(modelName) {
        if (!modelName || typeof modelName !== 'string') return false;

        const normalizedName = modelName.toLowerCase();

        // Pattern 1: common cloud naming variants
        if (normalizedName.includes(':cloud') || normalizedName.includes('.cloud') || normalizedName.endsWith('-cloud')) {
            return true;
        }

        // Pattern 2: cloud models report zero local disk usage
        const model = availableModels.find(m => m.name === modelName);
        if (!model) return false;

        const numericSize = typeof model.size === 'number' ? model.size : Number(model.size);
        return Number.isFinite(numericSize) && numericSize === 0;
    }

    function getContextCacheKey(modelName, backend = currentModelBackend, modelPath = currentLlamaCppPath) {
        if (backend === 'llamacpp') return `llamacpp:${modelPath || modelName}`;
        return `${backend || 'ollama'}:${modelName}`;
    }

    function getLlamaCppModelMetaByPath(modelPath) {
        if (!modelPath) return null;
        return availableModels.find(m => m._backend === 'llamacpp' && m._path === modelPath)
            || llamaCppModels.find(m => m.path === modelPath)
            || null;
    }

    function getCurrentLlamaCppModelMeta() {
        if (currentModelBackend !== 'llamacpp') return null;
        return getLlamaCppModelMetaByPath(currentLlamaCppPath)
            || availableModels.find(m => m._backend === 'llamacpp' && m.name === currentModelName)
            || null;
    }

    function modelSupportsImageAttachments(modelMeta) {
        if (!modelMeta) return false;
        return !!(modelMeta._capabilities?.vision || modelMeta.capabilities?.vision);
    }

    async function persistActiveBackendState({ backend, ollamaModel = null, llamaPath = null, llamaName = null }) {
        const update = { lastActiveBackend: backend || 'ollama' };
        if (ollamaModel) update.lastUsedOllamaModel = ollamaModel;
        if (llamaPath) update.lastUsedLlamaCppPath = llamaPath;
        if (llamaName) update.lastUsedLlamaCppModel = llamaName;
        await chrome.storage.local.set(update);
    }

    // Get effective context limit for current model
    function getEffectiveContextLimit(modelName, modelData, backend = currentModelBackend, modelPath = currentLlamaCppPath) {
        // Check for user override first
        if (modelData && modelData.contextLimitOverride && modelData.contextLimitOverride > 0) {
            return modelData.contextLimitOverride;
        }

        // Check detected cache
        const cacheKey = getContextCacheKey(modelName, backend, modelPath);
        if (detectedContextLimitsCache[cacheKey] !== undefined) {
            return detectedContextLimitsCache[cacheKey];
        }

        // Fallback based on model type
        if (isCloudModel(modelName)) {
            return CLOUD_CONTEXT_LIMIT; // 131072 (128K)
        }

        return DEFAULT_CONTEXT_LIMIT; // 4096 (4K)
    }

    // Format context limit for display
    function formatContextLimit(limit) {
        if (limit >= 1000) {
            return `${(limit / 1000).toFixed(0)}k`;
        }
        return `${limit}`;
    }

    function toggleFileUploadUI(show) {
        if (fileButton) {
            fileButton.style.display = show ? 'flex' : 'none';
        }
    }

    function setComposerAvailability(enabled) {
        messageInput.disabled = !enabled;
        sendButton.disabled = !enabled;
        if (!enabled) {
            stopButton.style.display = 'none';
            loadingIndicator.style.display = 'none';
        }
    }

    function formatReadinessState(state) {
        switch (state) {
            case 'ready': return 'Ready';
            case 'blocked': return 'Blocked';
            case 'degraded': return 'Needs Attention';
            case 'no_models': return 'No Models';
            case 'unreachable': return 'Offline';
            case 'needs_attention': return 'Needs Setup';
            default: return String(state || 'unknown').replace(/_/g, ' ');
        }
    }

    function ensureSettingsSectionExpanded(toggleId, bodyId) {
        const toggle = document.getElementById(toggleId);
        const body = document.getElementById(bodyId);
        if (!toggle || !body || body.classList.contains('expanded')) return;
        toggleSection(toggleId, bodyId);
    }

    function openSettingsSection(section) {
        openSettingsModal();
        const sections = {
            ollama: ['ollamaSectionToggle', 'ollamaSectionBody'],
            llamaCpp: ['llamaCppSectionToggle', 'llamaCppSectionBody'],
            memory: ['memorySectionToggle', 'memorySectionBody'],
            tts: ['ttsSectionToggle', 'ttsSectionBody'],
            modelMgmt: ['modelMgmtSectionToggle', 'modelMgmtSectionBody'],
            apiKeys: ['apiKeysSectionToggle', 'apiKeysSectionBody'],
        };
        const target = sections[section];
        if (target) showSettingsPanel(target[1]);
    }

    async function fetchReadinessReport() {
        const proxyMismatch = await verifyProxyVersion();
        if (proxyMismatch) {
            latestReadinessReport = proxyMismatch;
            return proxyMismatch;
        }

        const response = await fetch(`${PROXY_BASE}/api/readiness`);
        if (!response.ok) {
            throw new Error(`Readiness API error: ${response.status}`);
        }
        latestReadinessReport = await response.json();
        return latestReadinessReport;
    }

    function proxyBuildMatchesApp(proxyInfo) {
        if (!proxyInfo || proxyInfo.appName !== 'ollama-brah') return false;

        const expectedVersion = appBuildInfo?.appVersion || window._appVersion;
        const expectedPackageVersion = appBuildInfo?.packageVersion || expectedVersion;
        const versionMatches = proxyInfo.appVersion === expectedVersion || proxyInfo.packageVersion === expectedPackageVersion;
        if (!versionMatches) return false;

        if (appBuildInfo?.sourceHash && proxyInfo.sourceHash && appBuildInfo.sourceHash !== proxyInfo.sourceHash) {
            return false;
        }

        return true;
    }

    function buildProxyMismatchReport(proxyInfo, detail, { restartable = true } = {}) {
        const expectedLabel = [
            appBuildInfo?.appVersion || window._appVersion ? `app ${appBuildInfo?.appVersion || window._appVersion}` : null,
            appBuildInfo?.sourceHash ? `source ${appBuildInfo.sourceHash}` : null,
        ].filter(Boolean).join(', ');

        const detectedLabel = proxyInfo
            ? [
                proxyInfo.appVersion ? `app ${proxyInfo.appVersion}` : null,
                proxyInfo.sourceHash ? `source ${proxyInfo.sourceHash}` : null,
                proxyInfo.pid ? `pid ${proxyInfo.pid}` : null,
            ].filter(Boolean).join(', ')
            : detail;

        return {
            checkedAt: new Date().toISOString(),
            overallState: 'blocked',
            chatAvailable: false,
            primaryBackend: null,
            blockingIssues: [{
                id: 'stale_proxy',
                title: 'Internal proxy needs restart',
                detail: `The UI is not connected to the proxy build it started with. Expected ${expectedLabel || 'this app build'}; detected ${detectedLabel || 'an older proxy'}.`
            }],
            warnings: [],
            recommendedActions: isElectron && restartable
                ? [
                    { id: 'restart_proxy', label: 'Restart proxy', description: 'Stop the old proxy and start the current app proxy.' },
                    { id: 'retry', label: 'Check again', description: 'Refresh the proxy version check.' }
                ]
                : [{ id: 'retry', label: 'Check again', description: 'Refresh the proxy version check.' }],
            checks: {
                proxy: {
                    status: 'stale',
                    message: detail || 'The proxy build does not match the UI build.',
                    expected: appBuildInfo || { appVersion: window._appVersion },
                    detected: proxyInfo || null,
                }
            }
        };
    }

    async function verifyProxyVersion() {
        try {
            const response = await fetch(`${PROXY_BASE}/api/version`, { cache: 'no-store' });
            if (!response.ok) {
                let restartable = false;
                try {
                    const readiness = await fetch(`${PROXY_BASE}/api/readiness`, { cache: 'no-store' });
                    if (readiness.ok) {
                        const readinessBody = await readiness.json();
                        restartable = !!readinessBody?.checks?.proxy;
                    }
                } catch {
                    restartable = false;
                }
                const detail = restartable
                    ? `/api/version returned HTTP ${response.status}; this looks like an older Ollama Brah proxy.`
                    : `Port 3456 is responding, but it does not look like this app's proxy (/api/version HTTP ${response.status}).`;
                return buildProxyMismatchReport(null, detail, { restartable });
            }
            const proxyInfo = await response.json();
            if (!proxyBuildMatchesApp(proxyInfo)) {
                return buildProxyMismatchReport(proxyInfo, 'The proxy version does not match the running app.', {
                    restartable: proxyInfo?.appName === 'ollama-brah',
                });
            }
            return null;
        } catch (err) {
            throw err;
        }
    }

    function summarizeReadiness(report) {
        if (!report) {
            return { state: 'disconnected', label: 'Readiness unknown' };
        }
        if (report.overallState === 'blocked') {
            const firstIssue = report.blockingIssues?.[0];
            return { state: 'disconnected', label: firstIssue?.detail || 'No chat backend is ready' };
        }
        if (report.overallState === 'degraded') {
            const topWarning = report.warnings?.[0] || report.blockingIssues?.[0];
            return { state: 'degraded', label: topWarning?.detail || 'Some features need attention' };
        }
        const backend = report.primaryBackend === 'llamacpp' ? 'llama.cpp ready' : 'Ollama ready';
        return { state: 'connected', label: backend };
    }

    function clearReadinessCard() {
        const existing = document.getElementById('startupReadinessCard');
        if (existing) existing.remove();
    }

    async function handleReadinessAction(actionId) {
        if (actionId === 'restart_proxy') {
            setComposerAvailability(false);
            updateServerStatusDot('checking', 'Restarting proxy...');
            if (!isElectron || !window.electronAPI?.restartProxy) {
                renderReadinessCard(buildProxyMismatchReport(null, 'Restart is only available in the desktop app.'));
                return;
            }
            const result = await window.electronAPI.restartProxy();
            if (!result?.ok) {
                renderReadinessCard(buildProxyMismatchReport(null, result?.error || 'Proxy restart failed.'));
                updateServerStatusDot('disconnected', result?.error || 'Proxy restart failed');
                return;
            }
            const report = await refreshStartupReadiness({ forceRender: true });
            await tryRecoverStartupModel(report);
            return;
        }
        if (actionId === 'retry') {
            const report = await refreshStartupReadiness({ forceRender: true });
            await tryRecoverStartupModel(report);
            return;
        }
        if (actionId === 'open_ollama_settings') {
            openSettingsSection('ollama');
            return;
        }
        if (actionId === 'open_llamacpp_settings') {
            openSettingsSection('llamaCpp');
            return;
        }
        if (actionId === 'open_memory_settings') {
            openSettingsSection('memory');
            return;
        }
        if (actionId === 'open_tts_settings') {
            openSettingsSection('tts');
            return;
        }
        if (actionId === 'open_model_management') {
            openSettingsSection('modelMgmt');
            return;
        }
        if (actionId === 'switch_llamacpp') {
            const models = await fetchAvailableModels();
            const cppModel = models.find(m => m._backend === 'llamacpp');
            if (!cppModel) {
                await refreshStartupReadiness({ forceRender: true });
                return;
            }
            await switchToLlamaCpp(cppModel);
            clearReadinessCard();
            return;
        }
    }

    function buildReadinessMeta(checkKey, check) {
        const meta = [];
        if (checkKey === 'ollama' && typeof check.modelCount === 'number') {
            meta.push(`${check.modelCount} model${check.modelCount === 1 ? '' : 's'}`);
        }
        if (checkKey === 'memory' && typeof check.count === 'number') {
            meta.push(`${check.count} memories`);
        }
        if (checkKey === 'llamacpp') {
            if (typeof check.modelCount === 'number') meta.push(`${check.modelCount} GGUF`);
            if (check.port) meta.push(`port ${check.port}`);
        }
        if (checkKey === 'stt') {
            if (check.model) meta.push(check.model);
            if (check.pythonCommand) meta.push(check.pythonCommand);
        }
        if (checkKey === 'proxy') {
            const version = check.version || check.detected;
            if (version?.appVersion) meta.push(`v${version.appVersion}`);
            if (version?.sourceHash) meta.push(version.sourceHash);
            if (version?.pid) meta.push(`pid ${version.pid}`);
        }
        return meta;
    }

    function getReadinessPrimaryNarrative(report) {
        const issue = report?.blockingIssues?.[0] || report?.warnings?.[0];
        if (issue) return issue.detail;

        if (report?.overallState === 'blocked') {
            return 'One required service still needs attention before chat can start.';
        }
        return 'Chat is available, but one or more optional features still need setup.';
    }

    function renderReadinessCard(report) {
        clearReadinessCard();
        if (!report || (report.overallState === 'ready' && !report.blockingIssues?.length)) return;

        const card = document.createElement('section');
        card.id = 'startupReadinessCard';
        card.className = 'readiness-card';
        card.dataset.state = report.overallState || 'degraded';

        const title = report.overallState === 'blocked'
            ? 'Finish one quick setup step to start chatting'
            : 'Chat is ready, but a few helpers still need setup';
        const subtitle = getReadinessPrimaryNarrative(report);

        const checks = [
            ['proxy', 'Proxy'],
            ['ollama', 'Ollama'],
            ['llamacpp', 'llama.cpp'],
            ['memory', 'Memory'],
            ['stt', 'Voice input']
        ];

        const checksHtml = checks.map(([key, label]) => {
            const check = report.checks?.[key];
            if (!check) return '';
            const meta = buildReadinessMeta(key, check);
            return `
                <div class="readiness-check state-${check.status || 'unknown'}">
                    <div class="readiness-check-head">
                        <span class="readiness-check-name">${label}</span>
                        <span class="readiness-check-state">${formatReadinessState(check.status || 'unknown')}</span>
                    </div>
                    <div class="readiness-check-message">${escapeHtml(check.message || check.reason || 'No details available.')}</div>
                    ${meta.length ? `<div class="readiness-meta">${meta.map(item => `<span>${escapeHtml(item)}</span>`).join('')}</div>` : ''}
                </div>`;
        }).join('');

        const issueHtml = (report.blockingIssues || []).map(issue => `
            <div class="readiness-list-item">
                <strong>${escapeHtml(issue.title)}</strong>
                <span>${escapeHtml(issue.detail)}</span>
            </div>`).join('');

        const warningHtml = (report.warnings || []).slice(0, 2).map(issue => `
            <div class="readiness-list-item">
                <strong>${escapeHtml(issue.title)}</strong>
                <span>${escapeHtml(issue.detail)}</span>
            </div>`).join('');

        card.innerHTML = `
            <div class="readiness-header">
                <div class="readiness-title-wrap">
                    <div class="readiness-kicker">Startup diagnostics</div>
                    <div class="readiness-title">${title}</div>
                    <div class="readiness-subtitle">${subtitle}</div>
                </div>
                <div class="readiness-status-pill">${formatReadinessState(report.overallState)}</div>
            </div>
            ${issueHtml ? `<div><div class="readiness-section-title">Blocking right now</div><div class="readiness-list">${issueHtml}</div></div>` : ''}
            ${warningHtml ? `<div><div class="readiness-section-title">Also worth fixing</div><div class="readiness-list">${warningHtml}</div></div>` : ''}
            <div class="readiness-grid">${checksHtml}</div>
            <div>
                <div class="readiness-section-title">What to do next</div>
                <div class="readiness-actions"></div>
            </div>
            <div class="readiness-footnote">The checks above refresh after you use an action or change related settings.</div>
        `;

        const actionsEl = card.querySelector('.readiness-actions');
        const actions = report.recommendedActions || [];
        actions.forEach((action, index) => {
            const btn = document.createElement('button');
            btn.className = `readiness-action${index === 0 ? ' primary' : ''}`;
            btn.innerHTML = `
                <span class="readiness-action-label">${escapeHtml(action.label)}</span>
                ${action.description ? `<span class="readiness-action-desc">${escapeHtml(action.description)}</span>` : ''}
            `;
            btn.addEventListener('click', () => {
                handleReadinessAction(action.id).catch(err => {
                    console.error('[Readiness] Action failed:', err);
                });
            });
            actionsEl.appendChild(btn);
        });

        if (!actions.length) {
            actionsEl.innerHTML = '<div class="readiness-footnote">No action needed right now.</div>';
        }

        chatContainer.prepend(card);
    }

    async function tryRecoverStartupModel(report) {
        if (currentModelName) return false;

        const models = await fetchAvailableModels();
        const stored = await chrome.storage.local.get(['lastUsedOllamaModel', 'lastUsedLlamaCppPath', 'lastActiveBackend']);
        if (stored.lastActiveBackend === 'llamacpp') {
            const cppMatch = stored.lastUsedLlamaCppPath && models.find(m => m._backend === 'llamacpp' && m._path === stored.lastUsedLlamaCppPath);
            if (cppMatch && report?.checks?.llamacpp?.canUse) {
                await switchToLlamaCpp(cppMatch);
                return true;
            }
        }

        if (report?.checks?.ollama?.status !== 'ready') return false;
        const lastUsed = stored.lastUsedOllamaModel;
        const ollamaModels = models.filter(m => m._backend !== 'llamacpp');
        const match = lastUsed && ollamaModels.find(m => m.name === lastUsed);
        const selected = match || ollamaModels[0];
        if (!selected) return false;

        currentModelBackend = 'ollama';
        currentLlamaCppPath = null;
        currentModelName = selected.name;
        await persistActiveBackendState({ backend: 'ollama', ollamaModel: selected.name });
        await initializeActiveModelSession();
        return true;
    }

    async function refreshStartupReadiness({ forceRender = false } = {}) {
        try {
            const report = await fetchReadinessReport();
            const summary = summarizeReadiness(report);
            updateServerStatusDot(summary.state, summary.label);

            const hasBlockingIssues = !!(report.blockingIssues && report.blockingIssues.length > 0);
            const shouldRenderCard = forceRender
                || hasBlockingIssues
                || (!currentModelName && report.overallState !== 'ready');

            if (shouldRenderCard) {
                renderReadinessCard(report);
            } else {
                clearReadinessCard();
            }
            return report;
        } catch (err) {
            console.error('[Readiness] Failed to load readiness report:', err);
            updateServerStatusDot('disconnected', 'Proxy server not running (port 3456)');
            const fallback = {
                overallState: 'blocked',
                blockingIssues: [{
                    title: 'Readiness checks failed',
                    detail: 'The app could not reach its internal proxy on localhost:3456.'
                }],
                warnings: [],
                recommendedActions: [{ id: 'retry', label: 'Retry checks' }],
                checks: {
                    ollama: { status: 'unreachable', message: 'Ollama status unavailable because the proxy is offline.' },
                    llamacpp: { status: 'unreachable', message: 'llama.cpp status unavailable because the proxy is offline.' },
                    memory: { status: 'unreachable', message: 'Memory status unavailable because the proxy is offline.' },
                    stt: { status: 'unreachable', message: 'Voice status unavailable because the proxy is offline.' }
                }
            };
            latestReadinessReport = fallback;
            renderReadinessCard(fallback);
            return fallback;
        }
    }

    function startReadinessRecoveryPoll() {
        stopReadinessRecoveryPoll();
        readinessPollTimer = setInterval(async () => {
            if (!currentModelName && latestReadinessReport && (latestReadinessReport.overallState !== 'ready' || latestReadinessReport.blockingIssues?.length)) {
                try {
                    const report = await refreshStartupReadiness({ forceRender: true });
                    await tryRecoverStartupModel(report);
                } catch {
                    // Ignore background recovery errors.
                }
            }
        }, 15000);
    }

    function stopReadinessRecoveryPoll() {
        if (readinessPollTimer) {
            clearInterval(readinessPollTimer);
            readinessPollTimer = null;
        }
    }

    function updateModelDisplay(modelName) {
        // Clear previous content
        modelNameDisplay.innerHTML = '';

        // Create container for text
        const container = document.createElement('div');
        container.style.display = 'flex';
        container.style.alignItems = 'center';
        container.style.gap = '6px';

        // Add model name text
        const textSpan = document.createElement('span');
        textSpan.textContent = `Chatting with: ${decodeURIComponent(modelName)}`;
        container.appendChild(textSpan);

        // Add cloud icon for cloud models
        if (isCloudModel(modelName)) {
            container.appendChild(makeCloudBadge(14));
        }

        modelNameDisplay.appendChild(container);
    }

    function getLegacyModelStorageKey(model) {
        return `${storageKeyPrefix}${model.replace(/[^a-zA-Z0-9_.-]/g, '_')}`;
    }

    function encodeModelStorageName(model) {
        return encodeURIComponent(model).replace(/\./g, '%2E');
    }

    function getModelStorageKey(model) {
        const key = `${storageKeyPrefix}v2_${encodeModelStorageName(model)}`;
        console.log('[OllamaBrah] getModelStorageKey - Model:', model, 'Generated Key:', key);
        return key;
    }

    function isModelChatStateObject(value) {
        return !!(value && typeof value === 'object' && !Array.isArray(value) && typeof value.conversations === 'object');
    }

    function normalizeModelChatState(modelSpecificData) {
        if (!modelSpecificData || typeof modelSpecificData !== 'object' || Array.isArray(modelSpecificData)) {
            return {
                data: { conversations: {}, activeConversationId: null, systemPrompt: '', contextLimitOverride: null, params: null },
                changed: false
            };
        }

        let needsSave = false;
        if (typeof modelSpecificData.conversations !== 'object' || modelSpecificData.conversations === null) {
            modelSpecificData.conversations = {};
            needsSave = true;
        }
        Object.keys(modelSpecificData.conversations).forEach(conversationId => {
            const normalizedConversation = normalizeConversationRecord(modelSpecificData.conversations[conversationId], conversationId);
            if (normalizedConversation.changed) needsSave = true;
            modelSpecificData.conversations[conversationId] = normalizedConversation.data;
        });
        if (typeof modelSpecificData.activeConversationId === 'undefined') {
            modelSpecificData.activeConversationId = null;
            needsSave = true;
        }
        if (typeof modelSpecificData.systemPrompt === 'undefined') {
            modelSpecificData.systemPrompt = '';
            needsSave = true;
        }
        if (typeof modelSpecificData.contextLimitOverride === 'undefined') {
            modelSpecificData.contextLimitOverride = null;
            needsSave = true;
        }
        if (typeof modelSpecificData.params === 'undefined') {
            modelSpecificData.params = null;
            needsSave = true;
        }

        return { data: modelSpecificData, changed: needsSave };
    }

    async function loadModelChatState(modelToLoad) {
        console.log('[OllamaBrah] loadModelChatState - Attempting to load for model:', modelToLoad);
        if (!chrome.storage || !chrome.storage.local) {
            console.warn('Chrome storage API not available.');
            return { conversations: {}, activeConversationId: null, systemPrompt: '', contextLimitOverride: null, params: null };
        }
        try {
            const key = getModelStorageKey(modelToLoad);
            const legacyKey = getLegacyModelStorageKey(modelToLoad);
            const storageResult = await chrome.storage.local.get(key);
            if (!isModelChatStateObject(storageResult[key])) {
                Object.assign(storageResult, await chrome.storage.local.get(legacyKey));
            }

            let modelSpecificData = storageResult[key];
            let loadedFromLegacy = false;

            if (!isModelChatStateObject(modelSpecificData) && storageResult[legacyKey] && isModelChatStateObject(storageResult[legacyKey])) {
                modelSpecificData = storageResult[legacyKey];
                loadedFromLegacy = true;
                console.log(`[OllamaBrah] loadModelChatState - Loaded legacy chat state for ${modelToLoad}.`);
            }

            if (modelSpecificData && typeof modelSpecificData === 'object') {
                const normalized = normalizeModelChatState(modelSpecificData);
                if (loadedFromLegacy || normalized.changed) {
                    console.log(`[OllamaBrah] loadModelChatState - Migrating chat state for ${modelToLoad} to safe storage key`);
                    await chrome.storage.local.set({ [key]: normalized.data });
                }

                return normalized.data;
            } else if (modelSpecificData) {
                console.warn(`[OllamaBrah] loadModelChatState - Data for model ${modelToLoad} is not an object:`, modelSpecificData, '. Resetting to default structure.');
                return { conversations: {}, activeConversationId: null, systemPrompt: '', contextLimitOverride: null, params: null };
            }

            console.log(`[OllamaBrah] loadModelChatState - No data found for ${modelToLoad}. Returning default structure.`);
            return { conversations: {}, activeConversationId: null, systemPrompt: '', contextLimitOverride: null, params: null };
        } catch (error) {
            console.error('Error loading chat state:', error);
            return { conversations: {}, activeConversationId: null, systemPrompt: '', contextLimitOverride: null, params: null };
        }
    }

    function trimConversationMessages(conversation) {
        if (!conversation?.messages) return;
        if (conversation.messages.length > MAX_MESSAGES_PER_CONVERSATION) {
            const dropped = conversation.messages.length - MAX_MESSAGES_PER_CONVERSATION;
            conversation.messages = conversation.messages.slice(dropped);
            if (conversation.workingMemory) {
                conversation.workingMemory.sourceMessageCount = Math.max(0, (conversation.workingMemory.sourceMessageCount || 0) - dropped);
            }
        }
    }

    async function saveModelChatState(modelToSave, modelData) {
        if (!chrome.storage || !chrome.storage.local) {
            console.warn('Chrome storage API not available.');
            return;
        }
        // Trim oversized conversations before persisting
        if (modelData?.conversations) {
            Object.values(modelData.conversations).forEach(trimConversationMessages);
        }
        try {
            const key = getModelStorageKey(modelToSave); // Key generation will also log
            await chrome.storage.local.set({ [key]: modelData });
            console.log('[OllamaBrah] saveModelChatState - Key used:', key, 'Save successful.');
            console.log(`Chat state saved for ${modelToSave}`);
        } catch (error) {
            console.error('Error saving chat state:', error);
        }
    }

    function generateUUID() {
        return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
            var r = Math.random() * 16 | 0, v = c == 'x' ? r : (r & 0x3 | 0x8);
            return v.toString(16);
        });
    }

    function getConversationSummary(messages) {
        if (!messages || messages.length === 0) return 'New Chat';
        const firstUserMessage = messages.find(msg => msg.role === 'user');
        return firstUserMessage ? firstUserMessage.content.substring(0, 40) : 'Chat'; // Max 40 chars for summary
    }

    function getCurrentConversationMessages(modelData) {
        if (modelData && modelData.activeConversationId && modelData.conversations && modelData.conversations[modelData.activeConversationId]) {
            return modelData.conversations[modelData.activeConversationId].messages || [];
        }
        return [];
    }

    function generateFilename(extension, modelName, messages) {
        const now = new Date();
        const timestamp = `${now.getFullYear()}${(now.getMonth() + 1).toString().padStart(2, '0')}${now.getDate().toString().padStart(2, '0')}_${now.getHours().toString().padStart(2, '0')}${now.getMinutes().toString().padStart(2, '0')}`;
        const summary = getConversationSummary(messages).replace(/[^a-zA-Z0-9_\-\.]/g, '_').substring(0, 30) || 'chat';
        const cleanModelName = modelName.replace(/[^a-zA-Z0-9_\-\.]/g, '_');
        return `${summary}_${cleanModelName}_${timestamp}.${extension}`;
    }

    async function copyToClipboard(text, buttonElement) {
        try {
            if (isElectron && window.electronAPI?.writeClipboard) {
                await window.electronAPI.writeClipboard(text);
            } else if (navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(text);
            } else {
                throw new Error('Clipboard API unavailable');
            }
            if (buttonElement) {
                const originalInnerHTML = buttonElement.innerHTML;
                buttonElement.textContent = 'Copied!';
                buttonElement.disabled = true;
                setTimeout(() => {
                    buttonElement.innerHTML = originalInnerHTML;
                    buttonElement.disabled = false;
                }, 1500);
            }
        } catch (err) {
            console.error('Failed to copy text: ', err);
            if (buttonElement) {
                const originalInnerHTML = buttonElement.innerHTML;
                buttonElement.textContent = 'Error';
                setTimeout(() => {
                    buttonElement.innerHTML = originalInnerHTML;
                }, 1500);
            }
        }
    }

    function downloadMessage(text, filename, mimeType) {
        const blob = new Blob([text], { type: mimeType });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }

    async function exportConversation() {
        const modelData = await loadModelChatState(currentModelName);
        const messages = getCurrentConversationMessages(modelData);

        if (messages.length === 0) {
            alert('No messages to export.');
            return;
        }

        const lines = [];
        lines.push(`# Conversation with ${decodeURIComponent(currentModelName)}`);
        lines.push(`Exported: ${new Date().toLocaleString()}`);
        lines.push('');

        messages.forEach(msg => {
            const sender = msg.role === 'user' ? '## You' : `## ${decodeURIComponent(currentModelName)}`;
            lines.push(sender);
            lines.push('');
            lines.push(msg.content);
            lines.push('');
        });

        const markdownContent = lines.join('\n');
        const filename = generateFilename('md', currentModelName, messages);
        downloadMessage(markdownContent, filename, 'text/markdown;charset=utf-8');
    }

    function renderMarkdownWithThinking(text, isStreaming = false, skipHighlight = false) {
        if (typeof text !== 'string' || text === null) text = '';

        // Parse think blocks - Deepseek R1 uses <think> tags
        // Support variations: <think>, <think >, </think>, </think >
        const thinkRegex = /<\s*think[^>]*>([\s\S]*?)<\/\s*think\s*>/gi;
        let thinkBlocks = [];

        // First, extract all think blocks and replace with placeholders
        let processedText = text.replace(thinkRegex, (match, content) => {
            const index = thinkBlocks.length;
            thinkBlocks.push(content.trim());
            // Use a special span that won't be affected by markdown/DOMPurify
            return `<span class="thinking-placeholder" data-index="${index}"></span>`;
        });

        // Render markdown on the text (now without think blocks)
        let htmlContent;
        if (typeof marked !== 'undefined') {
            htmlContent = marked.parse(processedText, {
                breaks: true,
                gfm: true
            });
        } else {
            htmlContent = processedText;
        }

        // Sanitize - but keep our thinking-placeholder spans
        if (typeof DOMPurify !== 'undefined') {
            htmlContent = DOMPurify.sanitize(htmlContent, {
                ADD_ATTR: ['data-index'],
                ADD_TAGS: ['span']
            });
        }

        const container = document.createElement('div');
        container.innerHTML = htmlContent;

        // Replace thinking placeholders with actual thinking boxes
        const placeholders = container.querySelectorAll('.thinking-placeholder');

        placeholders.forEach(placeholder => {
            const index = parseInt(placeholder.getAttribute('data-index'));
            if (thinkBlocks[index]) {
                const thinkingBox = createThinkingBoxElement(thinkBlocks[index], isStreaming);
                placeholder.replaceWith(thinkingBox);
            } else {
                console.warn(`[Thinking] No content for block #${index}`);
            }
        });

        // Add copy buttons to code blocks
        container.querySelectorAll('pre').forEach(pre => {
            pre.style.position = 'relative';
            const code = pre.querySelector('code');

            if (code) {
                const copyBtn = document.createElement('button');
                copyBtn.className = 'code-copy-button';
                copyBtn.textContent = 'Copy';
                copyBtn.addEventListener('click', async () => {
                    await copyToClipboard(code.textContent, copyBtn);
                    copyBtn.classList.add('copied');
                    setTimeout(() => {
                        copyBtn.classList.remove('copied');
                    }, 2000);
                });
                pre.appendChild(copyBtn);
            }
        });

        // Apply syntax highlighting (skip thinking boxes)
        if (!skipHighlight && typeof hljs !== 'undefined') {
            container.querySelectorAll('pre code').forEach(block => {
                // Skip if inside thinking box
                if (!block.closest('.thinking-content')) {
                    hljs.highlightElement(block);
                }
            });
        }

        const fragment = document.createDocumentFragment();
        fragment.appendChild(container);
        return fragment;
    }

    function createThinkingBoxElement(content, isStreaming = false) {
        const container = document.createElement('div');
        container.className = 'thinking-container';

        const toggle = document.createElement('div');
        toggle.className = 'thinking-toggle';

        const brainIcon = createLucideIcon('brain', 16);
        brainIcon.className = 'thinking-icon';

        const indicator = document.createElement('span');
        indicator.className = 'thinking-indicator';
        indicator.textContent = isStreaming ? 'Thinking...' : 'Show thinking';

        const chevronIcon = createLucideIcon('chevron-right', 14);
        chevronIcon.className = 'thinking-chevron';

        toggle.appendChild(brainIcon);
        toggle.appendChild(indicator);
        toggle.appendChild(chevronIcon);

        const contentDiv = document.createElement('div');
        contentDiv.className = 'thinking-content';

        const pre = document.createElement('pre');
        const code = document.createElement('code');
        code.textContent = content;
        pre.appendChild(code);
        contentDiv.appendChild(pre);

        // Auto-expand if streaming
        if (isStreaming) {
            contentDiv.classList.add('expanded');
            toggle.classList.add('expanded');
        }

        toggle.addEventListener('click', () => {
            const isExpanded = contentDiv.classList.contains('expanded');
            contentDiv.classList.toggle('expanded');
            toggle.classList.toggle('expanded');
            indicator.textContent = isExpanded ? 'Show thinking' : 'Hide thinking';
        });

        container.appendChild(toggle);
        container.appendChild(contentDiv);

        return container;
    }

    // Collapse all expanded thinking boxes from previous bot messages
    function collapsePreviousThinkingBoxes() {
        // Find all thinking containers in the chat
        const allThinkingContainers = document.querySelectorAll('.thinking-container');
        allThinkingContainers.forEach(container => {
            const contentDiv = container.querySelector('.thinking-content');
            const toggle = container.querySelector('.thinking-toggle');
            const indicator = container.querySelector('.thinking-indicator');

            // Only collapse if currently expanded
            if (contentDiv && contentDiv.classList.contains('expanded')) {
                contentDiv.classList.remove('expanded');
                toggle.classList.remove('expanded');
                indicator.textContent = 'Show thinking';
            }
        });
    }

    // File processing functions
    const SUPPORTED_IMAGE_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/gif', 'image/webp'];
    const SUPPORTED_TEXT_TYPES = ['text/plain', 'text/markdown', 'text/csv', 'text/html', 'text/css', 'application/json', 'application/javascript'];
    const SUPPORTED_DOCUMENT_TYPES = ['application/pdf'];
    const CODE_EXTENSIONS = ['.py', '.js', '.ts', '.jsx', '.tsx', '.json', '.html', '.css', '.md', '.sql', '.sh', '.bash', '.yml', '.yaml', '.xml', '.txt', '.log', '.csv', '.java', '.c', '.cpp', '.h', '.go', '.rs', '.rb', '.php', '.swift', '.kt', '.scala'];
    const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB limit
    const MAX_DOC_CONTEXT_CHARS = 2600;
    const MAX_DOC_CHUNKS_LATEST = 3;
    const MAX_DOC_CHUNKS_HISTORY = 1;

    function isImageFile(file) {
        return SUPPORTED_IMAGE_TYPES.includes(file.type);
    }

    function isPdfFile(file) {
        const extension = '.' + file.name.split('.').pop().toLowerCase();
        return file.type === 'application/pdf' || extension === '.pdf';
    }

    function isTextFile(file) {
        const extension = '.' + file.name.split('.').pop().toLowerCase();
        return file.type.startsWith('text/') || 
               file.type === 'application/json' || 
               file.type === 'application/javascript' ||
               CODE_EXTENSIONS.includes(extension);
    }

    function validateFile(file) {
        const isImage = isImageFile(file);
        const isText = isTextFile(file);
        const isPdf = isPdfFile(file);

        if (currentModelBackend === 'llamacpp' && isImage && !modelSupportsImageAttachments(getCurrentLlamaCppModelMeta())) {
            throw new Error('This llama.cpp model does not advertise vision support yet. Choose a PDF/text document or switch to a vision-capable GGUF.');
        }

        if (!isImage && !isText && !isPdf) {
            const ext = file.name.split('.').pop().toLowerCase();
            throw new Error(`Unsupported file type: .${ext}. Supported: images, PDFs, and text/code files`);
        }

        if (file.size > MAX_FILE_SIZE) {
            throw new Error(`File too large: ${(file.size / (1024 * 1024)).toFixed(1)}MB. Maximum size: 10MB`);
        }

        return true;
    }

    async function extractTextContent(file) {
        try {
            return await file.text();
        } catch (error) {
            console.error('Error extracting text from file:', error);
            throw new Error(`Failed to read file content: ${error.message}`);
        }
    }

    async function fileToBase64(file) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => {
                // Remove the data:image/...;base64, prefix
                const base64String = reader.result.split(',')[1];
                resolve(base64String);
            };
            reader.onerror = () => reject(new Error('Failed to read file'));
            reader.readAsDataURL(file);
        });
    }

    async function compressImage(file, maxWidth = 1024, maxHeight = 1024, quality = 0.8) {
        return new Promise((resolve, reject) => {
            const canvas = document.createElement('canvas');
            const ctx = canvas.getContext('2d');
            const img = new Image();

            img.onload = () => {
                // Calculate new dimensions while maintaining aspect ratio
                let { width, height } = img;
                if (width > maxWidth || height > maxHeight) {
                    const ratio = Math.min(maxWidth / width, maxHeight / height);
                    width *= ratio;
                    height *= ratio;
                }

                canvas.width = width;
                canvas.height = height;

                // Draw and compress
                ctx.drawImage(img, 0, 0, width, height);
                canvas.toBlob(resolve, file.type, quality);
            };

            img.onerror = () => reject(new Error('Failed to load image for compression'));
            img.src = URL.createObjectURL(file);
        });
    }

    async function processFileForUpload(file) {
        try {
            validateFile(file);

            const isImage = isImageFile(file);
            const isText = isTextFile(file);
            const isPdf = isPdfFile(file);

            let result = {
                fileName: file.name,
                fileSize: file.size,
                mimeType: file.type,
                fileType: isImage ? 'image' : 'document'
            };

            if (isImage) {
                let processedFile = file;
                if (file.size > 2 * 1024 * 1024) {
                    processedFile = await compressImage(file);
                }

                result.base64 = await fileToBase64(processedFile);
                result.previewUrl = URL.createObjectURL(processedFile);
                result.fileSize = processedFile.size;
                try {
                    result = await processDocumentAttachment(processedFile, result);
                    result.base64 = result.base64 || await fileToBase64(processedFile);
                    result.previewUrl = result.previewUrl || URL.createObjectURL(processedFile);
                    result.fileSize = processedFile.size;
                    result.fileType = 'image';
                } catch (ocrError) {
                    console.warn('Image OCR unavailable for upload:', ocrError);
                }
            } else if (isText || isPdf) {
                result = await processDocumentAttachment(file, result);
            }

            return result;
        } catch (error) {
            console.error('Error processing file:', error);
            throw error;
        }
    }

    function addFileToPreview(fileData, index) {
        const previewDiv = document.createElement('div');
        previewDiv.className = fileData.fileType === 'image' ? 'image-preview' : 'file-preview';
        previewDiv.dataset.index = index;

        if (fileData.fileType === 'image') {
            // Image preview with thumbnail
            const img = document.createElement('img');
            img.src = fileData.previewUrl;
            img.alt = fileData.fileName;
            previewDiv.appendChild(img);
        } else {
            // Document preview with icon and filename
            const iconSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="file-icon"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><polyline points="10 9 9 9 8 9"/></svg>`;
            previewDiv.innerHTML = iconSvg;
            
            const fileInfo = document.createElement('div');
            fileInfo.className = 'file-info';
            
            const fileName = document.createElement('div');
            fileName.className = 'file-name';
            fileName.textContent = fileData.fileName;
            fileName.title = fileData.fileName;
            
            const fileSize = document.createElement('div');
            fileSize.className = 'file-size';
            const detailBits = [formatFileSize(fileData.fileSize)];
            if (fileData.pageCount) detailBits.push(`${fileData.pageCount} pages`);
            if (fileData.chunkCount) detailBits.push(`${fileData.chunkCount} chunks`);
            fileSize.textContent = detailBits.join(' · ');
            
            fileInfo.appendChild(fileName);
            fileInfo.appendChild(fileSize);
            previewDiv.appendChild(fileInfo);
        }

        const removeButton = document.createElement('button');
        removeButton.className = 'remove-image';
        removeButton.innerHTML = '×';
        removeButton.title = 'Remove file';
        removeButton.addEventListener('click', () => removeFileFromPreview(index));

        previewDiv.appendChild(removeButton);
        imagePreviewArea.appendChild(previewDiv);

        updatePreviewAreaVisibility();
    }

    function formatFileSize(bytes) {
        if (bytes < 1024) return bytes + ' B';
        if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
        return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
    }

    function removeFileFromPreview(index) {
        // Clean up the preview URL to prevent memory leaks
        if (selectedFiles[index] && selectedFiles[index].previewUrl) {
            URL.revokeObjectURL(selectedFiles[index].previewUrl);
        }

        selectedFiles.splice(index, 1);
        refreshFilePreview();
    }

    function refreshFilePreview() {
        imagePreviewArea.innerHTML = '';
        selectedFiles.forEach((fileData, index) => {
            addFileToPreview(fileData, index);
        });
        updatePreviewAreaVisibility();
    }

    function updatePreviewAreaVisibility() {
        if (selectedFiles.length > 0) {
            imagePreviewArea.style.display = 'flex';
        } else {
            imagePreviewArea.style.display = 'none';
        }
    }

    function formatOllamaApiErrorMessage(rawMessage, { modelName = '' } = {}) {
        const message = String(rawMessage || '').trim();
        const normalized = message.toLowerCase();
        const displayModel = modelName || 'This model';

        if (normalized.includes('requires more system memory')) {
            return message + ' Clear the Context override in Settings, unload other models, or select a smaller model.';
        }
        if (normalized.includes('does not support chat')) {
            return displayModel + ' cannot chat. Choose a chat model such as Qwen or Gemma.';
        }
        if (normalized.includes('403') && normalized.includes('requires a subscription')) {
            return `${displayModel} is visible in Ollama, but Ollama denied the chat request for this specific cloud model. Your cloud usage may still be available; this usually means the model itself is gated behind a paid subscription or premium access on Ollama's side. Try another cloud model or upgrade your Ollama plan.`;
        }

        return message || 'Error communicating with the model. Please check the proxy server and Ollama status.';
    }

    function clearSelectedFiles() {
        // Clean up preview URLs
        selectedFiles.forEach(fileData => {
            if (fileData.previewUrl) {
                URL.revokeObjectURL(fileData.previewUrl);
            }
        });
        selectedFiles = [];
        imagePreviewArea.innerHTML = '';
        updatePreviewAreaVisibility();
    }

    async function handleFileUpload(files) {
        for (const file of files) {
            try {
                const fileData = await processFileForUpload(file);
                selectedFiles.push(fileData);
                addFileToPreview(fileData, selectedFiles.length - 1);
            } catch (error) {
                alert(`Error processing file "${file.name}": ${error.message}`);
            }
        }
    }

    // --- Pin Message Helpers ---
    function createPinButton(messageDiv, messageIndex, modelData) {
        const pinButton = document.createElement('button');
        pinButton.classList.add('action-button', 'pin-button');
        pinButton.title = 'Pin message (keeps it in context)';
        pinButton.appendChild(createLucideIcon('pin', 16));

        if (modelData?.conversations?.[modelData.activeConversationId]?.messages?.[messageIndex]?.pinned) {
            pinButton.classList.add('active');
            pinButton.title = 'Unpin message';
            messageDiv.classList.add('pinned');
        }

        pinButton.addEventListener('click', async (e) => {
            e.stopPropagation();
            const md = await loadModelChatState(currentModelName);
            const convId = md.activeConversationId;
            if (!convId || !md.conversations[convId]) return;
            const msg = md.conversations[convId].messages[messageIndex];
            if (!msg) return;

            msg.pinned = !msg.pinned;
            pinButton.classList.toggle('active', msg.pinned);
            messageDiv.classList.toggle('pinned', msg.pinned);
            pinButton.title = msg.pinned ? 'Unpin message' : 'Pin message (keeps it in context)';
            await saveModelChatState(currentModelName, md);
        });

        return pinButton;
    }

    function addPinBadge(messageDiv) {
        const badge = document.createElement('span');
        badge.classList.add('pin-badge');
        badge.appendChild(createLucideIcon('pin', 12));
        messageDiv.appendChild(badge);
        messageDiv.style.position = 'relative';
    }

    function createForkButton(messageDiv) {
        const forkButton = document.createElement('button');
        forkButton.classList.add('action-button', 'fork-button');
        forkButton.title = 'Fork conversation from here';
        forkButton.appendChild(createLucideIcon('git-branch', 16));
        forkButton.addEventListener('click', async (e) => {
            e.stopPropagation();
            if (isStreaming) return;
            const messageIndex = Number.parseInt(messageDiv.dataset.messageIndex || '-1', 10);
            if (messageIndex < 0) return;
            await openForkPopover(messageIndex, forkButton);
        });
        return forkButton;
    }

    function addMessageToChatUI(sender, initialText, messageClass, modelDataForFilename, attachments = null, messageIndex = -1) {
        const messageDiv = document.createElement('div');
        messageDiv.classList.add('message', messageClass);

        // Sender name (You or Model Name)
        const senderDiv = document.createElement('div');
        senderDiv.classList.add('message-sender');
        senderDiv.textContent = sender;
        messageDiv.appendChild(senderDiv);

        // Add attachments if present (for user messages)
        if (attachments && attachments.length > 0) {
            const attachmentsContainer = document.createElement('div');
            attachmentsContainer.classList.add('message-attachments');
            
            // Separate images and documents
            const images = attachments.filter(a => a.type === 'image' || (a.base64 && a.mimeType?.startsWith('image/')));
            const documents = attachments.filter(a => a.type === 'document' || a.summary || a.chunkCount || a.textContent);

            // Render images
            if (images.length > 0) {
                const imagesDiv = document.createElement('div');
                imagesDiv.classList.add('message-images');
                images.forEach(imageData => {
                    const img = document.createElement('img');
                    img.src = `data:${imageData.mimeType || imageData.fileType};base64,${imageData.base64}`;
                    img.alt = imageData.fileName || 'Uploaded image';
                    img.classList.add('message-image');
                    imagesDiv.appendChild(img);
                });
                attachmentsContainer.appendChild(imagesDiv);
            }

            // Render document attachments
            if (documents.length > 0) {
                const documentsDiv = document.createElement('div');
                documentsDiv.classList.add('message-documents');
                documents.forEach(doc => {
                    const docDiv = document.createElement('div');
                    docDiv.className = 'message-document';
                    
                    const iconSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>`;
                    docDiv.innerHTML = iconSvg;
                    
                    const fileName = document.createElement('span');
                    fileName.className = 'document-filename';
                    fileName.textContent = doc.fileName;
                    fileName.title = doc.fileName;
                    
                    docDiv.appendChild(fileName);

                    const docMeta = [];
                    if (doc.pageCount) docMeta.push(`${doc.pageCount} pages`);
                    if (doc.chunkCount) docMeta.push(`${doc.chunkCount} chunks`);
                    if (doc.extractedCharCount) docMeta.push(`${Math.round(doc.extractedCharCount / 100) / 10}k chars`);
                    const processingHint = getAttachmentProcessingHint(doc);
                    if (processingHint) docMeta.push(processingHint);
                    if (doc.truncated) docMeta.push('truncated');
                    if (docMeta.length) {
                        const metaSpan = document.createElement('span');
                        metaSpan.className = 'document-filename';
                        metaSpan.style.opacity = '0.7';
                        metaSpan.style.fontSize = '12px';
                        metaSpan.textContent = ` (${docMeta.join(' · ')})`;
                        docDiv.appendChild(metaSpan);
                    }

                    documentsDiv.appendChild(docDiv);
                });
                attachmentsContainer.appendChild(documentsDiv);
            }

            messageDiv.appendChild(attachmentsContainer);
        }

        // Message text content wrapper
        const textContentDiv = document.createElement('div');
        textContentDiv.classList.add('message-text-content');
        if (messageClass === 'bot-message') {
            const textToParse = (initialText === null || typeof initialText === 'undefined') ? '' : String(initialText);
            const fragment = renderMarkdownWithThinking(textToParse);
            textContentDiv.appendChild(fragment);
            textContentDiv.dataset.fullMessage = textToParse;
        } else {
            textContentDiv.textContent = initialText;
        }
        messageDiv.appendChild(textContentDiv);

        // Store message index on DOM for pin/unpin
        if (messageIndex >= 0) {
            messageDiv.dataset.messageIndex = messageIndex;
        }

        if (messageClass === 'user-message' && messageIndex >= 0) {
            const actionsDiv = document.createElement('div');
            actionsDiv.classList.add('message-actions');

            const copyButton = document.createElement('button');
            copyButton.classList.add('action-button', 'copy-button');
            copyButton.title = 'Copy to clipboard';
            copyButton.appendChild(createLucideIcon('copy', 16));
            copyButton.addEventListener('click', (e) => {
                e.stopPropagation();
                copyToClipboard(textContentDiv.textContent, copyButton);
            });
            actionsDiv.appendChild(copyButton);

            const editButton = document.createElement('button');
            editButton.classList.add('action-button', 'edit-button');
            editButton.title = 'Edit message';
            editButton.appendChild(createLucideIcon('pencil', 16));
            editButton.addEventListener('click', (e) => {
                e.stopPropagation();
                if (isStreaming) return;
                enterEditMode(messageDiv, textContentDiv, messageIndex);
            });
            actionsDiv.appendChild(editButton);

            // Pin Button (user message)
            const pinButton = createPinButton(messageDiv, messageIndex, modelDataForFilename);
            actionsDiv.appendChild(pinButton);

            actionsDiv.appendChild(createForkButton(messageDiv));

            messageDiv.appendChild(actionsDiv);
        }

        if (messageClass === 'bot-message') {
            const actionsDiv = document.createElement('div');
            actionsDiv.classList.add('message-actions');
            const answerText = () => (textContentDiv.querySelector(':scope > .native-answer') || textContentDiv).textContent;

            // Copy Button
            const copyButton = document.createElement('button');
            copyButton.classList.add('action-button', 'copy-button');
            copyButton.title = 'Copy to clipboard';
            copyButton.appendChild(createLucideIcon('copy', 16));

            copyButton.addEventListener('click', (e) => {
                e.stopPropagation(); // Prevent message click if any
                copyToClipboard(answerText(), copyButton);
            });
            actionsDiv.appendChild(copyButton);

            // Download TXT Button
            const downloadTxtButton = document.createElement('button');
            downloadTxtButton.classList.add('action-button', 'download-txt-button');
            downloadTxtButton.title = 'Download as .txt';
            downloadTxtButton.appendChild(createLucideIcon('file-down', 16));

            downloadTxtButton.addEventListener('click', async (e) => {
                e.stopPropagation();
                const currentMessages = getCurrentConversationMessages(await loadModelChatState(currentModelName));
                const filename = generateFilename('txt', currentModelName, currentMessages);
                downloadMessage(answerText(), filename, 'text/plain;charset=utf-8');
            });
            actionsDiv.appendChild(downloadTxtButton);

            // Download MD Button
            const downloadMdButton = document.createElement('button');
            downloadMdButton.classList.add('action-button', 'download-md-button');
            downloadMdButton.title = 'Download as .md';
            downloadMdButton.appendChild(createLucideIcon('file-code', 16));

            downloadMdButton.addEventListener('click', async (e) => {
                e.stopPropagation();
                const currentMessages = getCurrentConversationMessages(await loadModelChatState(currentModelName));
                const filename = generateFilename('md', currentModelName, currentMessages);
                // Basic MD: just the text. Could be enhanced to include sender.
                const mdContent = `## ${sender}\n\n${answerText()}`;
                downloadMessage(mdContent, filename, 'text/markdown;charset=utf-utf-8');
            });
            actionsDiv.appendChild(downloadMdButton);


            // TTS Button
            const ttsButton = document.createElement('button');
            ttsButton.classList.add('action-button', 'tts-button');
            ttsButton.title = 'Read aloud';
            ttsButton.appendChild(createLucideIcon('audio-lines', 16));

            ttsButton.addEventListener('click', (e) => {
                e.stopPropagation();
                speakText(textContentDiv, ttsButton);
            });
            actionsDiv.appendChild(ttsButton);

            // Pin Button (bot message)
            if (messageIndex >= 0) {
                const pinButton = createPinButton(messageDiv, messageIndex, modelDataForFilename);
                actionsDiv.appendChild(pinButton);
            }

            actionsDiv.appendChild(createForkButton(messageDiv));


            messageDiv.appendChild(actionsDiv);

            // Add metadata display if available
        }

        chatContainer.appendChild(messageDiv);
        scrollToBottom(true); // Force scroll on new message

        // Store reference to messageDiv for later use (e.g., adding metadata)
        textContentDiv.messageDiv = messageDiv;

        return textContentDiv; // Return the element where text is displayed for streaming
    }

    function updateBotMessageInUI(botTextElement, newContentChunk, streaming = false) {
        const previousRawFullText = botTextElement.dataset.fullMessage || '';
        const currentRawFullText = previousRawFullText + newContentChunk;

        botTextElement.innerHTML = '';
        const fragment = renderMarkdownWithThinking(currentRawFullText, streaming);
        botTextElement.appendChild(fragment);

        botTextElement.dataset.fullMessage = currentRawFullText;

        // Only auto-scroll if user hasn't scrolled up
        scrollToBottom(false);
    }

    function cloneSerializable(value) {
        if (value === undefined) return undefined;
        return JSON.parse(JSON.stringify(value));
    }

    function normalizeMessageVersion(version) {
        if (!version || typeof version !== 'object') {
            return { content: '' };
        }

        const normalized = {
            content: typeof version.content === 'string' ? version.content : ''
        };

        if (typeof version.thinking === 'string') {
            normalized.thinking = version.thinking;
        }

        if (version.metadata !== undefined) {
            normalized.metadata = cloneSerializable(version.metadata);
        }

        return normalized;
    }

    function getActiveVersionIndex(message) {
        const alternativeCount = Array.isArray(message?.alternatives) ? message.alternatives.length : 0;
        if (!Number.isInteger(message?.activeVersionIndex)) {
            return alternativeCount;
        }
        return Math.min(Math.max(message.activeVersionIndex, 0), alternativeCount);
    }

    function getAllMessageVersions(message) {
        const alternatives = Array.isArray(message?.alternatives)
            ? message.alternatives.map(normalizeMessageVersion)
            : [];
        const activeVersion = normalizeMessageVersion(message);
        const activeIndex = getActiveVersionIndex(message);
        const versions = alternatives.slice();
        versions.splice(activeIndex, 0, activeVersion);
        return versions;
    }

    function applyMessageVersionState(message, versions, activeIndex) {
        const normalizedVersions = Array.isArray(versions)
            ? versions.map(normalizeMessageVersion)
            : [normalizeMessageVersion(message)];
        if (!normalizedVersions.length) return;

        const safeActiveIndex = Math.min(Math.max(activeIndex, 0), normalizedVersions.length - 1);
        const activeVersion = normalizedVersions[safeActiveIndex];
        const alternatives = normalizedVersions.filter((_, index) => index !== safeActiveIndex);

        message.content = activeVersion.content;

        if (activeVersion.thinking !== undefined) {
            message.thinking = activeVersion.thinking;
        } else {
            delete message.thinking;
        }

        if (activeVersion.metadata !== undefined) {
            message.metadata = cloneSerializable(activeVersion.metadata);
        } else {
            delete message.metadata;
        }

        if (alternatives.length > 0) {
            message.alternatives = alternatives.map(normalizeMessageVersion);
            if (safeActiveIndex !== alternatives.length) {
                message.activeVersionIndex = safeActiveIndex;
            } else {
                delete message.activeVersionIndex;
            }
        } else {
            delete message.alternatives;
            delete message.activeVersionIndex;
        }
    }

    function buildMessageMetadataItems(metadata) {
        if (!metadata) return [];

        const items = [];

        if (metadata.tokens) {
            items.push({
                icon: 'type',
                text: `${metadata.tokens}`,
                title: `Output tokens: ${metadata.tokens} tokens generated in the response`
            });
        }

        if (metadata.promptTokens) {
            let promptTitle = `Prompt tokens: ${metadata.promptTokens} actual tokens sent to model`;
            if (metadata.estimatedPromptTokens) {
                const diff = metadata.promptTokens - metadata.estimatedPromptTokens;
                promptTitle += `\nEstimated (local): ${metadata.estimatedPromptTokens}`;
                if (diff > 50) {
                    promptTitle += `\n+${diff} tokens from search/memory injection`;
                }
            }
            items.push({
                icon: 'message-square',
                text: `${metadata.promptTokens}`,
                title: promptTitle
            });
        }

        if (metadata.retriedWithoutThinking) {
            items.push({ icon: 'refresh-cw', text: 'Retried', title: 'The model only reasoned on the first attempt. Retried with thinking off.' });
        }

        if (metadata.thinkingTokens) {
            items.push({
                icon: 'brain',
                text: `${metadata.thinkingTokens}`,
                title: `Thinking tokens: ~${metadata.thinkingTokens} tokens in the reasoning/thinking section`
            });
        }

        if (metadata.speed !== null && metadata.speed !== undefined && metadata.speed !== '0.0') {
            items.push({
                icon: 'zap',
                text: `${metadata.speed}`,
                title: `Generation speed: ${metadata.speed} tokens per second`
            });
        }

        if (metadata.duration) {
            items.push({
                icon: 'clock',
                text: `${metadata.duration}s`,
                title: `Generation time: ${metadata.duration} seconds to generate the response`
            });
        }

        return items;
    }

    function renderMessageMetadata(messageDiv, message, messageIndex = -1) {
        if (!messageDiv) return;

        const existing = messageDiv.querySelector('.message-metadata');
        if (existing) existing.remove();

        const metadataItems = buildMessageMetadataItems(message?.metadata);
        const hasAlternatives = Array.isArray(message?.alternatives) && message.alternatives.length > 0;

        if (!hasAlternatives && metadataItems.length === 0) return;

        const metadataDiv = document.createElement('div');
        metadataDiv.className = 'message-metadata';

        if (hasAlternatives) {
            const versions = getAllMessageVersions(message);
            const activeIndex = getActiveVersionIndex(message);

            const navigator = document.createElement('div');
            navigator.className = 'version-navigator';

            const prevButton = document.createElement('button');
            prevButton.className = 'version-nav-button';
            prevButton.title = 'Show previous version';
            prevButton.disabled = activeIndex <= 0;
            prevButton.appendChild(createLucideIcon('arrow-left', 12));
            prevButton.addEventListener('click', async (event) => {
                event.stopPropagation();
                await swapAssistantMessageVersion(messageIndex, activeIndex - 1);
            });

            const counter = document.createElement('span');
            counter.className = 'version-counter';
            counter.textContent = `${activeIndex + 1} / ${versions.length}`;
            counter.title = `Viewing version ${activeIndex + 1} of ${versions.length}`;

            const nextButton = document.createElement('button');
            nextButton.className = 'version-nav-button';
            nextButton.title = 'Show next version';
            nextButton.disabled = activeIndex >= versions.length - 1;
            nextButton.appendChild(createLucideIcon('arrow-right', 12));
            nextButton.addEventListener('click', async (event) => {
                event.stopPropagation();
                await swapAssistantMessageVersion(messageIndex, activeIndex + 1);
            });

            navigator.append(prevButton, counter, nextButton);
            metadataDiv.appendChild(navigator);

            if (metadataItems.length > 0) {
                const divider = document.createElement('span');
                divider.className = 'metadata-divider';
                divider.textContent = '·';
                metadataDiv.appendChild(divider);
            }
        }

        metadataItems.forEach((item, index) => {
            const itemSpan = document.createElement('span');
            itemSpan.className = 'metadata-item';
            itemSpan.title = item.title;
            itemSpan.appendChild(createLucideIcon(item.icon, 12));
            const textSpan = document.createElement('span');
            textSpan.textContent = item.text;
            itemSpan.appendChild(textSpan);
            metadataDiv.appendChild(itemSpan);

            if (index < metadataItems.length - 1) {
                const divider = document.createElement('span');
                divider.className = 'metadata-divider';
                divider.textContent = '·';
                metadataDiv.appendChild(divider);
            }
        });

        messageDiv.appendChild(metadataDiv);
    }

    function refreshAssistantMessageInUI(messageIndex, message) {
        const messageDiv = chatContainer.querySelector(`.bot-message[data-message-index="${messageIndex}"]`);
        if (!messageDiv) return false;

        const textContentDiv = messageDiv.querySelector('.message-text-content');
        if (!textContentDiv) return false;

        const fullMessage = typeof message.content === 'string' ? message.content : '';
        textContentDiv.innerHTML = '';
        textContentDiv.appendChild(renderMarkdownWithThinking(fullMessage));
        textContentDiv.dataset.fullMessage = fullMessage;
        messageDiv.dataset.messageIndex = String(messageIndex);

        renderMessageMetadata(messageDiv, message, messageIndex);

        const existingMemoryCard = messageDiv.querySelector('.memory-used-card');
        if (existingMemoryCard) existingMemoryCard.remove();
        if (Array.isArray(message?.metadata?.memoryUsed) && message.metadata.memoryUsed.length) {
            addMemoryUsageToMessage(messageDiv, message.metadata.memoryUsed);
        }

        return true;
    }

    async function swapAssistantMessageVersion(messageIndex, targetIndex) {
        if (isStreaming || messageIndex < 0) return;

        const modelData = await loadModelChatState(currentModelName);
        const activeConvId = modelData.activeConversationId;
        if (!activeConvId || !modelData.conversations[activeConvId]) return;

        const conversation = modelData.conversations[activeConvId];
        const message = conversation.messages[messageIndex];
        if (!message || message.role !== 'assistant') return;

        const versions = getAllMessageVersions(message);
        if (targetIndex < 0 || targetIndex >= versions.length) return;

        applyMessageVersionState(message, versions, targetIndex);

        await saveModelChatState(currentModelName, modelData);

        if (!refreshAssistantMessageInUI(messageIndex, message)) {
            displayConversationMessages(modelData, activeConvId);
        }

        await updateContextIndicator(conversation.messages, modelData.systemPrompt, modelData);
    }

    async function displayConversationMessages(modelData, conversationId) {
        chatContainer.innerHTML = ''; // Clear current messages
        // Reset context tracking for new conversation view
        lastContextBreakdown = null;
        lastRealPromptTokens = null;
        let messages = [];
        const conversation = modelData?.conversations?.[conversationId] || null;
        if (conversation) {
            upsertConversationBriefCard(conversation);
        }

        if (conversation && conversation.messages) {
            messages = conversation.messages;
            const totalMessages = messages.length;
            const startIndex = showFullHistory ? 0 : Math.max(0, totalMessages - MAX_VISIBLE_MESSAGES);

            if (startIndex > 0) {
                const loadMoreBtn = document.createElement('button');
                loadMoreBtn.className = 'load-more-messages-btn';
                loadMoreBtn.textContent = `↑ Load ${startIndex} earlier message${startIndex === 1 ? '' : 's'}`;
                loadMoreBtn.addEventListener('click', () => {
                    showFullHistory = true;
                    displayConversationMessages(modelData, conversationId);
                });
                chatContainer.appendChild(loadMoreBtn);
            }

            messages.slice(startIndex).forEach((msg, i) => {
                if (activeAgentMessage && conversation.activeAgentRunId === currentAgentRunId &&
                    msg.metadata?.agentRunId === currentAgentRunId) return;
                // Handle both old (images) and new (attachments) format for backward compatibility
                let attachments = msg.attachments;
                if (!attachments && msg.images) {
                    // Convert old images format to new attachments format
                    attachments = msg.images.map(img => ({
                        type: 'image',
                        base64: img.base64,
                        fileName: img.fileName,
                        fileSize: img.fileSize,
                        mimeType: img.fileType
                    }));
                }
                const textContentDiv = addMessageToChatUI(
                    msg.role === 'user' ? 'You' : currentModelName,
                    msg.content,
                    msg.role === 'user' ? 'user-message' : 'bot-message',
                    modelData,
                    attachments,
                    startIndex + i
                );

                // Add metadata to existing bot messages that have it stored
                if (msg.role === 'assistant' && textContentDiv && textContentDiv.messageDiv) {
                    const meta = msg.metadata;
                    if (meta?.agentRunId) textContentDiv.dataset.runId = meta.agentRunId;
                    if (meta?.nativeActivity) {
                        nativeView(textContentDiv, meta.agentRunId, meta.nativeActivity).finish(meta.agentRunState, msg.content);
                    }
                    renderMessageMetadata(textContentDiv.messageDiv, msg, startIndex + i);
                    if (Array.isArray(msg.metadata?.memoryUsed) && msg.metadata.memoryUsed.length) {
                        addMemoryUsageToMessage(textContentDiv.messageDiv, msg.metadata.memoryUsed);
                    }
                }

                // Restore pinned state
                if (msg.pinned && textContentDiv && textContentDiv.messageDiv) {
                    textContentDiv.messageDiv.classList.add('pinned');
                }
            });
            if (activeAgentMessage && conversation.activeAgentRunId === currentAgentRunId) {
                chatContainer.append(activeAgentMessage);
            }
        } else {
            addMessageToChatUI(currentModelName, `Hello! Start a new conversation with ${decodeURIComponent(currentModelName)}.`, 'bot-message', modelData);
        }

        // Update context indicator
        await updateContextIndicator(messages, modelData.systemPrompt, modelData);
        await updateRegenerateButton();
    }

    async function startNewConversation(modelForNewChat = currentModelName) {
        console.log(`Starting new conversation for model: ${modelForNewChat}`);

        // Save current draft before switching
        const currentModelData = await loadModelChatState(modelForNewChat);
        if (currentModelData.activeConversationId && messageInput.value.trim()) {
            await saveDraft(currentModelData.activeConversationId, messageInput.value);
        }

        let modelData = await loadModelChatState(modelForNewChat);
        const newConversationId = generateUUID();
        modelData.conversations[newConversationId] = {
            id: newConversationId,
            messages: [],
            summary: 'New Chat',
            lastMessageTime: Date.now(),
            workingMemory: createEmptyWorkingMemory(),
        };
        modelData.activeConversationId = newConversationId;
        await saveModelChatState(modelForNewChat, modelData);
        showFullHistory = false;
        displayConversationMessages(modelData, newConversationId);
        populateConversationSidebar(modelForNewChat, modelData);

        // Clear input and draft for new conversation
        messageInput.value = '';
        autoResizeInput();
        await clearDraft(newConversationId);
        messageInput.focus();
        return newConversationId;
    }

    async function switchActiveConversation(modelToSwitch, newConversationId) {
        console.log(`Switching to conversation ${newConversationId} for model ${modelToSwitch}`);

        // Save current draft before switching
        let currentModelData = await loadModelChatState(modelToSwitch);
        if (currentModelData.activeConversationId && messageInput.value.trim()) {
            await saveDraft(currentModelData.activeConversationId, messageInput.value);
        }

        let modelData = await loadModelChatState(modelToSwitch);
        if (modelData.conversations[newConversationId]) {
            modelData.activeConversationId = newConversationId;
            await saveModelChatState(modelToSwitch, modelData);
            showFullHistory = false;
            displayConversationMessages(modelData, newConversationId);
            populateConversationSidebar(modelToSwitch, modelData); // Refresh sidebar to highlight active

            // Load draft for the new conversation
            const draftText = await loadDraft(newConversationId);
            messageInput.value = draftText || '';
            if (modelData.conversations[newConversationId].activeAgentRunId) await maybeReconnectActiveAgentRun();
        } else {
            console.warn(`Conversation ${newConversationId} not found for model ${modelToSwitch}. Starting new one.`);
            await startNewConversation(modelToSwitch);
        }
        messageInput.focus();
    }

    async function handleDeleteConversation(modelOfConversation, conversationIdToDelete) {
        if (!confirm('Are you sure you want to delete this conversation? This action cannot be undone.')) {
            return;
        }
        console.log(`Deleting conversation ${conversationIdToDelete} for model ${modelOfConversation}`);
        let modelData = await loadModelChatState(modelOfConversation);
        if (modelData.conversations[conversationIdToDelete]) {
            delete modelData.conversations[conversationIdToDelete];
            if (modelData.activeConversationId === conversationIdToDelete) {
                modelData.activeConversationId = null;
                const remainingConvIds = Object.keys(modelData.conversations);
                if (remainingConvIds.length > 0) {
                    // Switch to the most recent remaining conversation
                    const sortedRemaining = remainingConvIds.map(id => modelData.conversations[id])
                        .sort((a, b) => b.lastMessageTime - a.lastMessageTime);
                    modelData.activeConversationId = sortedRemaining[0].id;
                    await saveModelChatState(modelOfConversation, modelData);
                    switchActiveConversation(modelOfConversation, modelData.activeConversationId);
                } else {
                    await saveModelChatState(modelOfConversation, modelData); // Save cleared activeId
                    await startNewConversation(modelOfConversation); // No convs left, start a new one
                }
            } else {
                await saveModelChatState(modelOfConversation, modelData);
                populateConversationSidebar(modelOfConversation, modelData); // Just refresh sidebar if deleted conv wasn't active
            }
        } else {
            console.warn(`Conversation ${conversationIdToDelete} not found for deletion.`);
        }
    }

    function escapeHtml(str) {
        return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }

    function highlightMatch(text, query) {
        const idx = text.toLowerCase().indexOf(query.toLowerCase());
        if (idx === -1) return escapeHtml(text);
        return escapeHtml(text.slice(0, idx))
            + `<mark class="search-highlight">${escapeHtml(text.slice(idx, idx + query.length))}</mark>`
            + escapeHtml(text.slice(idx + query.length));
    }

    function getMatchSnippet(messages, query) {
        const q = query.toLowerCase();
        for (const msg of messages) {
            if (typeof msg.content !== 'string') continue;
            const idx = msg.content.toLowerCase().indexOf(q);
            if (idx === -1) continue;
            const start = Math.max(0, idx - 30);
            const end = Math.min(msg.content.length, idx + query.length + 60);
            const snippet = (start > 0 ? '…' : '') + msg.content.slice(start, end) + (end < msg.content.length ? '…' : '');
            return { snippet, matchIdx: idx - start + (start > 0 ? 1 : 0) };
        }
        return null;
    }

    // --- Tagging ---

    function getAllTags(modelData) {
        if (!modelData?.conversations) return [];
        const tagSet = new Set();
        Object.values(modelData.conversations).forEach(conv => (conv.tags || []).forEach(t => tagSet.add(t)));
        return [...tagSet].sort();
    }

    const tagFilterBar = document.getElementById('tagFilterBar');

    function renderTagFilterBar(modelData) {
        const allTags = getAllTags(modelData);
        tagFilterBar.innerHTML = '';
        if (allTags.length === 0) {
            tagFilterBar.classList.remove('has-tags');
            return;
        }
        tagFilterBar.classList.add('has-tags');
        allTags.forEach(tag => {
            const pill = document.createElement('button');
            pill.className = 'tag-filter-pill' + (sidebarTagFilter === tag ? ' active' : '');
            pill.textContent = '#' + tag;
            pill.addEventListener('click', async () => {
                sidebarTagFilter = sidebarTagFilter === tag ? '' : tag;
                const md = await loadModelChatState(currentModelName);
                renderTagFilterBar(md);
                populateConversationSidebar(currentModelName, md);
            });
            tagFilterBar.appendChild(pill);
        });
    }

    let activeTagPopover = null;
    let activeForkPopover = null;

    function closeTagPopover() {
        if (activeTagPopover) {
            activeTagPopover.remove();
            activeTagPopover = null;
        }
    }

    function closeForkPopover() {
        if (activeForkPopover) {
            activeForkPopover.remove();
            activeForkPopover = null;
        }
    }

    function getCurrentModelDescriptor() {
        return {
            name: currentModelName,
            _backend: currentModelBackend,
            _path: currentModelBackend === 'llamacpp' ? currentLlamaCppPath : null
        };
    }

    function getModelDescriptorKey(model) {
        if (!model) return '';
        const backend = model._backend || 'ollama';
        const path = backend === 'llamacpp' ? (model._path || '') : '';
        return `${backend}:${model.name || ''}:${path}`;
    }

    function isSameModelDescriptor(a, b) {
        return getModelDescriptorKey(a) === getModelDescriptorKey(b);
    }

    function getForkModelOptions(models = []) {
        const currentModel = getCurrentModelDescriptor();
        const deduped = new Map();
        [currentModel, ...models].forEach(model => {
            if (!model?.name) return;
            const normalized = {
                ...model,
                _backend: model._backend || 'ollama',
                _path: model._backend === 'llamacpp' ? (model._path || model.path || null) : null
            };
            deduped.set(getModelDescriptorKey(normalized), normalized);
        });

        const currentKey = getModelDescriptorKey(currentModel);
        return Array.from(deduped.values()).sort((a, b) => {
            const aKey = getModelDescriptorKey(a);
            const bKey = getModelDescriptorKey(b);
            if (aKey === currentKey) return -1;
            if (bKey === currentKey) return 1;
            return a.name.localeCompare(b.name);
        });
    }

    function cloneAttachmentForFork(attachment) {
        if (!attachment || typeof attachment !== 'object') return attachment;
        const cloned = cloneSerializable(attachment);
        if (!cloned || typeof cloned !== 'object') return cloned;
        delete cloned.base64;
        return cloned;
    }

    function cloneMessageForFork(message) {
        if (!message || typeof message !== 'object') return message;
        const cloned = {
            role: message.role,
            content: typeof message.content === 'string' ? message.content : ''
        };

        if (message.metadata !== undefined) {
            cloned.metadata = cloneSerializable(message.metadata);
        }
        if (message.thinking !== undefined) {
            cloned.thinking = message.thinking;
        }
        if (message.attachments) {
            cloned.attachments = message.attachments.map(cloneAttachmentForFork);
        }
        if (message.images) {
            cloned.images = message.images.map(cloneAttachmentForFork);
        }
        if (message.pinned) {
            cloned.pinned = true;
        }

        return cloned;
    }

    async function forkConversationFromMessage(messageIndex, targetModel) {
        if (isStreaming || messageIndex < 0 || !targetModel?.name) return;

        const sourceModelData = await loadModelChatState(currentModelName);
        const sourceConversationId = sourceModelData.activeConversationId;
        const sourceConversation = sourceModelData.conversations[sourceConversationId];
        if (!sourceConversation || !Array.isArray(sourceConversation.messages)) return;
        if (messageIndex >= sourceConversation.messages.length) return;

        const sourceMessages = sourceConversation.messages
            .slice(0, messageIndex + 1)
            .map(cloneMessageForFork);

        const targetModelData = await loadModelChatState(targetModel.name);
        const newConversationId = generateUUID();
        const sourceSummary = sourceConversation.summary || getConversationSummary(sourceConversation.messages);
        const forkSummary = sourceSummary.startsWith('⑂ ') ? sourceSummary : `⑂ ${sourceSummary}`;

        targetModelData.conversations[newConversationId] = {
            id: newConversationId,
            messages: sourceMessages,
            summary: forkSummary,
            lastMessageTime: Date.now(),
            workingMemory: {
                ...normalizeWorkingMemoryState(sourceConversation.workingMemory),
                stale: true,
                refreshReason: 'forked_conversation',
                sourceMessageCount: Math.min(
                    normalizeWorkingMemoryState(sourceConversation.workingMemory).sourceMessageCount || 0,
                    sourceMessages.length
                ),
            },
            forkedFrom: {
                model: currentModelName,
                backend: currentModelBackend,
                conversationId: sourceConversationId,
                messageIndex: messageIndex
            }
        };
        targetModelData.activeConversationId = newConversationId;

        await saveModelChatState(targetModel.name, targetModelData);

        const currentModel = getCurrentModelDescriptor();
        if (isSameModelDescriptor(targetModel, currentModel)) {
            await switchActiveConversation(currentModelName, newConversationId);
            return;
        }

        if (targetModel._backend === 'llamacpp') {
            await switchToLlamaCpp(targetModel);
            return;
        }

        await switchModel(targetModel.name);
    }

    async function openForkPopover(messageIndex, anchorEl) {
        closeForkPopover();
        const models = getForkModelOptions(await fetchAvailableModels());
        if (!models.length) return;

        const popover = document.createElement('div');
        popover.className = 'fork-popover';

        const title = document.createElement('div');
        title.className = 'fork-popover-title';
        title.textContent = 'Fork to model:';
        popover.appendChild(title);

        const list = document.createElement('div');
        list.className = 'fork-popover-list';

        const currentModel = getCurrentModelDescriptor();
        models.forEach(model => {
            const option = document.createElement('button');
            option.type = 'button';
            option.className = 'fork-popover-option';
            if (isSameModelDescriptor(model, currentModel)) {
                option.classList.add('is-current');
            }

            const radio = document.createElement('span');
            radio.className = 'fork-popover-radio';
            radio.textContent = isSameModelDescriptor(model, currentModel) ? '●' : '○';

            const label = document.createElement('span');
            label.className = 'fork-popover-label';
            label.textContent = model.name;

            const meta = document.createElement('span');
            meta.className = 'fork-popover-meta';
            if (isSameModelDescriptor(model, currentModel)) {
                meta.textContent = 'same model';
            } else if (model._backend === 'llamacpp') {
                meta.textContent = 'llama.cpp';
            } else if (isCloudModel(model.name)) {
                meta.textContent = 'cloud';
            } else {
                meta.textContent = 'local';
            }

            option.append(radio, label, meta);
            option.addEventListener('click', async (event) => {
                event.stopPropagation();
                closeForkPopover();
                await forkConversationFromMessage(messageIndex, model);
            });
            list.appendChild(option);
        });

        popover.appendChild(list);
        document.body.appendChild(popover);
        activeForkPopover = popover;

        const rect = anchorEl.getBoundingClientRect();
        popover.style.top = (rect.bottom + 6) + 'px';
        const width = Math.min(280, window.innerWidth - 8);
        popover.style.width = width + 'px';
        const left = Math.min(rect.left, window.innerWidth - width - 4);
        popover.style.left = Math.max(4, left) + 'px';

        setTimeout(() => {
            document.addEventListener('click', function handler(e) {
                if (!popover.contains(e.target) && e.target !== anchorEl) {
                    closeForkPopover();
                    document.removeEventListener('click', handler);
                }
            });
        }, 0);
    }

    function openTagEditor(convId, anchorEl, modelData) {
        closeTagPopover();
        const conv = modelData.conversations[convId];
        if (!conv) return;

        const popover = document.createElement('div');
        popover.className = 'tag-editor-popover';

        const input = document.createElement('input');
        input.className = 'tag-editor-input';
        input.placeholder = 'New tag name…';
        input.type = 'text';

        const existingDiv = document.createElement('div');
        existingDiv.className = 'tag-editor-existing';

        const hint = document.createElement('div');
        hint.className = 'tag-editor-hint';
        hint.textContent = 'Press Enter to add · click tag to remove';

        const refreshPills = () => {
            existingDiv.innerHTML = '';
            (conv.tags || []).forEach(tag => {
                const pill = document.createElement('span');
                pill.className = 'tag-editor-pill';
                pill.innerHTML = `#${escapeHtml(tag)} <span style="font-size:9px;opacity:0.7">×</span>`;
                pill.title = 'Remove tag';
                pill.addEventListener('click', async () => {
                    conv.tags = (conv.tags || []).filter(t => t !== tag);
                    if (sidebarTagFilter === tag) sidebarTagFilter = '';
                    await saveModelChatState(currentModelName, modelData);
                    refreshPills();
                    const md = await loadModelChatState(currentModelName);
                    renderTagFilterBar(md);
                    populateConversationSidebar(currentModelName, md);
                });
                existingDiv.appendChild(pill);
            });
        };
        refreshPills();

        input.addEventListener('keydown', async (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                const val = input.value.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
                if (val && !(conv.tags || []).includes(val)) {
                    conv.tags = [...(conv.tags || []), val];
                    await saveModelChatState(currentModelName, modelData);
                    refreshPills();
                    const md = await loadModelChatState(currentModelName);
                    renderTagFilterBar(md);
                    populateConversationSidebar(currentModelName, md);
                }
                input.value = '';
            } else if (e.key === 'Escape') {
                closeTagPopover();
            }
        });

        popover.appendChild(input);
        popover.appendChild(existingDiv);
        popover.appendChild(hint);
        document.body.appendChild(popover);
        activeTagPopover = popover;

        // Position below the anchor button
        const rect = anchorEl.getBoundingClientRect();
        popover.style.top = (rect.bottom + 6) + 'px';
        const left = Math.min(rect.left, window.innerWidth - 248);
        popover.style.left = Math.max(4, left) + 'px';

        input.focus();

        setTimeout(() => {
            document.addEventListener('click', function handler(e) {
                if (!popover.contains(e.target) && e.target !== anchorEl) {
                    closeTagPopover();
                    document.removeEventListener('click', handler);
                }
            });
        }, 0);
    }

    function populateConversationSidebar(modelForSidebar, modelData) {
        conversationList.innerHTML = '';
        if (!modelData || !modelData.conversations) return;

        renderTagFilterBar(modelData);

        let sortedConversations = Object.values(modelData.conversations)
            .sort((a, b) => b.lastMessageTime - a.lastMessageTime);

        // Apply search filter
        if (sidebarSearchQuery) {
            const q = sidebarSearchQuery.toLowerCase();
            sortedConversations = sortedConversations.filter(conv => {
                if ((conv.summary || '').toLowerCase().includes(q)) return true;
                return conv.messages && conv.messages.some(
                    msg => typeof msg.content === 'string' && msg.content.toLowerCase().includes(q)
                );
            });
        }

        // Apply tag filter
        if (sidebarTagFilter) {
            sortedConversations = sortedConversations.filter(conv =>
                (conv.tags || []).includes(sidebarTagFilter)
            );
        }

        if ((sidebarSearchQuery || sidebarTagFilter) && sortedConversations.length === 0) {
            const empty = document.createElement('div');
            empty.id = 'noSearchResults';
            empty.textContent = 'No matching chats';
            conversationList.appendChild(empty);
            return;
        }

        const q = sidebarSearchQuery;
        sortedConversations.forEach(conv => {
            const item = document.createElement('div');
            item.classList.add('conversation-item');
            item.dataset.conversationId = conv.id;
            if (conv.id === modelData.activeConversationId) item.classList.add('active');

            const summary = conv.summary || 'Chat';

            // Title
            const titleSpan = document.createElement('span');
            titleSpan.classList.add('conversation-item-title');
            titleSpan.title = summary;
            if (q) {
                titleSpan.innerHTML = highlightMatch(summary, q);
            } else {
                titleSpan.textContent = summary;
            }

            // Text column
            const textCol = document.createElement('div');
            textCol.className = 'conv-text-col';
            textCol.appendChild(titleSpan);

            // Snippet (search hit in message body, not title)
            if (q && !summary.toLowerCase().includes(q.toLowerCase())) {
                const match = getMatchSnippet(conv.messages || [], q);
                if (match) {
                    const snippetSpan = document.createElement('span');
                    snippetSpan.classList.add('conversation-item-snippet');
                    snippetSpan.innerHTML = highlightMatch(match.snippet, q);
                    textCol.appendChild(snippetSpan);
                }
            }

            // Tag pills
            const tags = conv.tags || [];
            if (tags.length > 0) {
                const tagsRow = document.createElement('div');
                tagsRow.className = 'conv-tags-row';
                tags.forEach(tag => {
                    const pill = document.createElement('span');
                    pill.className = 'conv-tag-pill';
                    pill.textContent = '#' + tag;
                    tagsRow.appendChild(pill);
                });
                textCol.appendChild(tagsRow);
            }

            // Tag button
            const tagButton = document.createElement('button');
            tagButton.className = 'tag-button';
            tagButton.title = 'Edit tags';
            tagButton.appendChild(createLucideIcon('tag', 12));

            // Delete button
            const deleteButton = document.createElement('button');
            deleteButton.classList.add('delete-conversation-button');
            deleteButton.appendChild(createLucideIcon('trash-2', 14));
            deleteButton.title = 'Delete chat';
            deleteButton.dataset.conversationId = conv.id;

            item.appendChild(textCol);
            item.appendChild(tagButton);
            item.appendChild(deleteButton);
            conversationList.appendChild(item);

            item.addEventListener('click', (e) => {
                if (deleteButton.contains(e.target) || tagButton.contains(e.target)) return;
                switchActiveConversation(modelForSidebar, conv.id);
            });
            tagButton.addEventListener('click', (e) => {
                e.stopPropagation();
                openTagEditor(conv.id, tagButton, modelData);
            });
            deleteButton.addEventListener('click', (e) => {
                e.stopPropagation();
                handleDeleteConversation(modelForSidebar, conv.id);
            });
        });
    }

    // --- Model Parameter Functions ---

    function setupParamSync(sliderId, numberId, defaultVal) {
        const slider = document.getElementById(sliderId);
        const number = document.getElementById(numberId);
        if (!slider || !number) return;
        slider.addEventListener('input', () => {
            number.value = slider.value;
        });
        number.addEventListener('input', () => {
            if (number.value === '') {
                slider.value = defaultVal;
            } else {
                const val = parseFloat(number.value);
                if (!isNaN(val)) {
                    slider.value = Math.min(parseFloat(slider.max), Math.max(parseFloat(slider.min), val));
                }
            }
        });
    }

    function loadParamInputs(params) {
        const p = params || {};
        const setSliderAndNumber = (sliderId, numberId, val, defaultVal) => {
            const slider = document.getElementById(sliderId);
            const number = document.getElementById(numberId);
            if (slider) slider.value = (val != null) ? val : defaultVal;
            if (number) number.value = (val != null) ? val : '';
        };
        setSliderAndNumber('paramTemperatureSlider', 'paramTemperature', p.temperature ?? null, 0.8);
        setSliderAndNumber('paramTopPSlider', 'paramTopP', p.top_p ?? null, 0.9);
        setSliderAndNumber('paramTopKSlider', 'paramTopK', p.top_k ?? null, 40);
        setSliderAndNumber('paramRepeatPenaltySlider', 'paramRepeatPenalty', p.repeat_penalty ?? null, 1.1);
        const numPredict = document.getElementById('paramNumPredict');
        if (numPredict) numPredict.value = (p.num_predict != null) ? p.num_predict : '';
        const seed = document.getElementById('paramSeed');
        if (seed) seed.value = (p.seed != null) ? p.seed : '';
        const thinking = document.getElementById('paramThinking');
        if (thinking) thinking.checked = p.think === true;
    }

    function collectParams() {
        const getFloat = (id) => {
            const el = document.getElementById(id);
            if (!el || el.value === '') return null;
            const v = parseFloat(el.value);
            return isNaN(v) ? null : v;
        };
        const getInt = (id) => {
            const el = document.getElementById(id);
            if (!el || el.value === '') return null;
            const v = parseInt(el.value, 10);
            return isNaN(v) ? null : v;
        };
        const params = {};
        const temperature = getFloat('paramTemperature');
        const top_p = getFloat('paramTopP');
        const top_k = getInt('paramTopK');
        const repeat_penalty = getFloat('paramRepeatPenalty');
        const num_predict = getInt('paramNumPredict');
        const seed = getInt('paramSeed');
        const thinking = document.getElementById('paramThinking');
        if (temperature != null) params.temperature = temperature;
        if (top_p != null) params.top_p = top_p;
        if (top_k != null) params.top_k = top_k;
        if (repeat_penalty != null) params.repeat_penalty = repeat_penalty;
        if (num_predict != null) params.num_predict = num_predict;
        if (seed != null && seed !== 0) params.seed = seed;
        if (thinking) params.think = thinking.checked === true;
        return Object.keys(params).length > 0 ? params : null;
    }

    function resetParamInputs() {
        ['paramTemperature', 'paramTopP', 'paramTopK', 'paramRepeatPenalty', 'paramNumPredict', 'paramSeed'].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.value = '';
        });
        const sliderDefaults = { paramTemperatureSlider: 0.8, paramTopPSlider: 0.9, paramTopKSlider: 40, paramRepeatPenaltySlider: 1.1 };
        for (const [id, def] of Object.entries(sliderDefaults)) {
            const el = document.getElementById(id);
            if (el) el.value = def;
        }
        const thinking = document.getElementById('paramThinking');
        if (thinking) thinking.checked = false;
    }

    // --- Model Update Functions ---

    function normalizeOllamaModelSpecifier(value) {
        return String(value || '').trim().replace(/^ollama\s+(?:pull|run)\s+/i, '').trim();
    }

    async function pullModel(modelName, statusEl, buttonEl, barEl = null) {
        const normalizedModelName = normalizeOllamaModelSpecifier(modelName);
        if (!normalizedModelName) {
            throw new Error('Enter a model name like gemma4:26b');
        }
        const icon = buttonEl.querySelector('.lucide');
        buttonEl.disabled = true;
        buttonEl.classList.add('updating');
        statusEl.textContent = 'Connecting...';
        statusEl.className = 'update-status';
        if (barEl) barEl.style.width = '0%';

        try {
            const response = await fetch(`${PROXY_BASE}/proxy/api/pull`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name: normalizedModelName, stream: true })
            });

            if (!response.ok) {
                throw new Error(`Server error: ${response.status}`);
            }

            const reader = response.body.getReader();
            const decoder = new TextDecoder();
            let buffer = '';

            while (true) {
                const { done, value } = await reader.read();
                if (done) break;

                buffer += decoder.decode(value, { stream: true });
                const lines = buffer.split('\n');
                buffer = lines.pop(); // keep incomplete last line

                for (const line of lines) {
                    if (!line.trim()) continue;
                    try {
                        const json = JSON.parse(line);
                        if (json.error) {
                            throw new Error(json.error);
                        }
                        if (json.status) {
                            let text = json.status;
                            if (json.total && json.completed) {
                                const pct = Math.round((json.completed / json.total) * 100);
                                text += ` ${pct}%`;
                                if (barEl) barEl.style.width = pct + '%';
                            }
                            statusEl.textContent = text;
                        }
                    } catch (parseErr) {
                        if (parseErr.message !== 'Unexpected end of JSON input') {
                            throw parseErr;
                        }
                    }
                }
            }

            if (barEl) barEl.style.width = '100%';
            statusEl.textContent = 'Up to date';
            statusEl.className = 'update-status success';
        } catch (err) {
            statusEl.textContent = `Error: ${err.message}`;
            statusEl.className = 'update-status error';
        } finally {
            buttonEl.disabled = false;
            buttonEl.classList.remove('updating');
        }
    }

    async function updateCurrentModel() {
        const statusEl = document.getElementById('updateCurrentModelStatus');
        const buttonEl = document.getElementById('updateCurrentModelButton');
        if (!statusEl || !buttonEl || !currentModelName) return;
        await pullModel(currentModelName, statusEl, buttonEl);
    }

    async function updateAllModels() {
        const statusEl = document.getElementById('updateAllModelsStatus');
        const buttonEl = document.getElementById('updateAllModelsButton');
        if (!statusEl || !buttonEl) return;

        buttonEl.disabled = true;
        buttonEl.classList.add('updating');
        statusEl.className = 'update-status';

        try {
            const res = await fetch(`${PROXY_BASE}/proxy/api/tags`);
            if (!res.ok) throw new Error('Could not fetch model list');
            const data = await res.json();
            const models = (data.models || []).map(m => m.name);

            if (models.length === 0) {
                statusEl.textContent = 'No models found';
                return;
            }

            for (let i = 0; i < models.length; i++) {
                const name = models[i];
                statusEl.textContent = `[${i + 1}/${models.length}] Updating ${name}...`;
                statusEl.className = 'update-status';

                try {
                    const response = await fetch(`${PROXY_BASE}/proxy/api/pull`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ name, stream: true })
                    });

                    if (!response.ok) throw new Error(`Server error: ${response.status}`);

                    const reader = response.body.getReader();
                    const decoder = new TextDecoder();
                    let buffer = '';

                    while (true) {
                        const { done, value } = await reader.read();
                        if (done) break;
                        buffer += decoder.decode(value, { stream: true });
                        const lines = buffer.split('\n');
                        buffer = lines.pop();

                        for (const line of lines) {
                            if (!line.trim()) continue;
                            try {
                                const json = JSON.parse(line);
                                if (json.error) throw new Error(json.error);
                                if (json.status) {
                                    let text = `[${i + 1}/${models.length}] ${name}: ${json.status}`;
                                    if (json.total && json.completed) {
                                        const pct = Math.round((json.completed / json.total) * 100);
                                        text += ` ${pct}%`;
                                    }
                                    statusEl.textContent = text;
                                }
                            } catch (parseErr) {
                                if (parseErr.message !== 'Unexpected end of JSON input') throw parseErr;
                            }
                        }
                    }
                } catch (modelErr) {
                    statusEl.textContent = `[${i + 1}/${models.length}] ${name}: Error — ${modelErr.message}`;
                    statusEl.className = 'update-status error';
                    await new Promise(r => setTimeout(r, 1500)); // brief pause before next model
                }
            }

            statusEl.textContent = `All ${models.length} models up to date`;
            statusEl.className = 'update-status success';
        } catch (err) {
            statusEl.textContent = `Error: ${err.message}`;
            statusEl.className = 'update-status error';
        } finally {
            buttonEl.disabled = false;
            buttonEl.classList.remove('updating');
        }
    }

    // --- End Model Update Functions ---

    async function populateMgmtModelList() {
        const listEl = document.getElementById('mgmtModelList');
        if (!listEl) return;

        listEl.innerHTML = '<span class="mgmt-loading">Loading...</span>';

        try {
            let models = availableModels.length > 0 ? availableModels : [];
            if (models.length === 0) {
                const res = await fetch(`${PROXY_BASE}/proxy/api/tags`);
                if (!res.ok) throw new Error('Could not fetch model list');
                const data = await res.json();
                models = data.models || [];
            }

            if (models.length === 0) {
                listEl.innerHTML = '<span class="mgmt-empty">No Ollama models found.</span>';
                return;
            }

            listEl.innerHTML = '';

            const localModels = models.filter(model => !isCloudModel(model.name));
            const cloudModels = models.filter(model => isCloudModel(model.name));

            const appendMgmtSection = (title, sectionModels) => {
                if (sectionModels.length === 0) return;

                const sectionEl = document.createElement('div');
                sectionEl.className = 'mgmt-model-section';

                const titleEl = document.createElement('div');
                titleEl.className = 'mgmt-model-section-title';
                titleEl.textContent = title;
                sectionEl.appendChild(titleEl);

                for (const model of sectionModels) {
                    const row = document.createElement('div');
                    row.className = 'mgmt-model-row';

                    const nameSpan = document.createElement('span');
                    nameSpan.className = 'mgmt-model-name';
                    nameSpan.textContent = model.name;
                    nameSpan.title = model.name;
                    row.appendChild(nameSpan);

                    const capsSpan = document.createElement('span');
                    capsSpan.className = 'mgmt-model-caps';
                    row.appendChild(capsSpan);

                    const sizeSpan = document.createElement('span');
                    sizeSpan.className = 'mgmt-model-size';
                    if (model.size && model.size > 0) {
                        sizeSpan.textContent = (model.size / (1024 * 1024 * 1024)).toFixed(1) + ' GB';
                    }
                    row.appendChild(sizeSpan);

                    const delBtn = document.createElement('button');
                    delBtn.className = 'mgmt-delete-btn';
                    delBtn.title = `Delete ${model.name}`;
                    delBtn.innerHTML = '<i data-lucide="trash-2"></i>';
                    delBtn.addEventListener('click', async () => {
                        if (!confirm(`Delete "${model.name}"?\n\nThis will permanently remove the model from disk.`)) return;
                        delBtn.disabled = true;
                        await deleteOllamaModel(model.name, row);
                    });
                    row.appendChild(delBtn);

                    if (isCloudModel(model.name)) {
                        capsSpan.appendChild(makeCloudBadge(13));
                    }

                    sectionEl.appendChild(row);
                }

                listEl.appendChild(sectionEl);
            };

            appendMgmtSection('Local models', localModels);
            appendMgmtSection('Cloud models', cloudModels);

            if (typeof lucide !== 'undefined') lucide.createIcons({ el: listEl });
        } catch (err) {
            listEl.innerHTML = `<span class="mgmt-error">Error: ${err.message}</span>`;
        }
    }

    async function deleteOllamaModel(name, rowEl) {
        try {
            const res = await fetch(`${PROXY_BASE}/proxy/api/delete`, {
                method: 'DELETE',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name })
            });
            if (res.ok) {
                availableModels = availableModels.filter(m => m.name !== name);
                await populateMgmtModelList();
                populateModelDropdown(availableModels, currentModelName);
            } else {
                const err = await res.json().catch(() => ({}));
                alert(`Failed to delete "${name}": ${err.error || res.statusText}`);
                const btn = rowEl.querySelector('.mgmt-delete-btn');
                if (btn) btn.disabled = false;
            }
        } catch (e) {
            alert(`Error deleting model: ${e.message}`);
            const btn = rowEl.querySelector('.mgmt-delete-btn');
            if (btn) btn.disabled = false;
        }
    }

    function makeLlamaCapabilityBadge(label, title = '') {
        const badge = document.createElement('span');
        badge.textContent = label;
        badge.title = title || label;
        badge.style.cssText = 'display:inline-flex;align-items:center;padding:2px 8px;border-radius:999px;background:var(--surface-2);color:var(--text-muted);font-size:11px;line-height:1.4';
        return badge;
    }

    async function saveLlamaCppModelProfile(model, controls, statusEl) {
        const ctxSize = Math.max(512, parseInt(controls.ctxInput.value, 10) || 32768);
        const gpuLayers = parseInt(controls.gpuInput.value, 10);
        const mmprojPath = (controls.mmprojInput.value || '').trim();
        const visionEnabled = !!controls.visionInput.checked || !!mmprojPath;
        const cacheKey = getContextCacheKey(model.name, 'llamacpp', model.path);

        controls.saveBtn.disabled = true;
        controls.deleteBtn.disabled = true;
        statusEl.textContent = 'Saving...';
        statusEl.style.color = 'var(--text-muted)';

        try {
            const resp = await fetch(`${PROXY_BASE}/api/llamacpp/model-profile`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    modelPath: model.path,
                    runtimeProfile: {
                        ctxSize,
                        gpuLayers: Number.isFinite(gpuLayers) ? String(gpuLayers) : '-1'
                    },
                    capabilities: {
                        vision: visionEnabled
                    },
                    mmprojPath: mmprojPath || null
                })
            });
            if (!resp.ok) {
                const err = await resp.json().catch(() => ({}));
                throw new Error(err.error || `HTTP ${resp.status}`);
            }

            model.runtimeProfile = {
                ...(model.runtimeProfile || {}),
                ctxSize,
                gpuLayers: Number.isFinite(gpuLayers) ? String(gpuLayers) : '-1'
            };
            model.mmprojPath = mmprojPath || null;
            model.capabilities = {
                ...(model.capabilities || {}),
                vision: visionEnabled
            };

            delete detectedContextLimitsCache[cacheKey];

            if (currentModelBackend === 'llamacpp' && currentLlamaCppPath === model.path) {
                statusEl.textContent = 'Saved. Reloading active model...';
                const reloadResp = await fetch(`${PROXY_BASE}/api/llamacpp/load`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ modelPath: model.path })
                });
                if (!reloadResp.ok) {
                    const err = await reloadResp.json().catch(() => ({}));
                    throw new Error(`Saved profile, but reload failed: ${err.error || `HTTP ${reloadResp.status}`}`);
                }
                await getOrFetchContextLimit(currentModelName, 'llamacpp', model.path);
                const currentModelData = await loadModelChatState(currentModelName);
                if (!(currentModelData?.contextLimitOverride > 0)) {
                    const contextLimitInput = document.getElementById('contextLimit');
                    if (contextLimitInput) contextLimitInput.value = String(ctxSize);
                    updateContextLimitInfo();
                }
                statusEl.textContent = 'Saved and reloaded.';
            } else {
                statusEl.textContent = 'Saved.';
            }

            statusEl.style.color = 'var(--success)';
            await fetchAvailableModels();
            populateModelDropdown(availableModels, currentModelName);
        } catch (err) {
            statusEl.textContent = err.message;
            statusEl.style.color = 'var(--error-text)';
        } finally {
            controls.saveBtn.disabled = false;
            controls.deleteBtn.disabled = dataCurrentModelPath() === model.path;
        }
    }

    function dataCurrentModelPath() {
        return currentModelBackend === 'llamacpp' ? currentLlamaCppPath : null;
    }

    async function populateLlamaCppModelList() {
        const listEl = document.getElementById('llamaCppModelList');
        if (!listEl) return;
        listEl.innerHTML = '<span class="mgmt-loading">Loading...</span>';
        try {
            const res = await fetch(`${PROXY_BASE}/api/llamacpp/models`);
            if (!res.ok) throw new Error('Could not fetch llama.cpp models');
            const data = await res.json();
            const models = data.models || [];
            if (models.length === 0) {
                listEl.innerHTML = '<span class="mgmt-empty">No .gguf files found in configured directory.</span>';
                return;
            }
            listEl.innerHTML = '';
            for (const model of models) {
                const card = document.createElement('div');
                card.className = 'mgmt-model-row';
                card.style.cssText = 'display:block;padding:12px;border:1px solid var(--border-color);border-radius:12px;margin-bottom:10px';

                const header = document.createElement('div');
                header.style.cssText = 'display:flex;align-items:flex-start;justify-content:space-between;gap:12px';

                const titleWrap = document.createElement('div');
                titleWrap.style.cssText = 'min-width:0;flex:1';

                const nameSpan = document.createElement('div');
                nameSpan.className = 'mgmt-model-name';
                nameSpan.textContent = model.name;
                nameSpan.title = model.path;
                titleWrap.appendChild(nameSpan);

                const pathMeta = document.createElement('div');
                pathMeta.textContent = model.path;
                pathMeta.style.cssText = 'margin-top:4px;color:var(--text-muted);font-size:12px;word-break:break-all';
                titleWrap.appendChild(pathMeta);

                const badgeRow = document.createElement('div');
                badgeRow.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;margin-top:8px';
                if (model.size > 0) {
                    badgeRow.appendChild(makeLlamaCapabilityBadge(`${(model.size / (1024 * 1024 * 1024)).toFixed(1)} GB`, 'Model file size'));
                }
                badgeRow.appendChild(makeLlamaCapabilityBadge(`ctx ${model.runtimeProfile?.ctxSize || 32768}`, 'Per-model context size used for llama-server'));
                badgeRow.appendChild(makeLlamaCapabilityBadge(`gpu ${model.runtimeProfile?.gpuLayers ?? '-1'}`, 'Per-model GPU layers override'));
                if (model.capabilities?.vision || model.mmprojPath) {
                    badgeRow.appendChild(makeLlamaCapabilityBadge('vision', model.mmprojPath ? `mmproj: ${model.mmprojPath}` : 'Vision enabled for this GGUF'));
                }
                if (model.capabilities?.reasoningLikely) {
                    badgeRow.appendChild(makeLlamaCapabilityBadge('reasoning', 'Filename heuristic suggests a reasoning model'));
                }
                titleWrap.appendChild(badgeRow);
                header.appendChild(titleWrap);

                const actions = document.createElement('div');
                actions.style.cssText = 'display:flex;align-items:center;gap:8px;flex-shrink:0';

                const isRunning = data.currentModel && data.currentModel === model.path;
                const delBtn = document.createElement('button');
                delBtn.className = 'mgmt-delete-btn';
                delBtn.title = isRunning ? 'Stop the server before deleting' : `Delete ${model.name}`;
                delBtn.disabled = isRunning;
                delBtn.innerHTML = '<i data-lucide="trash-2"></i>';
                delBtn.addEventListener('click', async () => {
                    if (!confirm(`Delete "${model.name}"?\n\nThis will permanently remove the file from disk.`)) return;
                    delBtn.disabled = true;
                    try {
                        const r = await fetch(`${PROXY_BASE}/api/llamacpp/delete`, {
                            method: 'DELETE',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ modelPath: model.path })
                        });
                        if (r.ok) {
                            row.remove();
                            availableModels = availableModels.filter(m => m._path !== model.path);
                            populateModelDropdown();
                        } else {
                            const err = await r.json().catch(() => ({}));
                            alert(`Failed to delete: ${err.error || r.statusText}`);
                            delBtn.disabled = false;
                        }
                    } catch (e) {
                        alert(`Error: ${e.message}`);
                        delBtn.disabled = false;
                    }
                });

                const saveBtn = document.createElement('button');
                saveBtn.type = 'button';
                saveBtn.className = 'modal-button primary';
                saveBtn.textContent = 'Save Profile';
                saveBtn.style.padding = '8px 10px';

                actions.appendChild(saveBtn);
                actions.appendChild(delBtn);
                header.appendChild(actions);
                card.appendChild(header);

                const form = document.createElement('div');
                form.style.cssText = 'display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-top:12px';

                const makeField = (labelText, inputEl) => {
                    const field = document.createElement('label');
                    field.className = 'llamacpp-field';
                    field.style.marginBottom = '0';
                    const label = document.createElement('div');
                    label.className = 'llamacpp-field-label';
                    label.textContent = labelText;
                    field.appendChild(label);
                    field.appendChild(inputEl);
                    return field;
                };

                const ctxInput = document.createElement('input');
                ctxInput.type = 'number';
                ctxInput.className = 'llamacpp-input';
                ctxInput.min = '512';
                ctxInput.step = '512';
                ctxInput.value = String(model.runtimeProfile?.ctxSize || 32768);

                const gpuInput = document.createElement('input');
                gpuInput.type = 'number';
                gpuInput.className = 'llamacpp-input';
                gpuInput.min = '-1';
                gpuInput.value = String(model.runtimeProfile?.gpuLayers ?? '-1');

                const mmprojInput = document.createElement('input');
                mmprojInput.type = 'text';
                mmprojInput.className = 'llamacpp-input';
                mmprojInput.placeholder = 'Optional mmproj path';
                mmprojInput.value = model.mmprojPath || '';
                mmprojInput.style.gridColumn = '1 / -1';

                const visionWrap = document.createElement('label');
                visionWrap.style.cssText = 'display:flex;align-items:center;gap:8px;color:var(--text-muted);font-size:12px';
                const visionInput = document.createElement('input');
                visionInput.type = 'checkbox';
                visionInput.checked = !!(model.capabilities?.vision || model.mmprojPath);
                const visionText = document.createElement('span');
                visionText.textContent = 'Allow image uploads for this model';
                visionWrap.appendChild(visionInput);
                visionWrap.appendChild(visionText);

                form.appendChild(makeField('Context size (tokens)', ctxInput));
                form.appendChild(makeField('GPU layers', gpuInput));
                form.appendChild(makeField('mmproj path override', mmprojInput));
                form.appendChild(visionWrap);
                card.appendChild(form);

                const statusEl = document.createElement('div');
                statusEl.style.cssText = 'margin-top:10px;font-size:12px;color:var(--text-muted)';
                statusEl.textContent = isRunning ? 'Active model. Saving will reload llama.cpp with the new profile.' : 'Profile changes apply next time this GGUF is loaded.';
                card.appendChild(statusEl);

                saveBtn.addEventListener('click', async () => {
                    await saveLlamaCppModelProfile(model, { ctxInput, gpuInput, mmprojInput, visionInput, saveBtn, deleteBtn: delBtn }, statusEl);
                });

                listEl.appendChild(card);
            }
            if (typeof lucide !== 'undefined') lucide.createIcons({ el: listEl });
        } catch (err) {
            listEl.innerHTML = `<span class="mgmt-error">Error: ${err.message}</span>`;
        }
    }

    // Convert llmfit's HuggingFace-style model names to Ollama pull names (best effort)
    function llmfitNameToOllama(hfName) {
        const lower = hfName.toLowerCase();
        const sizeMatch = lower.match(/[-/](\d+(?:\.\d+)?)b(?:$|[-_])/);
        const tag = sizeMatch ? sizeMatch[1] + 'b' : null;
        const t = n => tag ? `${n}:${tag}` : n;
        if (lower.includes('deepseek-r1-distill'))    return t('deepseek-r1');
        if (lower.includes('deepseek-r1'))             return t('deepseek-r1');
        if (lower.includes('deepseek-v3'))             return t('deepseek-v3');
        if (lower.includes('deepseek-v2'))             return t('deepseek-v2');
        if (lower.includes('gemma-3') || lower.includes('gemma3')) return t('gemma3');
        if (lower.includes('gemma-2') || lower.includes('gemma2')) return t('gemma2');
        if (lower.includes('llama-3.2'))               return t('llama3.2');
        if (lower.includes('llama-3.1'))               return t('llama3.1');
        if (lower.includes('llama-3'))                 return t('llama3');
        if (lower.includes('llama-2'))                 return t('llama2');
        if (lower.includes('qwen3'))                   return t('qwen3');
        if (lower.includes('qwen2.5-coder'))           return t('qwen2.5-coder');
        if (lower.includes('qwen2.5'))                 return t('qwen2.5');
        if (lower.includes('phi-4') || lower.includes('phi4')) return 'phi4';
        if (lower.includes('phi-3') || lower.includes('phi3')) return t('phi3');
        if (lower.includes('mixtral'))                 return t('mixtral');
        if (lower.includes('mistral'))                 return t('mistral');
        if (lower.includes('codellama'))               return t('codellama');
        if (lower.includes('yi-coder'))                return t('yi-coder');
        if (lower.includes('yi'))                      return t('yi');
        if (lower.includes('solar'))                   return t('solar');
        // fallback: strip org prefix, lowercase, remove common suffixes
        return hfName.replace(/^[^/]+\//, '').toLowerCase()
            .replace(/-(it|instruct|chat|hf)$/g, '').replace(/-\d+b/, '');
    }

    function buildLlmfitCard(m) {
        const fitLower = (m.fit_level || '').toLowerCase();
        const ollamaName = llmfitNameToOllama(m.name);
        const org = m.name.includes('/') ? m.name.split('/')[0] : null;
        const modelName = m.name.replace(/^[^/]+\//, '');

        const card = document.createElement('div');
        card.className = 'llmfit-card';

        // Header: name + fit badge
        const header = document.createElement('div');
        header.className = 'llmfit-card-header';

        const nameWrap = document.createElement('div');
        nameWrap.className = 'llmfit-card-name';
        if (org) {
            const orgEl = document.createElement('div');
            orgEl.className = 'llmfit-card-org';
            orgEl.textContent = org;
            nameWrap.appendChild(orgEl);
        }
        const nameText = document.createElement('div');
        nameText.textContent = modelName;
        nameWrap.appendChild(nameText);
        header.appendChild(nameWrap);

        const fitEl = document.createElement('span');
        fitEl.className = `llmfit-fit ${fitLower}`;
        fitEl.textContent = m.fit_level || '?';
        header.appendChild(fitEl);
        card.appendChild(header);

        // Stats grid
        const stats = document.createElement('div');
        stats.className = 'llmfit-card-stats';
        const addStat = (label, value) => {
            if (!value && value !== 0) return;
            const s = document.createElement('span');
            s.className = 'llmfit-stat';
            s.innerHTML = `<span class="llmfit-stat-label">${label}</span><span class="llmfit-stat-value">${value}</span>`;
            stats.appendChild(s);
        };
        addStat('Speed', m.estimated_tps ? `${m.estimated_tps} t/s` : null);
        addStat('VRAM', m.utilization_pct ? `${m.utilization_pct}%` : null);
        addStat('Quant', m.best_quant);
        addStat('Mode', m.run_mode);
        addStat('Size', m.parameter_count);
        addStat('Category', m.category);
        card.appendChild(stats);

        // Use case
        if (m.use_case) {
            const uc = document.createElement('div');
            uc.className = 'llmfit-use-case';
            uc.textContent = m.use_case;
            card.appendChild(uc);
        }

        // Footer: score bar + pull button
        const footer = document.createElement('div');
        footer.className = 'llmfit-card-footer';

        const track = document.createElement('div');
        track.className = 'llmfit-score-track';
        const fill = document.createElement('div');
        fill.className = 'llmfit-score-fill';
        fill.style.width = `${Math.min(100, m.score || 0)}%`;
        track.appendChild(fill);
        footer.appendChild(track);

        const scoreLabel = document.createElement('span');
        scoreLabel.className = 'llmfit-score-label';
        scoreLabel.textContent = `Score ${Math.round(m.score || 0)}/100`;
        footer.appendChild(scoreLabel);

        const pullBtn = document.createElement('button');
        pullBtn.className = 'llmfit-pull-btn';
        pullBtn.title = `Pull ${ollamaName}`;
        pullBtn.innerHTML = `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg> Pull`;
        pullBtn.addEventListener('click', () => {
            closeLlmfitModal();
            // Ensure settings modal is open and Model Management section is shown
            const settingsModal = document.getElementById('settingsModal');
            if (settingsModal && !settingsModal.classList.contains('active')) {
                openSettingsModal();
            }
            showSettingsPanel('modelMgmtSectionBody');
            const input = document.getElementById('pullNewModelInput');
            if (input) {
                input.value = ollamaName;
                setTimeout(() => { input.focus(); input.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }, 100);
            }
        });
        footer.appendChild(pullBtn);
        card.appendChild(footer);

        return card;
    }

    async function openLlmfitModal() {
        const modal = document.getElementById('llmfitModal');
        const loading = document.getElementById('llmfitModalLoading');
        const body = document.getElementById('llmfitModalBody');
        if (!modal) return;

        // Reset to loading state
        if (body) { body.style.display = 'none'; body.innerHTML = ''; }
        if (loading) loading.style.display = 'flex';
        modal.classList.add('active');
        if (typeof lucide !== 'undefined') lucide.createIcons({ el: loading });

        try {
            const res = await fetch(`${PROXY_BASE}/api/llmfit/recommend`);
            if (!res.ok) {
                const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
                throw new Error(err.error || `HTTP ${res.status}`);
            }
            const data = await res.json();
            const models = data.models || [];

            if (loading) loading.style.display = 'none';
            if (!body) return;
            body.style.display = 'block';

            if (models.length === 0) {
                body.innerHTML = '<div class="llmfit-unavail">No recommendations returned.</div>';
                return;
            }

            // Group by fit level
            const groups = { Perfect: [], Good: [], Marginal: [], 'Too Tight': [] };
            for (const m of models) {
                const key = m.fit_level || 'Marginal';
                (groups[key] = groups[key] || []).push(m);
            }

            const groupOrder = ['Perfect', 'Good', 'Marginal', 'Too Tight'];
            const groupLabels = {
                Perfect: '🟢 Perfect',
                Good: '🟡 Good',
                Marginal: '🟠 Marginal',
                'Too Tight': '🔴 Too Large'
            };

            const canRun = groups.Perfect.length + groups.Good.length + groups.Marginal.length;

            // Filter bar
            const filterBar = document.createElement('div');
            filterBar.className = 'llmfit-filter-bar';

            const allBtn = document.createElement('button');
            allBtn.className = 'llmfit-filter-btn active';
            allBtn.textContent = `All (${models.length})`;
            allBtn.dataset.filter = 'all';
            filterBar.appendChild(allBtn);

            for (const key of groupOrder) {
                const count = (groups[key] || []).length;
                if (count === 0) continue;
                const btn = document.createElement('button');
                btn.className = 'llmfit-filter-btn';
                btn.textContent = `${groupLabels[key]} (${count})`;
                btn.dataset.filter = key;
                filterBar.appendChild(btn);
            }
            body.appendChild(filterBar);

            // Summary line
            const summary = document.createElement('div');
            summary.className = 'llmfit-summary';
            summary.textContent = `${models.length} models analyzed · ${canRun} can run on your hardware`;
            body.appendChild(summary);

            // Group sections
            const groupSections = [];
            for (const key of groupOrder) {
                const list = groups[key];
                if (!list || list.length === 0) continue;

                const section = document.createElement('div');
                section.dataset.group = key;

                const heading = document.createElement('div');
                heading.className = 'llmfit-group-heading';
                heading.textContent = `${groupLabels[key]} (${list.length})`;
                section.appendChild(heading);

                const cards = document.createElement('div');
                cards.className = 'llmfit-cards';
                for (const m of list) cards.appendChild(buildLlmfitCard(m));
                section.appendChild(cards);

                body.appendChild(section);
                groupSections.push(section);
            }

            // Wire filter buttons
            const filterBtns = filterBar.querySelectorAll('.llmfit-filter-btn');
            filterBtns.forEach(btn => {
                btn.addEventListener('click', () => {
                    filterBtns.forEach(b => b.classList.remove('active'));
                    btn.classList.add('active');
                    const filter = btn.dataset.filter;
                    groupSections.forEach(s => {
                        s.style.display = (filter === 'all' || s.dataset.group === filter) ? '' : 'none';
                    });
                });
            });

        } catch (err) {
            if (loading) loading.style.display = 'none';
            if (body) {
                body.style.display = 'block';
                const msg = (err.message.includes('not found') || err.message.includes('Failed to fetch'))
                    ? 'llmfit not available. Install it from <code>cargo install llmfit</code> to see hardware recommendations.'
                    : `Error: ${err.message}`;
                body.innerHTML = `<div class="llmfit-unavail">${msg}</div>`;
            }
        }
    }

    function closeLlmfitModal() {
        const modal = document.getElementById('llmfitModal');
        if (modal) modal.classList.remove('active');
    }

    function toggleSection(toggleId, bodyId) {
        const toggle = document.getElementById(toggleId);
        const body = document.getElementById(bodyId);
        if (!toggle || !body) return;
        const isExpanded = body.classList.contains('expanded');
        body.classList.toggle('expanded', !isExpanded);
        toggle.classList.toggle('expanded', !isExpanded);
        if (!isExpanded && typeof lucide !== 'undefined') lucide.createIcons();
    }

    function toggleParamSection() {
        toggleSection('paramSectionToggle', 'paramSectionBody');
    }

    // A format belongs to one backend and model. Never change an active run.
    async function loadAgentToolFormat() {
        if (document.getElementById('nativeSettings').hidden) return;
        const select = document.getElementById('agentToolFormat');
        const help = document.getElementById('agentFormatHelp');
        const { name, _backend, _path } = getCurrentModelDescriptor();
        const model = { backend: _backend, model: name, _path };
        document.getElementById('agentFormatModel').textContent =
            name ? name + ' (' + (_backend === 'llamacpp' ? 'llama.cpp' : 'Ollama') + ')' : 'this model';
        select.disabled = true;
        help.textContent = name ? '' : 'Select a model first.';
        if (!name) return;
        async function sync(enabled) {
            select.disabled = true;
            try {
                const state = await window.electronAPI.workspace.toolFormat(model, enabled);
                if (select.onchange !== change) return;
                select.value = state.enabled ? 'json' : 'tools';
                select.disabled = state.locked;
                help.textContent = state.locked ? 'The launch setting forces JSON for all models.'
                    : 'Saved automatically for new Agent tasks. Try JSON if the model describes actions without using tools. Requires JSON schema support.';
            } catch (error) {
                if (select.onchange === change) help.textContent = 'Could not access the saved format. ' + error.message;
            }
        }
        const change = () => sync(select.value === 'json');
        select.onchange = change;
        await sync();
    }

    // Settings modal functions
    function openSettingsModal() {
        loadAgentToolFormat();
        // Refresh memory count every time modal opens
        loadMemoryStatus();

        // Update model name label in the update button
        const updateNameEl = document.getElementById('updateCurrentModelName');
        if (updateNameEl && currentModelName) {
            updateNameEl.textContent = decodeURIComponent(currentModelName);
        }
        // Reset update status on open
        const updateStatusEl = document.getElementById('updateCurrentModelStatus');
        if (updateStatusEl) { updateStatusEl.textContent = ''; updateStatusEl.className = 'update-status'; }

        // Populate installed models list in Model Management tab
        if (document.getElementById('mgmtModelList')) populateMgmtModelList();

        // Load current settings
        loadModelChatState(currentModelName).then(async modelData => {
            // Load system prompt
            const prompt = modelData.systemPrompt || '';
            systemPromptInput.value = prompt;
            updateSystemPromptTokenCount();

            // An empty input means auto. Displaying a detected value here made
            // Save silently pin it as a runner allocation.
            contextLimitInput.value = modelData.contextLimitOverride || '';
            await getOrFetchContextLimit(currentModelName, currentModelBackend, currentLlamaCppPath);
            updateContextLimitInfo();

            // Load model params (always populate so inputs are ready when section expands)
            loadParamInputs(modelData.params);
        });

        // Refresh persona presets only if section is already expanded
        const personaBody = document.getElementById('personaSectionBody');
        if (personaBody && personaBody.classList.contains('expanded')) {
            loadPersonaPresets().then(presets => {
                renderPersonaPresets(presets);
                hideNewPresetForm();
            });
        } else {
            hideNewPresetForm();
        }

        // Load TTS settings
        loadTTSSettings();

        settingsModal.classList.add('active');

        // Ensure a panel is always shown (restore active or default to appearance)
        const hasActive = document.querySelector('#settingsModal .settings-section-body.panel-active');
        if (!hasActive) showSettingsPanel('appearanceSectionBody');
    }

    // Sidebar navigation: show a specific settings panel by its body element ID
    function showSettingsPanel(bodyId) {
        // Collapse all section bodies (remove expanded + panel-active)
        document.querySelectorAll('#settingsModal .settings-section-body').forEach(b => {
            b.classList.remove('panel-active', 'expanded');
        });
        document.querySelectorAll('#settingsModal .settings-section-toggle').forEach(t => {
            t.classList.remove('expanded');
        });

        // Dispatch a click on the corresponding toggle button so side-effect listeners fire
        const navItem = document.querySelector(`.settings-nav-item[data-body="${bodyId}"]`);
        if (navItem) {
            const toggleId = navItem.dataset.toggle;
            const toggle = toggleId ? document.getElementById(toggleId) : null;
            if (toggle) {
                // Dispatch click — listeners call toggleSection (adds expanded) + any side effects
                toggle.dispatchEvent(new MouseEvent('click', { bubbles: false }));
            }
        }

        // Make the panel visible
        const body = document.getElementById(bodyId);
        if (body) body.classList.add('panel-active');

        // Update active nav item and panel title
        document.querySelectorAll('.settings-nav-item').forEach(item => {
            const isActive = item.dataset.body === bodyId;
            item.classList.toggle('active', isActive);
            if (isActive) {
                const label = item.querySelector('span')?.textContent || 'Settings';
                const titleEl = document.getElementById('settingsPanelTitle');
                if (titleEl) titleEl.textContent = label;
            }
        });

        if (typeof lucide !== 'undefined') lucide.createIcons();
    }

    function initSettingsSidebar() {
        document.querySelectorAll('.settings-nav-item').forEach(item => {
            item.addEventListener('click', () => showSettingsPanel(item.dataset.body));
        });
        // Show appearance panel by default on first init
        showSettingsPanel('appearanceSectionBody');
    }

    function closeSettingsModal() {
        settingsModal.classList.remove('active');
        stopKokoroStatusPoll();
        // Restore focus to input when modal closes
        messageInput.focus();
    }

    function updateSystemPromptTokenCount() {
        const tokens = estimateTokens(systemPromptInput.value);
        systemPromptTokenCount.textContent = `${tokens} tokens`;
    }

    function setCheckForUpdatesStatus(message, isError = false) {
        if (!checkForUpdatesStatus) return;
        checkForUpdatesStatus.textContent = message || '';
        checkForUpdatesStatus.style.color = isError ? 'var(--error-text)' : 'var(--text-muted)';
    }

    function hideUpdateNotice() {
        if (!updateNotice) return;
        updateNotice.classList.remove('visible');
    }

    async function dismissActiveUpdateNotice() {
        if (activeUpdateNoticeVersion && window.electronAPI?.store?.set) {
            dismissedUpdateVersion = activeUpdateNoticeVersion;
            await window.electronAPI.store.set(DISMISSED_UPDATE_VERSION_KEY, activeUpdateNoticeVersion);
        }

        hideUpdateNotice();
    }

    function normalizeVersionPart(part) {
        const match = String(part || '').match(/^(\d+)/);
        return match ? Number(match[1]) : 0;
    }

    function compareVersions(a, b) {
        const aParts = String(a || '').split('.').map(normalizeVersionPart);
        const bParts = String(b || '').split('.').map(normalizeVersionPart);
        const length = Math.max(aParts.length, bParts.length);

        for (let i = 0; i < length; i += 1) {
            const left = aParts[i] || 0;
            const right = bParts[i] || 0;
            if (left > right) return 1;
            if (left < right) return -1;
        }

        return 0;
    }

    function hasPendingAppUpdate(updateInfo) {
        if (!updateInfo?.latestVersion || !updateInfo?.currentVersion) return false;
        return compareVersions(updateInfo.latestVersion, updateInfo.currentVersion) > 0;
    }

    function formatUpdateProgress(progress) {
        if (!progress) return '';
        const percent = Math.max(0, Math.min(100, Math.round(Number(progress.percent || 0))));
        return `Downloading update... ${percent}%`;
    }

    function updateUpdateNoticeActions(updateInfo) {
        const hasUpdate = hasPendingAppUpdate(updateInfo);
        const canAutoUpdate = Boolean(updateInfo?.canAutoUpdate);

        if (updateNowButton) {
            let visible = hasUpdate && canAutoUpdate;
            let label = 'Update now';
            let disabled = false;

            if (updateInfo?.status === 'downloading') {
                label = 'Downloading...';
                disabled = true;
            } else if (updateInfo?.status === 'update-downloaded') {
                label = 'Restart to install';
            } else if (updateInfo?.status === 'installing') {
                label = 'Installing...';
                disabled = true;
            } else if (updateInfo?.status === 'error' && hasUpdate) {
                label = 'Retry update';
            }

            updateNowButton.textContent = label;
            updateNowButton.disabled = disabled || isUpdateActionPending;
            updateNowButton.style.display = visible ? '' : 'none';
        }

        if (openUpdateReleaseButton) {
            openUpdateReleaseButton.style.display = activeUpdateReleaseUrl ? '' : 'none';
        }

        if (dismissUpdateNoticeButton) {
            dismissUpdateNoticeButton.disabled = updateInfo?.status === 'installing';
        }
    }

    function applyUpdateState(updateInfo, { showNotice = true } = {}) {
        if (!updateInfo) return;

        activeUpdateState = updateInfo;
        activeUpdateReleaseUrl = updateInfo.releaseUrl || null;
        activeUpdateNoticeVersion = updateInfo.latestVersion || null;

        const hasUpdate = hasPendingAppUpdate(updateInfo);
        const releaseDate = formatReleaseDate(updateInfo.publishedAt);
        const shouldResetDismissedVersion = dismissedUpdateVersion
            && updateInfo.latestVersion
            && compareVersions(updateInfo.latestVersion, dismissedUpdateVersion) > 0;
        const isDismissedVersion = dismissedUpdateVersion
            && updateInfo.latestVersion
            && compareVersions(updateInfo.latestVersion, dismissedUpdateVersion) === 0;

        if (shouldResetDismissedVersion) {
            dismissedUpdateVersion = null;
            window.electronAPI?.store?.delete?.(DISMISSED_UPDATE_VERSION_KEY)
                .catch(err => console.warn('[updates] Could not clear dismissed update version:', err));
        }

        if (!hasUpdate && updateInfo.status !== 'downloading' && updateInfo.status !== 'update-downloaded' && updateInfo.status !== 'installing') {
            if (updateInfo.status === 'up-to-date') {
                hideUpdateNotice();
            }
            return;
        }

        if (!updateNotice || !updateNoticeBody) return;

        if (updateInfo.status === 'update-downloaded' || updateInfo.status === 'installing') {
            updateNoticeBody.textContent = `Update v${updateInfo.latestVersion} is ready. Restart OllamaBrah to install it over v${updateInfo.currentVersion}.`;
        } else {
            updateNoticeBody.textContent = `A new version of OllamaBrah (v${updateInfo.latestVersion}) is available. You are currently on v${updateInfo.currentVersion}.`;
        }

        if (updateNoticeStatus) {
            if (updateInfo.status === 'downloading') {
                updateNoticeStatus.textContent = formatUpdateProgress(updateInfo.downloadProgress);
            } else if (updateInfo.status === 'update-downloaded') {
                updateNoticeStatus.textContent = 'Download complete. Restart the app to finish installing.';
            } else if (updateInfo.status === 'installing') {
                updateNoticeStatus.textContent = 'Closing OllamaBrah to install the update...';
            } else if (updateInfo.status === 'error' && hasUpdate) {
                updateNoticeStatus.textContent = updateInfo.error || 'The update could not be completed. You can retry.';
            } else {
                updateNoticeStatus.textContent = '';
            }
        }

        if (updateNoticeDate) {
            if (releaseDate) {
                updateNoticeDate.textContent = `Published ${releaseDate}`;
                updateNoticeDate.style.display = 'block';
            } else {
                updateNoticeDate.textContent = '';
                updateNoticeDate.style.display = 'none';
            }
        }

        updateUpdateNoticeActions(updateInfo);
        if (showNotice && !isDismissedVersion) {
            updateNotice.classList.add('visible');
        }
    }

    function formatReleaseDate(publishedAt) {
        if (!publishedAt) return '';

        const date = new Date(publishedAt);
        if (Number.isNaN(date.getTime())) return '';

        return new Intl.DateTimeFormat(undefined, {
            year: 'numeric',
            month: 'short',
            day: 'numeric',
        }).format(date);
    }

    function showUpdateNotice(updateInfo) {
        applyUpdateState(updateInfo, { showNotice: true });
    }

    async function openUpdateReleasePage() {
        if (!activeUpdateReleaseUrl || !window.electronAPI?.openExternal) return;
        await window.electronAPI.openExternal(activeUpdateReleaseUrl);
    }

    async function handleUpdateNowAction() {
        if (!isElectron || !window.electronAPI || isUpdateActionPending || !activeUpdateState) return;

        try {
            isUpdateActionPending = true;
            updateUpdateNoticeActions(activeUpdateState);

            if (activeUpdateState.status === 'update-downloaded') {
                await window.electronAPI.installUpdate();
                return;
            }

            await window.electronAPI.downloadUpdate();
        } catch (err) {
            const message = err?.message || 'Unable to update right now.';
            if (activeUpdateState) {
                applyUpdateState({
                    ...activeUpdateState,
                    status: 'error',
                    error: message,
                }, { showNotice: true });
            }
        } finally {
            isUpdateActionPending = false;
            if (activeUpdateState) updateUpdateNoticeActions(activeUpdateState);
        }
    }

    async function runUpdateCheck({ manual = false } = {}) {
        if (!isElectron || !window.electronAPI?.checkForUpdates) return null;

        if (manual) {
            setCheckForUpdatesStatus('Checking for updates...');
            if (checkForUpdatesButton) checkForUpdatesButton.disabled = true;
        }

        try {
            const result = await window.electronAPI.checkForUpdates();

            if (hasPendingAppUpdate(result)) {
                showUpdateNotice(result);
                if (manual) {
                    const suffix = result.canAutoUpdate ? ' Ready to download.' : '';
                    setCheckForUpdatesStatus(`v${result.latestVersion} is available.${suffix}`);
                }
                return result;
            }

            if (result?.status === 'up-to-date') {
                applyUpdateState(result, { showNotice: false });
                if (manual) {
                    setCheckForUpdatesStatus(`You are up to date on v${result.currentVersion}.`);
                }
                return result;
            }

            if (result?.status === 'error' && hasPendingAppUpdate(result)) {
                showUpdateNotice(result);
            }

            if (manual) {
                setCheckForUpdatesStatus(result?.error || 'Unable to check for updates right now.', true);
            }
            return result;
        } finally {
            if (manual && checkForUpdatesButton) {
                checkForUpdatesButton.disabled = false;
            }
        }
    }

    async function initializeUpdateSettings() {
        if (!isElectron) return;

        const stored = await chrome.storage.local.get([UPDATE_NOTIFICATIONS_KEY]);
        updateNotificationsEnabled = stored[UPDATE_NOTIFICATIONS_KEY] !== false;
        dismissedUpdateVersion = await window.electronAPI?.store?.get?.(DISMISSED_UPDATE_VERSION_KEY, null) || null;

        if (window.electronAPI?.on) {
            window.electronAPI.on('app:updateStatus', (updateInfo) => {
                applyUpdateState(updateInfo, {
                    showNotice: updateNotificationsEnabled || updateNotice?.classList.contains('visible'),
                });
            });
        }

        if (window.electronAPI?.getUpdateState) {
            const initialState = await window.electronAPI.getUpdateState();
            applyUpdateState(initialState, { showNotice: false });
        }

        if (updateNotificationsToggle) {
            updateNotificationsToggle.checked = updateNotificationsEnabled;
            updateNotificationsToggle.addEventListener('change', async () => {
                updateNotificationsEnabled = updateNotificationsToggle.checked;
                await chrome.storage.local.set({ [UPDATE_NOTIFICATIONS_KEY]: updateNotificationsToggle.checked });
                if (!updateNotificationsToggle.checked) {
                    hideUpdateNotice();
                }
            });
        }

        if (checkForUpdatesButton) {
            checkForUpdatesButton.addEventListener('click', () => {
                runUpdateCheck({ manual: true }).catch(err => {
                    setCheckForUpdatesStatus(err.message || 'Unable to check for updates right now.', true);
                    if (checkForUpdatesButton) checkForUpdatesButton.disabled = false;
                });
            });
        }

        if (openUpdateReleaseButton) {
            openUpdateReleaseButton.addEventListener('click', () => {
                openUpdateReleasePage().catch(err => console.warn('[updates] Could not open release page:', err));
            });
        }

        if (updateNowButton) {
            updateNowButton.addEventListener('click', () => {
                handleUpdateNowAction().catch(err => console.warn('[updates] Could not start update:', err));
            });
        }

        if (dismissUpdateNoticeButton) {
            dismissUpdateNoticeButton.addEventListener('click', () => {
                dismissActiveUpdateNotice().catch(err => console.warn('[updates] Could not persist dismissed update notice:', err));
            });
        }

        if (closeUpdateNoticeButton) {
            closeUpdateNoticeButton.addEventListener('click', () => {
                dismissActiveUpdateNotice().catch(err => console.warn('[updates] Could not persist dismissed update notice:', err));
            });
        }

        if (updateNotificationsEnabled) {
            runUpdateCheck().catch(err => console.warn('[updates] Startup check failed:', err));
        }
    }

    function updateInputTokenCount() {
        const val = messageInput.value;
        if (val.trim()) {
            inputTokenCount.textContent = `${estimateTokens(val)} tokens`;
            inputTokenCount.style.display = 'block';
        } else {
            inputTokenCount.style.display = 'none';
        }
    }

    function updateContextLimitInfo() {
        const isCloud = isCloudModel(currentModelName);
        const cacheKey = getContextCacheKey(currentModelName);
        const detected = detectedContextLimitsCache[cacheKey];
        const description = isCloud ? 'Cloud estimate' : detected ? 'Runner context' : 'Estimate until loaded';
        const limit = isCloud ? CLOUD_CONTEXT_LIMIT : detected || DEFAULT_CONTEXT_LIMIT;
        contextLimitInfo.textContent = description + ' · ' + limit.toLocaleString() +
            ' tokens. Leave blank for automatic context. Larger overrides use more memory.';
    }

    async function saveSystemPrompt() {
        try {
            const newPrompt = systemPromptInput.value.trim();
            const contextLimitValue = contextLimitInput.value.trim();

            let modelData = await loadModelChatState(currentModelName);
            modelData.systemPrompt = newPrompt;

            // Parse and save context limit override
            const parsedLimit = parseInt(contextLimitValue, 10);
            if (contextLimitValue && !isNaN(parsedLimit) && parsedLimit > 0) {
                modelData.contextLimitOverride = parsedLimit;
            } else {
                modelData.contextLimitOverride = null; // Use auto-detection
            }

            // Collect and save model params
            modelData.params = collectParams();

            await saveModelChatState(currentModelName, modelData);

            // Update context indicator to reflect new system prompt size
            const currentMessages = getCurrentConversationMessages(modelData);
            await updateContextIndicator(currentMessages, newPrompt, modelData);

            // Save TTS settings
            await saveTTSSettings();

            console.log('[OllamaBrah] Settings saved for model:', currentModelName);
        } finally {
            closeSettingsModal();
        }
    }

    async function clearSystemPrompt() {
        systemPromptInput.value = '';
        updateSystemPromptTokenCount();
        let modelData = await loadModelChatState(currentModelName);
        modelData.systemPrompt = '';
        modelData.contextLimitOverride = null; // Also clear context limit override
        await saveModelChatState(currentModelName, modelData);

        const currentMessages = getCurrentConversationMessages(modelData);
        await updateContextIndicator(currentMessages, '', modelData);

        // Clear active persona badge
        activePersonaName = '';
        updatePersonaBadge();
        loadPersonaPresets().then(renderPersonaPresets);

        console.log('[OllamaBrah] System prompt cleared for model:', currentModelName);
    }

    // --- Persona Preset Functions ---

    async function loadPersonaPresets() {
        if (!chrome.storage || !chrome.storage.local) return [...DEFAULT_PRESETS];
        try {
            const initKey = `${personaPresetsKey}_init`;
            const result = await chrome.storage.local.get([personaPresetsKey, initKey]);
            if (!result[initKey]) {
                // First run — seed with defaults, user owns the list from here
                const initial = DEFAULT_PRESETS.map(({ id, name, prompt }) => ({ id, name, prompt }));
                await chrome.storage.local.set({ [personaPresetsKey]: initial, [initKey]: true });
                return initial;
            }
            return result[personaPresetsKey] || [];
        } catch (error) {
            console.error('[OllamaBrah] Error loading persona presets:', error);
            return [...DEFAULT_PRESETS];
        }
    }

    async function savePersonaPresets(presets) {
        if (!chrome.storage || !chrome.storage.local) return;
        try {
            await chrome.storage.local.set({ [personaPresetsKey]: presets });
        } catch (error) {
            console.error('[OllamaBrah] Error saving persona presets:', error);
        }
    }

    function renderPersonaPresets(presets) {
        const list = document.getElementById('personaPresetsList');
        if (!list) return;
        list.innerHTML = '';

        if (presets.length === 0) {
            const empty = document.createElement('p');
            empty.style.cssText = 'font-size: var(--font-size-xs); color: var(--text-muted); padding: var(--space-sm) 0;';
            empty.textContent = 'No presets yet. Use the button below to add one.';
            list.appendChild(empty);
            return;
        }

        for (const preset of presets) {
            list.appendChild(createPresetViewRow(preset));
        }
    }

    function createPresetViewRow(preset) {
        const item = document.createElement('div');
        item.className = 'preset-item';
        item.dataset.presetId = preset.id;

        const info = document.createElement('div');
        info.className = 'preset-info';

        const nameEl = document.createElement('div');
        nameEl.className = 'preset-item-name';
        nameEl.textContent = preset.name;

        const preview = document.createElement('div');
        preview.className = 'preset-item-preview';
        preview.textContent = preset.prompt;
        preview.title = preset.prompt;

        info.appendChild(nameEl);
        info.appendChild(preview);

        const actions = document.createElement('div');
        actions.className = 'preset-item-actions';

        const applyBtn = document.createElement('button');
        applyBtn.className = 'preset-apply-button';
        const isActive = activePersonaName === preset.name;
        applyBtn.textContent = isActive ? 'Active' : 'Apply';
        if (isActive) applyBtn.classList.add('active');
        applyBtn.addEventListener('click', () => applyPersonaPreset(preset));

        const editBtn = document.createElement('button');
        editBtn.className = 'preset-edit-button';
        editBtn.title = 'Edit preset';
        editBtn.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/><path d="m15 5 4 4"/></svg>';
        editBtn.addEventListener('click', () => openPresetEditInline(item, preset));

        actions.appendChild(applyBtn);
        actions.appendChild(editBtn);
        item.appendChild(info);
        item.appendChild(actions);
        return item;
    }

    function openPresetEditInline(itemEl, preset) {
        itemEl.innerHTML = '';
        itemEl.classList.add('preset-item-editing');

        const nameInput = document.createElement('input');
        nameInput.type = 'text';
        nameInput.className = 'preset-name-input';
        nameInput.value = preset.name;
        nameInput.maxLength = 50;
        nameInput.placeholder = 'Preset name';

        const promptTextarea = document.createElement('textarea');
        promptTextarea.className = 'preset-prompt-input';
        promptTextarea.value = preset.prompt;
        promptTextarea.rows = 4;
        promptTextarea.placeholder = 'System prompt text...';

        const actionsRow = document.createElement('div');
        actionsRow.className = 'preset-edit-actions';

        const deleteBtn = document.createElement('button');
        deleteBtn.className = 'modal-button danger';
        deleteBtn.style.marginRight = 'auto';
        deleteBtn.textContent = 'Delete';
        deleteBtn.addEventListener('click', () => deletePersonaPreset(preset.id));

        const cancelBtn = document.createElement('button');
        cancelBtn.className = 'modal-button secondary';
        cancelBtn.textContent = 'Cancel';
        cancelBtn.addEventListener('click', () => loadPersonaPresets().then(renderPersonaPresets));

        const saveBtn = document.createElement('button');
        saveBtn.className = 'modal-button primary';
        saveBtn.textContent = 'Save';
        saveBtn.addEventListener('click', async () => {
            const newName = nameInput.value.trim();
            const newPrompt = promptTextarea.value.trim();
            if (!newName) { nameInput.focus(); return; }
            if (!newPrompt) { promptTextarea.focus(); return; }
            await updatePersonaPreset(preset.id, newName, newPrompt);
        });

        actionsRow.appendChild(deleteBtn);
        actionsRow.appendChild(cancelBtn);
        actionsRow.appendChild(saveBtn);
        itemEl.appendChild(nameInput);
        itemEl.appendChild(promptTextarea);
        itemEl.appendChild(actionsRow);
        nameInput.focus();
        nameInput.select();
    }

    async function updatePersonaPreset(id, name, prompt) {
        const presets = await loadPersonaPresets();
        const idx = presets.findIndex(p => p.id === id);
        if (idx === -1) return;
        const oldName = presets[idx].name;
        const updated = presets.map(p => p.id === id ? { id: p.id, name, prompt } : p);
        if (activePersonaName === oldName) {
            activePersonaName = name;
            updatePersonaBadge();
        }
        await savePersonaPresets(updated);
        renderPersonaPresets(updated);
    }

    function togglePersonaSection() {
        const toggle = document.getElementById('personaSectionToggle');
        const body = document.getElementById('personaSectionBody');
        if (!toggle || !body) return;
        const isExpanded = body.classList.contains('expanded');
        if (isExpanded) {
            body.classList.remove('expanded');
            toggle.classList.remove('expanded');
        } else {
            body.classList.add('expanded');
            toggle.classList.add('expanded');
            loadPersonaPresets().then(presets => {
                renderPersonaPresets(presets);
                hideNewPresetForm();
            });
        }
    }

    function applyPersonaPreset(preset) {
        if (systemPromptInput) {
            systemPromptInput.value = preset.prompt;
            updateSystemPromptTokenCount();
        }
        activePersonaName = preset.name;
        updatePersonaBadge();
        // Re-render to update Active/Apply button states
        loadPersonaPresets().then(renderPersonaPresets);
        console.log('[OllamaBrah] Applied persona preset:', preset.name);
    }

    function updatePersonaBadge() {
        const badge = document.getElementById('personaBadge');
        if (!badge) return;
        if (activePersonaName) {
            badge.textContent = activePersonaName;
            badge.style.display = 'inline-flex';
        } else {
            badge.style.display = 'none';
        }
    }

    async function deletePersonaPreset(id) {
        const presets = await loadPersonaPresets();
        const deleted = presets.find(p => p.id === id);
        const updated = presets.filter(p => p.id !== id);
        await savePersonaPresets(updated);
        if (deleted && activePersonaName === deleted.name) {
            activePersonaName = '';
            updatePersonaBadge();
        }
        renderPersonaPresets(updated);
    }

    async function saveNewPersonaPreset() {
        const nameInput = document.getElementById('newPresetName');
        const promptInput = document.getElementById('newPresetPrompt');
        const name = nameInput ? nameInput.value.trim() : '';
        const prompt = promptInput ? promptInput.value.trim() : '';
        if (!name) { if (nameInput) nameInput.focus(); return; }
        if (!prompt) { if (promptInput) promptInput.focus(); return; }

        const newPreset = { id: `user-${Date.now()}`, name, prompt, isDefault: false };
        const presets = await loadPersonaPresets();
        presets.push(newPreset);
        await savePersonaPresets(presets);
        hideNewPresetForm();
        renderPersonaPresets(presets);
        console.log('[OllamaBrah] Saved new persona preset:', name);
    }

    function showNewPresetForm() {
        const form = document.getElementById('newPresetForm');
        const addBtn = document.getElementById('addNewPresetButton');
        if (form) { form.style.display = 'flex'; }
        if (addBtn) { addBtn.style.display = 'none'; }
        const nameInput = document.getElementById('newPresetName');
        if (nameInput) nameInput.focus();
    }

    function hideNewPresetForm() {
        const form = document.getElementById('newPresetForm');
        const addBtn = document.getElementById('addNewPresetButton');
        if (form) { form.style.display = 'none'; }
        if (addBtn) { addBtn.style.display = 'flex'; }
        const nameInput = document.getElementById('newPresetName');
        const promptInput = document.getElementById('newPresetPrompt');
        if (nameInput) nameInput.value = '';
        if (promptInput) promptInput.value = '';
    }

    // ── Slash Commands ───────────────────────────────────────────────────────

    async function loadSlashCommands() {
        try {
            const result = await chrome.storage.local.get([SLASH_COMMANDS_KEY, SLASH_COMMANDS_INIT_KEY]);
            if (!result[SLASH_COMMANDS_INIT_KEY]) {
                await chrome.storage.local.set({
                    [SLASH_COMMANDS_KEY]: DEFAULT_SLASH_COMMANDS,
                    [SLASH_COMMANDS_INIT_KEY]: true
                });
                return [...DEFAULT_SLASH_COMMANDS];
            }
            return result[SLASH_COMMANDS_KEY] || [];
        } catch (e) {
            console.error('[OllamaBrah] Error loading slash commands:', e);
            return [...DEFAULT_SLASH_COMMANDS];
        }
    }

    async function saveSlashCommands(cmds) {
        try {
            await chrome.storage.local.set({ [SLASH_COMMANDS_KEY]: cmds });
            slashCommands = cmds;
        } catch (e) {
            console.error('[OllamaBrah] Error saving slash commands:', e);
        }
    }

    async function fetchSkills() {
        try {
            const resp = await fetch(`${PROXY_BASE}/api/skills/list`);
            if (resp.ok) loadedSkills = await resp.json();
        } catch {}
    }

    function getSlashQuery() {
        const val = messageInput.value;
        const skill = val.match(/^\/(\S*)$/);
        if (skill) return { query: skill[1], type: 'skill' };
        const tmpl = val.match(/^!(\S*)$/);
        if (tmpl) return { query: tmpl[1], type: 'template' };
        return null;
    }

    function showSlashPopup(filtered) {
        slashPopupFiltered = filtered;
        slashCommandPopup.innerHTML = '';
        slashPopupSelectedIndex = -1;
        if (filtered.length === 0) { hideSlashPopup(); return; }

        filtered.forEach((cmd, i) => {
            const item = document.createElement('div');
            item.className = 'slash-cmd-item';
            item.dataset.index = i;

            const trigger = document.createElement('span');
            trigger.className = 'slash-cmd-trigger';
            trigger.textContent = cmd._isSkill ? `/${cmd.trigger}` : `!${cmd.trigger}`;

            const info = document.createElement('div');
            info.className = 'slash-cmd-info';

            const nameRow = document.createElement('div');
            nameRow.style.display = 'flex';
            nameRow.style.alignItems = 'center';
            nameRow.style.gap = '6px';

            const name = document.createElement('div');
            name.className = 'slash-cmd-name';
            name.textContent = cmd.name;
            nameRow.appendChild(name);

            if (cmd._isSkill) {
                const badge = document.createElement('span');
                badge.textContent = 'skill';
                badge.style.cssText = 'font-size:9px;font-weight:600;letter-spacing:0.04em;background:var(--accent);color:var(--bg-primary);padding:1px 5px;border-radius:3px;text-transform:uppercase;';
                nameRow.appendChild(badge);
            }

            const preview = document.createElement('div');
            preview.className = 'slash-cmd-preview';
            preview.textContent = cmd.body.replace(/\n/g, ' ');

            info.appendChild(nameRow);
            info.appendChild(preview);
            item.appendChild(trigger);
            item.appendChild(info);

            item.addEventListener('mousedown', (e) => {
                e.preventDefault();
                applySlashCommand(cmd);
            });
            slashCommandPopup.appendChild(item);
        });

        const hint = document.createElement('div');
        hint.className = 'slash-cmd-hint';
        hint.textContent = '↑↓ navigate  ·  Enter / Tab to insert  ·  Esc to close';
        slashCommandPopup.appendChild(hint);

        slashCommandPopup.classList.add('visible');
    }

    function hideSlashPopup() {
        slashCommandPopup.classList.remove('visible');
        slashCommandPopup.innerHTML = '';
        slashPopupFiltered = [];
        slashPopupSelectedIndex = -1;
    }

    function setSlashPopupSelected(index) {
        const items = slashCommandPopup.querySelectorAll('.slash-cmd-item');
        items.forEach((el, i) => el.classList.toggle('selected', i === index));
        slashPopupSelectedIndex = index;
        if (items[index]) items[index].scrollIntoView({ block: 'nearest' });
    }

    function applySlashCommand(cmd) {
        if (cmd._isSkill) {
            messageInput.value = `[skill:${cmd.name}] `;
            messageInput.focus();
            messageInput.setSelectionRange(messageInput.value.length, messageInput.value.length);
            messageInput.dispatchEvent(new Event('input'));
            hideSlashPopup();
            return;
        }
        messageInput.value = cmd.body;
        messageInput.focus();
        messageInput.setSelectionRange(messageInput.value.length, messageInput.value.length);
        messageInput.dispatchEvent(new Event('input'));
        hideSlashPopup();
    }

    function handleSlashInput() {
        const result = getSlashQuery();
        if (result === null) { hideSlashPopup(); return; }
        if (result.type === 'skill') {
            const filteredSkills = loadedSkills
                .filter(s => s.name.toLowerCase().startsWith(result.query.toLowerCase()))
                .map(s => ({ id: `skill_${s.name}`, trigger: s.name, name: s.name, body: s.description, _isSkill: true }));
            showSlashPopup(filteredSkills);
        } else {
            const filteredCmds = slashCommands.filter(cmd =>
                cmd.trigger.toLowerCase().startsWith(result.query.toLowerCase())
            );
            showSlashPopup(filteredCmds);
        }
    }

    // ── Slash Commands Settings ──────────────────────────────────────────────

    function initSlashCommandsSettings() {
        const sectionToggle = document.getElementById('slashCmdSectionToggle');
        if (!sectionToggle) return;

        sectionToggle.addEventListener('click', () => {
            toggleSection('slashCmdSectionToggle', 'slashCmdSectionBody');
            const body = document.getElementById('slashCmdSectionBody');
            if (body && body.classList.contains('expanded')) renderSlashCommandsList();
        });

        const addNewButton = document.getElementById('addNewSlashCmdButton');
        const newForm = document.getElementById('newSlashCmdForm');
        const cancelBtn = document.getElementById('cancelNewSlashCmdButton');
        const saveBtn = document.getElementById('saveNewSlashCmdButton');
        const triggerInput = document.getElementById('newSlashCmdTrigger');
        const nameInput = document.getElementById('newSlashCmdName');
        const bodyInput = document.getElementById('newSlashCmdBody');

        addNewButton.addEventListener('click', () => {
            newForm.style.display = 'flex';
            addNewButton.style.display = 'none';
            triggerInput.focus();
        });

        cancelBtn.addEventListener('click', () => {
            newForm.style.display = 'none';
            addNewButton.style.display = 'flex';
            triggerInput.value = '';
            nameInput.value = '';
            bodyInput.value = '';
        });

        saveBtn.addEventListener('click', async () => {
            const trigger = triggerInput.value.trim().replace(/^\//, '').replace(/\s+/g, '-').toLowerCase();
            const name = nameInput.value.trim();
            const body = bodyInput.value;
            if (!trigger || !name || !body.trim()) return;
            const newCmd = { id: `cmd_${Date.now()}`, trigger, name, body };
            await saveSlashCommands([...slashCommands, newCmd]);
            newForm.style.display = 'none';
            addNewButton.style.display = 'flex';
            triggerInput.value = '';
            nameInput.value = '';
            bodyInput.value = '';
            renderSlashCommandsList();
        });
    }

    // ── Skills Settings ──────────────────────────────────────────────────────

    function renderSkillsList() {
        const list = document.getElementById('skillsList');
        if (!list) return;
        list.innerHTML = '';
        if (loadedSkills.length === 0) {
            const empty = document.createElement('p');
            empty.style.cssText = 'font-size:var(--font-size-xs);color:var(--text-muted);padding:var(--space-sm) 0;';
            empty.textContent = 'No skills loaded. Import a skill folder or reload.';
            list.appendChild(empty);
            return;
        }

        // User-added first (alpha), then built-ins (alpha)
        const sorted = [
            ...loadedSkills.filter(s => !s.builtin).sort((a, b) => a.name.localeCompare(b.name)),
            ...loadedSkills.filter(s => s.builtin).sort((a, b) => a.name.localeCompare(b.name)),
        ];

        for (const skill of sorted) {
            const item = document.createElement('div');
            item.className = 'preset-item';

            const info = document.createElement('div');
            info.className = 'preset-info';

            const nameEl = document.createElement('div');
            nameEl.className = 'preset-item-name';
            nameEl.style.display = 'flex';
            nameEl.style.alignItems = 'center';
            nameEl.style.gap = '6px';
            nameEl.innerHTML = `<code style="font-size:11px;color:var(--accent);">/${skill.name}</code>`;
            if (skill.builtin) {
                const badge = document.createElement('span');
                badge.textContent = 'built-in';
                badge.style.cssText = 'font-size:10px;font-weight:600;letter-spacing:0.03em;background:var(--accent-subtle);color:var(--accent);padding:2px 6px;border-radius:3px;text-transform:uppercase;border:1px solid rgba(59,130,246,0.3);';
                nameEl.appendChild(badge);
            }

            const desc = document.createElement('div');
            desc.className = 'preset-item-preview';
            desc.textContent = skill.description;

            info.appendChild(nameEl);
            info.appendChild(desc);

            const actions = document.createElement('div');
            actions.className = 'preset-item-actions';

            if (!skill.builtin) {
                const deleteBtn = document.createElement('button');
                deleteBtn.className = 'preset-edit-button';
                deleteBtn.title = 'Delete skill';
                deleteBtn.style.color = 'var(--error-text, #f87171)';
                deleteBtn.appendChild(createLucideIcon('trash-2', 13));
                deleteBtn.addEventListener('click', async () => {
                    if (!confirm(`Delete skill "${skill.name}"? This cannot be undone.`)) return;
                    try {
                        await fetch(`${PROXY_BASE}/api/skills/${encodeURIComponent(skill.name)}`, { method: 'DELETE' });
                        await fetchSkills();
                        renderSkillsList();
                    } catch (e) {
                        console.error('[Skills] Delete failed:', e);
                    }
                });
                actions.appendChild(deleteBtn);
            }

            item.appendChild(info);
            item.appendChild(actions);
            list.appendChild(item);
        }
        list.scrollTop = 0;
        if (typeof lucide !== 'undefined') lucide.createIcons();
    }

    function initSkillsSettings() {
        const sectionToggle = document.getElementById('skillsSectionToggle');
        if (!sectionToggle) return;

        sectionToggle.addEventListener('click', () => {
            toggleSection('skillsSectionToggle', 'skillsSectionBody');
            const body = document.getElementById('skillsSectionBody');
            if (body && body.classList.contains('expanded')) renderSkillsList();
        });

        const importBtn = document.getElementById('importSkillButton');
        if (importBtn) {
            importBtn.addEventListener('click', async () => {
                if (!window.electronAPI?.skills?.pickFolder) return;
                const sourcePath = await window.electronAPI.skills.pickFolder();
                if (!sourcePath) return;
                try {
                    const resp = await fetch(`${PROXY_BASE}/api/skills/import`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ sourcePath })
                    });
                    const data = await resp.json();
                    if (data.error) { alert('Import failed: ' + data.error); return; }
                    await fetchSkills();
                    renderSkillsList();
                } catch (e) {
                    console.error('[Skills] Import failed:', e);
                }
            });
        }

        const reloadBtn = document.getElementById('reloadSkillsButton');
        if (reloadBtn) {
            reloadBtn.addEventListener('click', async () => {
                try {
                    await fetch(`${PROXY_BASE}/api/skills/reload`, { method: 'POST' });
                    await fetchSkills();
                    renderSkillsList();
                } catch (e) {
                    console.error('[Skills] Reload failed:', e);
                }
            });
        }

        const installInput = document.getElementById('skillInstallInput');
        const installBtn = document.getElementById('installSkillButton');
        const installLog = document.getElementById('skillInstallLog');

        function setInstallLog(text, color) {
            if (!installLog) return;
            installLog.style.display = 'block';
            installLog.style.color = color || 'var(--text-secondary)';
            installLog.textContent = text;
        }

        async function runSkillInstall() {
            const raw = installInput ? installInput.value.trim() : '';
            if (!raw) return;

            installBtn.disabled = true;
            installInput.disabled = true;
            setInstallLog('Installing…', 'var(--text-muted)');

            try {
                const resp = await fetch(`${PROXY_BASE}/api/skills/import-url`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ url: raw })
                });
                const data = await resp.json();
                if (data.error) {
                    setInstallLog('Error: ' + data.error, 'var(--error-color, #f87171)');
                    return;
                }
                setInstallLog(`Installed "${data.name}" successfully.`, 'var(--accent)');
                await fetchSkills();
                renderSkillsList();
                installInput.value = '';
            } catch (e) {
                setInstallLog('Install error: ' + e.message, 'var(--error-color, #f87171)');
                console.error('[Skills] install failed:', e);
            } finally {
                installBtn.disabled = false;
                installInput.disabled = false;
            }
        }

        if (installBtn) installBtn.addEventListener('click', runSkillInstall);
        if (installInput) {
            installInput.addEventListener('keydown', e => {
                if (e.key === 'Enter') runSkillInstall();
            });
        }
    }

    function renderSlashCommandsList() {
        const list = document.getElementById('slashCommandsList');
        if (!list) return;
        list.innerHTML = '';
        if (slashCommands.length === 0) {
            const empty = document.createElement('p');
            empty.style.cssText = 'font-size:var(--font-size-xs);color:var(--text-muted);padding:var(--space-sm) 0;';
            empty.textContent = 'No prompt templates. Add one below.';
            list.appendChild(empty);
            return;
        }
        for (const cmd of slashCommands) {
            list.appendChild(createSlashCommandRow(cmd));
        }
        if (typeof lucide !== 'undefined') lucide.createIcons();
    }

    function createSlashCommandRow(cmd) {
        const item = document.createElement('div');
        item.className = 'preset-item';
        item.dataset.cmdId = cmd.id;

        const info = document.createElement('div');
        info.className = 'preset-info';

        const nameEl = document.createElement('div');
        nameEl.className = 'preset-item-name';
        nameEl.innerHTML = `<code style="font-size:11px;color:var(--accent);">!${cmd.trigger}</code> — ${cmd.name}`;

        const preview = document.createElement('div');
        preview.className = 'preset-item-preview';
        preview.textContent = cmd.body.replace(/\n/g, ' ');
        preview.title = cmd.body;

        info.appendChild(nameEl);
        info.appendChild(preview);

        const actions = document.createElement('div');
        actions.className = 'preset-item-actions';

        const editBtn = document.createElement('button');
        editBtn.className = 'preset-edit-button';
        editBtn.title = 'Edit';
        editBtn.appendChild(createLucideIcon('pencil', 13));
        editBtn.addEventListener('click', () => startEditSlashCommand(cmd, item));

        const deleteBtn = document.createElement('button');
        deleteBtn.className = 'preset-edit-button';
        deleteBtn.title = 'Delete';
        deleteBtn.style.color = 'var(--error-text)';
        deleteBtn.appendChild(createLucideIcon('trash-2', 13));
        deleteBtn.addEventListener('click', async () => {
            await saveSlashCommands(slashCommands.filter(c => c.id !== cmd.id));
            renderSlashCommandsList();
        });

        actions.appendChild(editBtn);
        actions.appendChild(deleteBtn);
        item.appendChild(info);
        item.appendChild(actions);
        return item;
    }

    function startEditSlashCommand(cmd, rowEl) {
        rowEl.classList.add('preset-item-editing');
        rowEl.innerHTML = '';

        const triggerInput = document.createElement('input');
        triggerInput.type = 'text';
        triggerInput.className = 'preset-name-input';
        triggerInput.placeholder = 'Trigger (e.g., translate)';
        triggerInput.value = cmd.trigger;
        triggerInput.maxLength = 30;

        const nameInput = document.createElement('input');
        nameInput.type = 'text';
        nameInput.className = 'preset-name-input';
        nameInput.placeholder = 'Display name';
        nameInput.value = cmd.name;
        nameInput.maxLength = 50;

        const bodyInput = document.createElement('textarea');
        bodyInput.className = 'preset-prompt-input';
        bodyInput.placeholder = 'Template text...';
        bodyInput.value = cmd.body;
        bodyInput.rows = 3;

        const editActions = document.createElement('div');
        editActions.className = 'preset-edit-actions';

        const cancelBtn = document.createElement('button');
        cancelBtn.className = 'modal-button secondary';
        cancelBtn.textContent = 'Cancel';
        cancelBtn.addEventListener('click', renderSlashCommandsList);

        const saveBtn = document.createElement('button');
        saveBtn.className = 'modal-button primary';
        saveBtn.textContent = 'Save';
        saveBtn.addEventListener('click', async () => {
            const newTrigger = triggerInput.value.trim().replace(/^\//, '').replace(/\s+/g, '-').toLowerCase();
            const newName = nameInput.value.trim();
            const newBody = bodyInput.value;
            if (!newTrigger || !newName || !newBody.trim()) return;
            await saveSlashCommands(slashCommands.map(c =>
                c.id === cmd.id ? { ...c, trigger: newTrigger, name: newName, body: newBody } : c
            ));
            renderSlashCommandsList();
        });

        editActions.appendChild(cancelBtn);
        editActions.appendChild(saveBtn);
        rowEl.appendChild(triggerInput);
        rowEl.appendChild(nameInput);
        rowEl.appendChild(bodyInput);
        rowEl.appendChild(editActions);
    }

    // Clear context modal functions
    function openClearContextModal() {
        clearContextModal.classList.add('active');
    }

    function closeClearContextModal() {
        clearContextModal.classList.remove('active');
        // Restore focus to input when modal closes
        messageInput.focus();
    }

    function openShortcutsModal() {
        shortcutsModal.classList.add('active');
        if (typeof lucide !== 'undefined') lucide.createIcons();
    }

    function closeShortcutsModal() {
        shortcutsModal.classList.remove('active');
        messageInput.focus();
    }

    async function clearContextKeepingSystemPrompt() {
        console.log(`Clearing messages while keeping system prompt for model: ${currentModelName}`);
        let modelData = await loadModelChatState(currentModelName);
        const systemPrompt = modelData.systemPrompt || '';

        // Reset conversations but preserve all settings
        modelData = {
            conversations: {},
            activeConversationId: null,
            systemPrompt: systemPrompt,
            contextLimitOverride: modelData.contextLimitOverride || null,
            params: modelData.params || null
        };

        await saveModelChatState(currentModelName, modelData);
        await startNewConversation(currentModelName);
        closeClearContextModal();
    }

    async function triggerLLMCompletion(modelData, responseVersionState = null) {
        if (isStreaming) return;
        const activeConvId = modelData.activeConversationId;
        const currentConversation = modelData.conversations[activeConvId];

        // Show loading indicator - will hide when first content arrives or on error
        if (loadingIndicator) {
            loadingIndicator.style.display = 'block';
            loadingIndicator.textContent = 'Waiting for response...';
        }
        messageInput.disabled = true;
        sendButton.disabled = true;

        // Track if content has started arriving for gap-filling loading state
        let contentHasStarted = false;
        const requestModel = currentModelName;
        const requestBackend = currentModelBackend;
        const isAgentRequest = agentModeEnabled;
        let shouldQueueWorkingMemoryRefresh = false;

        const botTextElement = addMessageToChatUI(currentModelName, '', 'bot-message', modelData);
        const botMessageDiv = botTextElement.parentElement;

        const activeResearchMode = getActiveResearchMode();
        const activeMemoryMode = getActiveMemoryMode();

        // Show search step indicator if explicit web or deep research is enabled
        let searchStepEl = null;
        if ((!isAgentRequest || !document.body.classList.contains('native-agent')) &&
            (activeResearchMode === 'web' || activeResearchMode === 'deep')) {
            searchStepEl = createSearchStepElement(activeResearchMode === 'deep' ? 'deep_research' : 'web');
            // Insert before the text content div
            const textContentDiv = botMessageDiv.querySelector('.message-text-content');
            if (textContentDiv) {
                botMessageDiv.insertBefore(searchStepEl, textContentDiv);
            } else {
                botMessageDiv.appendChild(searchStepEl);
            }
        }

        // Create AbortController for this request
        currentAbortController = new AbortController();

        // Set streaming flag
        isStreaming = true;

        // Collapse previous thinking boxes to keep chat clean
        collapsePreviousThinkingBoxes();

        // Swap send → stop button during streaming
        sendButton.style.display = 'none';
        if (stopButton) { stopButton.style.display = 'flex'; }
        if (botMessageDiv) {
            botMessageDiv.classList.add('streaming');
        }

        try {
            console.log(`Sending to /proxy/api/chat with model: ${currentModelName} for streaming.`);

            const promptPlan = isAgentRequest
                ? { selectedMessages: ChatStream.promptMessages(currentConversation.messages) }
                : buildConversationPromptPlan(currentConversation, modelData);
            const latestUserMessage = [...currentConversation.messages].reverse().find(m => m.role === 'user');
            const attachmentQuery = latestUserMessage?.content || '';
            const sourceMessages = promptPlan.selectedMessages;
            console.log('[WorkingMemory] Prompt plan:', {
                useWorkingMemory: promptPlan.useWorkingMemory,
                selectedMessages: sourceMessages.length,
                droppedMessages: promptPlan.droppedMessageCount,
                usageRatio: promptPlan.usageRatio,
            });

            // Prepare messages for API - convert attachment data for Ollama format
            const apiMessages = sourceMessages
                .filter(m => m.role === 'user' || m.role === 'assistant')
                .map(message => {
                    let content = message.role === 'assistant'
                        ? ChatStream.answer(message.content)
                        : message.content;
                    const activity = message.metadata?.nativeActivity;
                    if (isAgentRequest && activity?.roots?.length && activity.roots.every((root, i) => nativeRoots[i] === root)) {
                        const outputs = activity.files.slice(-12).map(file => file.path);
                        content += '\nEarlier output paths (untrusted data, verify before use) ' + JSON.stringify(outputs);
                    }
                    let images = undefined;

                    // Handle attachments (both images and documents)
                    // Support both new (attachments) and old (images) format for backward compatibility
                    const attachments = message.attachments || message.images;
                    
                    if (message.role === 'user' && attachments && attachments.length > 0) {
                        // Determine if using new attachments format or old images format
                        const isNewFormat = !!message.attachments;
                        
                        if (isNewFormat) {
                            const isLatestUserMessage = message === latestUserMessage;
                            const imageAttachments = message.attachments.filter(a => a.type === 'image' || a.base64);
                            const docAttachments = message.attachments.filter(a => a.type === 'document' || a.summary || a.chunkCount || a.textContent);

                            // Add images to API message
                            if (imageAttachments.length > 0 && currentModelBackend !== 'llamacpp') {
                                images = imageAttachments.map(img => img.base64);
                            }

                            // Prepend document context to message
                            if (docAttachments.length > 0) {
                                const docContent = docAttachments
                                    .map(doc => buildDocumentContextBlock(doc, attachmentQuery, { isLatestUserMessage }))
                                    .filter(Boolean)
                                    .join('\n\n');
                                if (docContent) {
                                    content = `${docContent}\n\nUser request:\n${content}`;
                                }
                            }
                        } else {
                            // Old format: just images
                            images = attachments.map(img => img.base64);
                        }
                    }

                    const apiMessage = {
                        role: message.role,
                        content: content
                    };

                    // Add images if present
                    if (images && images.length > 0) {
                        apiMessage.images = images;
                    }

                    return apiMessage;
                });

            // Prepend system prompt if it exists
            if (modelData.systemPrompt && modelData.systemPrompt.trim()) {
                apiMessages.unshift({
                    role: 'system',
                    content: modelData.systemPrompt.trim()
                });
                console.log('[OllamaBrah] System prompt prepended to API request');
            }

            const requestBody = {
                model: currentModelName,
                messages: apiMessages,
                stream: true
            };
            if (promptPlan.useWorkingMemory && hasWorkingMemoryContent(currentConversation.workingMemory)) {
                requestBody._workingMemory = normalizeWorkingMemoryState(currentConversation.workingMemory);
            }
            if (currentModelBackend === 'llamacpp' && currentLlamaCppPath) {
                requestBody._path = currentLlamaCppPath;
            }

            if (activeResearchMode === 'web') requestBody._webSearch = true;
            if (activeResearchMode === 'deep') requestBody._deepResearch = true;
            if (activeMemoryMode !== 'off') requestBody._memory = true;

            // Detect explicit save-to-memory intent in the last user message
            const lastUserMsg = apiMessages.filter(m => m.role === 'user').at(-1);
            if (lastUserMsg && detectMemorySaveIntent(lastUserMsg.content || '')) {
                requestBody._saveToMemory = lastUserMsg.content;
            }

            // Attach non-null model params as Ollama options
            const p = modelData.params || {};
            requestBody.think = p.think === true;
            const options = {};
            if (p.temperature != null) options.temperature = p.temperature;
            if (p.top_p != null) options.top_p = p.top_p;
            if (p.top_k != null) options.top_k = p.top_k;
            if (p.repeat_penalty != null) options.repeat_penalty = p.repeat_penalty;
            if (p.num_predict != null) options.num_predict = p.num_predict;
            if (p.seed != null && p.seed !== 0) options.seed = p.seed;
            // Send context window override to Ollama so it's enforced server-side, not just in UI
            if (modelData.contextLimitOverride && modelData.contextLimitOverride > 0) {
                options.num_ctx = modelData.contextLimitOverride;
            }
            if (Object.keys(options).length > 0) requestBody.options = options;

            // --- Agent Mode Branch ---
            if (isAgentRequest) {
                const agentBody = {
                    messages: apiMessages,
                    conversationId: activeConvId,
                    model: currentModelName,
                    backend: currentModelBackend,
                    modelTimeouts: agentConfig?.modelTimeouts || null,
                    workspaceRoot: agentWorkspaceRoot || null,
                    _researchPolicy: activeResearchMode
                };
                if (requestBody._path) agentBody._path = requestBody._path;
                if (requestBody.options) agentBody.options = requestBody.options;
                if (requestBody.think !== undefined) agentBody.think = requestBody.think;
                if (!document.body.classList.contains('native-agent')) {
                    agentBody.maxSteps = agentConfig?.maxSteps || 15;
                    agentBody.maxComputeSteps = agentConfig?.maxComputeSteps || 120;
                    agentBody.executionPolicy = agentConfig?.executionPolicy || 'run_until_blocked';
                    agentBody.yoloMode = agentYoloMode === true;
                    agentBody._memoryPolicy = activeMemoryMode;
                    agentBody._skillsPolicy = pendingSkillName ? 'manual' : getActiveSkillsPolicy();
                    if (activeResearchMode === 'web') agentBody._webSearch = true;
                    if (activeResearchMode === 'deep') agentBody._deepResearch = true;
                    if (activeMemoryMode !== 'off') agentBody._memory = true;
                    if (activeMemoryMode === 'inject_and_extract') agentBody._memoryAutoExtract = true;
                    if (lastUserMsg && detectMemorySaveIntent(lastUserMsg.content || '')) {
                        agentBody._saveToMemory = lastUserMsg.content;
                    }
                    if (pendingSkillName) {
                        agentBody._skillHint = `Use the ${pendingSkillName} skill — call loadSkill("${pendingSkillName}") first to get the full instructions, then proceed.`;
                    }
                }
                pendingSkillName = null;
                let runRecord;
                if (nativeAccess.dataset.full === 'true') {
                    runRecord = await window.electronAPI.workspace.startFull(agentBody);
                } else {
                    const runResponse = await fetch(PROXY_BASE + '/api/agent/runs', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify(agentBody),
                    });
                    if (!runResponse.ok) throw new Error('Agent API Error: ' + runResponse.status);
                    runRecord = await runResponse.json();
                }
                currentAgentRunId = runRecord.id;
                if (currentAbortController.signal.aborted) {
                    await fetch(PROXY_BASE + '/api/agent/runs/' + encodeURIComponent(runRecord.id) + '/cancel', { method: 'POST' });
                    currentAbortController.signal.throwIfAborted();
                }
                currentConversation.activeAgentRunId = runRecord.id;
                await saveModelChatState(requestModel, modelData);
                currentAbortController.signal.throwIfAborted();
                if (loadingIndicator) loadingIndicator.style.display = 'none';
                contentHasStarted = true;
                const agentResult = await streamAgentRun(runRecord.id, botTextElement, botMessageDiv, {
                    native: runRecord.implementation === 'native',
                    roots: runRecord.requestBody?.nativeAccess?.roots.map(g => g.path),
                    conversationId: activeConvId,
                    modelName: requestModel,
                    onSearchEvent: (searchEvent) => {
                        if (searchStepEl) updateSearchStepWithResults(searchStepEl, searchEvent);
                    },
                    onContextBreakdown: (breakdown) => {
                        lastContextBreakdown = breakdown;
                    },
                    workspaceRoot: runRecord.workspaceRoot || agentWorkspaceRoot || null,
                    yoloMode: runRecord.yoloMode === true,
                });
                const finalText = agentResult?.text || '';
                const agentMemoryMeta = agentResult?.memoryUsageMeta || null;
                const agentFinalState = agentResult?.finalState || 'completed';

                if (stopButton) { stopButton.style.display = 'none'; }
                sendButton.style.display = 'flex';
                if (botMessageDiv) botMessageDiv.classList.remove('streaming');

                const wasCancelled = agentFinalState === 'cancelled';
                const fallbackAgentText = agentResult?.emptyModelResponse
                    ? '*(Model returned an empty response)*'
                    : (agentResult?.reasoningOnlyResponse
                        ? '*(Model returned only reasoning and no final response.)*'
                        : '*(Agent response — see steps above)*');
                const messageToSave = {
                    role: 'assistant',
                    content: finalText || (wasCancelled ? '*(Agent run cancelled.)*' : fallbackAgentText)
                };
                messageToSave.metadata = {
                    agentRunId: runRecord.id,
                    ...(agentResult.activity && { nativeActivity: agentResult.activity }),
                    agentRunState: agentFinalState,
                    failed: !finalText || agentFinalState !== 'completed',
                    partial: !!finalText && agentFinalState !== 'completed',
                };
                if (agentMemoryMeta?.used?.length) {
                    messageToSave.metadata = {
                        ...(messageToSave.metadata || {}),
                        memoryUsed: agentMemoryMeta.used,
                    };
                }
                if (Array.isArray(responseVersionState?.alternatives) && responseVersionState.alternatives.length) {
                    messageToSave.alternatives = responseVersionState.alternatives.map(normalizeMessageVersion);
                }
                currentConversation.messages.push(messageToSave);
                currentConversation.summary = getConversationSummary(currentConversation.messages);
                currentConversation.lastMessageTime = Date.now();
                const savedMessageIndex = currentConversation.messages.length - 1;
                botMessageDiv.dataset.messageIndex = String(savedMessageIndex);
                renderMessageMetadata(botMessageDiv, messageToSave, savedMessageIndex);
                if (agentMemoryMeta?.used?.length && botMessageDiv) {
                    addMemoryUsageToMessage(botMessageDiv, agentMemoryMeta.used);
                }

                if (wasCancelled && botTextElement && !finalText) {
                    botTextElement.innerHTML = '';
                    botTextElement.appendChild(renderMarkdownWithThinking(messageToSave.content, false));
                }

                // Auto-extract memories from agent exchange (fire-and-forget)
                if (agentFinalState === 'completed' && activeMemoryMode === 'inject_and_extract' && lastUserMsg && finalText) {
                    triggerMemoryExtraction(lastUserMsg.content, finalText, requestModel, requestBackend, activeConvId);
                }

                currentConversation.activeAgentRunId = null;

                await updateContextIndicator(currentConversation.messages, modelData.systemPrompt, modelData);
                return;
            }
            // --- End Agent Mode Branch ---

            const chatEndpoint = currentModelBackend === 'llamacpp'
                ? `${PROXY_BASE}/api/llamacpp/chat`
                : `${PROXY_BASE}/proxy/api/chat`;

            let accumulatedContent = '';
            let accumulatedThinking = '';
            let memoryUsageMeta = null;
            let terminal;
            let retried = false;
            const displayText = () => accumulatedThinking
                ? '<think>\n' + accumulatedThinking + '\n</think>\n\n' + accumulatedContent
                : accumulatedContent;
            const render = (final = false) => {
                const text = displayText();
                botTextElement.dataset.fullMessage = text;
                const thinking = !final && accumulatedThinking && !accumulatedContent.trim();
                const trace = thinking && botTextElement.querySelector('.thinking-content code');
                if (trace) trace.textContent = accumulatedThinking;
                else botTextElement.replaceChildren(renderMarkdownWithThinking(text, !!thinking, !final));
                if (!isUserScrolledUp) chatContainer.scrollTop = chatContainer.scrollHeight;
            };

            while (true) {
                const response = await fetch(chatEndpoint, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(requestBody),
                    signal: currentAbortController.signal
                });
                if (!response.ok) {
                    const errorText = await response.text().catch(() => response.statusText);
                    throw new Error('Ollama API Error: ' + response.status + ' ' + errorText);
                }
                let lastPaint = -Infinity;
                let reasoningStart = null;
                let reasoningLimit = false;
                try {
                    terminal = await ChatStream.read(response.body, chunk => {
                        if (chunk._searchEvent && searchStepEl) updateSearchStepWithResults(searchStepEl, chunk._searchEvent);
                        if (chunk._contextBreakdown) lastContextBreakdown = chunk._contextBreakdown;
                        if (chunk._memoryEvent) memoryUsageMeta = chunk._memoryEvent;
                        if (!chunk.message) return;
                        accumulatedThinking += chunk.message.thinking || '';
                        accumulatedContent += chunk.message.content || '';
                        if (!contentHasStarted && (accumulatedContent || accumulatedThinking)) {
                            contentHasStarted = true;
                            if (loadingIndicator) loadingIndicator.style.display = 'none';
                            if (searchStepEl && !searchStepEl.classList.contains('search-step-done')) {
                                searchStepEl.remove();
                                searchStepEl = null;
                            }
                        }
                        const now = performance.now();
                        if (now - lastPaint < 80) return;
                        lastPaint = now;
                        if ((accumulatedThinking || /<think>/i.test(accumulatedContent)) && !ChatStream.answer(accumulatedContent)) {
                            reasoningStart ??= now;
                            if (now - reasoningStart >= 120000) {
                                reasoningLimit = true;
                                throw new Error('The model spent two minutes reasoning without an answer.');
                            }
                        }
                        render();
                    });
                } catch (error) {
                    render(true);
                    if (!reasoningLimit || !requestBody.think || currentAbortController.signal.aborted) throw error;
                }

                if (ChatStream.answer(accumulatedContent)) break;
                const hadReasoning = accumulatedThinking.trim() || /<think>/i.test(accumulatedContent);
                if (hadReasoning && requestBody.think && !currentAbortController.signal.aborted) {
                    // One recovery attempt, respecting explicit output limits. Do not save memory twice.
                    requestBody.think = false;
                    delete requestBody._saveToMemory;
                    retried = true;
                    accumulatedThinking = accumulatedContent = '';
                    contentHasStarted = false;
                    botTextElement.replaceChildren();
                    botTextElement.dataset.fullMessage = '';
                    if (loadingIndicator) {
                        loadingIndicator.style.display = 'block';
                        loadingIndicator.textContent = 'No answer yet. Retrying once with thinking off…';
                    }
                    continue;
                }
                render(true);
                throw new Error(terminal?.done_reason === 'length'
                    ? 'The token budget ran out before an answer. Clear Max Tokens or shorten the prompt.'
                    : hadReasoning ? 'The model returned only reasoning. Try a shorter prompt or another model.'
                        : 'The model returned an empty reply. Try Regenerate.');
            }

            const durationNs = terminal.eval_duration || terminal.total_duration;
            const messageMetadata = {
                tokens: terminal.eval_count,
                promptTokens: terminal.prompt_eval_count,
                estimatedPromptTokens: getConversationTokenCount(sourceMessages) + estimateTokens(modelData.systemPrompt),
                thinkingTokens: accumulatedThinking ? Math.ceil(accumulatedThinking.length / 4) : null,
                speed: durationNs && terminal.eval_count ? (terminal.eval_count * 1e9 / durationNs).toFixed(1) : null,
                duration: durationNs ? (durationNs / 1e9).toFixed(2) : null,
                retriedWithoutThinking: retried,
            };
            if (terminal.done_reason === 'length') {
                messageMetadata.partial = true;
                accumulatedContent += '\n\n*Reply cut short by the token limit. Ask to continue or adjust Max Tokens.*';
            }
            render(true);
            const finalBotMessageToSave = displayText();
            const messageToSave = { role: 'assistant', content: finalBotMessageToSave, metadata: messageMetadata };
            if (Array.isArray(responseVersionState?.alternatives) && responseVersionState.alternatives.length) {
                messageToSave.alternatives = responseVersionState.alternatives.map(normalizeMessageVersion);
            }
            if (memoryUsageMeta?.used?.length) {
                messageToSave.metadata = {
                    ...(messageToSave.metadata || {}),
                    memoryUsed: memoryUsageMeta.used,
                };
            }
            currentConversation.messages.push(messageToSave);
            currentConversation.summary = getConversationSummary(currentConversation.messages);
            currentConversation.lastMessageTime = Date.now();
            markConversationWorkingMemoryStale(currentConversation, 'assistant_response');
            shouldQueueWorkingMemoryRefresh = !messageMetadata.partial;
            const savedMessageIndex = currentConversation.messages.length - 1;
            botMessageDiv.dataset.messageIndex = String(savedMessageIndex);
            renderMessageMetadata(botMessageDiv, messageToSave, savedMessageIndex);
            if (memoryUsageMeta?.used?.length && botMessageDiv) {
                addMemoryUsageToMessage(botMessageDiv, memoryUsageMeta.used);
            }
            upsertConversationBriefCard(currentConversation);

            // Auto-extract memories from this exchange (fire-and-forget)
            if (activeMemoryMode !== 'off' && memoryAutoExtract && lastUserMsg && !messageMetadata?.partial) {
                triggerMemoryExtraction(lastUserMsg.content, ChatStream.answer(accumulatedContent), requestModel, requestBackend, activeConvId);
            }

            if (requestBackend === 'ollama' && !modelData.contextLimitOverride &&
                !detectedContextLimitsCache[getContextCacheKey(requestModel, requestBackend)]) {
                await getOrFetchContextLimit(requestModel, requestBackend);
            }
            // Update context indicator after receiving response (pass real token count if available)
            await updateContextIndicator(currentConversation.messages, modelData.systemPrompt, modelData, messageMetadata?.promptTokens || null);

        } catch (error) {
            // A renderer reload disconnects the stream but leaves a durable run alive.
            if (pageClosing && isAgentRequest) return;
            if (isAgentRequest && currentConversation.activeAgentRunId && !currentAbortController?.signal.aborted) {
                // Preserve the durable pointer. A disconnected stream is not a
                // second assistant turn. Reattaching only reads saved events.
                const note = document.createElement('div');
                note.className = 'agent-error';
                note.textContent = 'Connection lost. Reopen this task in Agent Runs to reconnect.';
                botTextElement.append(note);
                return;
            }
            if (currentAbortController?.signal.aborted) {
                if (isAgentRequest) currentConversation.activeAgentRunId = null;
                // User stopped generation — save whatever was streamed so far, no error shown
                console.log('Request aborted by user');
                const streamed = botTextElement?.dataset.fullMessage?.trim();
                const partialContent = streamed || (isAgentRequest ? '*(Agent run cancelled.)*' : '*(Stopped before a reply arrived.)*');
                if (!streamed) botTextElement.appendChild(renderMarkdownWithThinking(partialContent));
                if (partialContent) {
                    const partialMessage = { role: 'assistant', content: partialContent };
                    if (Array.isArray(responseVersionState?.alternatives) && responseVersionState.alternatives.length) {
                        partialMessage.alternatives = responseVersionState.alternatives.map(normalizeMessageVersion);
                    }
                    currentConversation.messages.push(partialMessage);
                    currentConversation.summary = getConversationSummary(currentConversation.messages);
                    currentConversation.lastMessageTime = Date.now();
                    markConversationWorkingMemoryStale(currentConversation, 'assistant_response');
                    partialMessage.metadata = { partial: true, failed: isAgentRequest || !streamed };
                    const savedMessageIndex = currentConversation.messages.length - 1;
                    botMessageDiv.dataset.messageIndex = String(savedMessageIndex);
                    renderMessageMetadata(botMessageDiv, partialMessage, savedMessageIndex);
                    upsertConversationBriefCard(currentConversation);
                }
            } else {
                console.error('Error in triggerLLMCompletion:', error);
                let errorMessage = error.message || 'The connection to the model failed.';

                if (error.message?.includes('Ollama API Error')) {
                    errorMessage = formatOllamaApiErrorMessage(error.message, { modelName: requestModel });

                    if (error.message.includes('does not support image input')) {
                        errorMessage = requestModel + ' cannot process images. Select a vision model or remove the image.';
                    }
                }

                updateBotMessageInUI(botTextElement, `\n\n[Error: ${errorMessage}]`);
                const currentBotContent = botTextElement.dataset.fullMessage || botTextElement.textContent || '';
                const errorMessageToSave = { role: 'assistant', content: currentBotContent, metadata: { failed: true } };
                if (Array.isArray(responseVersionState?.alternatives) && responseVersionState.alternatives.length) {
                    errorMessageToSave.alternatives = responseVersionState.alternatives.map(normalizeMessageVersion);
                }
                currentConversation.messages.push(errorMessageToSave);
                currentConversation.summary = getConversationSummary(currentConversation.messages);
                currentConversation.lastMessageTime = Date.now();
                markConversationWorkingMemoryStale(currentConversation, 'assistant_response');
                const savedMessageIndex = currentConversation.messages.length - 1;
                botMessageDiv.dataset.messageIndex = String(savedMessageIndex);
                renderMessageMetadata(botMessageDiv, errorMessageToSave, savedMessageIndex);
                upsertConversationBriefCard(currentConversation);
            }
        } finally {
            console.log('triggerLLMCompletion finally block completed');

            // Clean up search step if it never received results
            if (searchStepEl && !searchStepEl.classList.contains('search-step-done')) {
                searchStepEl.remove();
            }

            // Persist before the composer unlocks so a fast follow-up sees this turn.
            const latest = await loadModelChatState(requestModel);
            const target = latest.conversations?.[activeConvId];
            if (target && !pageClosing) {
                // Keep concurrent changes to settings, tags, and the active conversation.
                Object.assign(target, {
                    messages: currentConversation.messages, summary: currentConversation.summary,
                    lastMessageTime: currentConversation.lastMessageTime, workingMemory: currentConversation.workingMemory,
                    activeAgentRunId: currentConversation.activeAgentRunId,
                });
                await saveModelChatState(requestModel, latest);
            }
            isStreaming = false;

            // Swap stop → send and clear abort controller
            if (stopButton) { stopButton.style.display = 'none'; }
            sendButton.style.display = 'flex';
            currentAbortController = null;
            currentAgentRunId = null;
            activeAgentMessage = null;
            if (chatWorkflowMode === 'agent') refreshAgentRunHistory();

            // Remove streaming class from message
            if (botMessageDiv) {
                botMessageDiv.classList.remove('streaming');
            }

            // Always hide the loading indicator when done, with null check
            if (loadingIndicator) {
                loadingIndicator.style.display = 'none';
            }
            messageInput.disabled = false;
            sendButton.disabled = false;
            messageInput.focus();

            if (requestModel === currentModelName) {
                populateConversationSidebar(requestModel, latest);
                await updateRegenerateButton(latest);
            }

            if (target && shouldQueueWorkingMemoryRefresh && !isAgentRequest && activeConvId &&
                buildConversationPromptPlan(currentConversation, modelData, requestModel, requestBackend).shouldRefreshWorkingMemory) {
                queueConversationWorkingMemoryRefresh(requestModel, requestBackend, activeConvId, {
                    reason: 'post_response',
                }).catch(err => console.warn('[WorkingMemory] Background refresh failed:', err.message));
            }
        }
    }

    async function sendMessageToOllama(prompt) {
        if (isStreaming || preparingSend || !prompt?.trim()) return;
        preparingSend = true;
        try {
            await prepareAndSend(prompt);
        } finally {
            preparingSend = false;
        }
    }

    async function prepareAndSend(prompt) {
        // Extract skill tag if present (e.g. "[skill:deep-researcher] my question")
        const skillMatch = prompt.match(/^\[skill:([^\]]+)\]\s*/);
        if (skillMatch) {
            pendingSkillName = skillMatch[1];
            prompt = prompt.slice(skillMatch[0].length);
            if (!prompt.trim()) { pendingSkillName = null; return; }
            if (!agentModeEnabled) {
                const md = await loadModelChatState(currentModelName);
                const warningMessage = addMessageToChatUI('System',
                    `The "${pendingSkillName}" skill requires Agent workflow. Switch to Agent in the header, then resend your message.`,
                    'error-message', md);
                warningMessage.textContent = '';
                warningMessage.style.display = 'inline-flex';
                warningMessage.style.alignItems = 'center';
                warningMessage.style.justifyContent = 'center';
                warningMessage.style.gap = '6px';
                const agentModeIcon = createLucideIcon('bot', 15);
                agentModeIcon.style.flexShrink = '0';
                warningMessage.append(
                    document.createTextNode(`The "${pendingSkillName}" skill requires Agent workflow. Switch to `),
                    agentModeIcon,
                    document.createTextNode(' in the header, then resend your message.')
                );
                pendingSkillName = null;
                return;
            }
        }

        // Clear draft for current conversation when sending
        let modelData = await loadModelChatState(currentModelName);
        if (modelData.conversations[modelData.activeConversationId]?.activeAgentRunId) {
            preparingSend = false;
            await maybeReconnectActiveAgentRun();
            return;
        }
        if (modelData.activeConversationId) {
            await clearDraft(modelData.activeConversationId);
        }

        if (!modelData.activeConversationId || !modelData.conversations[modelData.activeConversationId]) {
            console.warn('No active or valid conversation found, attempting to start a new one.');
            await startNewConversation(currentModelName);
            modelData = await loadModelChatState(currentModelName);
            if (!modelData.activeConversationId || !modelData.conversations[modelData.activeConversationId]) {
                console.error('Failed to start or find an active conversation after attempting to create one.');
                addMessageToChatUI('System', 'Error: Could not establish an active conversation. Please try refreshing or creating a new chat manually.', 'error-message', modelData);
                return;
            }
        }
        const activeConvId = modelData.activeConversationId;
        const currentConversation = modelData.conversations[activeConvId];

        // Prepare user message with attachments if any
        const userMessage = { role: 'user', content: prompt };
        if (selectedFiles.length > 0) {
            userMessage.attachments = selectedFiles.map(file => ({
                type: file.fileType,
                base64: file.base64 || null,
                textContent: file.textContent || null,
                fileName: file.fileName,
                fileSize: file.fileSize,
                mimeType: file.mimeType,
                summary: file.summary || null,
                excerpt: file.excerpt || null,
                extractedCharCount: file.extractedCharCount || null,
                chunkCount: file.chunkCount || null,
                pageCount: file.pageCount || null,
                parser: file.parser || null,
                truncated: !!file.truncated,
                chunks: file.chunks || null
            }));
        }

        // Push message first so index is correct, then add to UI
        currentConversation.messages.push(userMessage);
        currentConversation.summary = getConversationSummary(currentConversation.messages);
        currentConversation.lastMessageTime = Date.now();
        markConversationWorkingMemoryStale(currentConversation, 'new_user_turn');
        addMessageToChatUI('You', prompt, 'user-message', modelData, userMessage.attachments, currentConversation.messages.length - 1);
        upsertConversationBriefCard(currentConversation);

        messageInput.value = '';
        autoResizeInput();
        clearSelectedFiles(); // Clear files after sending

        await triggerLLMCompletion(modelData);
    }

    function enterEditMode(messageDiv, textContentDiv, messageIndex) {
        if (messageDiv.classList.contains('editing')) return;
        messageDiv.classList.add('editing');
        const originalText = textContentDiv.textContent;
        textContentDiv.style.display = 'none';
        const actionsDiv = messageDiv.querySelector('.message-actions');
        if (actionsDiv) actionsDiv.style.display = 'none';

        const editContainer = document.createElement('div');
        editContainer.classList.add('message-edit-container');

        const textarea = document.createElement('textarea');
        textarea.classList.add('message-edit-textarea');
        textarea.value = originalText;

        const buttonRow = document.createElement('div');
        buttonRow.classList.add('message-edit-buttons');

        const saveBtn = document.createElement('button');
        saveBtn.classList.add('message-edit-save');
        saveBtn.textContent = 'Save & Send';

        const cancelBtn = document.createElement('button');
        cancelBtn.classList.add('message-edit-cancel');
        cancelBtn.textContent = 'Cancel';

        buttonRow.appendChild(saveBtn);
        buttonRow.appendChild(cancelBtn);
        editContainer.appendChild(textarea);
        editContainer.appendChild(buttonRow);
        messageDiv.appendChild(editContainer);

        // Auto-resize
        textarea.addEventListener('input', () => {
            textarea.style.height = 'auto';
            textarea.style.height = textarea.scrollHeight + 'px';
        });
        textarea.focus();
        textarea.style.height = textarea.scrollHeight + 'px';

        textarea.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') cancelBtn.click();
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                saveBtn.click();
            }
        });

        saveBtn.addEventListener('click', async () => {
            const newContent = textarea.value.trim();
            if (!newContent) return;
            exitEditMode(messageDiv, textContentDiv, actionsDiv, editContainer);
            await saveEditedMessage(messageIndex, newContent);
        });

        cancelBtn.addEventListener('click', () => {
            exitEditMode(messageDiv, textContentDiv, actionsDiv, editContainer);
        });
    }

    function exitEditMode(messageDiv, textContentDiv, actionsDiv, editContainer) {
        messageDiv.classList.remove('editing');
        textContentDiv.style.display = '';
        if (actionsDiv) actionsDiv.style.display = '';
        if (editContainer && editContainer.parentNode === messageDiv) {
            messageDiv.removeChild(editContainer);
        }
    }

    async function saveEditedMessage(messageIndex, newContent) {
        if (isStreaming) return;
        let modelData = await loadModelChatState(currentModelName);
        const activeConvId = modelData.activeConversationId;
        if (!activeConvId || !modelData.conversations[activeConvId]) return;
        const conversation = modelData.conversations[activeConvId];

        // Preserve images from original message if present
        const originalMsg = conversation.messages[messageIndex];
        const updatedMsg = { ...originalMsg, content: newContent };
        delete updatedMsg.metadata;

        // Truncate and replace
        conversation.messages = conversation.messages.slice(0, messageIndex);
        conversation.messages.push(updatedMsg);
        conversation.summary = getConversationSummary(conversation.messages);
        conversation.lastMessageTime = Date.now();
        markConversationWorkingMemoryStale(conversation, 'message_edited');

        await saveModelChatState(currentModelName, modelData);
        displayConversationMessages(modelData, activeConvId);
        await triggerLLMCompletion(modelData);
    }

    async function regenerateResponseAtIndex(messageIndex) {
        if (isStreaming) return;
        let modelData = await loadModelChatState(currentModelName);
        const activeConvId = modelData.activeConversationId;
        if (!activeConvId || !modelData.conversations[activeConvId]) return;
        const conversation = modelData.conversations[activeConvId];
        const messages = conversation.messages;
        if (!Number.isInteger(messageIndex) || messageIndex < 0 || messageIndex >= messages.length) return;
        if (messages[messageIndex].role !== 'assistant') return;

        const previousVersions = getAllMessageVersions(messages[messageIndex]);

        conversation.messages = messages.slice(0, messageIndex);
        conversation.summary = getConversationSummary(conversation.messages);
        conversation.lastMessageTime = Date.now();
        markConversationWorkingMemoryStale(conversation, 'response_regenerated');
        await saveModelChatState(currentModelName, modelData);
        await displayConversationMessages(modelData, activeConvId);
        await triggerLLMCompletion(modelData, { alternatives: previousVersions });
    }

    async function regenerateLastResponse() {
        if (isStreaming) return;
        const modelData = await loadModelChatState(currentModelName);
        const activeConvId = modelData.activeConversationId;
        if (!activeConvId || !modelData.conversations[activeConvId]) return;
        const conversation = modelData.conversations[activeConvId];
        const lastAssistantIndex = conversation.messages.length - 1;
        await regenerateResponseAtIndex(lastAssistantIndex);
    }

    async function updateRegenerateButton(savedState = null) {
        document.querySelectorAll('.regenerate-button').forEach(btn => btn.remove());
        if (isStreaming) return;
        const modelData = savedState || await loadModelChatState(currentModelName).catch(() => null);
        const activeConvId = modelData?.activeConversationId;
        const conversation = activeConvId ? modelData?.conversations?.[activeConvId] : null;
        const messages = conversation?.messages || [];
        const lastMessageIndex = messages.length - 1;
        if (lastMessageIndex < 0 || messages[lastMessageIndex]?.role !== 'assistant') return;

        const lastBotMessage = chatContainer.querySelector(`.bot-message[data-message-index="${lastMessageIndex}"]`);
        if (!lastBotMessage) return;
        const actionsDiv = lastBotMessage.querySelector('.message-actions');
        if (!actionsDiv) return;

        const regenBtn = document.createElement('button');
        regenBtn.classList.add('action-button', 'regenerate-button');
        regenBtn.title = 'Regenerate response';
        regenBtn.appendChild(createLucideIcon('refresh-cw', 16));
        regenBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            regenerateResponseAtIndex(lastMessageIndex);
        });
        actionsDiv.insertBefore(regenBtn, actionsDiv.firstChild);
    }


    async function clearAllConversationsForModel(modelToClear) {
        // This function now just opens the clear context modal
        // The actual clearing is handled by clearContextKeepingSystemPrompt()
        console.log(`Opening clear context modal for model: ${modelToClear}`);
        openClearContextModal();
    }

    async function switchModel(newModelName) {
        const oldModelName = currentModelName;
        if (newModelName === oldModelName) return;
        const wasLlamaCpp = currentModelBackend === 'llamacpp';
        if (wasLlamaCpp) {
            try {
                await fetch(`${PROXY_BASE}/api/llamacpp/stop`, { method: 'POST' });
            } catch (err) {
                console.warn('[llama.cpp] Could not stop server while switching to Ollama:', err);
            }
        }
        currentModelBackend = 'ollama';
        currentLlamaCppPath = null;
        if (wasLlamaCpp) checkServerStatus();
        console.log('[OllamaBrah] switchModel - Switching from:', oldModelName, 'to:', newModelName);
        console.log(`Switching model to: ${newModelName}`);

        // Save draft for current conversation before switching
        let oldModelData = await loadModelChatState(oldModelName);
        if (oldModelData.activeConversationId && messageInput.value.trim()) {
            await saveDraft(oldModelData.activeConversationId, messageInput.value);
        }

        currentModelName = newModelName;
        await persistActiveBackendState({ backend: 'ollama', ollamaModel: newModelName });
        sidebarSearchQuery = '';
        sidebarTagFilter = '';
        conversationSearchInput.value = '';
        clearSearchButton.style.display = 'none';
        updateModelDisplay(currentModelName);

        // Fetch and cache context limit for the new model
        await getOrFetchContextLimit(currentModelName, currentModelBackend, currentModelBackend === 'llamacpp' ? currentLlamaCppPath : null);

        // Clear any selected images when switching models
        clearSelectedFiles();

        // Keep attachment UI available for images and documents
        toggleFileUploadUI(true);

        let modelData = await loadModelChatState(currentModelName);
        if (!modelData.activeConversationId || !modelData.conversations[modelData.activeConversationId]) {
            await startNewConversation(currentModelName); // Start new if no active or no convs
        } else {
            displayConversationMessages(modelData, modelData.activeConversationId);
            populateConversationSidebar(currentModelName, modelData);

            // Load draft for the new conversation
            const draftText = await loadDraft(modelData.activeConversationId);
            messageInput.value = draftText || '';
        }
        messageInput.disabled = false;
        sendButton.disabled = false;
        messageInput.focus();
        if (modelData.conversations[modelData.activeConversationId]?.activeAgentRunId) await maybeReconnectActiveAgentRun();
    }

    async function switchToLlamaCpp(cppModel) {
        // Save draft for current conversation
        const oldModelData = await loadModelChatState(currentModelName);
        if (oldModelData.activeConversationId && messageInput.value.trim()) {
            await saveDraft(oldModelData.activeConversationId, messageInput.value);
        }

        // Show loading state
        messageInput.disabled = true;
        sendButton.disabled = true;
        const prevDisplay = modelNameDisplay.textContent;
        modelNameDisplay.textContent = 'Starting model...';
        updateServerStatusDot('degraded', 'llama.cpp: loading...');

        try {
            const resp = await fetch(`${PROXY_BASE}/api/llamacpp/load`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ modelPath: cppModel._path })
            });
            if (!resp.ok) {
                const err = await resp.json().catch(() => ({}));
                throw new Error(err.error || `HTTP ${resp.status}`);
            }

            // Switch succeeded — update state
            currentModelBackend = 'llamacpp';
            currentLlamaCppPath = cppModel._path;
            currentModelName = cppModel.name;
            await persistActiveBackendState({ backend: 'llamacpp', llamaPath: cppModel._path, llamaName: cppModel.name });
            sidebarSearchQuery = '';
            sidebarTagFilter = '';
            conversationSearchInput.value = '';
            clearSearchButton.style.display = 'none';
            updateModelDisplay(currentModelName);
            
            // Fetch and cache context limit for llama.cpp model
            await getOrFetchContextLimit(currentModelName, 'llamacpp', cppModel._path);
            
            clearSelectedFiles();
            toggleFileUploadUI(true);
            checkServerStatus();

            let modelData = await loadModelChatState(currentModelName);
            if (!modelData.activeConversationId || !modelData.conversations[modelData.activeConversationId]) {
                await startNewConversation(currentModelName);
            } else {
                displayConversationMessages(modelData, modelData.activeConversationId);
                populateConversationSidebar(currentModelName, modelData);
                const draftText = await loadDraft(modelData.activeConversationId);
                messageInput.value = draftText || '';
                if (modelData.conversations[modelData.activeConversationId].activeAgentRunId) await maybeReconnectActiveAgentRun();
            }
        } catch (err) {
            console.error('[llama.cpp] Failed to load model:', err);
            modelNameDisplay.textContent = prevDisplay;
            addMessageToChatUI('System', `⚡ Failed to start llama.cpp model: ${err.message}`, 'bot-message');
            checkServerStatus();
        } finally {
            messageInput.disabled = false;
            sendButton.disabled = false;
            messageInput.focus();
        }
    }

    async function fetchAvailableModels() {
        availableModels = [];
        llamaCppModels = [];

        // Fetch Ollama models
        try {
            const response = await fetch(`${PROXY_BASE}/proxy/api/tags`);
            if (response.ok) {
                const data = await response.json();
                availableModels = (data.models || []).map(m => ({ ...m, _backend: 'ollama' }));
            } else {
                console.error('Failed to fetch Ollama models:', response.status);
            }
        } catch (e) {
            console.warn('[OllamaBrah] Could not fetch Ollama models:', e);
        }

        // Fetch llama.cpp models
        try {
            const lcResp = await fetch(`${PROXY_BASE}/api/llamacpp/models`);
            if (lcResp.ok) {
                const lcData = await lcResp.json();
                llamaCppModels = lcData.models || [];
                // Merge into availableModels with backend tag
                const cppEntries = llamaCppModels.map(m => ({
                    name: m.name,
                    size: m.size,
                    _backend: 'llamacpp',
                    _path: m.path,
                    _capabilities: m.capabilities || {},
                    _runtimeProfile: m.runtimeProfile || {},
                    _mmprojPath: m.mmprojPath || null,
                    modifiedAt: m.modifiedAt || null
                }));
                availableModels = availableModels.concat(cppEntries);
            }
        } catch (e) {
            console.warn('[OllamaBrah] Could not fetch llama.cpp models:', e);
        }

        return availableModels;
    }

    async function initializeActiveModelSession() {
        if (!currentModelName) return;

        updateModelDisplay(currentModelName);

        await loadDetectedContextLimits();
        await getOrFetchContextLimit(currentModelName, currentModelBackend, currentModelBackend === 'llamacpp' ? currentLlamaCppPath : null);

        toggleFileUploadUI(true);

        const modelData = await loadModelChatState(currentModelName);
        if (!modelData.activeConversationId || !modelData.conversations[modelData.activeConversationId]) {
            await startNewConversation(currentModelName);
        } else {
            displayConversationMessages(modelData, modelData.activeConversationId);
            populateConversationSidebar(currentModelName, modelData);

            const draftText = await loadDraft(modelData.activeConversationId);
            if (draftText) {
                messageInput.value = draftText;
            }
        }

        clearReadinessCard();
        setComposerAvailability(true);
        messageInput.focus();
    }

    async function loadDetectedContextLimits() {
        try {
            detectedContextLimitsCache = await window.electronAPI.db.getAllDetectedContextLimits() || {};
            console.log('[OllamaBrah] Loaded detected context limits cache:', detectedContextLimitsCache);
        } catch (e) {
            console.warn('[OllamaBrah] Could not load detected context limits:', e);
            detectedContextLimitsCache = {};
        }
    }

    async function getOrFetchContextLimit(model, backend, modelPath = null) {
        // Cloud models: Ollama stores a conservative local value, not the real cloud context
        if (isCloudModel(model)) return CLOUD_CONTEXT_LIMIT;

        const cacheKey = getContextCacheKey(model, backend, modelPath);
        const cached = detectedContextLimitsCache[cacheKey];
        // Recheck local allocations on each model switch. Older builds cached
        // architecture limits, which are unrelated to the active runner.
        if (backend === 'llamacpp' && cached !== undefined) return cached;
        try {
            const query = new URLSearchParams({ model, backend });
            if (backend === 'llamacpp' && modelPath) query.set('modelPath', modelPath);
            const resp = await fetch(`${PROXY_BASE}/api/model/detect-context-limit?${query.toString()}`);
            if (resp.ok) {
                const data = await resp.json();
                const limit = data.contextLimit;
                if (data.source === 'fallback') {
                    delete detectedContextLimitsCache[cacheKey];
                    return null;
                }
                detectedContextLimitsCache[cacheKey] = limit;
                if (backend === 'llamacpp') await window.electronAPI.db.saveDetectedContextLimit(cacheKey, limit);
                console.log(`[OllamaBrah] Detected context limit for ${model} (${backend}${modelPath ? ` @ ${modelPath}` : ''}): ${limit} (${data.source})`);
                return limit;
            }
        } catch (e) {
            console.warn(`[OllamaBrah] Could not detect context limit for ${model}:`, e);
        }
        return null;
    }

    function populateModelDropdown(models, currentModel) {
        modelSwitcherDropdown.innerHTML = '';
        const ul = document.createElement('ul');

        const ollamaModels = models.filter(m => m._backend !== 'llamacpp');
        const cppModels = models.filter(m => m._backend === 'llamacpp');
        const cloudModels = ollamaModels.filter(model => isCloudModel(model.name || model));
        const localModels = ollamaModels.filter(model => !isCloudModel(model.name || model));

        if (ollamaModels.length === 0 && cppModels.length === 0) {
            const noModelsItem = document.createElement('li');
            noModelsItem.textContent = 'No models found.';
            noModelsItem.classList.add('model-dropdown-item', 'no-models');
            ul.appendChild(noModelsItem);
            modelSwitcherDropdown.appendChild(ul);
            return;
        }

        function buildModelRow(modelName, modelSize, isCloud) {
            const modelNameContainer = document.createElement('div');
            modelNameContainer.style.cssText = 'display:flex;align-items:center;justify-content:space-between;width:100%';

            const modelNameSpan = document.createElement('span');
            modelNameSpan.textContent = modelName;
            modelNameContainer.appendChild(modelNameSpan);

            const detailsContainer = document.createElement('div');
            detailsContainer.style.cssText = 'display:flex;align-items:center;gap:8px';

            if (isCloud) detailsContainer.appendChild(makeCloudBadge(14));

            const numericSize = typeof modelSize === 'number' ? modelSize : Number(modelSize);
            if (Number.isFinite(numericSize) && numericSize > 0) {
                const sizeSpan = document.createElement('span');
                sizeSpan.classList.add('model-size');
                const sizeGB = (numericSize / (1024 * 1024 * 1024)).toFixed(2);
                sizeSpan.textContent = `${sizeGB} GB`;
                sizeSpan.style.color = 'var(--text-muted)';
                sizeSpan.style.fontSize = '0.9em';
                detailsContainer.appendChild(sizeSpan);
            }

            if (detailsContainer.children.length > 0) modelNameContainer.appendChild(detailsContainer);
            return modelNameContainer;
        }

        function appendSection(title, sectionModels, onSelect) {
            const sep = document.createElement('li');
            sep.className = 'model-dropdown-separator';
            sep.innerHTML = `<span>${title}</span>`;
            ul.appendChild(sep);

            sectionModels.forEach(model => {
                const modelName = model.name || model;
                const li = document.createElement('li');
                const a = document.createElement('a');
                a.href = '#';
                a.appendChild(buildModelRow(modelName, model.size, isCloudModel(modelName)));
                a.dataset.modelName = modelName;
                li.classList.add('model-dropdown-item');
                if (modelName === currentModel) li.classList.add('active-model');
                a.addEventListener('click', async (e) => {
                    e.preventDefault();
                    modelSwitcherDropdown.style.display = 'none';
                    await onSelect(model, li);
                });
                li.appendChild(a);
                ul.appendChild(li);
            });
        }

        if (localModels.length > 0) {
            appendSection('Local models', localModels, async (model, li) => {
                const modelName = model.name || model;
                if (modelName !== currentModelName) await switchModel(modelName);
                ul.querySelectorAll('li.model-dropdown-item').forEach(i => i.classList.remove('active-model'));
                li.classList.add('active-model');
            });
        }

        if (cloudModels.length > 0) {
            appendSection('Cloud models', cloudModels, async (model, li) => {
                const modelName = model.name || model;
                if (modelName !== currentModelName) await switchModel(modelName);
                ul.querySelectorAll('li.model-dropdown-item').forEach(i => i.classList.remove('active-model'));
                li.classList.add('active-model');
            });
        }

        if (cppModels.length > 0) {
            appendSection('⚡ llama.cpp', cppModels, async (model) => {
                await switchToLlamaCpp(model);
            });
        }

        modelSwitcherDropdown.appendChild(ul);
    }

    async function init() {
        setComposerAvailability(false);
        await loadWorkflowPreferences();
        const readiness = await refreshStartupReadiness({ forceRender: true });
        startReadinessRecoveryPoll();
        let startupBlocked = !!readiness?.blockingIssues?.some(issue => issue.id === 'stale_proxy');

        let urlModel = new URLSearchParams(window.location.search).get('model');
        if (startupBlocked) {
            modelNameDisplay.textContent = 'Proxy restart required';
        } else if (!urlModel) {
            // No model in URL — restore the last active backend if possible
            const models = await fetchAvailableModels();
            const storedBackend = await chrome.storage.local.get(['lastUsedOllamaModel', 'lastUsedLlamaCppPath', 'lastActiveBackend']);
            if (storedBackend.lastActiveBackend === 'llamacpp' && storedBackend.lastUsedLlamaCppPath) {
                const cppMatch = models.find(m => m._backend === 'llamacpp' && m._path === storedBackend.lastUsedLlamaCppPath);
                if (cppMatch && readiness?.checks?.llamacpp?.canUse) {
                    currentModelBackend = 'llamacpp';
                    currentLlamaCppPath = cppMatch._path;
                    urlModel = cppMatch.name;
                }
            }

            const ollamaModels = models.filter(m => m._backend !== 'llamacpp');
            if (!urlModel) {
                const lastUsed = storedBackend.lastUsedOllamaModel;
                const match = lastUsed && ollamaModels.find(m => m.name === lastUsed);
                urlModel = match ? lastUsed : (ollamaModels[0] ? ollamaModels[0].name : null);
                if (urlModel) {
                    currentModelBackend = 'ollama';
                    currentLlamaCppPath = null;
                }
            }
            if (!urlModel) {
                if (readiness?.primaryBackend === 'llamacpp' && readiness?.checks?.llamacpp?.canUse) {
                    modelNameDisplay.textContent = 'llama.cpp fallback available';
                } else if (readiness?.checks?.ollama?.status === 'no_models') {
                    modelNameDisplay.textContent = 'No Ollama models installed';
                } else if (readiness?.checks?.ollama?.status === 'unreachable') {
                    modelNameDisplay.textContent = 'Ollama unavailable';
                } else {
                    modelNameDisplay.textContent = 'No models found';
                }
                startupBlocked = true;
            }
        }

        if (!startupBlocked) {
            currentModelName = urlModel;
            console.log('[OllamaBrah] init - Initializing chat for model from URL:', currentModelName);
            await initializeActiveModelSession();
        }

        // Sidebar collapse/expand persistence
        const savedSidebarState = await chrome.storage.local.get(sidebarStateKey);
        if (savedSidebarState && savedSidebarState[sidebarStateKey] === 'collapsed') {
            conversationSidebar.classList.add('collapsed');
            collapseSidebarButton.innerHTML = '&#x2192;'; // Right arrow
        } else {
            conversationSidebar.classList.remove('collapsed');
            collapseSidebarButton.innerHTML = '&#x2190;'; // Left arrow
        }

        // Initialize Lucide icons for new elements
        if (typeof lucide !== 'undefined') {
            lucide.createIcons();
        }

        // Load slash commands and skills
        if (!startupBlocked) {
            slashCommands = await loadSlashCommands();
            await fetchSkills();
        }

        // Setup scroll detection
        chatContainer.addEventListener('scroll', handleScroll, { passive: true });

        // Start persistent server status indicator
        startServerStatusPoll();
        if (!startupBlocked) {
            await maybeReconnectActiveAgentRun();
        }
    }

    // Message history navigation (persistent via chrome.storage.local)
    const MESSAGE_HISTORY_KEY = 'inputMessageHistory';
    const messageHistory = [];
    let historyIndex = -1;
    let historyDraft = '';

    // Load persisted history on startup
    chrome.storage.local.get(MESSAGE_HISTORY_KEY, (result) => {
        const saved = result[MESSAGE_HISTORY_KEY];
        if (Array.isArray(saved)) messageHistory.push(...saved);
    });

    function pushToHistory(text) {
        if (!text.trim()) return;
        if (messageHistory[messageHistory.length - 1] === text) return; // no duplicates
        messageHistory.push(text);
        if (messageHistory.length > 50) messageHistory.shift();
        historyIndex = -1;
        chrome.storage.local.set({ [MESSAGE_HISTORY_KEY]: messageHistory });
    }

    messageInput.addEventListener('keydown', (e) => {
        // Slash command popup navigation takes priority
        if (slashCommandPopup.classList.contains('visible')) {
            const items = slashCommandPopup.querySelectorAll('.slash-cmd-item');
            if (e.key === 'ArrowDown') {
                e.preventDefault();
                setSlashPopupSelected(Math.min(slashPopupSelectedIndex + 1, items.length - 1));
                return;
            }
            if (e.key === 'ArrowUp') {
                e.preventDefault();
                setSlashPopupSelected(Math.max(slashPopupSelectedIndex - 1, 0));
                return;
            }
            if (e.key === 'Enter' || e.key === 'Tab') {
                e.preventDefault();
                const idx = slashPopupSelectedIndex >= 0 ? slashPopupSelectedIndex : 0;
                if (slashPopupFiltered[idx]) applySlashCommand(slashPopupFiltered[idx]);
                return;
            }
            if (e.key === 'Escape') {
                hideSlashPopup();
                return;
            }
        }

        if (e.key === 'Enter' && e.ctrlKey) {
            e.preventDefault();
            pushToHistory(messageInput.value);
            sendMessageToOllama(messageInput.value);
            return;
        }
        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
        if (messageHistory.length === 0) return;
        e.preventDefault();

        if (e.key === 'ArrowUp') {
            if (historyIndex === -1) {
                historyDraft = messageInput.value; // save current draft on first navigation
                historyIndex = messageHistory.length - 1;
            } else if (historyIndex > 0) {
                historyIndex--;
            }
            messageInput.value = messageHistory[historyIndex];
        } else { // ArrowDown
            if (historyIndex === -1) return;
            if (historyIndex < messageHistory.length - 1) {
                historyIndex++;
                messageInput.value = messageHistory[historyIndex];
            } else {
                historyIndex = -1;
                messageInput.value = historyDraft;
            }
        }
        // Move cursor to end
        messageInput.setSelectionRange(messageInput.value.length, messageInput.value.length);
    });

    // Event Listeners
    sendButton.addEventListener('click', () => { pushToHistory(messageInput.value); sendMessageToOllama(messageInput.value); });
    function stopGeneration() {
        if (currentAgentRunId) {
            fetch(`${PROXY_BASE}/api/agent/runs/${encodeURIComponent(currentAgentRunId)}/cancel`, { method: 'POST' }).catch(() => {});
            // Read the native cancellation event so prior changes survive Stop.
            if (activeAgentMessage?.querySelector('.native-activity')) return;
        }
        currentAbortController?.abort();
    }
    stopButton?.addEventListener('click', stopGeneration);
    messageInput.addEventListener('keypress', (e) => { if (e.key === 'Enter' && !e.shiftKey && !slashCommandPopup.classList.contains('visible')) { e.preventDefault(); pushToHistory(messageInput.value); sendMessageToOllama(messageInput.value); } });

    // Auto-resize the main message input to fit its content
    function autoResizeInput() {
        const MAX_HEIGHT = 240; // ~10 rows
        messageInput.style.overflow = 'hidden'; // hide scrollbar during measurement to get accurate scrollHeight
        messageInput.style.height = 'auto';
        const newHeight = Math.min(messageInput.scrollHeight, MAX_HEIGHT);
        messageInput.style.height = newHeight + 'px';
        messageInput.style.overflow = newHeight >= MAX_HEIGHT ? 'auto' : 'hidden';
        updateInputTokenCount();
    }

    // Save draft as user types (debounced) + slash command detection
    let draftSaveTimeout;
    messageInput.addEventListener('input', () => {
        autoResizeInput();
        handleSlashInput();
        clearTimeout(draftSaveTimeout);
        draftSaveTimeout = setTimeout(async () => {
            const modelData = await loadModelChatState(currentModelName);
            if (modelData.activeConversationId && messageInput.value.trim()) {
                await saveDraft(modelData.activeConversationId, messageInput.value);
            }
        }, 500); // Save 500ms after user stops typing
    });

    // Scroll to bottom button
    const scrollToBottomButton = document.getElementById('scrollToBottomButton');
    if (scrollToBottomButton) {
        scrollToBottomButton.addEventListener('click', () => {
            scrollToBottom(true);
            isUserScrolledUp = false;
            scrollToBottomButton.style.display = 'none';
        });
    }

    clearChatButton.addEventListener('click', () => openClearContextModal());
    exportChatButton.addEventListener('click', exportConversation);

    newChatButton.addEventListener('click', () => startNewConversation(currentModelName));

    conversationSearchInput.addEventListener('input', async () => {
        sidebarSearchQuery = conversationSearchInput.value;
        clearSearchButton.style.display = sidebarSearchQuery ? 'flex' : 'none';
        const modelData = await loadModelChatState(currentModelName);
        populateConversationSidebar(currentModelName, modelData);
    });

    clearSearchButton.addEventListener('click', async () => {
        conversationSearchInput.value = '';
        sidebarSearchQuery = '';
        clearSearchButton.style.display = 'none';
        const modelData = await loadModelChatState(currentModelName);
        populateConversationSidebar(currentModelName, modelData);
        conversationSearchInput.focus();
    });

    // Settings modal event listeners
    if (settingsButton) {
        settingsButton.addEventListener('click', openSettingsModal);
    }

    const modelParamsButton = document.getElementById('modelParamsButton');
    if (modelParamsButton) {
        modelParamsButton.addEventListener('click', () => {
            openSettingsModal();
            showSettingsPanel('paramSectionBody');
        });
    }

    if (closeSettingsModalButton) {
        closeSettingsModalButton.addEventListener('click', closeSettingsModal);
    }

    if (saveSystemPromptButton) {
        saveSystemPromptButton.addEventListener('click', saveSystemPrompt);
    }

    if (clearSystemPromptButton) {
        clearSystemPromptButton.addEventListener('click', clearSystemPrompt);
    }

    if (systemPromptInput) {
        systemPromptInput.addEventListener('input', updateSystemPromptTokenCount);
    }

    // Model parameter event listeners
    const paramSectionToggle = document.getElementById('paramSectionToggle');
    if (paramSectionToggle) {
        paramSectionToggle.addEventListener('click', toggleParamSection);
    }

    const paramResetButton = document.getElementById('paramResetButton');
    if (paramResetButton) {
        paramResetButton.addEventListener('click', resetParamInputs);
    }

    const updateCurrentModelButton = document.getElementById('updateCurrentModelButton');
    if (updateCurrentModelButton) {
        updateCurrentModelButton.addEventListener('click', updateCurrentModel);
    }

    const appearanceSectionToggle = document.getElementById('appearanceSectionToggle');
    if (appearanceSectionToggle) {
        appearanceSectionToggle.addEventListener('click', () => toggleSection('appearanceSectionToggle', 'appearanceSectionBody'));
    }

    const updatesSectionToggle = document.getElementById('updatesSectionToggle');
    if (updatesSectionToggle) {
        updatesSectionToggle.addEventListener('click', () => toggleSection('updatesSectionToggle', 'updatesSectionBody'));
    }

    const modelMgmtSectionToggle = document.getElementById('modelMgmtSectionToggle');
    if (modelMgmtSectionToggle) {
        modelMgmtSectionToggle.addEventListener('click', () => toggleSection('modelMgmtSectionToggle', 'modelMgmtSectionBody'));
    }

    const updateAllModelsButton = document.getElementById('updateAllModelsButton');
    if (updateAllModelsButton) {
        updateAllModelsButton.addEventListener('click', updateAllModels);
    }

    // Pull new model UI
    const pullNewModelButton = document.getElementById('pullNewModelButton');
    const pullNewModelInput = document.getElementById('pullNewModelInput');
    const pullNewModelProgress = document.getElementById('pullNewModelProgress');
    const pullNewModelBar = document.getElementById('pullNewModelBar');
    const pullNewModelStatus = document.getElementById('pullNewModelStatus');
    if (pullNewModelButton && pullNewModelInput) {
        pullNewModelButton.addEventListener('click', async () => {
            const name = normalizeOllamaModelSpecifier(pullNewModelInput.value);
            if (!name) return;
            pullNewModelInput.value = name;
            pullNewModelProgress.style.display = 'block';
            pullNewModelBar.style.width = '0%';
            await pullModel(name, pullNewModelStatus, pullNewModelButton, pullNewModelBar);
            populateMgmtModelList();
        });
        pullNewModelInput.addEventListener('keydown', e => {
            if (e.key === 'Enter') pullNewModelButton.click();
        });
    }

    const refreshMgmtListButton = document.getElementById('refreshMgmtListButton');
    if (refreshMgmtListButton) {
        refreshMgmtListButton.addEventListener('click', populateMgmtModelList);
    }

    const openLlmfitButton = document.getElementById('openLlmfitButton');
    if (openLlmfitButton) {
        openLlmfitButton.addEventListener('click', openLlmfitModal);
    }

    const closeLlmfitModalButton = document.getElementById('closeLlmfitModal');
    if (closeLlmfitModalButton) {
        closeLlmfitModalButton.addEventListener('click', closeLlmfitModal);
    }

    const llmfitModal = document.getElementById('llmfitModal');
    if (llmfitModal) {
        llmfitModal.addEventListener('click', e => { if (e.target === llmfitModal) closeLlmfitModal(); });
    }

    // Set up bidirectional slider ↔ number sync
    setupParamSync('paramTemperatureSlider', 'paramTemperature', 0.8);
    setupParamSync('paramTopPSlider', 'paramTopP', 0.9);
    setupParamSync('paramTopKSlider', 'paramTopK', 40);
    setupParamSync('paramRepeatPenaltySlider', 'paramRepeatPenalty', 1.1);

    // Collapsible section toggles for System Prompt, Context Window, TTS
    const systemPromptSectionToggle = document.getElementById('systemPromptSectionToggle');
    if (systemPromptSectionToggle) {
        systemPromptSectionToggle.addEventListener('click', () => toggleSection('systemPromptSectionToggle', 'systemPromptSectionBody'));
    }

    const contextWindowSectionToggle = document.getElementById('contextWindowSectionToggle');
    if (contextWindowSectionToggle) {
        contextWindowSectionToggle.addEventListener('click', () => toggleSection('contextWindowSectionToggle', 'contextWindowSectionBody'));
    }

    const ttsSectionToggle = document.getElementById('ttsSectionToggle');
    if (ttsSectionToggle) {
        ttsSectionToggle.addEventListener('click', () => toggleSection('ttsSectionToggle', 'ttsSectionBody'));
    }

    async function loadOllamaSettings() {
        const input = document.getElementById('ollamaServerUrlInput');
        const statusEl = document.getElementById('ollamaConfigStatus');
        if (!input) return;

        try {
            const response = await fetch(`${PROXY_BASE}/api/ollama/config`);
            if (!response.ok) throw new Error('Could not load Ollama settings');
            const data = await response.json();
            input.value = data.baseUrl || 'http://localhost:11434';
            if (statusEl) statusEl.textContent = '';
        } catch (err) {
            console.error('[Ollama] Failed to load config:', err);
            if (statusEl) statusEl.textContent = 'Could not load current URL';
        }
    }

    async function saveOllamaSettings() {
        const input = document.getElementById('ollamaServerUrlInput');
        const statusEl = document.getElementById('ollamaConfigStatus');
        if (!input) return;

        const requestedUrl = (input.value || '').trim() || 'http://localhost:11434';

        try {
            const response = await fetch(`${PROXY_BASE}/api/ollama/config`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ baseUrl: requestedUrl })
            });
            const data = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(data.error || 'Could not save Ollama server URL');

            const normalizedUrl = data.baseUrl || requestedUrl;
            input.value = normalizedUrl;
            await window.electronAPI.store.set('ollamaApiBaseUrl', normalizedUrl);

            availableModels = [];
            const models = await fetchAvailableModels();
            populateModelDropdown(models, currentModelName);
            await populateMgmtModelList();
            await refreshStartupReadiness({ forceRender: true });

            if (statusEl) {
                statusEl.textContent = 'Saved';
                setTimeout(() => {
                    if (statusEl?.textContent === 'Saved') statusEl.textContent = '';
                }, 2000);
            }
        } catch (err) {
            if (statusEl) statusEl.textContent = err.message || 'Error saving';
        }
    }

    const ollamaSectionToggle = document.getElementById('ollamaSectionToggle');
    if (ollamaSectionToggle) {
        ollamaSectionToggle.addEventListener('click', () => {
            toggleSection('ollamaSectionToggle', 'ollamaSectionBody');
            const body = document.getElementById('ollamaSectionBody');
            if (body && body.classList.contains('expanded')) loadOllamaSettings();
        });
    }

    const saveOllamaConfigBtn = document.getElementById('saveOllamaConfig');
    if (saveOllamaConfigBtn) {
        saveOllamaConfigBtn.addEventListener('click', saveOllamaSettings);
    }

    const resetOllamaConfigBtn = document.getElementById('resetOllamaConfig');
    if (resetOllamaConfigBtn) {
        resetOllamaConfigBtn.addEventListener('click', async () => {
            const input = document.getElementById('ollamaServerUrlInput');
            if (input) input.value = 'http://localhost:11434';
            await saveOllamaSettings();
        });
    }

    const llamaCppSectionToggle = document.getElementById('llamaCppSectionToggle');
    if (llamaCppSectionToggle) {
        llamaCppSectionToggle.addEventListener('click', () => {
            toggleSection('llamaCppSectionToggle', 'llamaCppSectionBody');
            const body = document.getElementById('llamaCppSectionBody');
            if (body && body.classList.contains('expanded')) loadLlamaCppSettings();
        });
    }

    const saveLlamaCppConfigBtn = document.getElementById('saveLlamaCppConfig');
    if (saveLlamaCppConfigBtn) {
        saveLlamaCppConfigBtn.addEventListener('click', saveLlamaCppSettings);
    }

    const stopLlamaCppBtn = document.getElementById('stopLlamaCppServer');
    if (stopLlamaCppBtn) {
        stopLlamaCppBtn.addEventListener('click', async () => {
            const fallbackOllamaModel = currentModelBackend === 'ollama' ? currentModelName : null;
            await fetch(`${PROXY_BASE}/api/llamacpp/stop`, { method: 'POST' }).catch(() => {});
            currentModelBackend = 'ollama';
            currentLlamaCppPath = null;
            await persistActiveBackendState({ backend: 'ollama', ollamaModel: fallbackOllamaModel });
            loadLlamaCppSettings();
        });
    }

    // --- Agent Settings Section ---

    const TOOL_LABELS = {
        webSearch: 'Web Search',
        fetchPage: 'Fetch Page',
        getDateTime: 'Get Date/Time',
        math: 'Math Eval',
        readFile: 'Read File',
        writeFile: 'Write File',
        listDirectory: 'List Directory',
        findFiles: 'Find Files',
        deleteFile: 'Delete File',
        runCode: 'Run Code',
        runShell: 'Run Shell',
    };

    let agentConfig = {
        maxSteps: 15,
        maxComputeSteps: 120,
        executionPolicy: 'run_until_blocked',
        modelTimeouts: {
            connectionMs: 10000,
            firstTokenMs: 120000,
            inactivityMs: 60000,
            maxStepMs: 300000,
        },
        toolTimeouts: {
            runShellMs: 120000,
            runCodeJsMs: 10000,
            runCodePythonMs: 60000,
        },
        allowedDirs: [],
        blockedPaths: ['C:\\Windows\\System32', 'C:\\Windows\\SysWOW64'],
        toolPermissions: {
            webSearch: 'auto', fetchPage: 'auto', getDateTime: 'auto', math: 'auto',
            readFile: 'confirm', writeFile: 'confirm', listDirectory: 'confirm',
            findFiles: 'confirm', deleteFile: 'confirm',
            runCode: 'disabled', runShell: 'disabled'
        }
    };

    async function loadAgentConfig() {
        try {
            const resp = await fetch(`${PROXY_BASE}/api/agent/config`);
            if (resp.ok) agentConfig = await resp.json();
        } catch {}
        renderAgentSettings();
    }

    function renderAgentSettings() {
        // Step chunk + compute budget controls
        const slider = document.getElementById('agentMaxStepsSlider');
        const sliderVal = document.getElementById('agentMaxStepsValue');
        const computeSlider = document.getElementById('agentMaxComputeStepsSlider');
        const computeSliderVal = document.getElementById('agentMaxComputeStepsValue');
        const executionPolicySelect = document.getElementById('agentExecutionPolicySelect');
        const yoloToggle = document.getElementById('agentYoloSettingsToggle');
        if (slider) { slider.value = agentConfig.maxSteps; }
        if (sliderVal) sliderVal.textContent = agentConfig.maxSteps;
        if (computeSlider) { computeSlider.value = agentConfig.maxComputeSteps; }
        if (computeSliderVal) computeSliderVal.textContent = agentConfig.maxComputeSteps;
        if (executionPolicySelect) executionPolicySelect.value = agentConfig.executionPolicy || 'run_until_blocked';
        if (yoloToggle) yoloToggle.checked = !!agentYoloMode;
        const timeoutInputs = {
            agentModelConnectionTimeoutInput: agentConfig.modelTimeouts?.connectionMs,
            agentModelFirstTokenTimeoutInput: agentConfig.modelTimeouts?.firstTokenMs,
            agentModelInactivityTimeoutInput: agentConfig.modelTimeouts?.inactivityMs,
            agentModelMaxStepTimeoutInput: agentConfig.modelTimeouts?.maxStepMs,
            agentRunShellTimeoutInput: agentConfig.toolTimeouts?.runShellMs,
            agentRunCodeJsTimeoutInput: agentConfig.toolTimeouts?.runCodeJsMs,
            agentRunCodePythonTimeoutInput: agentConfig.toolTimeouts?.runCodePythonMs,
        };
        for (const [id, value] of Object.entries(timeoutInputs)) {
            const input = document.getElementById(id);
            if (input && value != null) input.value = value;
        }

        // Tool permissions
        const permContainer = document.getElementById('agentToolPermissions');
        if (permContainer) {
            permContainer.innerHTML = '';
            const perms = agentConfig.toolPermissions || {};
            for (const [tool, perm] of Object.entries(perms)) {
                const row = document.createElement('div');
                row.style.cssText = 'display:flex;align-items:center;gap:8px;';
                const label = document.createElement('span');
                label.style.cssText = 'flex:1;font-size:var(--font-size-sm);color:var(--text-secondary)';
                label.textContent = TOOL_LABELS[tool] || tool;
                const sel = document.createElement('select');
                sel.className = 'settings-select';
                sel.dataset.tool = tool;
                sel.style.cssText = 'width:100px;font-size:var(--font-size-xs)';
                ['auto', 'confirm', 'disabled'].forEach(v => {
                    const opt = document.createElement('option');
                    opt.value = v;
                    opt.textContent = v;
                    if (v === perm) opt.selected = true;
                    sel.appendChild(opt);
                });
                // runShell is always min 'confirm'
                if (tool === 'runShell' && perm === 'auto') sel.value = 'confirm';
                row.append(label, sel);
                permContainer.appendChild(row);
            }
        }

        // Allowed dirs list
        renderPathList('agentAllowedDirsList', agentConfig.allowedDirs || [], 'allowedDir');
        // Blocked paths list
        renderPathList('agentBlockedPathsList', agentConfig.blockedPaths || [], 'blockedPath');
    }

    function renderPathList(containerId, items, type) {
        const container = document.getElementById(containerId);
        if (!container) return;
        container.innerHTML = '';
        items.forEach((p, i) => {
            const row = document.createElement('div');
            row.style.cssText = 'display:flex;align-items:center;gap:6px;';
            const span = document.createElement('span');
            span.style.cssText = 'flex:1;font-size:var(--font-size-xs);color:var(--text-secondary);word-break:break-all;';
            span.textContent = p;
            const removeBtn = document.createElement('button');
            removeBtn.className = 'modal-button secondary';
            removeBtn.style.cssText = 'padding:2px 8px;font-size:var(--font-size-xs)';
            removeBtn.textContent = '✕';
            removeBtn.addEventListener('click', () => {
                if (type === 'allowedDir') agentConfig.allowedDirs.splice(i, 1);
                else agentConfig.blockedPaths.splice(i, 1);
                renderAgentSettings();
            });
            row.append(span, removeBtn);
            container.appendChild(row);
        });
    }

    async function saveAgentConfig() {
        // Collect tool permissions from selects
        const perms = {};
        document.querySelectorAll('#agentToolPermissions select[data-tool]').forEach(sel => {
            perms[sel.dataset.tool] = sel.value;
        });
        agentConfig.toolPermissions = perms;

        const slider = document.getElementById('agentMaxStepsSlider');
        if (slider) agentConfig.maxSteps = parseInt(slider.value, 10);
        const computeSlider = document.getElementById('agentMaxComputeStepsSlider');
        if (computeSlider) agentConfig.maxComputeSteps = parseInt(computeSlider.value, 10);
        const executionPolicySelect = document.getElementById('agentExecutionPolicySelect');
        if (executionPolicySelect) agentConfig.executionPolicy = executionPolicySelect.value;
        const yoloToggle = document.getElementById('agentYoloSettingsToggle');
        if (yoloToggle) setAgentYoloMode(yoloToggle.checked);
        const readTimeoutInput = (id, fallback) => {
            const el = document.getElementById(id);
            const value = parseInt(el?.value, 10);
            return Number.isFinite(value) && value > 0 ? value : fallback;
        };
        agentConfig.modelTimeouts = {
            connectionMs: readTimeoutInput('agentModelConnectionTimeoutInput', agentConfig.modelTimeouts?.connectionMs || 10000),
            firstTokenMs: readTimeoutInput('agentModelFirstTokenTimeoutInput', agentConfig.modelTimeouts?.firstTokenMs || 120000),
            inactivityMs: readTimeoutInput('agentModelInactivityTimeoutInput', agentConfig.modelTimeouts?.inactivityMs || 60000),
            maxStepMs: readTimeoutInput('agentModelMaxStepTimeoutInput', agentConfig.modelTimeouts?.maxStepMs || 300000),
        };
        agentConfig.toolTimeouts = {
            runShellMs: readTimeoutInput('agentRunShellTimeoutInput', agentConfig.toolTimeouts?.runShellMs || 120000),
            runCodeJsMs: readTimeoutInput('agentRunCodeJsTimeoutInput', agentConfig.toolTimeouts?.runCodeJsMs || 10000),
            runCodePythonMs: readTimeoutInput('agentRunCodePythonTimeoutInput', agentConfig.toolTimeouts?.runCodePythonMs || 60000),
        };

        const statusEl = document.getElementById('agentConfigStatus');
        try {
            const resp = await fetch(`${PROXY_BASE}/api/agent/config`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(agentConfig)
            });
            if (resp.ok && statusEl) {
                statusEl.textContent = 'Saved';
                setTimeout(() => { if (statusEl) statusEl.textContent = ''; }, 2000);
            }
        } catch (e) {
            if (statusEl) statusEl.textContent = 'Error saving';
        }
    }

    function initAgentSettings() {
        const agentSectionToggle = document.getElementById('agentSectionToggle');
        if (agentSectionToggle) {
            agentSectionToggle.addEventListener('click', () => {
                toggleSection('agentSectionToggle', 'agentSectionBody');
                const body = document.getElementById('agentSectionBody');
                if (body && body.classList.contains('expanded')) loadAgentConfig();
            });
        }

        const slider = document.getElementById('agentMaxStepsSlider');
        const sliderVal = document.getElementById('agentMaxStepsValue');
        const computeSlider = document.getElementById('agentMaxComputeStepsSlider');
        const computeSliderVal = document.getElementById('agentMaxComputeStepsValue');
        if (slider && sliderVal) {
            slider.addEventListener('input', () => { sliderVal.textContent = slider.value; });
        }
        if (computeSlider && computeSliderVal) {
            computeSlider.addEventListener('input', () => { computeSliderVal.textContent = computeSlider.value; });
        }

        const saveBtn = document.getElementById('saveAgentConfig');
        if (saveBtn) saveBtn.addEventListener('click', saveAgentConfig);

        const yoloToggle = document.getElementById('agentYoloSettingsToggle');
        if (yoloToggle) {
            yoloToggle.addEventListener('change', (e) => {
                if (e.target.checked) {
                    const approved = confirm('Enable YOLO mode by default?\n\nThis skips plan approval and tool permission prompts for agent runs. The agent may edit files and run commands without asking again. Blocked paths, disabled tools, allowed-directory limits, and workspace boundaries still apply.');
                    if (!approved) {
                        e.target.checked = false;
                        return;
                    }
                }
                setAgentYoloMode(e.target.checked);
            });
        }

        const addDirBtn = document.getElementById('agentAddAllowedDir');
        if (addDirBtn) {
            addDirBtn.addEventListener('click', () => {
                const inp = document.getElementById('agentNewAllowedDir');
                if (inp && inp.value.trim()) {
                    agentConfig.allowedDirs.push(inp.value.trim());
                    inp.value = '';
                    renderAgentSettings();
                }
            });
        }

        const addBlockedBtn = document.getElementById('agentAddBlockedPath');
        if (addBlockedBtn) {
            addBlockedBtn.addEventListener('click', () => {
                const inp = document.getElementById('agentNewBlockedPath');
                if (inp && inp.value.trim()) {
                    agentConfig.blockedPaths.push(inp.value.trim());
                    inp.value = '';
                    renderAgentSettings();
                }
            });
        }
    }

    initAgentSettings();

    // ===== Memory Settings & Management =====

    const MEMORY_AUTO_INJECT_KEY = 'memoryAutoInject';
    const MEMORY_AUTO_EXTRACT_KEY = 'memoryAutoExtract';
    let memoryAutoExtract = false;
    let _allMemories = []; // cached list for filtering
    let _editingMemoryId = null;

    async function saveMemoryRecord(payload) {
        const response = await fetch(`${PROXY_BASE}/api/memory`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || 'Failed to save memory.');
        return data;
    }

    // Fire-and-forget: ask the model to extract memorable facts from a completed exchange
    async function triggerMemoryExtraction(userMessage, assistantMessage, model, backend, conversationId) {
        if (!userMessage || !assistantMessage) return;
        if (!model) return;
        fetch(`${PROXY_BASE}/api/memory/extract`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                userMessage,
                assistantMessage,
                model,
                backend,
                conversationId,
            })
        })
        .then(r => r.json())
        .then(async data => {
            const candidates = Array.isArray(data.candidates) ? data.candidates : [];
            if (!candidates.length) return;
            let saved = 0;
            for (const candidate of candidates) {
                try {
                    await saveMemoryRecord({ ...candidate, reviewed: true });
                    saved += 1;
                } catch (err) {
                    console.warn('[Memory] Auto-save candidate skipped:', err.message);
                }
            }
            if (saved > 0) {
                console.log(`[Memory] Auto-saved ${saved} extracted fact(s).`);
                loadMemoryStatus();
            }
        })
        .catch(err => console.warn('[Memory] Extraction request failed:', err.message));
    }

    function formatMemoryTimestamp(ts) {
        if (!ts) return 'Unknown time';
        const d = new Date(ts);
        return `${d.toLocaleDateString()} ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    }

    function renderMemoryReviewQueue() {
        const panel = document.getElementById('memoryReviewPanel');
        const list = document.getElementById('memoryReviewList');
        if (!panel || !list) return;
        panel.style.display = 'none';
        list.innerHTML = '';
    }

    function addMemoryUsageToMessage(messageDiv, usedMemories = []) {
        if (!messageDiv || !Array.isArray(usedMemories) || !usedMemories.length) return;
        const existing = messageDiv.querySelector('.memory-used-card');
        if (existing) existing.remove();

        const card = document.createElement('div');
        card.className = 'memory-used-card';
        const title = document.createElement('div');
        title.className = 'memory-used-title';
        title.textContent = 'Used memory';
        card.appendChild(title);

        const list = document.createElement('div');
        list.className = 'memory-used-list';
        usedMemories.slice(0, 3).forEach(mem => {
            const item = document.createElement('div');
            item.className = 'memory-used-item';
            const meta = [mem.sourceType || mem.source, mem.extractionMode, mem.score != null ? `score ${mem.score.toFixed(2)}` : null]
                .filter(Boolean).join(' · ');
            item.textContent = `${mem.text}${meta ? ` (${meta})` : ''}`;
            list.appendChild(item);
        });
        card.appendChild(list);
        messageDiv.appendChild(card);
    }

    async function loadMemoryStatus() {
        const badge = document.getElementById('memoryStatusBadge');
        if (!badge) return;
        try {
            const r = await fetch(`${PROXY_BASE}/api/memory/status`);
            const s = await r.json();
            if (s.available) {
                badge.textContent = `✓ nomic-embed-text ready · ${s.count} memories`;
                badge.className = 'memory-status-badge ok';
            } else {
                badge.textContent = s.reason || 'nomic-embed-text not found';
                badge.className = 'memory-status-badge warn';
            }
        } catch {
            badge.textContent = 'Proxy unreachable';
            badge.className = 'memory-status-badge warn';
        }
    }

    async function openMemoryModal() {
        const modal = document.getElementById('memoryModal');
        if (!modal) return;
        closeSettingsModal();
        modal.classList.add('active');
        renderMemoryReviewQueue();
        await refreshMemoryList();
    }

    function closeMemoryModal() {
        const modal = document.getElementById('memoryModal');
        if (modal) modal.classList.remove('active');
    }

    async function refreshMemoryList(filter = '') {
        const listEl = document.getElementById('memoryList');
        const countEl = document.getElementById('memoryCountLabel');
        if (!listEl) return;

        try {
            const r = await fetch(`${PROXY_BASE}/api/memory`);
            _allMemories = await r.json();
        } catch {
            listEl.innerHTML = '<div class="memory-empty">Failed to load memories.</div>';
            return;
        }

        const query = filter.trim();
        let shown = _allMemories;
        if (query) {
            try {
                const r = await fetch(`${PROXY_BASE}/api/memory/search?q=${encodeURIComponent(query)}&limit=12`);
                shown = await r.json();
            } catch {
                shown = _allMemories.filter(m => m.text.toLowerCase().includes(query.toLowerCase()));
            }
        }

        if (countEl) countEl.textContent = `${_allMemories.length} stored${query ? ` · ${shown.length} semantic matches` : ''}`;

        if (shown.length === 0) {
            listEl.innerHTML = `<div class="memory-empty">${_allMemories.length === 0 ? 'No memories yet.' : 'No semantic matches.'}</div>`;
            return;
        }

        listEl.innerHTML = '';
        for (const mem of shown) {
            const item = document.createElement('div');
            item.className = 'memory-item';

            const textPart = document.createElement('div');
            textPart.className = 'memory-item-text';
            const textValue = document.createElement('div');
            textValue.textContent = mem.text;
            textPart.appendChild(textValue);

            const meta = document.createElement('span');
            meta.className = 'memory-item-meta';
            const metaBits = [formatMemoryTimestamp(mem.createdAt || mem.timestamp)];
            if (mem.sourceType || mem.source) metaBits.push(mem.sourceType || mem.source);
            if (mem.extractionMode) metaBits.push(mem.extractionMode);
            if (mem.score != null) metaBits.push(`score ${mem.score.toFixed(2)}`);
            if (mem.conversationId) metaBits.push('conversation-linked');
            meta.textContent = metaBits.join(' · ');
            textPart.appendChild(meta);

            const tags = document.createElement('div');
            tags.className = 'memory-item-tags';
            [mem.origin?.backend, mem.origin?.model, mem.messageId ? 'message-linked' : null].filter(Boolean).forEach(tag => {
                const el = document.createElement('span');
                el.className = 'memory-tag';
                el.textContent = String(tag);
                tags.appendChild(el);
            });
            if (tags.childNodes.length) textPart.appendChild(tags);

            const actions = document.createElement('div');
            actions.className = 'memory-item-actions';

            const editBtn = document.createElement('button');
            editBtn.className = 'memory-item-btn';
            editBtn.textContent = _editingMemoryId === mem.id ? 'Save' : 'Edit';
            editBtn.addEventListener('click', async () => {
                if (_editingMemoryId !== mem.id) {
                    _editingMemoryId = mem.id;
                    await refreshMemoryList(document.getElementById('memorySearchInput')?.value || '');
                    return;
                }

                const textarea = item.querySelector('textarea');
                const text = textarea?.value.trim();
                if (!text) return;
                try {
                    await fetch(`${PROXY_BASE}/api/memory/${encodeURIComponent(mem.id)}`, {
                        method: 'PATCH',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ text, reviewed: true })
                    });
                    _editingMemoryId = null;
                    await refreshMemoryList(document.getElementById('memorySearchInput')?.value || '');
                } catch { /* ignore */ }
            });
            actions.appendChild(editBtn);

            if (_editingMemoryId === mem.id) {
                const textarea = document.createElement('textarea');
                textarea.value = mem.text;
                textPart.replaceChild(textarea, textValue);

                const cancelBtn = document.createElement('button');
                cancelBtn.className = 'memory-item-btn';
                cancelBtn.textContent = 'Cancel';
                cancelBtn.addEventListener('click', async () => {
                    _editingMemoryId = null;
                    await refreshMemoryList(document.getElementById('memorySearchInput')?.value || '');
                });
                actions.appendChild(cancelBtn);
            }

            const delBtn = document.createElement('button');
            delBtn.className = 'memory-item-btn';
            delBtn.title = 'Delete memory';
            delBtn.textContent = 'Delete';
            delBtn.addEventListener('click', async () => {
                try {
                    await fetch(`${PROXY_BASE}/api/memory/${encodeURIComponent(mem.id)}`, { method: 'DELETE' });
                    await refreshMemoryList(document.getElementById('memorySearchInput')?.value || '');
                    loadMemoryStatus();
                } catch { /* ignore */ }
            });
            actions.appendChild(delBtn);

            item.appendChild(textPart);
            item.appendChild(actions);
            listEl.appendChild(item);
        }
    }

    function initMemorySettings() {
        const toggle = document.getElementById('memorySectionToggle');
        if (toggle) {
            toggle.addEventListener('click', () => {
                toggleSection('memorySectionToggle', 'memorySectionBody');
                const body = document.getElementById('memorySectionBody');
                if (body && body.classList.contains('expanded')) loadMemoryStatus();
            });
        }

        // Auto-inject preference
        const autoInjectCb = document.getElementById('memoryAutoInjectToggle');
        if (autoInjectCb) {
            chrome.storage.local.get([MEMORY_AUTO_INJECT_KEY], r => {
                const saved = r[MEMORY_AUTO_INJECT_KEY] ?? false;
                autoInjectCb.checked = saved;
                if (saved && !memoryEnabled) {
                    setChatMemoryEnabled(true, { persist: false });
                }
            });
            autoInjectCb.addEventListener('change', () => {
                const checked = autoInjectCb.checked;
                chrome.storage.local.set({ [MEMORY_AUTO_INJECT_KEY]: checked });
                setChatMemoryEnabled(checked);
            });
        }

        // Auto-extract preference
        const autoExtractCb = document.getElementById('memoryAutoExtractToggle');
        if (autoExtractCb) {
            chrome.storage.local.get([MEMORY_AUTO_EXTRACT_KEY], r => {
                const saved = r[MEMORY_AUTO_EXTRACT_KEY] ?? false;
                autoExtractCb.checked = saved;
                memoryAutoExtract = saved;
            });
            autoExtractCb.addEventListener('change', () => {
                memoryAutoExtract = autoExtractCb.checked;
                chrome.storage.local.set({ [MEMORY_AUTO_EXTRACT_KEY]: memoryAutoExtract });
            });
        }

        // Open memory manager button
        const openBtn = document.getElementById('openMemoryManager');
        if (openBtn) openBtn.addEventListener('click', openMemoryModal);

        // Memory modal wiring
        const closeBtn = document.getElementById('closeMemoryModal');
        if (closeBtn) closeBtn.addEventListener('click', closeMemoryModal);

        const memoryModal = document.getElementById('memoryModal');
        if (memoryModal) {
            memoryModal.addEventListener('click', e => {
                if (e.target === memoryModal) closeMemoryModal();
            });
        }

        // Add memory
        const addBtn = document.getElementById('memoryAddBtn');
        const addInput = document.getElementById('memoryAddInput');
        if (addBtn && addInput) {
            addBtn.addEventListener('click', async () => {
                const text = addInput.value.trim();
                if (!text) return;
                addBtn.disabled = true;
                try {
                    await fetch(`${PROXY_BASE}/api/memory`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ text, source: 'manual' })
                    });
                    addInput.value = '';
                    await refreshMemoryList(document.getElementById('memorySearchInput')?.value || '');
                    loadMemoryStatus();
                } catch { /* ignore */ } finally {
                    addBtn.disabled = false;
                }
            });
            addInput.addEventListener('keydown', e => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) addBtn.click();
            });
        }

        // Search/filter
        const searchInput = document.getElementById('memorySearchInput');
        if (searchInput) {
            searchInput.addEventListener('input', () => {
                refreshMemoryList(searchInput.value);
            });
        }

        // Clear all
        const clearBtn = document.getElementById('memoryClearAllBtn');
        if (clearBtn) {
            clearBtn.addEventListener('click', async () => {
                if (!confirm('Delete all memories? This cannot be undone.')) return;
                try {
                    await fetch(`${PROXY_BASE}/api/memory/all`, { method: 'DELETE' });
                    await refreshMemoryList('');
                    loadMemoryStatus();
                } catch { /* ignore */ }
            });
        }

        const dedupeBtn = document.getElementById('memoryDedupeBtn');
        if (dedupeBtn) {
            dedupeBtn.addEventListener('click', async () => {
                dedupeBtn.disabled = true;
                const countEl = document.getElementById('memoryCountLabel');
                const previous = countEl?.textContent || '';
                if (countEl) countEl.textContent = 'Cleaning up similar memories...';
                try {
                    const response = await fetch(`${PROXY_BASE}/api/memory/dedupe`, { method: 'POST' });
                    const result = await response.json();
                    await refreshMemoryList(document.getElementById('memorySearchInput')?.value || '');
                    loadMemoryStatus();
                    if (countEl) {
                        countEl.textContent = `Cleaned up ${result.removed || 0} duplicates${result.updated ? ` · normalized ${result.updated}` : ''}`;
                        setTimeout(() => {
                            if (countEl) countEl.textContent = previous || countEl.textContent;
                            refreshMemoryList(document.getElementById('memorySearchInput')?.value || '');
                        }, 2500);
                    }
                } catch {
                    if (countEl) countEl.textContent = 'Cleanup failed';
                } finally {
                    dedupeBtn.disabled = false;
                }
            });
        }

        const junkCleanupBtn = document.getElementById('memoryJunkCleanupBtn');
        if (junkCleanupBtn) {
            junkCleanupBtn.addEventListener('click', async () => {
                if (!confirm('Remove obvious junk memories like app-feature facts and prompt-template leftovers?')) return;
                junkCleanupBtn.disabled = true;
                const countEl = document.getElementById('memoryCountLabel');
                const previous = countEl?.textContent || '';
                if (countEl) countEl.textContent = 'Removing junk memories...';
                try {
                    const response = await fetch(`${PROXY_BASE}/api/memory/cleanup-junk`, { method: 'POST' });
                    const result = await response.json();
                    await refreshMemoryList(document.getElementById('memorySearchInput')?.value || '');
                    loadMemoryStatus();
                    if (countEl) {
                        countEl.textContent = `Removed ${result.removedCount || 0} junk memories`;
                        setTimeout(() => {
                            if (countEl) countEl.textContent = previous || countEl.textContent;
                            refreshMemoryList(document.getElementById('memorySearchInput')?.value || '');
                        }, 2500);
                    }
                } catch {
                    if (countEl) countEl.textContent = 'Junk cleanup failed';
                } finally {
                    junkCleanupBtn.disabled = false;
                }
            });
        }
    }

    initMemorySettings();

    // ===== API Keys Settings =====

    function updateApiKeyBadges(tavilyOk, exaOk) {
        const tavilyEl = document.getElementById('tavilyKeyStatus');
        const exaEl    = document.getElementById('exaKeyStatus');
        if (tavilyEl) {
            tavilyEl.textContent = tavilyOk ? '✓ Configured — web search enabled' : 'Not set — web search unavailable';
            tavilyEl.style.color = tavilyOk ? 'var(--success, #4caf50)' : 'var(--text-muted)';
        }
        if (exaEl) {
            exaEl.textContent = exaOk ? '✓ Configured — deep research enabled' : 'Not set — deep research unavailable';
            exaEl.style.color = exaOk ? 'var(--success, #4caf50)' : 'var(--text-muted)';
        }
    }

    async function loadApiKeys() {
        const tavilyKey = await window.electronAPI.store.get('tavilyApiKey', '');
        const exaKey    = await window.electronAPI.store.get('exaApiKey', '');
        const tavilyInput = document.getElementById('tavilyApiKeyInput');
        const exaInput    = document.getElementById('exaApiKeyInput');
        if (tavilyInput) tavilyInput.value = tavilyKey || '';
        if (exaInput)    exaInput.value    = exaKey    || '';
        updateApiKeyBadges(!!tavilyKey, !!exaKey);
    }

    async function saveApiKeys() {
        const tavilyKey = (document.getElementById('tavilyApiKeyInput')?.value || '').trim();
        const exaKey    = (document.getElementById('exaApiKeyInput')?.value    || '').trim();
        const statusEl  = document.getElementById('apiKeysStatus');
        try {
            await window.electronAPI.store.set('tavilyApiKey', tavilyKey);
            await window.electronAPI.store.set('exaApiKey',    exaKey);
            await fetch(`${PROXY_BASE}/api/keys`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ tavilyApiKey: tavilyKey, exaApiKey: exaKey })
            });
            updateApiKeyBadges(!!tavilyKey, !!exaKey);
            if (statusEl) { statusEl.textContent = 'Saved'; setTimeout(() => { if (statusEl) statusEl.textContent = ''; }, 2000); }
        } catch {
            if (statusEl) statusEl.textContent = 'Error saving';
        }
    }

    function initApiKeysSection() {
        const toggle = document.getElementById('apiKeysSectionToggle');
        if (toggle) {
            toggle.addEventListener('click', () => {
                toggleSection('apiKeysSectionToggle', 'apiKeysSectionBody');
                const body = document.getElementById('apiKeysSectionBody');
                if (body && body.classList.contains('expanded')) loadApiKeys();
            });
        }

        // Show/hide toggles for each key field
        [['tavilyKeyToggle', 'tavilyApiKeyInput'], ['exaKeyToggle', 'exaApiKeyInput']].forEach(([btnId, inputId]) => {
            const btn = document.getElementById(btnId);
            const inp = document.getElementById(inputId);
            if (btn && inp) {
                btn.addEventListener('click', () => {
                    const show = inp.type === 'password';
                    inp.type = show ? 'text' : 'password';
                    btn.innerHTML = show ? '<i data-lucide="eye-off"></i>' : '<i data-lucide="eye"></i>';
                    lucide.createIcons({ nodes: [btn] });
                });
            }
        });

        // External links (open in system browser)
        document.getElementById('tavilyKeyLink')?.addEventListener('click', () => window.open('https://tavily.com'));
        document.getElementById('exaKeyLink')?.addEventListener('click',    () => window.open('https://exa.ai'));

        document.getElementById('saveApiKeysButton')?.addEventListener('click', saveApiKeys);
        document.getElementById('clearApiKeysButton')?.addEventListener('click', async () => {
            const tavilyInput = document.getElementById('tavilyApiKeyInput');
            const exaInput    = document.getElementById('exaApiKeyInput');
            if (tavilyInput) tavilyInput.value = '';
            if (exaInput)    exaInput.value    = '';
            await saveApiKeys();
        });
    }

    initApiKeysSection();

    // Slash command popup: close when input loses focus (unless clicking popup itself)
    messageInput.addEventListener('blur', () => {
        setTimeout(hideSlashPopup, 150);
    });

    // Init slash commands and skills settings sections
    initSlashCommandsSettings();
    initSkillsSettings();

    // Init settings sidebar navigation
    initSettingsSidebar();

    // Persona preset event listeners
    const personaSectionToggle = document.getElementById('personaSectionToggle');
    if (personaSectionToggle) {
        personaSectionToggle.addEventListener('click', togglePersonaSection);
    }

    const addNewPresetButton = document.getElementById('addNewPresetButton');
    if (addNewPresetButton) {
        addNewPresetButton.addEventListener('click', showNewPresetForm);
    }

    const saveNewPresetButton = document.getElementById('saveNewPresetButton');
    if (saveNewPresetButton) {
        saveNewPresetButton.addEventListener('click', saveNewPersonaPreset);
    }

    const cancelNewPresetButton = document.getElementById('cancelNewPresetButton');
    if (cancelNewPresetButton) {
        cancelNewPresetButton.addEventListener('click', hideNewPresetForm);
    }

    // Clear context modal event listeners
    if (closeClearContextModalButton) {
        closeClearContextModalButton.addEventListener('click', closeClearContextModal);
    }

    if (cancelClearContextButton) {
        cancelClearContextButton.addEventListener('click', closeClearContextModal);
    }

    if (confirmClearContextButton) {
        confirmClearContextButton.addEventListener('click', clearContextKeepingSystemPrompt);
    }

    // Close modals on backdrop click
    if (settingsModal) {
        settingsModal.addEventListener('click', (e) => {
            if (e.target === settingsModal) closeSettingsModal();
        });
    }

    if (clearContextModal) {
        clearContextModal.addEventListener('click', (e) => {
            if (e.target === clearContextModal) closeClearContextModal();
        });
    }

    // Keyboard shortcuts
    document.addEventListener('keydown', (e) => {
        const inInput = document.activeElement === messageInput || document.activeElement === systemPromptInput;
        const anyModalOpen = (settingsModal && settingsModal.classList.contains('active')) ||
                             (clearContextModal && clearContextModal.classList.contains('active')) ||
                             (shortcutsModal && shortcutsModal.classList.contains('active'));

        // Escape: close modals or abort generation
        if (e.key === 'Escape') {
            if (settingsModal && settingsModal.classList.contains('active')) { closeSettingsModal(); return; }
            if (clearContextModal && clearContextModal.classList.contains('active')) { closeClearContextModal(); return; }
            if (shortcutsModal && shortcutsModal.classList.contains('active')) { closeShortcutsModal(); return; }
            if (dashboardModal && dashboardModal.classList.contains('active')) { closeDashboardModal(); return; }
            if (isStreaming) stopGeneration();
            return;
        }

        // Ctrl+H — show shortcuts panel (fires even when a modal is open so user can always find help)
        if (e.key.toLowerCase() === 'h' && e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey) {
            e.preventDefault();
            shortcutsModal && shortcutsModal.classList.contains('active') ? closeShortcutsModal() : openShortcutsModal();
            return;
        }

        // Don't fire shortcuts when a modal is open or user is in system prompt textarea
        if (anyModalOpen || document.activeElement === systemPromptInput) return;

        // ── Alt shortcuts (keys that conflict with critical Ctrl bindings) ────────
        // Alt+V  — voice input  (Ctrl+V = paste)
        if (e.key.toLowerCase() === 'v' && e.altKey && !e.ctrlKey && !e.shiftKey && !e.metaKey) {
            e.preventDefault();
            if (micButton && micButton.style.display !== 'none') micButton.click();
        }
        // Alt+W  — web search  (Ctrl+W = close window)
        if (e.key.toLowerCase() === 'w' && e.altKey && !e.ctrlKey && !e.shiftKey && !e.metaKey) {
            e.preventDefault();
            if (chatWorkflowMode === 'agent') {
                setAgentResearchMode(agentResearchMode === 'web' ? 'off' : 'web');
            } else {
                webSearchButton.click();
            }
        }
        // Alt+R  — deep research  (Ctrl+R = read aloud, already taken)
        if (e.key.toLowerCase() === 'r' && e.altKey && !e.ctrlKey && !e.shiftKey && !e.metaKey) {
            e.preventDefault();
            if (chatWorkflowMode === 'agent') {
                setAgentResearchMode(agentResearchMode === 'deep' ? 'off' : 'deep');
            } else {
                deepResearchButton.click();
            }
        }
        // Alt+A  — Agent workflow  (Ctrl+A = select all)
        if (e.key.toLowerCase() === 'a' && e.altKey && !e.ctrlKey && !e.shiftKey && !e.metaKey) {
            e.preventDefault();
            agentModeButton.click();
        }

        // ── Ctrl shortcuts ────────────────────────────────────────────────────────
        if (e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey) {
            switch (e.key.toLowerCase()) {
                case 'n': {                                         // Ctrl+N — new chat
                    e.preventDefault();
                    startNewConversation(currentModelName);
                    break;
                }
                case 'i': {                                         // Ctrl+I — add file
                    e.preventDefault();
                    if (fileButton && fileButton.style.display !== 'none') fileInput && fileInput.click();
                    break;
                }
                case 'm': {                                         // Ctrl+M — toggle memory
                    e.preventDefault();
                    if (chatWorkflowMode === 'agent') {
                        setAgentMemoryMode(agentMemoryMode === 'off' ? 'inject' : 'off');
                    } else if (memoryButton) {
                        memoryButton.click();
                    }
                    break;
                }
                case 'd': {                                         // Ctrl+D — delete conversation
                    e.preventDefault();
                    (async () => {
                        const modelData = await loadModelChatState(currentModelName);
                        if (modelData.activeConversationId) {
                            handleDeleteConversation(currentModelName, modelData.activeConversationId);
                        }
                    })();
                    break;
                }
                case 'r': {                                         // Ctrl+R — read last response aloud
                    e.preventDefault();
                    const botMessages = chatContainer.querySelectorAll('.bot-message');
                    const lastBot = botMessages[botMessages.length - 1];
                    if (lastBot) {
                        const ttsBtn = lastBot.querySelector('.tts-button');
                        const textDiv = lastBot.querySelector('.message-text-content');
                        if (ttsBtn && textDiv) speakText(textDiv, ttsBtn);
                    }
                    break;
                }
            }
        }
    });

    // Shortcuts modal event listeners
    if (closeShortcutsModalButton) {
        closeShortcutsModalButton.addEventListener('click', closeShortcutsModal);
    }
    if (shortcutsModal) {
        shortcutsModal.addEventListener('click', (e) => {
            if (e.target === shortcutsModal) closeShortcutsModal();
        });
    }
    const openShortcutsFromSettings = document.getElementById('openShortcutsFromSettings');
    if (openShortcutsFromSettings) {
        openShortcutsFromSettings.addEventListener('click', () => {
            closeSettingsModal();
            openShortcutsModal();
        });
    }

    // File upload event listeners
    if (fileButton && fileInput) {
        fileButton.addEventListener('click', () => {
            fileInput.click();
        });

        fileInput.addEventListener('change', (e) => {
            if (e.target.files && e.target.files.length > 0) {
                handleFileUpload(Array.from(e.target.files));
                e.target.value = ''; // Clear the input so the same file can be selected again
            }
        });
    }

    // Drag and drop functionality
    document.addEventListener('dragover', (e) => {
        e.preventDefault();
        dragDropOverlay.classList.add('active');
    });

    document.addEventListener('dragleave', (e) => {
        if (!e.relatedTarget || !document.contains(e.relatedTarget)) {
            dragDropOverlay.classList.remove('active');
        }
    });

    document.addEventListener('drop', (e) => {
        e.preventDefault();
        dragDropOverlay.classList.remove('active');

        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
            // Accept all valid files (images and text documents)
            handleFileUpload(Array.from(e.dataTransfer.files));
        }
    });

    // Clipboard paste — images (screenshots etc.) land in the preview, text pastes normally
    messageInput.addEventListener('paste', async (e) => {
        const items = Array.from(e.clipboardData?.items || []);
        const imageItems = items.filter(item => item.kind === 'file' && item.type.startsWith('image/'));
        if (imageItems.length === 0) return; // let default text paste through
        e.preventDefault();
        const files = imageItems.map(item => {
            const blob = item.getAsFile();
            const ext = item.type === 'image/jpeg' ? 'jpg' : 'png';
            return new File([blob], `clipboard-${Date.now()}.${ext}`, { type: item.type });
        });
        await handleFileUpload(files);
    });

    modelSwitcherButton.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (modelSwitcherDropdown.style.display === 'block') {
            modelSwitcherDropdown.style.display = 'none';
        } else {
            const models = await fetchAvailableModels();
            populateModelDropdown(models, currentModelName);
            modelSwitcherDropdown.style.display = 'block';
        }
    });

    document.addEventListener('click', async (e) => {
        const link = e.target instanceof Element ? e.target.closest('a[href]') : null;
        if (!link) return;

        const rawHref = link.getAttribute('href');
        if (!rawHref || rawHref.startsWith('#')) return;

        let resolvedUrl;
        try {
            resolvedUrl = new URL(rawHref, window.location.href);
        } catch {
            return;
        }

        const isExternalProtocol = ['http:', 'https:', 'mailto:'].includes(resolvedUrl.protocol);
        if (!isExternalProtocol || !window.electronAPI?.openExternal) return;

        e.preventDefault();
        e.stopPropagation();

        try {
            await window.electronAPI.openExternal(resolvedUrl.toString());
        } catch (err) {
            console.warn('[links] Failed to open external URL:', resolvedUrl.toString(), err);
        }
    }, true);

    document.addEventListener('click', (e) => {
        if (!modelSwitcherButton.contains(e.target) && !modelSwitcherDropdown.contains(e.target)) {
            modelSwitcherDropdown.style.display = 'none';
        }
    });

    collapseSidebarButton.addEventListener('click', async () => {
        conversationSidebar.classList.toggle('collapsed');
        const isCollapsed = conversationSidebar.classList.contains('collapsed');
        collapseSidebarButton.innerHTML = isCollapsed ? '&#x2192;' : '&#x2190;'; // Right/Left arrow
        await chrome.storage.local.set({ [sidebarStateKey]: isCollapsed ? 'collapsed' : 'expanded' });
    });

    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
            // Small delay to ensure the page is fully visible before focusing
            setTimeout(() => messageInput.focus(), 100);
        }
    });

    window.addEventListener('pagehide', () => {
        pageClosing = true;
        stopServerStatusPoll();
        stopKokoroStatusPoll();
        stopKokoroSpeech();
        if (mediaRecorder && mediaRecorder.state !== 'inactive') {
            mediaRecorder.ondataavailable = null;
            mediaRecorder.onstop = null;
            mediaRecorder.stream.getTracks().forEach(track => track.stop());
        }
        if (currentAbortController) { currentAbortController.abort(); currentAbortController = null; }
        if (typeof speechSynthesis !== 'undefined' && speechSynthesis.speaking) { speechSynthesis.cancel(); }
    }, { once: true });

    // ===== TTS State =====
    // Web Speech API state
    let ttsUtterance = null;
    let isSpeaking = false;
    let availableVoices = [];

    // Kokoro TTS state
    let kokoroAbortController = null;
    let kokoroAudioContext = null;
    let kokoroSources = [];
    let kokoroVoicesCache = null;

    // Load available Web Speech voices
    function loadWebSpeechVoices() {
        availableVoices = speechSynthesis.getVoices();
    }

    if (speechSynthesis.onvoiceschanged !== undefined) {
        speechSynthesis.onvoiceschanged = loadWebSpeechVoices;
    }

    // Get current TTS settings from storage
    async function getTTSSettings() {
        const settings = await chrome.storage.local.get('ttsSettings');
        return settings.ttsSettings || { engine: 'webSpeech', voice: 'Google US English' };
    }

    // ===== Main speak/stop dispatch =====

    async function speakText(textContentDiv, buttonElement) {
        if (isSpeaking) {
            stopSpeaking();
            return;
        }

        if (!kokoroAudioContext || kokoroAudioContext.state === 'closed') {
            kokoroAudioContext = new AudioContext({ sampleRate: 24000 });
        }
        if (kokoroAudioContext.state === 'suspended') {
            kokoroAudioContext.resume().catch(() => {});
        }

        const rawText = textContentDiv.dataset.fullMessage || textContentDiv.textContent || '';
        const cleanText = rawText
            // Strip thinking tags
            .replace(/<think[^>]*>[\s\S]*?<\/think>/gi, '')
            .replace(/<thought[^>]*>[\s\S]*?<\/thought>/gi, '')
            // Strip markdown formatting
            .replace(/```[\s\S]*?```/g, ' code block ')      // fenced code blocks
            .replace(/`([^`]+)`/g, '$1')                      // inline code
            .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')         // images
            .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')          // links → keep text
            .replace(/^#{1,6}\s+/gm, '')                      // headings
            .replace(/(\*\*\*|___)(.*?)\1/g, '$2')            // bold+italic
            .replace(/(\*\*|__)(.*?)\1/g, '$2')               // bold
            .replace(/(\*|_)(.*?)\1/g, '$2')                  // italic
            .replace(/~~(.*?)~~/g, '$1')                      // strikethrough
            .replace(/^\s*[-*+]\s+/gm, '')                    // unordered list markers
            .replace(/^\s*\d+\.\s+/gm, '')                    // ordered list markers
            .replace(/^\s*>\s?/gm, '')                        // blockquotes
            .replace(/^---+$/gm, '')                          // horizontal rules
            .replace(/\|/g, ' ')                              // table pipes
            .replace(/\n{3,}/g, '\n\n')                       // collapse extra newlines
            .trim();

        if (!cleanText) {
            console.log('[TTS] No text to speak');
            return;
        }

        const settings = await getTTSSettings();

        if (settings.engine === 'kokoro') {
            await speakWithKokoro(cleanText, settings.voice, buttonElement);
        } else {
            await speakWithWebSpeech(cleanText, settings.voice, buttonElement);
        }
    }

    function stopSpeaking() {
        isSpeaking = false;

        // Stop Web Speech
        if (speechSynthesis.speaking) {
            speechSynthesis.cancel();
        }
        ttsUtterance = null;

        // Stop Kokoro
        stopKokoroSpeech();

        // Reset all TTS buttons
        document.querySelectorAll('.tts-button.speaking, .tts-button.loading').forEach(btn => {
            resetTTSButton(btn);
        });
    }

    // ===== Web Speech API =====

    async function speakWithWebSpeech(text, voiceId, buttonElement) {
        try {
            setTTSButtonState(buttonElement, 'speaking');

            if (availableVoices.length === 0) {
                loadWebSpeechVoices();
                await new Promise(resolve => setTimeout(resolve, 100));
            }

            const selectedVoice = availableVoices.find(v => v.voiceURI === voiceId) || availableVoices[0];
            console.log(`[TTS] Web Speech with voice: ${selectedVoice?.name || 'default'}`);

            ttsUtterance = new SpeechSynthesisUtterance(text);
            if (selectedVoice) ttsUtterance.voice = selectedVoice;
            ttsUtterance.rate = 1.0;
            ttsUtterance.pitch = 1.0;

            ttsUtterance.onstart = () => {
                isSpeaking = true;
                console.log('[TTS] Started speaking');
            };

            ttsUtterance.onend = () => {
                console.log('[TTS] Finished speaking');
                isSpeaking = false;
                resetTTSButton(buttonElement);
            };

            ttsUtterance.onerror = (event) => {
                if (event.error === 'interrupted') {
                    console.log('[TTS] Speech interrupted');
                } else {
                    console.error('[TTS] Speech error:', event.error);
                }
                isSpeaking = false;
                resetTTSButton(buttonElement);
            };

            isSpeaking = true;
            speechSynthesis.speak(ttsUtterance);
        } catch (error) {
            console.error('[TTS] Error speaking text:', error);
            isSpeaking = false;
            resetTTSButton(buttonElement);
        }
    }

    // ===== Kokoro TTS =====

    async function speakWithKokoro(text, voice, buttonElement) {
        try {
            setTTSButtonState(buttonElement, 'loading');
            isSpeaking = true;

            kokoroAbortController = new AbortController();
            const response = await fetch(`${PROXY_BASE}/api/tts/generate`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ text, voice: voice || undefined }),
                signal: kokoroAbortController.signal
            });

            if (!response.ok) {
                const errData = await response.json().catch(() => ({}));
                if (response.status === 503) {
                    console.log('[TTS] Kokoro model is loading, retrying in 3s...');
                    setTTSButtonState(buttonElement, 'loading');
                    cleanupKokoroAudio();
                    await new Promise(r => setTimeout(r, 3000));
                    if (!isSpeaking) return;
                    return speakWithKokoro(text, voice, buttonElement);
                }
                throw new Error(errData.error || `Server error ${response.status}`);
            }

            const sampleRate = parseInt(response.headers.get('X-Sample-Rate')) || 24000;
            setTTSButtonState(buttonElement, 'speaking');

            const reader = response.body.getReader();
            const chunks = [];
            let totalBytes = 0;

            while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                if (!value || value.length === 0) continue;
                chunks.push(value);
                totalBytes += value.length;
            }

            const usableBytes = totalBytes - (totalBytes % 4);
            if (usableBytes <= 0) {
                throw new Error('No audio data received from Kokoro');
            }

            const combined = new Uint8Array(usableBytes);
            let offset = 0;
            for (const chunk of chunks) {
                const bytesToCopy = Math.min(chunk.length, usableBytes - offset);
                if (bytesToCopy <= 0) break;
                combined.set(chunk.subarray(0, bytesToCopy), offset);
                offset += bytesToCopy;
            }

            const float32 = new Float32Array(combined.buffer, combined.byteOffset, usableBytes / 4);
            const audioBuffer = kokoroAudioContext.createBuffer(1, float32.length, sampleRate);
            audioBuffer.getChannelData(0).set(float32);

            const source = kokoroAudioContext.createBufferSource();
            source.buffer = audioBuffer;
            source.connect(kokoroAudioContext.destination);

            const playbackEnded = new Promise(resolve => {
                source.onended = () => {
                    const idx = kokoroSources.indexOf(source);
                    if (idx !== -1) kokoroSources.splice(idx, 1);
                    resolve();
                };
            });

            kokoroSources.push(source);
            source.start();
            await playbackEnded;

            isSpeaking = false;
            resetTTSButton(buttonElement);
            cleanupKokoroAudio();

        } catch (error) {
            if (error.name === 'AbortError') {
                console.log('[TTS] Kokoro playback aborted');
            } else {
                console.error('[TTS] Kokoro error:', error);
            }
            isSpeaking = false;
            resetTTSButton(buttonElement);
            cleanupKokoroAudio();
        }
    }

    function stopKokoroSpeech() {
        if (kokoroAbortController) {
            kokoroAbortController.abort();
            kokoroAbortController = null;
        }
        kokoroSources.forEach(source => {
            try { source.stop(); } catch (e) { /* already stopped */ }
        });
        kokoroSources = [];
        cleanupKokoroAudio();
    }

    function cleanupKokoroAudio() {
        if (kokoroAudioContext && kokoroAudioContext.state !== 'closed') {
            kokoroAudioContext.close().catch(() => {});
            kokoroAudioContext = null;
        }
    }

    // ===== TTS Button States =====

    function setTTSButtonState(buttonElement, state) {
        if (!buttonElement) return;
        buttonElement.innerHTML = '';
        buttonElement.classList.remove('speaking', 'loading');

        if (state === 'speaking') {
            buttonElement.appendChild(createLucideIcon('volume-x', 16));
            buttonElement.title = 'Stop';
            buttonElement.classList.add('speaking');
        } else if (state === 'loading') {
            buttonElement.appendChild(createLucideIcon('loader', 16));
            buttonElement.title = 'Loading...';
            buttonElement.classList.add('loading');
        }
    }

    function resetTTSButton(buttonElement) {
        if (!buttonElement) return;
        buttonElement.innerHTML = '';
        buttonElement.appendChild(createLucideIcon('audio-lines', 16));
        buttonElement.title = 'Read aloud';
        buttonElement.classList.remove('speaking', 'loading');
    }

    // ===== TTS Settings =====

    let kokoroStatusPollTimer = null;
    let ttsEngineListenersAttached = false;

    async function loadTTSSettings() {
        const settings = await chrome.storage.local.get('ttsSettings');
        const ttsSettings = settings.ttsSettings || { engine: 'webSpeech', voice: 'Google US English' };

        // Set engine radio
        const engineRadio = document.querySelector(`input[name="ttsEngine"][value="${ttsSettings.engine}"]`);
        if (engineRadio) engineRadio.checked = true;

        // Populate voices for the selected engine
        const voiceSelect = document.getElementById('ttsVoiceSelect');
        await populateVoicesForEngine(ttsSettings.engine, voiceSelect, ttsSettings.voice);

        // Show/hide Kokoro status and trigger model load if Kokoro is active
        updateKokoroStatusVisibility(ttsSettings.engine);
        if (ttsSettings.engine === 'kokoro') {
            triggerKokoroModelLoad();
        }

        // Listen for engine toggle changes (guard against duplicate attachments)
        if (!ttsEngineListenersAttached) {
            ttsEngineListenersAttached = true;
            document.querySelectorAll('input[name="ttsEngine"]').forEach(radio => {
                radio.addEventListener('change', async (e) => {
                    const engine = e.target.value;
                    const select = document.getElementById('ttsVoiceSelect');
                    const statusText = document.getElementById('ttsStatusText');
                    await populateVoicesForEngine(engine, select);

                    updateKokoroStatusVisibility(engine);

                    if (engine === 'kokoro') {
                        if (statusText) statusText.textContent = 'Kokoro TTS runs on the proxy server';
                        triggerKokoroModelLoad();
                    } else {
                        stopKokoroStatusPoll();
                        if (statusText) statusText.textContent = 'Click speaker icon on any response to hear it';
                    }
                });
            });
        }

        return ttsSettings;
    }

    function updateKokoroStatusVisibility(engine) {
        const statusEl = document.getElementById('kokoroModelStatus');
        if (statusEl) {
            statusEl.style.display = engine === 'kokoro' ? 'flex' : 'none';
        }
    }

    async function triggerKokoroModelLoad() {
        const statusEl = document.getElementById('kokoroModelStatus');
        const labelEl = document.getElementById('kokoroStatusLabel');
        if (!statusEl || !labelEl) return;

        // First, try to reach the proxy server directly
        try {
            const loadRes = await fetch(`${PROXY_BASE}/api/tts/load`, { method: 'POST' });
            if (loadRes.status === 404) {
                // Server is running but old code — need restart
                setKokoroStatusUI('loading', 'Restarting proxy server...');
                await requestProxyControl('restart');
                return;
            }
            if (!loadRes.ok) throw new Error(`Server error ${loadRes.status}`);
            const loadData = await loadRes.json();

            if (loadData.status === 'ready') {
                setKokoroStatusUI('ready', 'Model ready');
                return;
            }

            setKokoroStatusUI('loading', 'Downloading model (~86 MB)...');
            startKokoroStatusPoll();
            return;
        } catch (err) {
            // Server not reachable — try to auto-start via native messaging
            console.log('[TTS] Proxy not reachable, attempting auto-start...');
        }

        await requestProxyControl('start');
    }

    async function requestProxyControl(command) {
        setKokoroStatusUI('loading', command === 'restart' ? 'Restarting proxy server...' : 'Starting proxy server...');

        try {
            const response = await new Promise((resolve, reject) => {
                chrome.runtime.sendMessage(
                    { action: 'proxyControl', command },
                    (resp) => {
                        if (chrome.runtime.lastError) {
                            reject(new Error(chrome.runtime.lastError.message));
                        } else {
                            resolve(resp);
                        }
                    }
                );
            });

            if (response.needsSetup) {
                setKokoroStatusUI('error', 'One-time setup needed: run install-native-host.bat from the project folder');
                return;
            }

            if (response.status === 'started' || response.status === 'restarted' || response.status === 'already_running') {
                // Server is up — now trigger Kokoro model load
                setKokoroStatusUI('loading', 'Proxy server running. Loading Kokoro model...');
                // Wait a moment then try to trigger model load
                await new Promise(r => setTimeout(r, 1000));
                try {
                    const loadRes = await fetch(`${PROXY_BASE}/api/tts/load`, { method: 'POST' });
                    if (loadRes.ok) {
                        const data = await loadRes.json();
                        if (data.status === 'ready') {
                            setKokoroStatusUI('ready', 'Model ready');
                            return;
                        }
                    }
                } catch (e) { /* will poll */ }
                setKokoroStatusUI('loading', 'Downloading model (~86 MB)...');
                startKokoroStatusPoll();
            } else if (response.status === 'start_failed' || response.status === 'restart_failed') {
                setKokoroStatusUI('error', 'Failed to start proxy server. Check that Node.js is installed.');
            } else if (response.error) {
                setKokoroStatusUI('error', response.error);
            }
        } catch (err) {
            console.error('[TTS] Native messaging failed:', err);
            setKokoroStatusUI('error', 'One-time setup needed: run install-native-host.bat from the project folder');
        }
    }

    function setKokoroStatusUI(status, label) {
        const statusEl = document.getElementById('kokoroModelStatus');
        const labelEl = document.getElementById('kokoroStatusLabel');
        if (!statusEl || !labelEl) return;

        statusEl.className = 'kokoro-model-status status-' + status;
        statusEl.style.display = 'flex';
        labelEl.textContent = label;
    }

    function startKokoroStatusPoll() {
        stopKokoroStatusPoll();
        let failCount = 0;
        kokoroStatusPollTimer = setInterval(async () => {
            try {
                const res = await fetch(`${PROXY_BASE}/api/tts/status`);
                if (res.status === 404) {
                    // Server running old code without TTS endpoints
                    failCount++;
                    if (failCount >= 3) {
                        setKokoroStatusUI('error', 'Proxy server outdated. Stop it and run: cd proxy_server && npm start');
                        stopKokoroStatusPoll();
                    }
                    return;
                }
                if (!res.ok) return;
                failCount = 0;
                const data = await res.json();

                if (data.status === 'ready') {
                    setKokoroStatusUI('ready', 'Model ready');
                    stopKokoroStatusPoll();
                } else if (data.status === 'error') {
                    setKokoroStatusUI('error', 'Model failed to load: ' + (data.error || 'unknown error'));
                    stopKokoroStatusPoll();
                } else {
                    setKokoroStatusUI('loading', 'Downloading model (~86 MB)...');
                }
            } catch (err) {
                failCount++;
                if (failCount >= 5) {
                    setKokoroStatusUI('error', 'Lost connection to proxy server');
                    stopKokoroStatusPoll();
                }
            }
        }, 2000);
    }

    function stopKokoroStatusPoll() {
        if (kokoroStatusPollTimer) {
            clearInterval(kokoroStatusPollTimer);
            kokoroStatusPollTimer = null;
        }
    }

    // ─── Server Status Indicator ──────────────────────────────────────────────

    let serverStatusPollTimer = null;

    function updateServerStatusDot(state, tooltip) {
        const dot = document.getElementById('serverStatusDot');
        if (!dot) return;
        dot.className = 'server-status-dot status-' + state;
        dot.title = tooltip;
    }

    async function checkServerStatus() {
        updateServerStatusDot('checking', 'Checking server...');
        const report = await refreshStartupReadiness({ forceRender: false });
        if (isStreaming || preparingSend) return;
        if (report?.overallState === 'blocked') {
            setComposerAvailability(false);
        } else if (currentModelName) {
            setComposerAvailability(true);
        }
    }

    async function processDocumentAttachment(file, seed) {
        const payload = {
            fileName: seed.fileName,
            fileSize: seed.fileSize,
            mimeType: seed.mimeType,
        };

        if (isPdfFile(file)) {
            payload.base64 = await fileToBase64(file);
        } else if (isImageFile(file)) {
            payload.base64 = seed.base64 || await fileToBase64(file);
        } else {
            payload.textContent = await extractTextContent(file);
        }

        const response = await fetch(`${PROXY_BASE}/api/attachments/process`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ attachments: [payload] })
        });

        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
            throw new Error(data.error || 'Failed to process document attachment.');
        }

        const processed = data.attachments?.[0];
        if (!processed) {
            throw new Error('Document processor returned no attachment data.');
        }

        return {
            ...seed,
            ...processed,
        };
    }

    function tokenizeAttachmentQuery(text) {
        return new Set(
            String(text || '')
                .toLowerCase()
                .match(/[a-z0-9]{3,}/g) || []
        );
    }

    function scoreAttachmentChunk(chunkText, queryTokens) {
        if (!queryTokens || queryTokens.size === 0) return 0;
        const lower = String(chunkText || '').toLowerCase();
        let score = 0;
        queryTokens.forEach(token => {
            if (lower.includes(token)) score += token.length > 6 ? 2 : 1;
        });
        return score;
    }

    function getAttachmentProcessingHint(doc) {
        const parser = String(doc?.parser || '').toLowerCase();
        if (!parser) return null;
        if (parser.includes('ocr')) return 'OCR processed';
        if (parser.includes('liteparse')) return 'Parsed text';
        if (parser.includes('pdf-parse')) return 'Fallback parser';
        return null;
    }

    function buildDocumentContextBlock(doc, query, options = {}) {
        const chunks = Array.isArray(doc.chunks) ? doc.chunks : [];
        const queryTokens = tokenizeAttachmentQuery(query);
        const maxChunks = options.isLatestUserMessage ? MAX_DOC_CHUNKS_LATEST : MAX_DOC_CHUNKS_HISTORY;
        const ranked = chunks
            .map(chunk => ({ ...chunk, _score: scoreAttachmentChunk(chunk.text, queryTokens) }))
            .sort((a, b) => b._score - a._score || a.charCount - b.charCount);

        const selected = [];
        let totalChars = 0;
        for (const chunk of ranked) {
            if (!options.isLatestUserMessage && chunk._score <= 0) continue;
            if (selected.length >= maxChunks) break;
            if (totalChars + chunk.charCount > MAX_DOC_CONTEXT_CHARS) break;
            selected.push(chunk);
            totalChars += chunk.charCount;
        }

        if (!selected.length && options.isLatestUserMessage && chunks[0]) {
            selected.push(chunks[0]);
        }

        if (!selected.length && !doc.summary) return null;

        const headerParts = [`Document: ${doc.fileName}`];
        if (doc.pageCount) headerParts.push(`${doc.pageCount} pages`);
        if (doc.chunkCount) headerParts.push(`${doc.chunkCount} chunks indexed`);
        const processingHint = getAttachmentProcessingHint(doc);
        if (processingHint) headerParts.push(processingHint);

        const lines = [`[${headerParts.join(' | ')}]`];
        if (processingHint === 'OCR processed') {
            lines.push('Note: This content comes from OCR extracted from an uploaded image or image-based document. It may contain recognition errors or miss visual details outside the extracted text.');
        }
        if (doc.summary) lines.push(`Summary: ${doc.summary}`);
        if (selected.length) {
            lines.push('Relevant excerpts:');
            selected.forEach((chunk, index) => {
                lines.push(`[${doc.fileName} excerpt ${index + 1}]\n${chunk.text}`);
            });
        }
        return lines.join('\n\n');
    }

    async function checkLlamaCppStatusIndicator() {
        await checkServerStatus();
    }

    function startServerStatusPoll() {
        stopServerStatusPoll();
        checkServerStatus();
        serverStatusPollTimer = setInterval(checkServerStatus, 15000);
    }

    function stopServerStatusPoll() {
        if (serverStatusPollTimer) {
            clearInterval(serverStatusPollTimer);
            serverStatusPollTimer = null;
        }
    }

    async function populateVoicesForEngine(engine, voiceSelect, selectedVoice) {
        if (!voiceSelect) return;

        if (engine === 'kokoro') {
            await populateKokoroVoices(voiceSelect, selectedVoice);
        } else {
            populateWebSpeechVoices(voiceSelect, selectedVoice);
        }
    }

    function populateWebSpeechVoices(voiceSelect, selectedVoice) {
        if (!voiceSelect) return;

        if (availableVoices.length === 0) {
            loadWebSpeechVoices();
            if (availableVoices.length === 0) {
                setTimeout(() => {
                    loadWebSpeechVoices();
                    populateWebSpeechVoices(voiceSelect, selectedVoice);
                }, 500);
                return;
            }
        }

        voiceSelect.innerHTML = '';

        const voicesByLang = {};
        availableVoices.forEach(voice => {
            const lang = voice.lang.split('-')[0];
            if (!voicesByLang[lang]) voicesByLang[lang] = [];
            voicesByLang[lang].push(voice);
        });

        Object.keys(voicesByLang).sort().forEach(lang => {
            const optgroup = document.createElement('optgroup');
            optgroup.label = lang.toUpperCase();
            voicesByLang[lang].forEach(voice => {
                const option = document.createElement('option');
                option.value = voice.voiceURI;
                option.textContent = voice.name;
                optgroup.appendChild(option);
            });
            voiceSelect.appendChild(optgroup);
        });

        if (selectedVoice) voiceSelect.value = selectedVoice;
    }

    async function populateKokoroVoices(voiceSelect, selectedVoice) {
        if (!voiceSelect) return;
        voiceSelect.innerHTML = '<option value="">Loading Kokoro voices...</option>';

        try {
            if (!kokoroVoicesCache) {
                const response = await fetch(`${PROXY_BASE}/api/tts/voices`);
                if (response.status === 503) {
                    voiceSelect.innerHTML = '<option value="">Model loading, please wait...</option>';
                    setTimeout(() => populateKokoroVoices(voiceSelect, selectedVoice), 4000);
                    return;
                }
                if (!response.ok) throw new Error('Failed to fetch voices');
                const data = await response.json();
                kokoroVoicesCache = data.voices || [];
            }

            voiceSelect.innerHTML = '';

            if (kokoroVoicesCache.length === 0) {
                voiceSelect.innerHTML = '<option value="">No voices available</option>';
                return;
            }

            // Group voices by language
            const byLang = {};
            kokoroVoicesCache.forEach(v => {
                const lang = v.language || 'unknown';
                if (!byLang[lang]) byLang[lang] = [];
                byLang[lang].push(v);
            });

            const langLabels = { 'en-us': 'American English', 'en-gb': 'British English' };

            Object.entries(byLang).forEach(([lang, voices]) => {
                const optgroup = document.createElement('optgroup');
                optgroup.label = langLabels[lang] || lang.toUpperCase();
                voices.forEach(v => {
                    const option = document.createElement('option');
                    option.value = v.id;
                    const genderIcon = v.gender === 'Female' ? '\u2640' : '\u2642';
                    option.textContent = `${v.name} ${genderIcon}${v.grade ? ' [' + v.grade + ']' : ''}`;
                    optgroup.appendChild(option);
                });
                voiceSelect.appendChild(optgroup);
            });

            if (selectedVoice) voiceSelect.value = selectedVoice;
            if (!voiceSelect.value && voiceSelect.options.length > 0) {
                voiceSelect.selectedIndex = 0;
            }
        } catch (error) {
            console.error('[TTS] Error fetching Kokoro voices:', error);
            voiceSelect.innerHTML = '<option value="">Could not load voices (is proxy server running?)</option>';
        }
    }

    async function saveTTSSettings() {
        const voiceSelect = document.getElementById('ttsVoiceSelect');
        const engineRadio = document.querySelector('input[name="ttsEngine"]:checked');
        if (!voiceSelect) return;

        const ttsSettings = {
            engine: engineRadio ? engineRadio.value : 'webSpeech',
            voice: voiceSelect.value
        };

        await chrome.storage.local.set({ ttsSettings });
        console.log('[TTS] Settings saved:', ttsSettings);

        // If Kokoro was selected, ensure model is pre-loaded
        if (ttsSettings.engine === 'kokoro') {
            triggerKokoroModelLoad();
        }

        stopKokoroStatusPoll();
    }

    // ─── llama.cpp Settings ───────────────────────────────────────────────────

    function formatLlamaCppStatusText(status) {
        if (!status) return 'Server: unknown';

        const parts = [`Server: ${status.status || 'unknown'}`];
        const activeName = status.model || (status.modelPath ? status.modelPath.split(/[/\\]/).pop() : '');
        const desiredName = status.desiredModelPath ? status.desiredModelPath.split(/[/\\]/).pop() : '';

        if (activeName) {
            parts.push(`active ${activeName}`);
        }
        if (status.isLoading && desiredName && desiredName !== activeName) {
            parts.push(`target ${desiredName}`);
        } else if ((status.status === 'warming' || status.status === 'loading') && desiredName) {
            parts.push(`target ${desiredName}`);
        }
        if (typeof status.modelCount === 'number') {
            parts.push(`${status.modelCount} GGUF`);
        }
        if (status.port) {
            parts.push(`port ${status.port}`);
        }
        parts.push(status.autoRecover ? 'startup keep-alive on' : 'startup keep-alive off');

        return parts.join(' | ');
    }

    async function loadLlamaCppSettings() {
        const stored = await chrome.storage.local.get('llamaCppConfig');
        const config = stored.llamaCppConfig || {};

        try {
            const resp = await fetch(`${PROXY_BASE}/api/llamacpp/status`);
            if (resp.ok) {
                const status = await resp.json();
                const exeInput = document.getElementById('llamaCppExecutable');
                const dirInput = document.getElementById('llamaCppModelsDir');
                const gpuInput = document.getElementById('llamaCppGpuLayers');
                const ctxInput = document.getElementById('llamaCppCtxSize');
                const portInput = document.getElementById('llamaCppPort');
                const autoRecoverInput = document.getElementById('llamaCppAutoRecover');
                const statusEl = document.getElementById('llamaCppServerStatus');

                if (exeInput) exeInput.value = config.executable || status.executable || 'C:\\llama.cpp\\llama-server.exe';
                if (dirInput) dirInput.value = config.modelsDir || status.modelsDir || 'C:\\llama.cpp';
                if (gpuInput) gpuInput.value = config.gpuLayers ?? status.gpuLayers ?? '-1';
                if (ctxInput) ctxInput.value = config.ctxSize ?? status.ctxSize ?? '32768';
                if (portInput) portInput.value = config.port || status.port || '8080';
                if (autoRecoverInput) autoRecoverInput.checked = config.autoRecover ?? status.autoRecover ?? false;

                if (statusEl) {
                    statusEl.textContent = formatLlamaCppStatusText(status);
                    statusEl.title = [
                        `State: ${status.status || 'unknown'}`,
                        status.modelPath ? `Active model: ${status.modelPath}` : null,
                        status.desiredModelPath ? `Desired model: ${status.desiredModelPath}` : null,
                        status.message || null,
                    ].filter(Boolean).join('\n');
                }
            }
        } catch (e) {
            const statusEl = document.getElementById('llamaCppServerStatus');
            if (statusEl) {
                statusEl.textContent = 'Server: proxy not running';
                statusEl.title = 'The local proxy could not be reached.';
            }
        }

        populateLlamaCppModelList();
    }

    async function saveLlamaCppSettings() {
        const config = {
            executable: (document.getElementById('llamaCppExecutable')?.value || '').trim(),
            modelsDir: (document.getElementById('llamaCppModelsDir')?.value || '').trim(),
            gpuLayers: document.getElementById('llamaCppGpuLayers')?.value || '-1',
            ctxSize: document.getElementById('llamaCppCtxSize')?.value || '32768',
            port: document.getElementById('llamaCppPort')?.value || '8080',
            autoRecover: document.getElementById('llamaCppAutoRecover')?.checked === true
        };

        await chrome.storage.local.set({ llamaCppConfig: config });

        const statusEl = document.getElementById('llamaCppConfigStatus');
        try {
            const resp = await fetch(`${PROXY_BASE}/api/llamacpp/config`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(config)
            });
            if (!resp.ok) {
                if (statusEl) { statusEl.textContent = 'Error'; statusEl.style.color = 'var(--error-text)'; }
                return;
            }

            availableModels = []; // bust model cache so dropdown re-fetches

            // If a llama.cpp model is currently loaded, reload it so new settings take effect
            if (currentLlamaCppPath && currentModelBackend === 'llamacpp') {
                if (statusEl) { statusEl.textContent = 'Reloading model...'; statusEl.style.color = 'var(--text-muted)'; }
                const loadResp = await fetch(`${PROXY_BASE}/api/llamacpp/load`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ modelPath: currentLlamaCppPath })
                });
                if (loadResp.ok) {
                    if (statusEl) { statusEl.textContent = 'Saved & reloaded!'; statusEl.style.color = 'var(--success)'; setTimeout(() => { statusEl.textContent = ''; }, 3000); }
                } else {
                    if (statusEl) { statusEl.textContent = 'Saved, but reload failed'; statusEl.style.color = 'var(--error-text)'; }
                }
            } else {
                if (statusEl) { statusEl.textContent = 'Saved!'; statusEl.style.color = 'var(--success)'; setTimeout(() => { statusEl.textContent = ''; }, 2000); }
            }
        } catch (e) {
            if (statusEl) { statusEl.textContent = 'Proxy unreachable'; statusEl.style.color = 'var(--error-text)'; }
        }

        refreshStartupReadiness({ forceRender: true }).catch(() => {});
    }

    // ─── Dashboard ────────────────────────────────────────────────────────────

    function dashFmt(n) {
        if (n === null || n === undefined || isNaN(n)) return '—';
        if (n >= 1e9) return (n / 1e9).toFixed(1) + 'B';
        if (n >= 1e6) return (n / 1e6).toFixed(1) + 'M';
        if (n >= 1e3) return (n / 1e3).toFixed(1) + 'K';
        return n.toLocaleString();
    }

    async function computeDashboardStats() {
        // Ensure available models are loaded — fetchAvailableModels caches after first call
        await fetchAvailableModels();

        const allStorage = await chrome.storage.local.get(null);
        const stats = {
            totalTokens: 0,
            totalPromptTokens: 0,
            totalConversations: 0,
            totalUserMessages: 0,
            totalBotMessages: 0,
            totalImages: 0,
            speedSamples: [],
            modelStats: {},   // storageKey → { displayName, isCloud, backend, installed, conversations, messages, tokens, speedSamples }
            dayActivity: {},  // 'YYYY-MM-DD' → message count
            longestConvMessages: 0,
            longestConvModel: '—',
        };

        // Build reverse-lookup without calling getModelStorageKey (avoids console spam)
        const sanitize = name => `${storageKeyPrefix}${name.replace(/[^a-zA-Z0-9_.-]/g, '_')}`;
        const encodeV2 = name => `${storageKeyPrefix}v2_${encodeModelStorageName(name)}`;
        const knownKeyToName = {};
        const installedModelMeta = {};
        const migratedLegacyKeyToCanonicalId = {};
        const installedKeys = new Set();
        for (const m of availableModels) {
            const legacyKey = sanitize(m.name);
            const v2Key = encodeV2(m.name);
            knownKeyToName[legacyKey] = m.name;
            knownKeyToName[v2Key] = m.name;
            installedModelMeta[legacyKey] = {
                backend: m._backend === 'llamacpp' ? 'llamacpp' : (isCloudModel(m.name) ? 'cloud' : 'local'),
                isCloud: isCloudModel(m.name)
            };
            installedModelMeta[v2Key] = {
                backend: m._backend === 'llamacpp' ? 'llamacpp' : (isCloudModel(m.name) ? 'cloud' : 'local'),
                isCloud: isCloudModel(m.name)
            };
            installedKeys.add(legacyKey);
            installedKeys.add(v2Key);
            migratedLegacyKeyToCanonicalId[legacyKey] = `model:${m.name}`;
        }

        function collectStoredModelEntries(storeObject) {
            const entries = [];

            const walkLegacyTree = (prefix, node) => {
                if (!node || typeof node !== 'object' || Array.isArray(node)) return;
                if (isModelChatStateObject(node)) {
                    entries.push({ storageKey: prefix, data: node, format: 'legacy' });
                    return;
                }
                for (const [childKey, childValue] of Object.entries(node)) {
                    walkLegacyTree(`${prefix}.${childKey}`, childValue);
                }
            };

            for (const [key, value] of Object.entries(storeObject)) {
                if (!key.startsWith(storageKeyPrefix)) continue;
                if (key.startsWith(`${storageKeyPrefix}v2_`)) {
                    if (isModelChatStateObject(value)) {
                        entries.push({ storageKey: key, data: value, format: 'v2' });
                    }
                    continue;
                }
                walkLegacyTree(key, value);
            }

            return entries;
        }

        const storedModelEntries = collectStoredModelEntries(allStorage)
            .sort((a, b) => (a.format === 'v2' ? -1 : 1) - (b.format === 'v2' ? -1 : 1));
        for (const entry of storedModelEntries) {
            if (entry.format !== 'v2') continue;
            const decodedName = decodeURIComponent(entry.storageKey.slice((`${storageKeyPrefix}v2_`).length));
            migratedLegacyKeyToCanonicalId[sanitize(decodedName)] = `model:${decodedName}`;
        }
        const processedModelIds = new Set();

        // Collect legacy tab-scoped keys for cleanup (populated in loop below)
        const legacyStorageKeysSet = new Set();

        for (const { storageKey: key, data, format } of storedModelEntries) {

            // Detect legacy tab-scoped keys: ollamaBroChat_${tabId}__${model}
            // Tab IDs from generateId() are base-36 encoded timestamps, e.g. "mmreb2sd5wnnmt"
            const rawSuffix = key.slice(storageKeyPrefix.length);
            const legacyTabMatch = rawSuffix.match(/^[a-z0-9]{10,18}__(.+)$/);
            const isLegacyTabKey = format === 'legacy' && !knownKeyToName[key] && !!legacyTabMatch;

            // For legacy keys: try to match the stripped suffix to a known model key.
            // If matched, merge stats into the canonical key and skip this entry.
            if (isLegacyTabKey) {
                const strippedSuffix = legacyTabMatch[1]; // sanitized model name without tabId__
                const canonicalKey = storageKeyPrefix + strippedSuffix;
                // If the canonical key exists in storage, data is already covered — skip entirely.
                // If not, we still skip: orphaned corrupted data shouldn't pollute the model list.
                // The cleanup button will remove it.
                legacyStorageKeysSet.add(key);
                continue;
            }

            const decodedV2Name = format === 'v2' ? decodeURIComponent(rawSuffix.slice(3)) : null;
            const displayName = decodedV2Name || knownKeyToName[key] || rawSuffix;
            const canonicalId = decodedV2Name
                ? `model:${decodedV2Name}`
                : (migratedLegacyKeyToCanonicalId[key] || `legacy:${key}`);
            if (processedModelIds.has(canonicalId)) continue;
            processedModelIds.add(canonicalId);

            const installed = decodedV2Name ? availableModels.some(m => m.name === decodedV2Name) : installedKeys.has(key);
            // Use isCloudModel with the real display name now that availableModels is populated
            const cloud = installedModelMeta[key]?.isCloud ?? isCloudModel(displayName);
            const backend = installedModelMeta[key]?.backend || (installed ? (cloud ? 'cloud' : 'local') : 'removed');

            if (!stats.modelStats[canonicalId]) {
                stats.modelStats[canonicalId] = {
                    displayName,
                    isCloud: cloud,
                    backend,
                    installed,
                    isLegacyTabKey,
                    conversations: 0,
                    messages: 0,
                    tokens: 0,
                    speedSamples: [],
                };
            }
            const ms = stats.modelStats[canonicalId];

            for (const conv of Object.values(data.conversations)) {
                const msgs = conv.messages || [];
                if (msgs.length === 0) continue;

                stats.totalConversations++;
                ms.conversations++;

                let convMsgCount = 0;
                for (const msg of msgs) {
                    stats.totalBotMessages += msg.role === 'assistant' ? 1 : 0;
                    ms.messages++;
                    convMsgCount++;

                    if (msg.role === 'user') {
                        stats.totalUserMessages++;
                        // Handle both old (images) and new (attachments) format
                        if (msg.attachments && msg.attachments.length > 0) {
                            stats.totalImages += msg.attachments.filter(a => a.type === 'image' || a.base64).length;
                        } else if (msg.images && msg.images.length > 0) {
                            stats.totalImages += msg.images.length;
                        }
                    }

                    if (msg.role === 'assistant' && msg.metadata) {
                        if (msg.metadata.tokens) {
                            stats.totalTokens += msg.metadata.tokens;
                            ms.tokens += msg.metadata.tokens;
                        }
                        if (msg.metadata.promptTokens) {
                            stats.totalPromptTokens += msg.metadata.promptTokens;
                        }
                        const spd = parseFloat(msg.metadata.speed);
                        if (!isNaN(spd) && spd > 0) {
                            stats.speedSamples.push(spd);
                            ms.speedSamples.push(spd);
                        }
                    }
                }

                if (convMsgCount > stats.longestConvMessages) {
                    stats.longestConvMessages = convMsgCount;
                    stats.longestConvModel = displayName;
                }

                if (conv.lastMessageTime) {
                    const day = new Date(conv.lastMessageTime).toISOString().split('T')[0];
                    stats.dayActivity[day] = (stats.dayActivity[day] || 0) + convMsgCount;
                }
            }
        }

        // Seed ALL installed models so they appear in the table even with 0 usage
        for (const m of availableModels) {
            const canonicalId = `model:${m.name}`;
            if (!stats.modelStats[canonicalId]) {
                stats.modelStats[canonicalId] = {
                    displayName: m.name,
                    isCloud: isCloudModel(m.name),
                    backend: m._backend === 'llamacpp' ? 'llamacpp' : (isCloudModel(m.name) ? 'cloud' : 'local'),
                    installed: true,
                    conversations: 0,
                    messages: 0,
                    tokens: 0,
                    speedSamples: [],
                };
            }
        }

        // Most active day
        let mostActiveDay = '—', mostActiveDayCount = 0;
        for (const [day, count] of Object.entries(stats.dayActivity)) {
            if (count > mostActiveDayCount) { mostActiveDayCount = count; mostActiveDay = day; }
        }
        stats.mostActiveDay = mostActiveDay;
        stats.mostActiveDayCount = mostActiveDayCount;

        // Average speed
        stats.avgSpeed = stats.speedSamples.length
            ? (stats.speedSamples.reduce((a, b) => a + b, 0) / stats.speedSamples.length).toFixed(1)
            : null;

        // Most used model (by total messages)
        let topModel = '—', topModelMessages = 0;
        for (const ms of Object.values(stats.modelStats)) {
            if (ms.messages > topModelMessages) { topModelMessages = ms.messages; topModel = ms.displayName; }
        }
        stats.topModel = topModel;
        stats.topModelMessages = topModelMessages;

        // Current installed model counts by backend/type
        stats.localModels = availableModels.filter(m => m._backend !== 'llamacpp' && !isCloudModel(m.name)).length;
        stats.cloudModels = availableModels.filter(m => m._backend !== 'llamacpp' && isCloudModel(m.name)).length;
        stats.llamaCppModels = availableModels.filter(m => m._backend === 'llamacpp').length;

        // Pass legacy keys through for cleanup button
        stats.legacyStorageKeys = Array.from(legacyStorageKeysSet);

        return stats;
    }

    function renderDashboard(stats) {
        const content = document.getElementById('dashboardContent');
        if (!content) return;

        // Legacy keys are identified during stats computation
        const legacyStorageKeys = stats.legacyStorageKeys || [];

        // Split into installed (all current models) and removed (had data but no longer installed)
        const allModels = Object.values(stats.modelStats);
        const installedModels = allModels
            .filter(m => m.installed)
            .sort((a, b) => b.messages - a.messages);
        const removedModels = allModels
            .filter(m => !m.installed)
            .sort((a, b) => b.messages - a.messages);
        const installedLocalModels = installedModels.filter(m => m.backend === 'local');
        const installedCloudModels = installedModels.filter(m => m.backend === 'cloud');
        const installedLlamaCppModels = installedModels.filter(m => m.backend === 'llamacpp');

        const cloudSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" fill="#3b82f6" viewBox="0 0 16 16" title="Cloud model"><path d="M4.406 3.342A5.53 5.53 0 0 1 8 2c2.69 0 4.923 2 5.166 4.579C14.758 6.804 16 8.137 16 9.773 16 11.569 14.502 13 12.687 13H3.781C1.708 13 0 11.366 0 9.318c0-1.763 1.266-3.223 2.942-3.593.143-.863.698-1.723 1.464-2.383z"/></svg>`;

        const makeModelRows = (models, startRank = 1, dimmed = false) => models.map((m, i) => {
            const avgSpd = m.speedSamples.length
                ? (m.speedSamples.reduce((a, b) => a + b, 0) / m.speedSamples.length).toFixed(1) + ' t/s'
                : '—';
            const cloudBadge = m.isCloud ? cloudSvg : '';
            const rowStyle = dimmed ? 'opacity:0.55;' : '';
            return `<tr style="${rowStyle}">
                <td><div class="model-name-cell"><span class="model-rank">${startRank + i}</span>${m.displayName}${cloudBadge}</div></td>
                <td>${m.conversations > 0 ? m.conversations : '—'}</td>
                <td>${m.messages > 0 ? dashFmt(m.messages) : '—'}</td>
                <td>${m.tokens > 0 ? dashFmt(m.tokens) : '—'}</td>
                <td>${avgSpd}</td>
            </tr>`;
        }).join('');

        const makeInstalledSection = (title, models, startRank) => {
            if (models.length === 0) return '';
            return `
                <div style="margin-top:${startRank === 1 ? '0' : 'var(--space-lg)'};">
                    <div class="dashboard-section-title" style="margin-bottom:var(--space-sm);font-size:12px;">${title}</div>
                    <table class="dashboard-table">
                        <thead>
                            <tr>
                                <th>Model</th>
                                <th>Convs</th>
                                <th>Messages</th>
                                <th>Tokens</th>
                                <th>Avg Speed</th>
                            </tr>
                        </thead>
                        <tbody>${makeModelRows(models, startRank)}</tbody>
                    </table>
                </div>`;
        };

        const installedSections = [];
        let installedRank = 1;
        if (installedLocalModels.length > 0) {
            installedSections.push(makeInstalledSection('Local models', installedLocalModels, installedRank));
            installedRank += installedLocalModels.length;
        }
        if (installedCloudModels.length > 0) {
            installedSections.push(makeInstalledSection('Cloud models', installedCloudModels, installedRank));
            installedRank += installedCloudModels.length;
        }
        if (installedLlamaCppModels.length > 0) {
            installedSections.push(makeInstalledSection('llama.cpp models', installedLlamaCppModels, installedRank));
            installedRank += installedLlamaCppModels.length;
        }

        content.innerHTML = `
            <div class="dashboard-section">
                <div class="dashboard-stats-grid">
                    <div class="stat-card">
                        <div class="stat-card-header">
                            <div class="stat-card-icon blue"><i data-lucide="zap"></i></div>
                        </div>
                        <div class="stat-value">${dashFmt(stats.totalTokens)}</div>
                        <div class="stat-label">Tokens Generated</div>
                        <div class="stat-sublabel">${dashFmt(stats.totalPromptTokens)} prompt tokens</div>
                    </div>
                    <div class="stat-card">
                        <div class="stat-card-header">
                            <div class="stat-card-icon purple"><i data-lucide="message-square"></i></div>
                        </div>
                        <div class="stat-value">${dashFmt(stats.totalUserMessages)}</div>
                        <div class="stat-label">Messages Sent</div>
                        <div class="stat-sublabel">${dashFmt(stats.totalBotMessages)} responses</div>
                    </div>
                    <div class="stat-card">
                        <div class="stat-card-header">
                            <div class="stat-card-icon green"><i data-lucide="folder-open"></i></div>
                        </div>
                        <div class="stat-value">${dashFmt(stats.totalConversations)}</div>
                        <div class="stat-label">Conversations</div>
                        <div class="stat-sublabel">${installedModels.length} installed · ${removedModels.length} removed</div>
                    </div>
                    <div class="stat-card">
                        <div class="stat-card-header">
                            <div class="stat-card-icon amber"><i data-lucide="gauge"></i></div>
                        </div>
                        <div class="stat-value">${stats.avgSpeed !== null ? stats.avgSpeed : '—'}</div>
                        <div class="stat-label">Avg Speed</div>
                        <div class="stat-sublabel">tokens / second</div>
                    </div>
                </div>
            </div>

            <div class="dashboard-section">
                <div class="dashboard-stats-grid-3">
                    <div class="stat-card">
                        <div class="stat-card-header">
                            <div class="stat-card-icon cyan"><i data-lucide="trophy"></i></div>
                        </div>
                        <div class="stat-value" style="font-size:1rem;word-break:break-word;">${stats.topModel}</div>
                        <div class="stat-label">Most Used Model</div>
                        <div class="stat-sublabel">${dashFmt(stats.topModelMessages)} messages</div>
                    </div>
                    <div class="stat-card">
                        <div class="stat-card-header">
                            <div class="stat-card-icon pink"><i data-lucide="image"></i></div>
                        </div>
                        <div class="stat-value">${dashFmt(stats.totalImages)}</div>
                        <div class="stat-label">Images Sent</div>
                        <div class="stat-sublabel">across all conversations</div>
                    </div>
                    <div class="stat-card">
                        <div class="stat-card-header">
                            <div class="stat-card-icon blue"><i data-lucide="server"></i></div>
                        </div>
                        <div class="local-cloud-split" style="margin-top:var(--space-xs);">
                            <div class="split-item">
                                <div class="split-value">${stats.localModels}</div>
                                <div class="split-label">Local</div>
                            </div>
                            <div class="split-divider"></div>
                            <div class="split-item">
                                <div class="split-value">${stats.cloudModels}</div>
                                <div class="split-label">Cloud</div>
                            </div>
                            <div class="split-divider"></div>
                            <div class="split-item">
                                <div class="split-value">${stats.llamaCppModels}</div>
                                <div class="split-label">llama.cpp</div>
                            </div>
                        </div>
                        <div class="stat-label" style="margin-top:var(--space-sm);">Models by Type</div>
                    </div>
                </div>
            </div>

            <div class="dashboard-section">
                <div class="dashboard-stats-grid-3">
                    <div class="stat-card">
                        <div class="stat-card-header">
                            <div class="stat-card-icon amber"><i data-lucide="calendar"></i></div>
                        </div>
                        <div class="stat-value" style="font-size:1rem;">${stats.mostActiveDay}</div>
                        <div class="stat-label">Most Active Day</div>
                        <div class="stat-sublabel">${stats.mostActiveDayCount > 0 ? dashFmt(stats.mostActiveDayCount) + ' messages' : '—'}</div>
                    </div>
                    <div class="stat-card">
                        <div class="stat-card-header">
                            <div class="stat-card-icon green"><i data-lucide="messages-square"></i></div>
                        </div>
                        <div class="stat-value">${stats.longestConvMessages}</div>
                        <div class="stat-label">Longest Conversation</div>
                        <div class="stat-sublabel" style="word-break:break-word;">${stats.longestConvModel}</div>
                    </div>
                    <div class="stat-card">
                        <div class="stat-card-header">
                            <div class="stat-card-icon red"><i data-lucide="brain"></i></div>
                        </div>
                        <div class="stat-value">${dashFmt(stats.totalTokens + stats.totalPromptTokens)}</div>
                        <div class="stat-label">Total Tokens Processed</div>
                        <div class="stat-sublabel">input + output combined</div>
                    </div>
                </div>
            </div>

            ${installedModels.length > 0 ? `
            <div class="dashboard-section">
                <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:var(--space-md);">
                    <div class="dashboard-section-title" style="margin-bottom:0;">Installed Models</div>
                    ${legacyStorageKeys.length > 0 ? `<button id="cleanLegacyBtn" style="font-size:11px;padding:3px 10px;background:rgba(239,68,68,0.12);color:#ef4444;border:1px solid rgba(239,68,68,0.3);border-radius:4px;cursor:pointer;" title="Remove ${legacyStorageKeys.length} orphaned legacy data entries from a previous version of the app">🧹 Clean up ${legacyStorageKeys.length} legacy entr${legacyStorageKeys.length === 1 ? 'y' : 'ies'}</button>` : ''}
                </div>
                ${installedSections.join('')}
            </div>` : ''}

            ${removedModels.length > 0 ? `
            <div class="dashboard-section">
                <div style="margin-bottom:var(--space-md);">
                    <div class="dashboard-section-title" style="margin-bottom:2px;">Removed Models</div>
                    <div style="font-size:11px;color:var(--text-muted);">Models you previously used but have since deleted</div>
                </div>
                <table class="dashboard-table" style="opacity:0.6;">
                    <thead>
                        <tr>
                            <th>Model</th>
                            <th>Convs</th>
                            <th>Messages</th>
                            <th>Tokens</th>
                            <th>Avg Speed</th>
                        </tr>
                    </thead>
                    <tbody>${makeModelRows(removedModels, installedModels.length + 1, false)}</tbody>
                </table>
            </div>` : ''}
        `;

        document.getElementById('dashboardLoading').style.display = 'none';
        content.style.display = '';
        if (typeof lucide !== 'undefined') lucide.createIcons({ el: content });

        // Wire up the legacy cleanup button if present
        const cleanBtn = document.getElementById('cleanLegacyBtn');
        if (cleanBtn) {
            cleanBtn.addEventListener('click', async () => {
                if (!confirm(`Remove ${legacyStorageKeys.length} legacy data entr${legacyStorageKeys.length === 1 ? 'y' : 'ies'} from a previous version of the app?\n\nThis will permanently delete orphaned conversation history stored under corrupted model names. Your current conversations are not affected.`)) return;
                await chrome.storage.local.remove(legacyStorageKeys);
                cleanBtn.textContent = '✓ Cleaned up';
                cleanBtn.disabled = true;
                cleanBtn.style.opacity = '0.5';
                // Re-render dashboard with fresh stats
                const freshStats = await computeDashboardStats();
                renderDashboard(freshStats);
            });
        }
    }

    async function openDashboardModal() {
        const modal = document.getElementById('dashboardModal');
        const content = document.getElementById('dashboardContent');
        const loading = document.getElementById('dashboardLoading');
        if (!modal) return;

        // Reset to loading state
        if (content) content.style.display = 'none';
        if (loading) loading.style.display = 'flex';
        modal.classList.add('active');
        if (typeof lucide !== 'undefined') lucide.createIcons({ el: loading });

        const stats = await computeDashboardStats();
        renderDashboard(stats);
    }

    function closeDashboardModal() {
        const modal = document.getElementById('dashboardModal');
        if (modal) modal.classList.remove('active');
        messageInput.focus();
    }

    // Dashboard event listeners
    const dashboardButton = document.getElementById('dashboardButton');
    if (dashboardButton) {
        dashboardButton.addEventListener('click', openDashboardModal);
    }

    const closeDashboardModalButton = document.getElementById('closeDashboardModal');
    if (closeDashboardModalButton) {
        closeDashboardModalButton.addEventListener('click', closeDashboardModal);
    }

    const dashboardModal = document.getElementById('dashboardModal');
    if (dashboardModal) {
        dashboardModal.addEventListener('click', (e) => {
            if (e.target === dashboardModal) closeDashboardModal();
        });
    }

    // ── Theme System ──────────────────────────────────────────────────────────

    const LIGHT_THEMES = new Set([
        'github-light', 'solarized-light', 'catppuccin-latte',
        'kanagawa-lotus', 'rose-pine-dawn', 'nord-light', 'night-owl-light', 'one-light'
    ]);
    const HLJS_LIGHT_HREF = 'lib/github-light.min.css';
    const HLJS_DARK_HREF = 'lib/atom-one-dark.min.css';

    function applyTheme(themeId) {
        const root = document.documentElement;
        if (themeId === 'default-dark') {
            root.removeAttribute('data-theme');
        } else {
            root.setAttribute('data-theme', themeId);
        }
        const hljsLink = document.getElementById('hljs-theme');
        if (hljsLink) {
            hljsLink.href = LIGHT_THEMES.has(themeId) ? HLJS_LIGHT_HREF : HLJS_DARK_HREF;
        }
        document.querySelectorAll('.theme-swatch').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.themeId === themeId);
        });
    }

    async function loadSavedTheme() {
        try {
            const result = await chrome.storage.local.get(['activeTheme']);
            applyTheme(result.activeTheme || 'default-dark');
        } catch (e) {
            applyTheme('default-dark');
        }
    }

    document.querySelectorAll('.theme-swatch').forEach(btn => {
        btn.addEventListener('click', async () => {
            const themeId = btn.dataset.themeId;
            applyTheme(themeId);
            await chrome.storage.local.set({ activeTheme: themeId });
        });
    });

    await loadSavedTheme();
    await initializeUpdateSettings();

    // Sync saved llama.cpp config to proxy so settings survive extension reload
    chrome.storage.local.get('llamaCppConfig').then(stored => {
        const config = stored.llamaCppConfig;
        if (config && Object.keys(config).length > 0) {
            fetch(`${PROXY_BASE}/api/llamacpp/config`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(config)
            }).catch(e => console.warn('[llama.cpp] Could not sync config to proxy:', e));
        }
    });

    // ─────────────────────────────────────────────────────────────────────────

    init();

    // ═══════════════════════════════════════════════════════════════════════════
    // TAB MANAGER (Electron only)
    // ═══════════════════════════════════════════════════════════════════════════
    if (isElectron) {
        let activeTabId = null;
        const tabStateCache = {};

        function captureTabState(tabId) {
            if (!tabId) return;
            tabStateCache[tabId] = {
                currentModelName: typeof currentModelName !== 'undefined' ? currentModelName : '',
                currentModelBackend: typeof currentModelBackend !== 'undefined' ? currentModelBackend : 'ollama',
                currentLlamaCppPath: typeof currentLlamaCppPath !== 'undefined' ? currentLlamaCppPath : null,
                webSearchEnabled: typeof webSearchEnabled !== 'undefined' ? webSearchEnabled : false,
                deepResearchEnabled: typeof deepResearchEnabled !== 'undefined' ? deepResearchEnabled : false,
                agentModeEnabled: typeof agentModeEnabled !== 'undefined' ? agentModeEnabled : false,
                memoryEnabled: typeof memoryEnabled !== 'undefined' ? memoryEnabled : false,
                chatWorkflowMode: typeof chatWorkflowMode !== 'undefined' ? chatWorkflowMode : 'chat',
                agentResearchMode: typeof agentResearchMode !== 'undefined' ? agentResearchMode : 'auto',
                agentMemoryMode: typeof agentMemoryMode !== 'undefined' ? agentMemoryMode : 'inject',
                agentSkillsMode: typeof agentSkillsMode !== 'undefined' ? agentSkillsMode : 'auto',
                agentYoloMode: typeof agentYoloMode !== 'undefined' ? agentYoloMode : false,
            };
        }

        function applyTabState(state) {
            if (!state) return;
            if (typeof state.currentModelName !== 'undefined' && state.currentModelName) {
                if (typeof currentModelName !== 'undefined') currentModelName = state.currentModelName;
            }
            if (typeof state.currentModelBackend !== 'undefined') {
                if (typeof currentModelBackend !== 'undefined') currentModelBackend = state.currentModelBackend;
            }
            if (typeof state.currentLlamaCppPath !== 'undefined') {
                if (typeof currentLlamaCppPath !== 'undefined') currentLlamaCppPath = state.currentLlamaCppPath;
            }
            if (typeof state.webSearchEnabled !== 'undefined') {
                setChatWebSearchEnabled(state.webSearchEnabled, { persist: false });
            }
            if (typeof state.deepResearchEnabled !== 'undefined') {
                setChatDeepResearchEnabled(state.deepResearchEnabled, { persist: false });
            }
            if (typeof state.memoryEnabled !== 'undefined') {
                setChatMemoryEnabled(state.memoryEnabled, { persist: false });
            }
            if (typeof state.agentResearchMode !== 'undefined') {
                setAgentResearchMode(state.agentResearchMode, { persist: false });
            }
            if (typeof state.agentMemoryMode !== 'undefined') {
                setAgentMemoryMode(state.agentMemoryMode, { persist: false });
            }
            if (typeof state.agentSkillsMode !== 'undefined') {
                setAgentSkillsMode(state.agentSkillsMode, { persist: false });
            }
            if (typeof state.agentYoloMode !== 'undefined') {
                setAgentYoloMode(state.agentYoloMode, { persist: false });
            }
            if (typeof state.chatWorkflowMode !== 'undefined') {
                setWorkflowMode(state.chatWorkflowMode, { persist: false });
            } else if (typeof state.agentModeEnabled !== 'undefined') {
                setWorkflowMode(state.agentModeEnabled ? 'agent' : 'chat', { persist: false });
            }
        }

        function renderTabBar(tabs) {
            const tabList = document.getElementById('tabList');
            if (!tabList) return;
            tabList.innerHTML = '';
            tabs.forEach(tab => {
                const el = document.createElement('div');
                el.className = 'tab-item' + (tab.id === activeTabId ? ' active' : '');
                el.dataset.tabId = tab.id;

                const titleSpan = document.createElement('span');
                titleSpan.className = 'tab-title';
                titleSpan.textContent = tab.title || 'New Chat';
                el.appendChild(titleSpan);

                const closeBtn = document.createElement('button');
                closeBtn.className = 'tab-close';
                closeBtn.textContent = '×';
                closeBtn.title = 'Close tab';
                closeBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    closeTab(tab.id);
                });
                el.appendChild(closeBtn);

                el.addEventListener('click', () => switchToTab(tab.id));
                tabList.appendChild(el);
            });
        }

        async function switchToTab(tabId) {
            if (tabId === activeTabId) return;
            captureTabState(activeTabId);
            activeTabId = tabId;
            const tabs = await window.electronAPI.tabs.getAll();
            renderTabBar(tabs);
            const tab = tabs.find(t => t.id === tabId);
            if (tab) {
                applyTabState(tabStateCache[tabId]);
                // Update model display if function exists
                if (typeof updateModelDisplay === 'function') {
                    updateModelDisplay(tab.model || '');
                }
            }
        }

        async function createTab(model) {
            captureTabState(activeTabId);
            const tab = await window.electronAPI.tabs.create({
                title: 'New Chat',
                model: model || (typeof currentModelName !== 'undefined' ? currentModelName : ''),
                backend: 'ollama'
            });
            const tabs = await window.electronAPI.tabs.getAll();
            activeTabId = tab.id;
            renderTabBar(tabs);
            // Reset chat state for new tab
            if (typeof clearConversation === 'function') clearConversation();
        }

        async function closeTab(tabId) {
            const tabs = await window.electronAPI.tabs.getAll();
            if (tabs.length <= 1) return; // keep at least one
            await window.electronAPI.tabs.remove(tabId);
            const remaining = await window.electronAPI.tabs.getAll();
            if (activeTabId === tabId) {
                activeTabId = remaining[0].id;
            }
            renderTabBar(remaining);
            if (activeTabId === remaining[0].id && tabId !== remaining[0].id) {
                // switched to new tab — nothing extra needed
            }
        }

        async function initTabs() {
            let tabs = await window.electronAPI.tabs.getAll();
            if (!tabs || tabs.length === 0) {
                await window.electronAPI.tabs.create({ title: 'New Chat', model: '', backend: 'ollama' });
                tabs = await window.electronAPI.tabs.getAll();
            }
            activeTabId = tabs[0].id;
            renderTabBar(tabs);
        }

        // Wire new tab button
        const newTabBtn = document.getElementById('newTabButton');
        if (newTabBtn) {
            newTabBtn.addEventListener('click', () => createTab());
        }

        // Wire window controls
        const winMin = document.getElementById('winMinimize');
        const winMax = document.getElementById('winMaximize');
        const winClose = document.getElementById('winClose');
        if (winMin) winMin.addEventListener('click', () => window.electronAPI.window.minimize());
        if (winMax) winMax.addEventListener('click', () => window.electronAPI.window.maximize());
        if (winClose) winClose.addEventListener('click', () => window.electronAPI.window.close());

        // Initialize tabs
        initTabs();

        // Expose activeTabId getter for use in storage rewrites
        window._getActiveTabId = () => activeTabId;
        window._updateTabTitle = async (title) => {
            if (!activeTabId) return;
            await window.electronAPI.tabs.update(activeTabId, { title });
            const tabs = await window.electronAPI.tabs.getAll();
            renderTabBar(tabs);
        };
    }

});
