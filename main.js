'use strict';

const { app, BrowserWindow, ipcMain, shell, session, dialog, clipboard } = require('electron');
const path = require('path');
const Database = require('better-sqlite3');
const Store = require('electron-store');
const { NsisUpdater } = require('electron-updater');
const { CancellationToken } = require('builder-util-runtime');
const { computeSourceHash } = require('./proxy/build-info');

let win;
let db;
let store;
let isCleaningUp = false;
let pendingSecondInstanceFocus = false;
let shouldRelaunchAfterQuit = false;
let appUpdater = null;
let updateCheckPromise = null;
let updateDownloadPromise = null;
let isInstallingAppUpdate = false;
let expectedAppBuildInfo = null;
let proxyStartupError = null;

const GITHUB_RELEASES_OWNER = 'BorisHrzenjak';
const GITHUB_RELEASES_REPO = 'OllamaBrah';
const GITHUB_RELEASES_LATEST_API = `https://api.github.com/repos/${GITHUB_RELEASES_OWNER}/${GITHUB_RELEASES_REPO}/releases/latest`;
const GITHUB_RELEASES_PAGE = `https://github.com/${GITHUB_RELEASES_OWNER}/${GITHUB_RELEASES_REPO}/releases/latest`;
const APP_UPDATE_DOWNLOAD_TIMEOUT_MS = 5 * 60 * 1000;
const APP_UPDATE_DOWNLOAD_TIMEOUT_MESSAGE = 'Download timed out. Please try again.';
const PROXY_BASE_URL = 'http://127.0.0.1:3456';
const PROXY_HTTP_TIMEOUT_MS = 2500;
const PROXY_SHUTDOWN_WAIT_MS = 7000;
const PROXY_READY_WAIT_MS = 7000;

const updateState = {
    status: 'idle',
    currentVersion: null,
    latestVersion: null,
    releaseUrl: GITHUB_RELEASES_PAGE,
    publishedAt: null,
    releaseName: null,
    body: '',
    error: null,
    canAutoUpdate: false,
    downloadProgress: null,
};

function isAllowedExternalUrl(url) {
    if (typeof url !== 'string' || !url.trim()) return false;

    try {
        const parsed = new URL(url);
        return ['http:', 'https:', 'mailto:'].includes(parsed.protocol);
    } catch {
        return false;
    }
}

async function openExternalUrl(url) {
    if (!isAllowedExternalUrl(url)) {
        throw new Error('Invalid external URL');
    }

    await shell.openExternal(url);
}

function configureAppPaths() {
    if (app.isPackaged) return;

    const explicitDir = process.env.OLLAMABRAH_USER_DATA_DIR;
    const suffix = process.env.OLLAMABRAH_USER_DATA_SUFFIX
        || path.basename(__dirname).replace(/[^a-zA-Z0-9_.-]/g, '-');

    if (!explicitDir && suffix === 'ollama_brah') {
        console.log('[main] Using default dev userData path:', app.getPath('userData'));
        return;
    }

    const baseUserData = explicitDir || path.join(app.getPath('appData'), 'ollama-brah-dev', suffix);

    app.setPath('userData', baseUserData);
    app.setPath('sessionData', path.join(baseUserData, 'session'));
    console.log('[main] Dev userData path:', app.getPath('userData'));
}

configureAppPaths();

const gotSingleInstanceLock = app.requestSingleInstanceLock();

if (!gotSingleInstanceLock) {
    app.exit(0);
}

// ─── Database ────────────────────────────────────────────────────────────────

function initDatabase() {
    const dbPath = path.join(app.getPath('userData'), 'ollamabrah.db');
    db = new Database(dbPath);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');

    db.exec(`
        CREATE TABLE IF NOT EXISTS tabs (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL DEFAULT 'New Chat',
            model TEXT NOT NULL DEFAULT '',
            backend TEXT NOT NULL DEFAULT 'ollama',
            llama_path TEXT,
            active_conversation_id TEXT,
            position INTEGER NOT NULL DEFAULT 0,
            created_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS conversations (
            id TEXT PRIMARY KEY,
            tab_id TEXT NOT NULL,
            model TEXT NOT NULL,
            title TEXT NOT NULL DEFAULT 'New Conversation',
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL,
            FOREIGN KEY (tab_id) REFERENCES tabs(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_conversations_tab ON conversations(tab_id, updated_at DESC);

        CREATE TABLE IF NOT EXISTS messages (
            id TEXT PRIMARY KEY,
            conversation_id TEXT NOT NULL,
            role TEXT NOT NULL,
            content TEXT NOT NULL DEFAULT '',
            images_json TEXT,
            thinking TEXT,
            tokens_prompt INTEGER,
            tokens_eval INTEGER,
            eval_duration INTEGER,
            timestamp INTEGER NOT NULL,
            FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id, timestamp ASC);

        CREATE TABLE IF NOT EXISTS model_state (
            tab_id TEXT NOT NULL,
            model TEXT NOT NULL,
            system_prompt TEXT NOT NULL DEFAULT '',
            context_limit INTEGER,
            params_json TEXT,
            PRIMARY KEY (tab_id, model),
            FOREIGN KEY (tab_id) REFERENCES tabs(id) ON DELETE CASCADE
        );

        CREATE TABLE IF NOT EXISTS model_metadata (
            model TEXT PRIMARY KEY,
            context_limit_detected INTEGER,
            last_updated INTEGER
        );
    `);

    // Seed one default tab if empty
    const tabCount = db.prepare('SELECT COUNT(*) as c FROM tabs').get();
    if (tabCount.c === 0) {
        const now = Date.now();
        db.prepare(`INSERT INTO tabs (id, title, model, backend, position, created_at) VALUES (?, ?, ?, ?, ?, ?)`)
          .run(generateId(), 'New Chat', '', 'ollama', 0, now);
    }
}

