'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { setTimeout: sleep } = require('node:timers/promises');

// Both PIDs are recorded by our own script in a fresh test directory.
// Tests observe them only. Cleanup belongs entirely to the app.
const tree = [
    '$child = Start-Process (Join-Path $PSHOME "powershell.exe") -WindowStyle Hidden -PassThru -ArgumentList "-NoProfile -NonInteractive -Command Start-Sleep -Seconds 90"',
    '[IO.File]::WriteAllText((Join-Path (Get-Location) "tree.txt"), "$PID $($child.Id)")',
    'Start-Sleep -Seconds 90',
].join('\n');

function alive(pid) {
    try { process.kill(pid, 0); return true; }
    catch (error) { if (error.code !== 'ESRCH') throw error; return false; }
}

async function observeTree(workspace) {
    const file = path.join(workspace, 'tree.txt');
    for (let i = 0; i < 200; i++) {
        if (fs.existsSync(file) && fs.statSync(file).size) {
            const ids = fs.readFileSync(file, 'utf8').trim().split(' ').map(Number);
            assert.equal(ids.length, 2);
            assert(ids.every(pid => Number.isSafeInteger(pid) && pid > 0 && alive(pid)));
            return async () => {
                for (let i = 0; i < 100 && ids.some(alive); i++) await sleep(50);
                assert(!ids.some(alive), 'Worker or child still running');
            };
        }
        await sleep(50);
    }
    throw new Error('The script did not start a child.');
}

module.exports = { tree, observeTree };
