// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readRpc, writeRpc } from '../plugins/texlab/lib/main.mjs';

const cli = fileURLToPath(new URL('../plugins/texlab/lib/main.mjs', import.meta.url));
const available = spawnSync('texlab', ['--version'], { timeout: 5000 }).status === 0;

// Simulate the editor peer, including server-initiated requests. Winc uses 0
// for initialize, 1 for shutdown and numeric request IDs in both directions.
function peer(t, dir, args) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('TX_')));
  const child = spawn(process.execPath, [cli, 'lsp', ...args], { cwd: dir, env, windowsHide: true });
  const replies = new Map(), diagnostics = new Map();
  let stderr = '', failure, sequence = 1;
  const report = error => { failure ??= error; };
  const done = new Promise(resolve => child.once('close', resolve));
  child.on('error', report);
  child.stdin.on('error', report);
  child.stderr.setEncoding('utf8').on('data', data => { stderr += data; });
  t.after(async () => {
    if (child.exitCode === null && !child.signalCode) child.kill();
    await done;
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  });

  const send = message => writeRpc(child.stdin, message);
  const folders = [{ uri: pathToFileURL(dir).href, name: 'LSP test' }];
  readRpc(child.stdout, message => {
    const { method, id, params } = message;
    if (!method) replies.set(id, message);
    else if (method === 'textDocument/publishDiagnostics') diagnostics.set(params.uri, params.diagnostics);
    else if (id !== undefined) {
      // Winc has no plugin settings to return. The bridge must supply them.
      assert.notEqual(method, 'workspace/configuration');
      send({ id, result: method === 'workspace/workspaceFolders' ? folders : null });
    }
  }, report);

  async function until(predicate, label) {
    const deadline = Date.now() + 10000;
    while (!predicate()) {
      if (failure) throw failure;
      assert.ok(child.exitCode === null && !child.signalCode && Date.now() < deadline,
        'No response for ' + label + '\n' + stderr);
      await delay(10);
    }
  }
  async function request(method, params, id = ++sequence) {
    send({ id, method, params });
    await until(() => replies.has(id), method);
    const { result, error } = replies.get(id);
    replies.delete(id);
    assert.ifError(error);
    return result;
  }
  async function close() {
    assert.equal(await request('shutdown', undefined, 1), null);
    send({ method: 'exit' });
    child.stdin.end();
    await until(() => child.exitCode !== null, 'normal shutdown');
    assert.equal(await done, 0, stderr);
    assert.ifError(failure);
  }
  return { folders, diagnostics, request, until, close, notify: (method, params) => send({ method, params }) };
}