// ─── Settings Store ───────────────────────────────────────────────────────────

function initStore() {
    store = new Store({
        defaults: {
            theme: 'dark',
            fontSize: 14,
            streamingEnabled: true,
            systemPrompt: '',
            contextLimit: 4096,
            ttsEnabled: false,
            ttsVoice: 'af_heart',
            webSearchEnabled: false,
            deepResearchEnabled: false,
            agentModeEnabled: false,
            memoryEnabled: false,
            chatWorkflowMode: 'chat',
            agentResearchMode: 'auto',
            agentMemoryMode: 'inject',
            agentSkillsMode: 'auto',
            updateNotificationsEnabled: true,
            memoryAutoInject: false,
            memoryAutoExtract: false,
            slashCommands: [],
            slashCommands_init: false,
            llamaCppConfig: {},
            modelCapabilities: {},
            personaPresets: [],
            installedSkills: ['deep-researcher', 'file-organizer', 'terminal-helper', 'web-extractor'],
        }
    });
}

// ─── Proxy ───────────────────────────────────────────────────────────────────

function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

function getExpectedAppBuildInfo() {
    if (!expectedAppBuildInfo) {
        expectedAppBuildInfo = {
            appName: 'ollama-brah',
            appVersion: app.getVersion(),
            packageVersion: require('./package.json').version,
            sourceHash: computeSourceHash(),
        };
    }
    return expectedAppBuildInfo;
}

function isMatchingProxyBuild(info) {
    const expected = getExpectedAppBuildInfo();
    if (!info || info.appName !== expected.appName) return false;
    if (info.appVersion !== expected.appVersion && info.packageVersion !== expected.packageVersion) return false;
    if (expected.sourceHash && info.sourceHash && info.sourceHash !== expected.sourceHash) return false;
    return true;
}

async function fetchProxyJson(pathname, options = {}) {
    const response = await fetch(`${PROXY_BASE_URL}${pathname}`, {
        ...options,
        signal: AbortSignal.timeout(options.timeoutMs || PROXY_HTTP_TIMEOUT_MS)
    });
    const text = await response.text();
    let body = null;
    if (text) {
        try { body = JSON.parse(text); } catch (err) { body = null; }
    }
    return { ok: response.ok, status: response.status, body };
}

async function inspectProxyOnPort() {
    try {
        const version = await fetchProxyJson('/api/version');
        if (version.ok && version.body?.appName === 'ollama-brah') {
            return {
                reachable: true,
                kind: 'versioned',
                buildInfo: version.body,
                matches: isMatchingProxyBuild(version.body),
            };
        }
        const readiness = await fetchProxyJson('/api/readiness');
        if (readiness.ok && readiness.body?.checks?.proxy) {
            return {
                reachable: true,
                kind: 'legacy',
                matches: false,
                reason: 'Ollama Brah proxy is running without /api/version',
            };
        }
        return {
            reachable: true,
            kind: 'foreign',
            matches: false,
            reason: `/api/version returned HTTP ${version.status}`,
        };
    } catch (err) {
        try {
            const readiness = await fetchProxyJson('/api/readiness');
            if (readiness.ok && readiness.body?.checks?.proxy) {
                return {
                    reachable: true,
                    kind: 'legacy',
                    matches: false,
                    reason: 'Ollama Brah proxy is running without /api/version',
                };
            }
            return {
                reachable: true,
                kind: 'foreign',
                matches: false,
                reason: `/api/version unavailable and /api/readiness returned HTTP ${readiness.status}`,
            };
        } catch {
            return { reachable: false, kind: 'none', matches: false };
        }
    }
}

async function waitForProxyDown(timeoutMs = PROXY_SHUTDOWN_WAIT_MS) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        const inspection = await inspectProxyOnPort();
        if (!inspection.reachable) return true;
        await sleep(250);
    }
    return false;
}

async function waitForMatchingProxy(timeoutMs = PROXY_READY_WAIT_MS) {
    const deadline = Date.now() + timeoutMs;
    let lastInspection = null;
    while (Date.now() < deadline) {
        lastInspection = await inspectProxyOnPort();
        if (lastInspection.reachable && lastInspection.kind === 'versioned' && lastInspection.matches) {
            return lastInspection.buildInfo;
        }
        await sleep(250);
    }
    const detail = lastInspection?.reason || (lastInspection?.buildInfo ? JSON.stringify(lastInspection.buildInfo) : 'not reachable');
    throw new Error(`Proxy did not start with the expected build info (${detail}).`);
}

async function stopExistingProxy(reason = 'replace') {
    const inspection = await inspectProxyOnPort();
    if (!inspection.reachable) return { stopped: false, reason: 'not_running' };

    if (inspection.kind === 'foreign') {
        throw new Error(`Port 3456 is already owned by another process (${inspection.reason || 'unknown service'}). Stop that process and restart Ollama Brah.`);
    }

    console.log(`[main] Existing ${inspection.kind} proxy detected, requesting shutdown before ${reason}...`);
    const response = await fetchProxyJson('/api/shutdown', {
        method: 'POST',
        timeoutMs: PROXY_HTTP_TIMEOUT_MS,
    });
    if (!response.ok) {
        throw new Error(`Existing proxy refused shutdown with HTTP ${response.status}.`);
    }

    const stopped = await waitForProxyDown();
    if (!stopped) {
        throw new Error(`Existing proxy did not stop within ${PROXY_SHUTDOWN_WAIT_MS}ms.`);
    }
    return { stopped: true, reason: inspection.kind };
}

