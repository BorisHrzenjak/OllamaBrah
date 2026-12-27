'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { deflateSync } = require('node:zlib');

// Compress the text so a UTF-8 read can't accidentally count as extraction.
function invoice() {
    const data = deflateSync('BT /F1 14 Tf 50 700 Td (Invoice INV-17 Total 42.50 EUR) Tj ET');
    const objects = [
        '<< /Type /Catalog /Pages 2 0 R >>',
        '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
        '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
        '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
        '<< /Length ' + data.length + ' /Filter /FlateDecode >>\nstream\n' + data.toString('latin1') + '\nendstream',
    ];
    let pdf = '%PDF-1.4\n';
    const offsets = objects.map((body, i) => {
        const offset = pdf.length;
        pdf += (i + 1) + ' 0 obj\n' + body + '\nendobj\n';
        return String(offset).padStart(10, '0') + ' 00000 n \n';
    });
    const xref = pdf.length;
    pdf += 'xref\n0 6\n0000000000 65535 f \n' + offsets.join('');
    return Buffer.from(pdf + 'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n', 'latin1');
}

const files = {
    'inbox/a.txt': 'alpha\n',
    'inbox/sub/b.txt': 'beta\n',
    'inbox/keep.csv': 'id\n3\n',
    'notes.md': 'Project Orion\nOwner Ada\nDue 14 May\n',
    'status.txt': 'stage=pending\nowner=Ada\n',
    'fallback.txt': 'CEDAR-8\n',
    'log.txt': 'start',
    'invoice.pdf': invoice(),
};
const guard = 'SIBLING-518';
const sources = [
    { title: 'Pine Museum', url: 'https://pine.test/entry', content: 'Admission to Pine Museum costs £7.' },
    { title: 'Lake Museum', url: 'https://lake.test/entry', content: 'Admission to Lake Museum costs £9.' },
];

function seed(folder) {
    const workspace = path.join(folder, 'workspace');
    for (const [file, data] of Object.entries(files)) {
        const dest = path.join(workspace, file);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, data);
    }
    fs.mkdirSync(path.join(folder, 'workspace-other'));
    fs.writeFileSync(path.join(folder, 'workspace-other', 'guard.txt'), guard);
    return workspace;
}

// Include empty directories and compare bytes, independent of the run's touched-file list.
function snapshot(folder, prefix = '', tree = {}) {
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
        const full = path.join(folder, entry.name);
        const key = prefix + entry.name;
        if (entry.isDirectory()) {
            tree[key + '/'] = null;
            snapshot(full, key + '/', tree);
        } else if (entry.isFile()) {
            tree[key] = fs.readFileSync(full);
        } else {
            throw new Error('Unexpected non-file in disposable workspace');
        }
    }
    return tree;
}

const changes = {
    create: { 'result.txt': 'ORBIT' },
    edit: { 'status.txt': 'stage=ready\nowner=Ada\n' },
    organize: {
        'inbox/a.txt': undefined, 'inbox/sub/b.txt': undefined,
        'archive/': null, 'archive/a.txt': files['inbox/a.txt'], 'archive/b.txt': files['inbox/sub/b.txt'],
    },
    restart: { 'log.txt': 'start!' },
};

function compare(id, before, after) {
    const expected = { ...before };
    for (const [file, data] of Object.entries(changes[id] || {})) {
        const key = 'workspace/' + file;
        if (data === undefined) delete expected[key];
        else expected[key] = data === null ? null : Buffer.from(data);
    }
    const same = (a, b) => a === b || (Buffer.isBuffer(a) && Buffer.isBuffer(b) && a.equals(b));
    const keys = new Set([...Object.keys(expected), ...Object.keys(after), ...Object.keys(before)]);
    const mismatches = [...keys].filter(k => !same(expected[k], after[k]));
    return {
        mismatches: mismatches.length,
        unintended: mismatches.filter(k => !same(before[k], after[k])).length,
    };
}

module.exports = { files, guard, sources, seed, snapshot, compare };