test('Winc stdio bridge with a real TexLab server', { skip: !available && 'Requires texlab' }, async t => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'winc lsp ')));
  const compiler = join(dir, 'test compiler.cjs'), marker = join(dir, 'build.json');
  const client = peer(t, dir, [
    'TX_texlab_chktex_onOpenAndSave=false',
    'TX_texlab_build_onSave=true',
    'TX_texlab_build_executable=' + process.execPath,
    'TX_texlab_build_args=' + JSON.stringify([compiler, marker, '%f', '参数 = 1']),
  ]);
  writeFileSync(compiler, "require('node:fs').writeFileSync(process.argv[2], JSON.stringify(process.argv.slice(3)))");
  const { folders, diagnostics, request, notify, until } = client;
  const { serverInfo, capabilities } = await request('initialize', {
    processId: process.pid, rootUri: folders[0].uri, workspaceFolders: folders,
    capabilities: {
      general: { positionEncodings: ['utf-32', 'utf-16'] },
      workspace: { configuration: true, applyEdit: true, workspaceFolders: true, workspaceEdit: { documentChanges: true } },
      window: { workDoneProgress: true, showDocument: { support: true } },
      textDocument: {
        documentSymbol: { hierarchicalDocumentSymbolSupport: true }, definition: { linkSupport: true },
        completion: { completionItem: { snippetSupport: true } }, rename: { prepareSupport: true },
      },
    },
  }, 0);
  assert.match(serverInfo.name, /^texlab$/i);
  assert.equal(capabilities.positionEncoding ?? 'utf-16', 'utf-16');
  assert.equal(capabilities.textDocumentSync.change, 2);
  notify('initialized', {});
  notify('workspace/didChangeConfiguration', { settings: {} });

  const tex = String.raw`\documentclass{article}
\begin{document}
\section{Inference}\label{sec:inference}
🧪 See \ref{sec:inference} and \cite{smith}.
\begin{itemize}
\item Hello
\end{itemize}
\bibliography{refs}
\end{document}
`;
  const bib = '@book{smith, title={Econometrics},author={Smith, Adam},year={2025}}\n';
  function open(name, languageId, text) {
    const path = join(dir, name);
    writeFileSync(path, text);
    const uri = pathToFileURL(path).href;
    notify('textDocument/didOpen', { textDocument: { uri, languageId, text, version: 1 } });
    return { uri };
  }
  const main = open('main 项目.tex', 'latex', tex), refs = open('refs.bib', 'bibtex', bib);
  const query = (method, params = {}, textDocument = main) =>
    request('textDocument/' + method, { textDocument, ...params });
  const row = tex.split('\n')[3];
  const at = (line, character) => ({ line, character });
  const position = at(3, row.indexOf('sec:') + 5);
  const selection = { start: at(3, row.indexOf('sec:')), end: at(3, row.indexOf('}')) };

  await t.test('label completion, hover, inlay hint and definition after a surrogate pair', async () => {
    const { items } = await query('completion', { position });
    assert.ok(items.some(item => item.label === 'sec:inference'));
    const hover = await query('hover', { position });
    assert.match(hover.contents.value, /Inference/);
    assert.deepEqual(hover.range, selection);
    const hints = await query('inlayHint', { range: { start: at(0, 0), end: at(9, 0) } });
    assert.ok(hints.some(h => h.position.line === 3 && h.label.includes('Inference')));
    const [link] = await query('definition', { position });
    assert.equal(link.targetUri, main.uri);
    assert.equal(link.targetSelectionRange.start.line, 2);
  });

  await t.test('highlight, references and rename cover both definition and use', async () => {
    const lines = entries => entries.map(e => e.range.start.line).sort();
    assert.deepEqual(lines(await query('documentHighlight', { position })), [2, 3]);
    assert.deepEqual(lines(await query('references', { position, context: { includeDeclaration: true } })), [2, 3]);
    assert.deepEqual(await query('prepareRename', { position }), selection);
    const edits = await query('rename', { position, newName: 'sec:mle' });
    const changes = edits.changes[main.uri];
    assert.deepEqual(lines(changes), [2, 3]);
    assert.ok(changes.every(edit => edit.newText === 'sec:mle'));
  });

  await t.test('document and workspace symbols, citation navigation and BibTeX formatting', async () => {
    assert.equal((await query('documentSymbol'))[0].name, 'Inference');
    assert.equal((await query('documentSymbol', {}, refs))[0].name, 'smith');
    const symbols = await request('workspace/symbol', { query: 'smith' });
    assert.ok(symbols.some(s => s.name === 'smith' && s.location.uri === refs.uri));
    const [citation] = await query('definition', { position: at(3, row.indexOf('smith') + 2) });
    assert.equal(citation.targetUri, refs.uri);
    const [format] = await query('formatting', { options: { tabSize: 2, insertSpaces: true } }, refs);
    assert.match(format.newText, /\n  title = \{Econometrics\}/);
  });

  await t.test('protocol exposes folding ranges, links and completion resolution', async () => {
    const ranges = await query('foldingRange');
    assert.ok(ranges.some(r => r.startLine === 4 && r.endLine >= 5));
    const links = await query('documentLink');
    assert.ok(links.some(link => link.target === refs.uri));
    const { items } = await query('completion', { position });
    const item = items.find(value => value.label === 'sec:inference');
    assert.equal((await request('completionItem/resolve', item)).label, item.label);
  });

  const hasIndent = spawnSync('latexindent', ['-v'], { cwd: dir, timeout: 5000 }).status === 0;
  await t.test('LaTeX formatting via latexindent', { skip: !hasIndent && 'Requires latexindent' }, async () => {
    const [edit] = await query('formatting', { options: { tabSize: 2, insertSpaces: true } });
    assert.match(edit.newText, /\n[ \t]+\\item Hello/);
  });

  await t.test('incremental changes publish and clear syntax diagnostics without saving', async () => {
    const change = (version, old, text) => {
      diagnostics.delete(main.uri);
      notify('textDocument/didChange', {
        textDocument: { ...main, version },
        contentChanges: [{ range: { start: at(8, 5), end: at(8, 5 + old.length) }, text }],
      });
    };
    change(2, 'document', 'itemize');
    await until(() => diagnostics.get(main.uri)?.some(d => d.source === 'texlab' && /mismatched/i.test(d.message)),
      'mismatched environment');
    change(3, 'itemize', 'document');
    await until(() => diagnostics.get(main.uri)?.every(d => d.severity !== 1), 'cleared diagnostics');
    assert.equal(readFileSync(fileURLToPath(main.uri), 'utf8'), tex);
  });

  await t.test('didSave runs only the configured build command with intact arguments', async () => {
    assert.ok(!existsSync(marker), 'unexpected build before save');
    notify('textDocument/didSave', { textDocument: main });
    await until(() => existsSync(marker) && readFileSync(marker).length, 'build on save');
    const [input, arg] = JSON.parse(readFileSync(marker, 'utf8'));
    assert.equal(realpathSync(resolve(dir, input)), fileURLToPath(main.uri));
    assert.equal(arg, '参数 = 1');
  });
  for (const textDocument of [refs, main]) notify('textDocument/didClose', { textDocument });
  await client.close();
});