function prepareProxyEnvironment() {
    const expected = getExpectedAppBuildInfo();
    process.env.ALLOWED_ORIGIN = 'electron-app';
    process.env.USER_DATA_PATH = app.getPath('userData');
    process.env.MEMORY_DIR = path.join(app.getPath('userData'), 'memory');
    process.env.SKILLS_DIR = path.join(app.getPath('userData'), 'skills');
    process.env.OLLAMA_BRAH_APP_VERSION = expected.appVersion;
    process.env.OLLAMA_BRAH_PACKAGE_VERSION = expected.packageVersion;
    process.env.OLLAMA_BRAH_SOURCE_HASH = expected.sourceHash || '';
}

// Extra grants and trusted mode last only for this desktop session.
let extraFolders = [];
let filePreset = 'ask';
function setFilePreset(next) {
    if (filePreset === next) return;
    if (next === 'full' || filePreset === 'full') store.set('agentFullAccess', next === 'full');
    const revoke = filePreset === 'full';
    filePreset = next;
    if (revoke) require('./proxy/agent-run-manager').cancelFullAccessRuns();
}
const desktopTools = { desktop: false, clipboard: false, execution: false };
function desktopSelection() {
    return {
        ...desktopTools,
        workspace: store.get('agentWorkspaceRoot', null),
        research: store.get('agentResearchMode', 'auto'),
        extra: extraFolders,
        preset: filePreset,
    };
}

async function startProxy() {
    prepareProxyEnvironment();

    // Load API keys saved via the settings UI into process.env so the proxy can use them
    const ollamaBaseUrl = store.get('ollamaApiBaseUrl');
    const tavilyKey = store.get('tavilyApiKey', '');
    const exaKey    = store.get('exaApiKey', '');
    if (typeof ollamaBaseUrl === 'string' && ollamaBaseUrl.trim()) {
        process.env.OLLAMA_API_BASE_URL = ollamaBaseUrl.trim();
    }
    if (tavilyKey) process.env.TAVILY_API_KEY = tavilyKey;
    if (exaKey)    process.env.EXA_API_KEY    = exaKey;
    try {
        await stopExistingProxy('startup');
        delete require.cache[require.resolve('./proxy/server.js')];
        require('./proxy/server.js');
        // Read the current desktop selection even on resume. Load after proxy environment setup.
        require('./proxy/agent/files').bindSelection(desktopSelection);
        require('./proxy/agent/structured').bindStore(store);
        try { await require('./proxy/agent/execution').cleanInterruptedScripts(); }
        catch (error) { console.warn('[main] Could not clean interrupted scripts:', error.message); }
        const buildInfo = await waitForMatchingProxy();
        proxyStartupError = null;
        console.log(`[main] Proxy server started (${buildInfo.appVersion}, ${buildInfo.sourceHash || 'no-hash'})`);
    } catch (err) {
        proxyStartupError = err.message;
        console.error('[main] Proxy server failed to start:', err);
    }
}

async function restartProxy() {
    prepareProxyEnvironment();
    try {
        await stopExistingProxy('restart');
        delete require.cache[require.resolve('./proxy/server.js')];
        require('./proxy/server.js');
        const buildInfo = await waitForMatchingProxy();
        proxyStartupError = null;
        return { ok: true, buildInfo };
    } catch (err) {
        proxyStartupError = err.message;
        console.error('[main] Proxy restart failed:', err);
        return { ok: false, error: err.message };
    }
}

async function cleanupAppResources() {
    if (isCleaningUp) return;
    isCleaningUp = true;

    try {
        desktopTools.execution = false;
        await require('./proxy/agent/execution').stopExecutions();
        const { getServerInstance } = require('./proxy/router');
        const { getWhisperProcess } = require('./proxy/stt');
        const { getLlamaProcess } = require('./proxy/llm');

        const server = typeof getServerInstance === 'function' ? getServerInstance() : null;
        const whisperProcess = typeof getWhisperProcess === 'function' ? getWhisperProcess() : null;
        const llamaProcess = typeof getLlamaProcess === 'function' ? getLlamaProcess() : null;

        if (llamaProcess) {
            try { llamaProcess.kill(); } catch (err) {}
        }
        if (whisperProcess) {
            try { whisperProcess.kill(); } catch (err) {}
        }
        if (server) {
            await new Promise(resolve => {
                const timeout = setTimeout(resolve, 3000);
                server.close(() => { clearTimeout(timeout); resolve(); });
            });
        }
    } catch (err) {
        console.warn('[main] Cleanup warning:', err.message);
    }

    if (db) {
        try { db.close(); } catch (err) {}
        db = null;
    }
}

// ─── Window ───────────────────────────────────────────────────────────────────

function createWindow() {
    const preload = path.join(__dirname, 'preload.js');
    win = new BrowserWindow({
        width: 1400,
        height: 900,
        minWidth: 800,
        minHeight: 600,
        icon: path.join(__dirname, 'assets', 'icon.ico'),
        titleBarStyle: 'hidden',
        backgroundColor: '#0a0a0a',
        webPreferences: {
            preload,
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: false,
            autoplayPolicy: 'no-user-gesture-required'
        }
    });

    win.webContents.setWindowOpenHandler(({ url }) => {
        if (isAllowedExternalUrl(url)) {
            void openExternalUrl(url);
        }
        return { action: 'deny' };
    });

    win.webContents.on('will-navigate', (event, url) => {
        if (url === win.webContents.getURL()) return;

        if (isAllowedExternalUrl(url)) {
            event.preventDefault();
            void openExternalUrl(url);
            return;
        }

        const isLocalAppFile = url.startsWith('file://');
        if (!isLocalAppFile) {
            event.preventDefault();
        }
    });

    win.loadFile(path.join(__dirname, 'renderer', 'chat.html'));
    win.webContents.once('did-finish-load', broadcastUpdateState);

    win.once('ready-to-show', () => {
        if (pendingSecondInstanceFocus) {
            pendingSecondInstanceFocus = false;
            if (win && !win.isDestroyed()) {
                win.show();
                win.focus();
            }
        }
    });

}

