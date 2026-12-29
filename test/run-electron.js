'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const electron = require('electron');

// Electron can hold SQLite and Chromium files open until the process exits.
// The desktop and migration launchers own their separate multi-process profiles.
const args = process.argv.slice(2);
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ollamabrah-test-'));
try {
    const child = spawnSync(electron, [path.join(__dirname, 'electron-chat.test.js'), ...args], {
        stdio: 'inherit',
        windowsHide: !args.some(arg => arg.startsWith('--review-')),
        env: { ...process.env, TEST_CHAT_PROFILE: profile },
    });
    if (child.error) throw child.error;
    process.exitCode = child.status ?? 1;
} finally {
    // Only remove this invocation's directory, even on a failed or cancelled run.
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 });
    console.log('Removed temporary Electron profile', profile);
}