test('editor menu actions use the live server and can cancel an on-save build',
  { skip: !available && 'Requires texlab' }, async t => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'texlab live ')));
    const path = join(dir, 'active.tex'), other = join(dir, 'also-open.tex');
    const marker = join(dir, 'started'), slow = join(dir, 'slow.cjs');
    const trace = join(dir, 'server.log');
    const env = {
      TX_texlab_chktex_onOpenAndSave: 'false',
      TX_texlab_build_onSave: 'true',
      TX_texlab_build_executable: process.execPath,
      TX_texlab_build_args: JSON.stringify([slow, marker]),
      TX_texlab_server_trace: 'true',
      TX_texlab_server_logFile: trace,
    };
    const client = peer(t, dir, Object.entries(env).map(([k, v]) => k + '=' + v));
    const { request, notify, folders, until } = client;
    const source = '\\documentclass{article}\n\\begin{document}\nHello\n\\end{document}\n';
    writeFileSync(path, source);
    writeFileSync(other, source);
    writeFileSync(slow, "require('node:fs').writeFileSync(process.argv[2],'1');setTimeout(()=>{},12000)");
    await request('initialize', {
      processId: process.pid, rootUri: folders[0].uri, workspaceFolders: folders,
      capabilities: { workspace: { configuration: true }, window: { workDoneProgress: true } },
    }, 0);
    notify('initialized', {});
    for (const doc of [path, other])
      notify('textDocument/didOpen', { textDocument: {
        uri: pathToFileURL(doc).href, languageId: 'latex', version: 1, text: source,
      } });
    const textDocument = { uri: pathToFileURL(path).href };
    await request('textDocument/documentSymbol', { textDocument });
    const menu = action => {
      const result = spawnSync(process.execPath, [cli, action, path, '3', '2'], {
        cwd: dir, input: source, encoding: 'utf8', timeout: 8000,
        env: { ...process.env, ...env, TEXLAB_WINC_HEADLESS: '1' },
      });
      assert.equal(result.status, 0, result.stderr);
      return result.stdout;
    };
    assert.match(menu('latex.showDependencyGraph'), /also-open\.tex/);
    assert.match(readFileSync(trace, 'utf8'), /"id":"texlab-winc:1","method":"workspace\/executeCommand"/);
    notify('textDocument/didSave', { textDocument });
    await until(() => existsSync(marker), 'compiler start');
    assert.match(menu('latex.build.cancel'), /Cancellation requested/);
    await until(() => readFileSync(trace, 'utf8').includes('texlab.cancelBuild'), 'server-side cancellation');
    await client.close();
  });