function focusMainWindow() {
    if (!win || win.isDestroyed()) return false;
    if (win.isMinimized()) win.restore();
    if (!win.isVisible()) win.show();
    win.focus();
    return true;
}

// ─── IPC Handlers ────────────────────────────────────────────────────────────

function generateId() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function registerIpcHandlers() {

    // App
    ipcMain.handle('app:getVersion', () => app.getVersion());
    ipcMain.handle('app:getBuildInfo', () => ({
        ...getExpectedAppBuildInfo(),
        proxyStartupError,
    }));
    ipcMain.handle('app:restartProxy', async () => restartProxy());
    ipcMain.handle('app:getUpdateState', () => snapshotUpdateState());
    ipcMain.handle('app:checkForUpdates', async () => {
        return checkForAppUpdate();
    });
    ipcMain.handle('app:downloadUpdate', async () => {
        return downloadAppUpdate();
    });
    ipcMain.handle('app:installUpdate', async () => {
        return installAppUpdate();
    });
    ipcMain.handle('app:openExternal', async (_e, url) => {
        await openExternalUrl(url);
    });
    ipcMain.handle('app:writeClipboard', async (_e, text) => {
        clipboard.writeText(String(text || ''));
        return true;
    });

    // Store
    ipcMain.handle('store:get', (_e, key, def) => {
        const val = store.get(key);
        return val !== undefined ? val : def;
    });
    ipcMain.handle('store:set', (_e, key, val) => {
        if (typeof key !== 'string' || key.split('.')[0] === 'agentFullAccess') throw new Error('Use Agent permissions.');
        if (key === 'agentWorkspaceRoot') {
            extraFolders = [];
            if (filePreset !== 'full') setFilePreset('ask');
        }
        store.set(key, val);
    });
    ipcMain.handle('store:delete', (_e, key) => {
        if (key === 'agentFullAccess') setFilePreset('ask');
        store.delete(key);
    });
    ipcMain.handle('store:getAll', () => store.store);

    // Tabs
    ipcMain.handle('tabs:getAll', () => {
        return db.prepare('SELECT * FROM tabs ORDER BY position ASC, created_at ASC').all();
    });

    ipcMain.handle('tabs:create', (_e, data) => {
        const id = generateId();
        const now = Date.now();
        const pos = (db.prepare('SELECT MAX(position) as m FROM tabs').get().m || 0) + 1;
        db.prepare(`INSERT INTO tabs (id, title, model, backend, llama_path, active_conversation_id, position, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
          .run(id, data.title || 'New Chat', data.model || '', data.backend || 'ollama',
               data.llama_path || null, null, pos, now);
        return db.prepare('SELECT * FROM tabs WHERE id = ?').get(id);
    });

    ipcMain.handle('tabs:update', (_e, id, changes) => {
        const allowed = ['title','model','backend','llama_path','active_conversation_id','position'];
        const keys = Object.keys(changes).filter(k => allowed.includes(k));
        if (!keys.length) return;
        const sets = keys.map(k => `${k} = ?`).join(', ');
        const vals = keys.map(k => changes[k]);
        db.prepare(`UPDATE tabs SET ${sets} WHERE id = ?`).run(...vals, id);
    });

    ipcMain.handle('tabs:remove', (_e, id) => {
        // Keep at least one tab
        const count = db.prepare('SELECT COUNT(*) as c FROM tabs').get().c;
        if (count <= 1) return { error: 'Cannot remove last tab' };
        db.prepare('DELETE FROM tabs WHERE id = ?').run(id);
    });

    ipcMain.handle('tabs:reorder', (_e, ids) => {
        const update = db.prepare('UPDATE tabs SET position = ? WHERE id = ?');
        const run = db.transaction((ids) => {
            ids.forEach((id, i) => update.run(i, id));
        });
        run(ids);
    });

    ipcMain.handle('tabs:setActiveConversation', (_e, tabId, convId) => {
        db.prepare('UPDATE tabs SET active_conversation_id = ? WHERE id = ?').run(convId, tabId);
    });

    // Conversations
    ipcMain.handle('db:loadConversations', (_e, tabId) => {
        return db.prepare('SELECT * FROM conversations WHERE tab_id = ? ORDER BY updated_at DESC').all(tabId);
    });

    ipcMain.handle('db:createConversation', (_e, tabId, model, title) => {
        const id = generateId();
        const now = Date.now();
        db.prepare(`INSERT INTO conversations (id, tab_id, model, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`)
          .run(id, tabId, model || '', title || 'New Conversation', now, now);
        return db.prepare('SELECT * FROM conversations WHERE id = ?').get(id);
    });

    ipcMain.handle('db:updateConversation', (_e, id, changes) => {
        const allowed = ['title','model','updated_at'];
        const keys = Object.keys(changes).filter(k => allowed.includes(k));
        if (!keys.length) return;
        const sets = keys.map(k => `${k} = ?`).join(', ');
        const vals = keys.map(k => changes[k]);
        db.prepare(`UPDATE conversations SET ${sets} WHERE id = ?`).run(...vals, id);
    });

    ipcMain.handle('db:deleteConversation', (_e, id) => {
        db.prepare('DELETE FROM conversations WHERE id = ?').run(id);
    });

    // Messages
    ipcMain.handle('db:loadMessages', (_e, convId) => {
        return db.prepare('SELECT * FROM messages WHERE conversation_id = ? ORDER BY timestamp ASC').all(convId);
    });

    ipcMain.handle('db:appendMessage', (_e, convId, msg) => {
        const id = msg.id || generateId();
        const now = msg.timestamp || Date.now();
        db.prepare(`INSERT OR REPLACE INTO messages
            (id, conversation_id, role, content, images_json, thinking, tokens_prompt, tokens_eval, eval_duration, timestamp)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .run(id, convId, msg.role, msg.content || '', msg.images_json || null,
               msg.thinking || null, msg.tokens_prompt || null, msg.tokens_eval || null,
               msg.eval_duration || null, now);
        // Update conversation updated_at
        db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(now, convId);
        return id;
    });

    ipcMain.handle('db:deleteMessage', (_e, id) => {
        db.prepare('DELETE FROM messages WHERE id = ?').run(id);
    });

    ipcMain.handle('db:clearMessages', (_e, convId) => {
        db.prepare('DELETE FROM messages WHERE conversation_id = ?').run(convId);
    });

    // Model state
    ipcMain.handle('db:loadModelState', (_e, tabId, model) => {
        return db.prepare('SELECT * FROM model_state WHERE tab_id = ? AND model = ?').get(tabId, model) || null;
    });

    ipcMain.handle('db:saveModelState', (_e, tabId, model, s) => {
        db.prepare(`INSERT OR REPLACE INTO model_state (tab_id, model, system_prompt, context_limit, params_json)
                    VALUES (?, ?, ?, ?, ?)`)
          .run(tabId, model, s.system_prompt || '', s.context_limit || null, s.params_json || null);
    });

    // Model metadata (detected context limits)
    ipcMain.handle('db:getDetectedContextLimit', (_e, model) => {
        const row = db.prepare('SELECT context_limit_detected FROM model_metadata WHERE model = ?').get(model);
        return row ? row.context_limit_detected : null;
    });

    ipcMain.handle('db:saveDetectedContextLimit', (_e, model, limit) => {
        db.prepare(`INSERT OR REPLACE INTO model_metadata (model, context_limit_detected, last_updated)
                    VALUES (?, ?, ?)`)
          .run(model, limit, Date.now());
    });

    ipcMain.handle('db:getAllDetectedContextLimits', () => {
        const rows = db.prepare('SELECT model, context_limit_detected FROM model_metadata').all();
        const result = {};
        for (const row of rows) {
            result[row.model] = row.context_limit_detected;
        }
        return result;
    });

    // Dashboard stats
    ipcMain.handle('db:getDashboardStats', () => {
        const totalConversations = db.prepare('SELECT COUNT(*) as c FROM conversations').get().c;
        const totalMessages = db.prepare('SELECT COUNT(*) as c FROM messages').get().c;
        const totalTabs = db.prepare('SELECT COUNT(*) as c FROM tabs').get().c;
        const modelsUsed = db.prepare('SELECT DISTINCT model FROM conversations WHERE model != ""').all().map(r => r.model);
        const tokenStats = db.prepare('SELECT SUM(tokens_prompt) as tp, SUM(tokens_eval) as te FROM messages').get();
        return {
            totalConversations,
            totalMessages,
            totalTabs,
            modelsUsed,
            tokensPrompt: tokenStats.tp || 0,
            tokensEval: tokenStats.te || 0,
        };
    });

    // Window controls
    ipcMain.handle('window:minimize', () => win.minimize());
    ipcMain.handle('window:maximize', () => win.isMaximized() ? win.unmaximize() : win.maximize());
    ipcMain.handle('window:close', () => win.close());

    // Skills
    ipcMain.handle('skills:pickFolder', async () => {
        const result = await dialog.showOpenDialog(win, { properties: ['openDirectory'] });
        return result.canceled ? null : result.filePaths[0];
    });

    ipcMain.handle('workspace:pickFolder', async () => {
        const result = await dialog.showOpenDialog(win, { properties: ['openDirectory'] });
        return result.canceled ? null : result.filePaths[0];
    });

    const { nativeAgentEnabled } = require('./proxy/agent-runs');
    if (nativeAgentEnabled() && store.get('agentFullAccess') === true) filePreset = 'full';
    function checkDesktopSender(event) {
        if (!nativeAgentEnabled() || event.senderFrame !== win?.webContents.mainFrame ||
            require('node:url').fileURLToPath(event.senderFrame.url) !== path.join(__dirname, 'renderer', 'chat.html')) {
            throw new Error('Desktop tools require the native conversation window.');
        }
    }

    ipcMain.handle('workspace:tool-format', (event, model, enabled) => {
        checkDesktopSender(event);
        return require('./proxy/agent/structured').preference(model, enabled);
    });

    ipcMain.handle('workspace:start-full', (event, body) => {
        checkDesktopSender(event);
        if (filePreset !== 'full') throw new Error('Full access is off. Check Agent permissions.');
        return require('./proxy/agent-run-manager').startAgentRun(body, true);
    });

    ipcMain.handle('workspace:capability', async (event, name, enabled) => {
        checkDesktopSender(event);
        if (!Object.hasOwn(desktopTools, name) || typeof enabled !== 'boolean') throw new Error('Invalid desktop setting.');
        desktopTools[name] = enabled;
        if (name === 'execution' && !enabled) await require('./proxy/agent/execution').stopExecutions();
    });

    ipcMain.handle('workspace:decision', async (event, id, approved, preview) => {
        checkDesktopSender(event);
        const { pendingPermissions } = require('./proxy/tools');
        const request = pendingPermissions.get(id);
        if (!request?.desktop) return { status: 404 };
        if (typeof approved !== 'boolean' || JSON.stringify(preview) !== JSON.stringify(request.preview)) {
            throw new Error('The preview changed. Reopen this task before approving.');
        }
        if (approved && request.preview.installation) {
            const choice = await dialog.showMessageBox(win, {
                type: 'warning', buttons: ['Cancel', 'Approve installation'], defaultId: 0, cancelId: 0,
                message: 'Separately approve installing software on this PC?',
                detail: Object.values(request.preview).join('\n'),
            });
            approved = choice.response === 1;
        }
        if (pendingPermissions.get(id) !== request) return { status: 404 };
        request.resolve(approved, 'once');
        return { ok: true, approved };
    });

    // Resolve only actual output events. Neither message text nor a path from
    // the renderer is authority to launch a file or open Explorer.
    ipcMain.handle('workspace:artifact', async (_event, runId, index, action) => {
        if (!nativeAgentEnabled() || typeof runId !== 'string' ||
            !/^run_[a-z0-9]+_[a-z0-9]+$/.test(runId) || !Number.isSafeInteger(index) || index < 0 ||
            !['open', 'show'].includes(action)) throw new Error('Invalid artifact request.');
        const { getRun, readRunEvents } = require('./proxy/agent-runs');
        const run = getRun(runId);
        if (run?.implementation !== 'native') throw new Error('Native run unavailable.');
        const change = readRunEvents(runId).filter(e => e.type === 'file_changed')[index];
        if (change?.result?.status !== 'done') throw new Error('Output unavailable.');
        const access = require('./proxy/agent/files').accessFor(run.requestBody);
        const file = access.resolve(change.result.destination || change.result.path);
        if (file !== change.affected.at(-1)) throw new Error('Output location changed.');
        if (action === 'show') return shell.showItemInFolder(file);
        if (!require('node:fs').statSync(file).isFile() || !require('./proxy/agent/desktop').canOpen(file)) {
            throw new Error('Use Show in folder to inspect this file type.');
        }
        const error = await shell.openPath(file);
        if (error) throw new Error(error);
    });

    ipcMain.handle('workspace:native', async (event, action, undoId) => {
        if (!nativeAgentEnabled()) return null;
        checkDesktopSender(event);
        const { latestUndo, undo } = require('./proxy/agent/changes');
        const { workspace } = desktopSelection();
        const workingFolder = state => state.workspace || (state.preset === 'full' ? require('node:os').homedir() : null);
        const { accessFor, captureAccess, workspaceRoot } = require('./proxy/agent/files');
        let message = '';
        if (action === 'clear') {
            extraFolders = [];
            setFilePreset('ask');
            store.set('agentWorkspaceRoot', null);
        } else if (action === 'add-read' || action === 'add-write') {
            if (!workspace || extraFolders.length >= 7) throw new Error('Select a primary folder first. Limit 8 folders.');
            const readOnly = action === 'add-read';
            const result = await dialog.showOpenDialog(win, {
                title: readOnly ? 'Add read-only folder' : 'Add writable folder', properties: ['openDirectory'],
            });
            if (!result.canceled && desktopSelection().workspace === workspace) {
                const folder = workspaceRoot(result.filePaths[0], filePreset === 'full');
                if ([workspace, ...extraFolders.map(f => f.path)].some(p => path.relative(p, folder) === '')) {
                    throw new Error('Folder already selected.');
                }
                extraFolders = [...extraFolders, { path: folder, readOnly }];
                if (filePreset === 'trusted') setFilePreset('ask');
            }
        } else if (action === 'read' || action === 'ask') {
            setFilePreset(action);
        } else if (action === 'full' && filePreset !== 'full') {
            const result = await dialog.showMessageBox(win, {
                type: 'warning', buttons: ['Cancel', 'Enable Full access'], defaultId: 0, cancelId: 0,
                message: 'Allow the Agent to work across this PC without asking?',
                detail: 'New Agent tasks can read, change and recycle files outside selected folders and run commands and scripts as you. ' +
                    'Code can access private data, use the network and cause permanent damage. There is no sandbox or undo for code.\n\n' +
                    'This stays on after restart. Select Ask before changes to turn it off and stop active Full access tasks.',
            });
            if (result.response === 1) setFilePreset('full');
        } else if (action === 'trusted' && !workspace) {
            message = 'Select a folder before choosing Trusted workspace.';
        } else if (action === 'trusted' && workspace) {
            const result = await dialog.showMessageBox(win, {
                type: 'warning', buttons: ['Cancel', 'Trust folders'], defaultId: 0, cancelId: 0,
                message: 'Allow changes without asking in these writable folders for this session?',
                detail: [workspace, ...extraFolders.filter(f => !f.readOnly).map(f => f.path)].join('\n') +
                    '\nRecycling and outbound web requests still require approval.',
            });
            if (result.response === 1 && desktopSelection().workspace === workspace) setFilePreset('trusted');
        } else if (action === 'undo') {
            const preview = latestUndo(workingFolder(desktopSelection()));
            if (undoId !== undefined && preview?.id !== undoId) throw new Error('Undo history changed. Review the latest change.');
            if (!preview) message = 'No recent changes to undo.';
            else {
                const choice = await dialog.showMessageBox(win, {
                    type: 'question', buttons: ['Cancel', 'Undo'], defaultId: 0, cancelId: 0,
                    message: 'Undo these changes? New files will be removed. Later edits will be preserved.',
                    detail: preview.actions.join('\n'),
                });
                if (choice.response === 1) {
                    const access = accessFor({ nativeAccess: captureAccess({ workspaceRoot: workspace }, filePreset === 'full') });
                    message = undo(access, preview).map(r => r.action + ' — ' + (r.error || r.status)).join('\n');
                }
            }
        }
        const state = desktopSelection();
        const folder = workingFolder(state);
        return { ...state, message, undoId: folder && latestUndo(folder)?.id };
    });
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

function normalizeVersion(version) {
    return String(version || '').replace(/^v/i, '').trim();
}

function snapshotUpdateState() {
    return {
        ...updateState,
        currentVersion: updateState.currentVersion || app.getVersion(),
        downloadProgress: updateState.downloadProgress ? { ...updateState.downloadProgress } : null,
    };
}

function broadcastUpdateState() {
    if (!win || win.isDestroyed()) return;
    win.webContents.send('app:updateStatus', snapshotUpdateState());
}

function setUpdateState(patch = {}, { broadcast = true } = {}) {
    Object.assign(updateState, patch);
    if (broadcast) broadcastUpdateState();
    return snapshotUpdateState();
}

function canAutoUpdateInApp() {
    return Boolean(appUpdater) && app.isPackaged && process.platform === 'win32';
}

async function fetchLatestReleaseInfo() {
    const currentVersion = app.getVersion();

    try {
        const response = await fetch(GITHUB_RELEASES_LATEST_API, {
            headers: {
                'Accept': 'application/vnd.github+json',
                'User-Agent': `OllamaBrah/${currentVersion}`,
            },
            signal: AbortSignal.timeout(10000),
        });

        if (!response.ok) {
            throw new Error(`GitHub responded with ${response.status}`);
        }

        const release = await response.json();
        const latestVersion = normalizeVersion(release.tag_name);
        const releaseUrl = release.html_url || GITHUB_RELEASES_PAGE;

        if (!latestVersion) {
            throw new Error('Latest release tag is missing');
        }

        if (compareVersions(latestVersion, currentVersion) <= 0) {
            return {
                status: 'up-to-date',
                currentVersion,
                latestVersion,
                releaseUrl,
            };
        }

        return {
            status: 'update-available',
            currentVersion,
            latestVersion,
            releaseUrl,
            publishedAt: release.published_at || null,
            releaseName: release.name || null,
            body: typeof release.body === 'string' ? release.body : '',
        };
    } catch (error) {
        return {
            status: 'error',
            currentVersion,
            releaseUrl: GITHUB_RELEASES_PAGE,
            error: error.message || 'Unable to check for updates',
        };
    }
}

function initAppUpdater() {
    setUpdateState({
        currentVersion: app.getVersion(),
        canAutoUpdate: false,
    }, { broadcast: false });

    if (!app.isPackaged || process.platform !== 'win32') {
        return;
    }

    appUpdater = new NsisUpdater();
    appUpdater.autoDownload = false;
    appUpdater.autoInstallOnAppQuit = false;
    appUpdater.disableWebInstaller = true;

    appUpdater.on('checking-for-update', () => {
        setUpdateState({
            status: 'checking',
            currentVersion: app.getVersion(),
            canAutoUpdate: true,
            error: null,
            downloadProgress: null,
        });
    });

    appUpdater.on('update-available', (info) => {
        const latestVersion = normalizeVersion(info?.version);
        setUpdateState({
            status: 'update-available',
            currentVersion: app.getVersion(),
            latestVersion: latestVersion || updateState.latestVersion,
            canAutoUpdate: true,
            error: null,
            downloadProgress: null,
        });
    });

    appUpdater.on('update-not-available', (info) => {
        setUpdateState({
            status: 'up-to-date',
            currentVersion: app.getVersion(),
            latestVersion: normalizeVersion(info?.version) || app.getVersion(),
            canAutoUpdate: true,
            error: null,
            downloadProgress: null,
        });
    });

    appUpdater.on('download-progress', (info) => {
        setUpdateState({
            status: 'downloading',
            currentVersion: app.getVersion(),
            canAutoUpdate: true,
            error: null,
            downloadProgress: {
                percent: Number(info?.percent || 0),
                transferred: Number(info?.transferred || 0),
                total: Number(info?.total || 0),
                bytesPerSecond: Number(info?.bytesPerSecond || 0),
            },
        });
    });

    appUpdater.on('update-downloaded', (info) => {
        setUpdateState({
            status: 'update-downloaded',
            currentVersion: app.getVersion(),
            latestVersion: normalizeVersion(info?.version) || updateState.latestVersion,
            canAutoUpdate: true,
            error: null,
            downloadProgress: {
                percent: 100,
                transferred: updateState.downloadProgress?.total || 0,
                total: updateState.downloadProgress?.total || 0,
                bytesPerSecond: 0,
            },
        });
    });

    appUpdater.on('error', (error) => {
        const hasKnownUpdate = updateState.latestVersion
            && compareVersions(updateState.latestVersion, app.getVersion()) > 0;

        setUpdateState({
            status: hasKnownUpdate ? 'error' : 'error',
            currentVersion: app.getVersion(),
            canAutoUpdate: true,
            error: error?.message || 'Unable to update right now.',
        });
    });

}

async function checkForPackagedAppUpdate() {
    if (!canAutoUpdateInApp()) {
        return snapshotUpdateState();
    }

    if (updateState.status === 'update-downloaded') {
        return snapshotUpdateState();
    }

    if (updateCheckPromise) {
        return updateCheckPromise;
    }

    updateCheckPromise = (async () => {
        try {
            await appUpdater.checkForUpdates();
        } catch (error) {
            setUpdateState({
                status: 'error',
                currentVersion: app.getVersion(),
                canAutoUpdate: true,
                error: error?.message || 'Unable to check for updates right now.',
            });
            return snapshotUpdateState();
        } finally {
            updateCheckPromise = null;
        }
    })();

    return updateCheckPromise;
}

async function checkForAppUpdate() {
    const currentVersion = app.getVersion();

    const [releaseInfo, packagedState] = await Promise.all([
        fetchLatestReleaseInfo(),
        checkForPackagedAppUpdate(),
    ]);

    const nextState = packagedState || snapshotUpdateState();
    const latestVersion = normalizeVersion(releaseInfo.latestVersion || nextState.latestVersion);

    let status = nextState.status;
    if (status !== 'downloading' && status !== 'update-downloaded' && !(status === 'error' && latestVersion)) {
        status = releaseInfo.status;
    }

    return setUpdateState({
        status,
        currentVersion,
        latestVersion: latestVersion || null,
        releaseUrl: releaseInfo.releaseUrl || nextState.releaseUrl || GITHUB_RELEASES_PAGE,
        publishedAt: releaseInfo.publishedAt || null,
        releaseName: releaseInfo.releaseName || null,
        body: typeof releaseInfo.body === 'string' ? releaseInfo.body : '',
        error: status === 'error' ? (nextState.error || releaseInfo.error || 'Unable to check for updates') : null,
        canAutoUpdate: canAutoUpdateInApp(),
    });
}

async function downloadAppUpdate() {
    if (!canAutoUpdateInApp()) {
        throw new Error('In-app updates are only available in installed Windows builds.');
    }

    if (updateState.status === 'update-downloaded') {
        return snapshotUpdateState();
    }

    if (updateDownloadPromise) {
        return updateDownloadPromise;
    }

    if (!updateState.latestVersion || compareVersions(updateState.latestVersion, app.getVersion()) <= 0) {
        await checkForAppUpdate();
    }

    if (!updateState.latestVersion || compareVersions(updateState.latestVersion, app.getVersion()) <= 0) {
        throw new Error('No newer update is currently available.');
    }

    updateDownloadPromise = (async () => {
        const cancellationToken = new CancellationToken();
        let downloadTimeoutId = null;
        let didTimeout = false;

        try {
            setUpdateState({
                status: 'downloading',
                canAutoUpdate: true,
                error: null,
                downloadProgress: updateState.downloadProgress || {
                    percent: 0,
                    transferred: 0,
                    total: 0,
                    bytesPerSecond: 0,
                },
            });

            const downloadPromise = appUpdater.downloadUpdate(cancellationToken);
            const timeoutPromise = new Promise((_, reject) => {
                downloadTimeoutId = setTimeout(() => {
                    didTimeout = true;
                    cancellationToken.cancel();
                    reject(new Error(APP_UPDATE_DOWNLOAD_TIMEOUT_MESSAGE));
                }, APP_UPDATE_DOWNLOAD_TIMEOUT_MS);
            });

            await Promise.race([downloadPromise, timeoutPromise]);
            return snapshotUpdateState();
        } catch (error) {
            if (didTimeout) {
                return setUpdateState({
                    status: 'error',
                    canAutoUpdate: true,
                    error: APP_UPDATE_DOWNLOAD_TIMEOUT_MESSAGE,
                    downloadProgress: null,
                });
            }

            throw error;
        } finally {
            if (downloadTimeoutId) {
                clearTimeout(downloadTimeoutId);
            }
            cancellationToken.dispose();
            updateDownloadPromise = null;
        }
    })();

    return updateDownloadPromise;
}

async function installAppUpdate() {
    if (!canAutoUpdateInApp()) {
        throw new Error('In-app updates are only available in installed Windows builds.');
    }

    if (updateState.status !== 'update-downloaded') {
        throw new Error('The update is not downloaded yet.');
    }

    shouldRelaunchAfterQuit = false;
    isInstallingAppUpdate = true;
    setUpdateState({
        status: 'installing',
        canAutoUpdate: true,
        error: null,
    });
    await cleanupAppResources();
    appUpdater.quitAndInstall(false, true);
    return true;
}

// ─── App lifecycle ────────────────────────────────────────────────────────────

if (gotSingleInstanceLock) {
    app.on('second-instance', () => {
        if (isCleaningUp) {
            shouldRelaunchAfterQuit = true;
            return;
        }

        if (focusMainWindow()) {
            return;
        }

        pendingSecondInstanceFocus = true;
        if (app.isReady()) createWindow();
    });

    app.whenReady().then(async () => {
        initDatabase();
        initStore();
        initAppUpdater();
        await startProxy();
        registerIpcHandlers();

        // Grant microphone permission for voice input
        session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
            callback(permission === 'microphone' || permission === 'media');
        });
        session.defaultSession.setPermissionCheckHandler((_webContents, permission) => {
            if (permission === 'microphone') return true;
            return null;
        });

        createWindow();

        app.on('activate', () => {
            if (BrowserWindow.getAllWindows().length === 0) createWindow();
        });
    });

    app.on('before-quit', (event) => {
        if (isInstallingAppUpdate) return;
        if (isCleaningUp) return;
        event.preventDefault();
        const forceExitTimer = setTimeout(() => app.exit(0), 5000);
        cleanupAppResources().finally(() => {
            clearTimeout(forceExitTimer);
            if (shouldRelaunchAfterQuit) {
                app.relaunch();
            }
            app.exit(0);
        });
    });

    app.on('window-all-closed', () => {
        if (process.platform !== 'darwin') app.quit();
    });
}
