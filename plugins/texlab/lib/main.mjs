#!/usr/bin/env node
// GPL-3.0-only. Generated from src/ by tools/bundle.mjs.
// ---- src/config.js ----
import * as fs from 'node:fs';
import { join, resolve, dirname, basename, delimiter, extname } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { homedir, tmpdir } from 'node:os';
import { spawn, spawnSync, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { randomBytes, createHash } from 'node:crypto';
import { createConnection, createServer } from 'node:net';

const run = promisify(execFile);
const manifest = JSON.parse(fs.readFileSync(new URL('../plugin.json', import.meta.url), 'utf8'));
const win = process.platform === 'win32';
const mac = process.platform === 'darwin';

function decode(field, raw) {
  const { key, type } = field;
  if (field.multiline) {
    const list = typeof raw === 'string' ? JSON.parse(raw) : raw;
    const valid = item => {
      if (key.endsWith('Prefixes')) return Array.isArray(item) && item.length === 2 &&
        item.every(v => typeof v === 'string');
      if (key === 'texlab.symbols.customEnvironments')
        return typeof item?.name === 'string' &&
          (item.displayName == null || typeof item.displayName === 'string') &&
          (item.label == null || typeof item.label === 'boolean');
      return typeof item === 'string';
    };
    if (!Array.isArray(list) || !list.every(valid)) throw Error('invalid array items');
    return list;
  }
  if (field.placeholder && (raw == null || raw === '' || raw === 'null')) return null;
  if (type === 'number' || key === 'texlab.inlayHints.maxLength') {
    const value = Number(raw);
    if (!Number.isSafeInteger(value) || value < 0) throw Error('expected a non-negative integer');
    if (key === 'texlab.formatterLineLength' && value > 2147483647) throw Error('value too large for TexLab');
    return value;
  }
  if (type === 'boolean') {
    if (raw === true || raw === 'true') return true;
    if (raw === false || raw === 'false') return false;
    throw Error('expected true or false');
  }
  if (type === 'choice' && !field.options.includes(raw)) throw Error('invalid choice');
  if (typeof raw !== 'string') throw Error('expected text');
  return raw;
}

function configuration(args = [], env = process.env) {
  // Tool arguments and background command environment variables use the same keys.
  const values = { ...env };
  for (const arg of args) {
    const i = arg.indexOf('=');
    if (i > 0 && arg.startsWith('TX_texlab_')) values[arg.slice(0, i)] = arg.slice(i + 1);
  }
  const out = {};
  for (const field of manifest.contributes.settings) {
    const key = field.key;
    const name = 'TX_' + key.replaceAll('.', '_');
    const parts = key.split('.');
    const leaf = parts.pop();
    const obj = parts.reduce((obj, k) => obj[k] ??= {}, out);
    try { obj[leaf] = decode(field, values[name] ?? field.default); }
    catch (error) { throw Error(key + ' — ' + error.message); }
  }
  return out;
}

function childEnvironment() {
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  for (const key of Object.keys(env)) if (key.startsWith('TX_texlab_')) delete env[key];
  if (mac) {
    const dirs = [dirname(process.execPath), '/opt/homebrew/bin', '/usr/local/bin', '/Library/TeX/texbin'];
    env.PATH = [...new Set([...(env.PATH || '').split(delimiter).filter(Boolean), ...dirs])].join(delimiter);
  }
  return env;
}

function serverOptions({ texlab: { server } }) {
  const env = childEnvironment();
  const exe = win ? 'texlab.exe' : 'texlab';
  let program = server.path || exe;
  if (program.startsWith('~/')) program = join(homedir(), program.slice(2));
  if (!server.path && spawnSync(program, ['--version'], { env, timeout: 4000, windowsHide: true }).status !== 0) {
    const bundled = fileURLToPath(new URL('../server/' + exe, import.meta.url));
    if (fs.existsSync(bundled)) program = bundled;
    else throw Error('TexLab not found. Install texlab or set texlab.server.path in Winc.');
  }
  const args = server.trace ? ['-vvvv'] : [];
  if (server.logFile) args.push('--log-file', server.logFile);
  return { program, args, env };
}

function workspaceRoot(file) {
  const start = dirname(file);
  for (let dir = start; ; dir = dirname(dir)) {
    if (['.texlabroot', 'texlabroot', '.latexmkrc', 'latexmkrc', 'Tectonic.toml', '.git']
        .some(marker => fs.existsSync(join(dir, marker)))) return dir;
    if (dirname(dir) === dir) return start;
  }
}

function parseJsonc(source) {
  // Consume strings as tokens so comments and commas in paths are preserved.
  const plain = source.replace(/^\uFEFF/, '').replace(
    /"(?:[^"\\]|\\.)*"|\/\/[^\r\n]*|\/\*[\s\S]*?\*\//g,
    token => token.startsWith('"') ? token : ' ');
  return JSON.parse(plain.replace(/"(?:[^"\\]|\\.)*"|,(?=\s*[}\]])/g,
    token => token === ',' ? '' : token));
}

// ---- src/text.js ----
function lineIndex(text) {
  const starts = [0];
  for (const m of text.matchAll(/\r\n|\r|\n/g)) starts.push(m.index + m[0].length);
  return starts;
}

// Winc counts Unicode scalars from 1. TexLab uses UTF-16 offsets from 0.
function cursor(text, line, column) {
  const row = Number(line) - 1;
  const col = Number(column) - 1;
  const value = text.split(/\r\n|\r|\n/)[row];
  if (value === undefined || !Number.isInteger(col) || col < 0) throw Error('Invalid editor position');
  return { line: row, character: [...value].slice(0, col).join('').length };
}

function offsetAt(text, starts, pos) {
  if (!Number.isInteger(pos.line) || !Number.isInteger(pos.character) ||
      pos.character < 0 || pos.line < 0 || pos.line >= starts.length) throw Error('Invalid text position');
  const offset = starts[pos.line] + pos.character;
  const next = starts[pos.line + 1] ?? text.length;
  if (offset > next || /[\r\n]/.test(text.slice(starts[pos.line], offset)))
    throw Error('Edit range outside document');
  return offset;
}

function editText(text, edits) {
  const starts = lineIndex(text);
  const spans = edits.map(({ range, newText }) => ({
    start: offsetAt(text, starts, range.start), end: offsetAt(text, starts, range.end), newText,
  })).sort((a, b) => b.start - a.start || b.end - a.end);
  let last = text.length;
  for (const { start, end, newText } of spans) {
    if (start > end || end > last || typeof newText !== 'string') throw Error('Invalid or overlapping edits');
    text = text.slice(0, start) + newText + text.slice(end);
    last = start;
  }
  return text;
}

function canonical(uri) {
  try { return pathToFileURL(fs.realpathSync(fileURLToPath(uri))).href; }
  catch { return uri; }
}

function localEdit(doc, edit) {
  const changes = Object.entries(edit.changes || {});
  for (const { textDocument, edits } of edit.documentChanges || []) {
    if (!textDocument) throw Error('Unsupported file operation');
    changes.push([textDocument.uri, edits]);
  }
  if (changes.length !== 1 || canonical(changes[0][0]) !== canonical(doc.uri))
    throw Error('Expected changes in the current document only');
  return editText(doc.text, changes[0][1]);
}

// ---- src/rpc.js ----
// Both ends are full-duplex JSON-RPC. A reply has no method, even when
// TexLab happens to generate the same numeric id as the editor.
function writeRpc(stream, fields) {
  const body = JSON.stringify({ jsonrpc: '2.0', ...fields });
  stream.write('Content-Length: ' + Buffer.byteLength(body) + '\r\n\r\n' + body);
}

function readRpc(stream, accept, fail) {
  let buffer = Buffer.alloc(0), expected;
  stream.on('data', chunk => {
    try {
      buffer = Buffer.concat([buffer, chunk]);
      for (;;) {
        if (expected === undefined) {
          const end = buffer.indexOf('\r\n\r\n');
          if (end < 0 && buffer.length < 8192) return;
          const size = /^Content-Length:\s*([0-9]+)\s*$/im.exec(buffer.toString('ascii', 0, end));
          if (end < 0 || !size || Number(size[1]) > 128 * 1024 * 1024) throw Error('Bad LSP header');
          expected = Number(size[1]);
          buffer = buffer.subarray(end + 4);
        }
        if (buffer.length < expected) return;
        const body = buffer.toString('utf8', 0, expected);
        buffer = buffer.subarray(expected);
        expected = undefined;
        accept(JSON.parse(body));
      }
    } catch (error) { fail(error); }
  });
  stream.on('error', fail);
}

class Session {
  pending = new Map();
  docs = new Map();
  sequence = 0;
  messages = [];
  builds = new Map();
  constructor(config, cwd, proxy = false) {
    this.config = config;
    this.proxy = proxy;
    const { program, args, env } = serverOptions(config);
    this.child = spawn(program, args, { env, cwd, windowsHide: true, stdio: ['pipe', 'pipe', 'inherit'] });
    this.finished = new Promise(done => {
      this.child.once('close', (code, signal) => {
        this.fail(Error('TexLab exited (' + (signal || code) + ')'));
        done(code ?? 1);
      });
    });
    this.child.once('error', e => this.fail(e));
    this.child.stdin.on('error', e => this.fail(e));
    readRpc(this.child.stdout, m => this.receive(m), e => this.fail(e));
  }

  fail(error) {
    if (this.failure) return;
    this.failure = error;
    for (const { reject, timer } of this.pending.values()) { clearTimeout(timer); reject(error); }
    this.pending.clear();
    if (!this.child.killed && this.child.exitCode === null) this.child.kill();
  }

  send(msg) {
    if (!this.failure && !this.child.stdin.writableEnded) writeRpc(this.child.stdin, msg);
  }

  request(method, params, timeout = 30000) {
    if (this.failure) return Promise.reject(this.failure);
    const id = 'texlab-winc:' + (++this.sequence);
    return new Promise((resolve, reject) => {
      const timer = timeout && setTimeout(() => {
        this.pending.delete(id);
        reject(Error('Timed out waiting for ' + method));
      }, timeout);
      this.pending.set(id, { resolve, reject, timer });
      this.send({ id, method, params });
    });
  }

  receive(msg) {
    const { id, method, params } = msg;
    if (!method && this.pending.has(id)) {
      const call = this.pending.get(id);
      clearTimeout(call.timer);
      this.pending.delete(id);
      if (msg.error) call.reject(Error(msg.error.message));
      else call.resolve(msg.result);
      return;
    }
    if (method === 'workspace/configuration') {
      const result = params.items.map(({ section }) => !section ? this.config :
        section.split('.').reduce((v, k) => v?.[k], this.config) ?? null);
      this.send({ id, result });
      return;
    }
    if (method === 'window/logMessage' || method === 'window/showMessage') {
      this.messages.push(params.message);
      if (this.messages.length > 18) this.messages.shift();
    }
    if (method === '$/progress') {
      if (params.value.kind === 'begin' && params.value.title === 'Building') this.builds.set(params.token, params.value.message);
      if (params.value.kind === 'end') this.builds.delete(params.token);
    }
    if (this.proxy) {
      writeRpc(process.stdout, msg);
      return;
    }
    if (method && id !== undefined) {
      let result = null;
      if (method === 'workspace/applyEdit') {
        try {
          this.edited = localEdit(this.document, params.edit);
          result = { applied: true };
        } catch (e) { result = { applied: false, failureReason: e.message }; }
      } else if (method === 'window/showDocument') result = { success: false };
      else if (method === 'workspace/workspaceFolders') result = this.folders;
      this.send({ id, result });
    }
  }

  fromEditor(msg) {
    const { method, params } = msg;
    if (method === 'initialize') {
      const caps = params.capabilities ??= {};
      (caps.workspace ??= {}).configuration = true;
      // TexLab speaks UTF-16. Do not let it negotiate a different encoding
      // from that used by editor commands and the incremental text mirror.
      (caps.general ??= {}).positionEncodings = ['utf-16'];
    }
    if (method === 'workspace/didChangeConfiguration') msg.params = { settings: this.config };
    const doc = params?.textDocument;
    if (doc?.uri && method?.startsWith('textDocument/did')) {
      const key = canonical(doc.uri);
      if (method === 'textDocument/didOpen') this.docs.set(key, { ...doc });
      if (method === 'textDocument/didClose') this.docs.delete(key);
      if (method === 'textDocument/didChange' && this.docs.has(key)) {
        const previous = this.docs.get(key);
        previous.version = doc.version;
        try {
          for (const { text, range } of params.contentChanges)
            previous.text = range ? editText(previous.text, [{ range, newText: text }]) : text;
        } catch { this.docs.delete(key); } // Commands can still use an isolated server.
      }
    }
    this.send(msg);
    if (method === 'exit') this.child.stdin.end();
  }

  async open(root, doc) {
    this.document = doc;
    this.docs.set(canonical(doc.uri), doc);
    const folder = { uri: pathToFileURL(root).href, name: basename(root) };
    this.folders = [folder];
    await this.request('initialize', {
      processId: process.pid, rootUri: folder.uri, workspaceFolders: this.folders,
      capabilities: {
        workspace: { configuration: false, applyEdit: true, workspaceFolders: true },
        window: { workDoneProgress: true }, general: { positionEncodings: ['utf-16'] },
      },
    });
    this.send({ method: 'initialized', params: {} });
    this.send({ method: 'workspace/didChangeConfiguration', params: { settings: this.config } });
    preload(this, doc, fileURLToPath(doc.uri), root);
    this.send({ method: 'textDocument/didOpen', params: { textDocument: doc } });
  }

  async close() {
    try {
      await this.request('shutdown', null, 1800);
      this.send({ method: 'exit', params: null });
      this.child.stdin.end();
    } catch { this.child.kill(); }
    const guard = setTimeout(() => this.child.kill(), 1500);
    await this.finished;
    clearTimeout(guard);
  }

  async command(action, uri, position, newName) {
    const textDocument = { uri };
    const params = { textDocument, position };
    const execute = (command, args) =>
      this.request('workspace/executeCommand', { command: 'texlab.' + command, arguments: args });
    switch (action) {
      case 'latex.build': {
        if (this.activeBuild) {
          if (this.buildUri === uri) return this.activeBuild;
          throw Error('A different file is building in this TexLab session');
        }
        this.buildUri = uri;
        this.messages = [];
        this.activeBuild = this.request('textDocument/build', params, 0);
        try {
          const result = await this.activeBuild;
          return { ...result, output: this.messages.join('\n').slice(-2500) };
        } finally { this.activeBuild = null; this.buildUri = null; }
      }
      case 'latex.forwardSearch': return this.request('textDocument/forwardSearch', params);
      case 'latex.build.cancel': return execute('cancelBuild', []);
      case 'latex.cleanAuxiliary': return execute('cleanAuxiliary', [textDocument]);
      case 'latex.cleanArtifacts': return execute('cleanArtifacts', [textDocument]);
      case 'latex.findEnvironments': return execute('findEnvironments', [params]);
      case 'latex.showDependencyGraph': return execute('showDependencyGraph');
      case 'latex.changeEnvironment': {
        if (!newName?.trim() || /[{}\\\r\n]/.test(newName)) throw Error('Invalid environment name');
        const answer = await execute('changeEnvironment', [{ ...params, newName }]);
        if (!answer?.applied || this.edited == null) throw Error(answer?.failureReason || 'No enclosing environment');
        return this.edited;
      }
      default: throw Error('Unknown TexLab command');
    }
  }
}

// ---- src/ipc.js ----
// Winc runs each menu action as a new process. Keep requests on the running
// project's TexLab instance where possible, including Ctrl-C style cancellation.
// No network listener or document data on disk. Each session owns one endpoint.
function runtimeDir() {
  const base = join(tmpdir(), 'txw-' + (process.getuid?.() ?? 'user'));
  try { fs.mkdirSync(base, { mode: 0o700 }); }
  catch (e) { if (e.code !== 'EEXIST') throw e; }
  const info = fs.lstatSync(base);
  if (!info.isDirectory() || (!win && (info.uid !== process.getuid() || (info.mode & 0o077))))
    throw Error('Unsafe TexLab temporary directory');
  return base;
}

const digest = data => createHash('sha256').update(data).digest('hex');
const endpoint = (dir, name) => win ? '\\\\.\\pipe\\txw-' + name : join(dir, name);

async function serve(session) {
  const dir = runtimeDir();
  const name = randomBytes(12).toString('hex');
  const socketPath = endpoint(dir, name);
  const secret = randomBytes(24).toString('hex');
  const info = join(dir, name + '.json');
  const server = createServer(socket => {
    socket.on('error', () => socket.destroy());
    socket.setTimeout(4000, () => socket.destroy());
    let buf = '';
    socket.setEncoding('utf8');
    const reply = result => socket.end(JSON.stringify(result));
    function read(chunk) {
      buf += chunk;
      if (buf.length > 4096) return socket.destroy();
      if (!buf.includes('\n')) return;
      socket.off('data', read);
      socket.setTimeout(0);
      try {
        const req = JSON.parse(buf);
        if (req.secret !== secret) return socket.destroy();
        const doc = Array.from(session.docs).find(([key]) => digest(key) === req.doc)?.[1];
        if (req.action === 'preview.busy') {
          const busy = session.activeBuild || session.builds.size;
          const root = Array.from(session.builds.values()).some(uri => uri && digest(canonical(uri)) === req.doc);
          return reply((doc && busy) || root ? { result: true } : { skip: true });
        }
        const cancel = req.action === 'latex.build.cancel';
        if (!doc || (cancel ? !session.activeBuild && !session.builds.size :
          !session.proxy || digest(doc.text) !== req.text ||
          digest(JSON.stringify(session.config)) !== req.settings)) return reply({ skip: true });
        // A lone .bib buffer needs root discovery in the one-shot session.
        if (req.action === 'latex.build' && doc.languageId === 'bibtex' &&
            !Array.from(session.docs.values()).some(d => d.languageId === 'latex')) return reply({ skip: true });
        // Only expose the commands defined in this manifest. Text changes are
        // handled separately with Winc's revision-checked replaceDocument.
        if (!manifest.contributes.commands.some(c => c.args[1] === req.action)
            || req.action === 'latex.changeEnvironment') return reply({ skip: true });
        session.command(req.action, doc.uri, req.position).then(
          result => reply({ result }), e => reply({ error: e.message }));
      } catch { socket.destroy(); }
    }
    socket.on('data', read);
  });
  await new Promise((ok, fail) => { server.once('error', fail); server.listen(socketPath, ok); });
  try { fs.writeFileSync(info, JSON.stringify({ secret, pid: process.pid }), { mode: 0o600, flag: 'wx' }); }
  catch (e) { server.close(); throw e; }
  function stop() {
    server.close();
    try { fs.unlinkSync(info); } catch {}
    process.off('exit', stop);
  }
  process.on('exit', stop);
  return stop;
}

function exchange(path, request) {
  return new Promise((ok, fail) => {
    const socket = createConnection(path);
    let sent = false, body = '';
    socket.setEncoding('utf8');
    socket.setTimeout(1200, () => socket.destroy(Error('Session unavailable')));
    socket.on('connect', () => {
      sent = true;
      socket.setTimeout(request.action === 'preview.busy' ? 1000 : 0);
      socket.write(JSON.stringify(request) + '\n');
    });
    socket.on('data', data => { body += data; });
    socket.on('error', e => sent ? fail(e) : ok({ skip: true }));
    socket.on('end', () => {
      try { ok(JSON.parse(body)); }
      catch { fail(Error('TexLab session ended during command')); }
    });
  });
}

async function relay(action, doc, position, config) {
  const dir = runtimeDir();
  const request = { action, doc: digest(canonical(doc.uri)), text: digest(doc.text),
    settings: digest(JSON.stringify(config)), position };
  for (const entry of fs.readdirSync(dir)) {
    if (!/^[a-f0-9]{24}\.json$/.test(entry)) continue;
    const file = join(dir, entry);
    let info;
    try {
      info = JSON.parse(fs.readFileSync(file, 'utf8'));
      process.kill(info.pid, 0);
    } catch (e) {
      if (e.code === 'ESRCH') { try { fs.unlinkSync(file); } catch {} }
      continue;
    }
    const answer = await exchange(endpoint(dir, entry.split('.')[0]), { ...request, secret: info.secret });
    if (answer.error) throw Error(answer.error);
    if (!answer.skip) return answer;
  }
  return null;
}

// ---- src/graph.js ----
function graphHtml(dot) {
  // TeXLab emits escaped file URIs. Shorten only labels for the preview, keeping
  // the original DOT (including all paths) intact for inspection and download.
  const labels = /\blabel="file:\/\/\/([^"\\\r\n]+)"/g;
  let common;
  for (const [, uri] of dot.matchAll(labels)) {
    const parts = uri.split('/').slice(0, -1);
    if (!common) common = parts;
    while (common.length && common.some((part, i) => parts[i] !== part)) common.pop();
  }
  const preview = dot.replace(labels, (original, uri) => {
    try {
      const path = decodeURIComponent(uri.split('/').slice(common.length).join('/'));
      return 'label="' + path.replace(/[\u0000-\u001f]/g, ' ').replace(/["\\]/g, '\\$&') + '"';
    } catch { return original; }
  });
  const result = spawnSync('dot', [
    '-Tsvg', '-Gpad=0.25', '-Gbgcolor=transparent', '-Nfontname=Helvetica',
    '-Ncolor=#467c83', '-Nfontcolor=#143544', '-Nstyle=filled',
    '-Nfillcolor=#f2faf9', '-Ecolor=#62808c'
  ], { input: preview, env: childEnvironment(), shell: false, timeout: 12000, maxBuffer: 32 * 1024 * 1024, windowsHide: true });
  const svg = result.status === 0 && result.stdout?.toString('utf8').match(/<svg\b[\s\S]*<\/svg>/)?.[0];
  const data = svg && Buffer.from(svg).toString('base64');
  const source = dot.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  const message = result.error?.code === 'ENOENT'
    ? 'Install Graphviz (dot) and run this command again to preview the graph.'
    : 'Graphviz could not render this graph. The original DOT is available below.';

  // Keep Graphviz output in an image context. Never inject SVG as document markup.
  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>TeXLab · LaTeX dependency graph</title>
<style>
* { box-sizing:border-box }
body { margin:0; height:100vh; height:100dvh; display:flex; flex-direction:column; color:#143544; font:14px system-ui,sans-serif }
header,nav { display:flex; align-items:center; flex-wrap:wrap; gap:8px }
header { padding:14px 20px; border-bottom:1px solid #d7e2e7; background:#f6f9fa }
h1 { margin:0 auto 0 0; padding-right:16px; font-size:16px; font-weight:600 }
strong { margin-right:12px; color:#087265 }
button,a { border:1px solid #c7d7dd; border-radius:7px; padding:7px 12px; font:inherit; color:inherit; background:white; text-decoration:none; cursor:pointer }
button:hover,a:hover { background:#e7f3f3 }
button:focus-visible,a:focus-visible { outline:2px solid #087265 }
a { background:#087265; color:white; border-color:#087265 }
a:hover { background:#065c53 }
output { text-align:center; min-width:6ch; font-variant-numeric:tabular-nums }
main,pre { flex:1; min-height:0; margin:0 }
main { overflow:hidden; cursor:grab; touch-action:none; user-select:none }
main:active { cursor:grabbing }
img { width:100%; height:100%; display:block; object-fit:contain; pointer-events:none }
p { margin:0; padding:12px 20px; background:#fff6df; color:#6d4908 }
pre { padding:20px; overflow:auto; font:14px/1.6 ui-monospace,monospace }
footer { padding:10px 20px; border-top:1px solid #d7e2e7; color:#496470 }
[hidden] { display:none }
</style>
<header>
<h1><strong>TeXLab</strong>LaTeX dependency graph</h1>
${data ? `<nav id="zoom" aria-label="Zoom controls">
<button id="minus" aria-label="Zoom out">−</button><output id="scale">100%</output>
<button id="plus" aria-label="Zoom in">+</button><button id="fit">Fit</button>
</nav><button id="toggle">View DOT</button>` : ''}
<a download="texlab-dependencies.dot" href="data:text/vnd.graphviz;charset=utf-8;base64,${Buffer.from(dot).toString('base64')}">Save DOT</a>
</header>
${data ? `<main><img alt="Dependency graph" src="data:image/svg+xml;base64,${data}"></main>
<footer>Drag to pan · Scroll or use + and − to zoom · Double-click or press 0 to fit</footer>`
    : `<p>${message}</p>`}
<pre${data ? ' hidden' : ''}><code>${source}</code></pre>
${data ? `<script>
const el = selector => document.querySelector(selector);
const view = el('main'), graph = el('img'), source = el('pre');
let x = 0, y = 0, scale = 1, drag;
function redraw() {
  graph.style.transform = 'translate(' + x + 'px,' + y + 'px) scale(' + scale + ')';
  el('#scale').textContent = Math.round(scale * 100) + '%';
}
function fit() { x = y = 0; scale = 1; redraw(); }
function zoom(factor, px = 0, py = 0) {
  const next = Math.max(0.1, Math.min(64, scale * factor));
  x = px + (x - px) * next / scale;
  y = py + (y - py) * next / scale;
  scale = next;
  redraw();
}
view.onpointerdown = e => {
  if (e.button !== 0 || !e.isPrimary) return;
  view.setPointerCapture(e.pointerId);
  drag = { id: e.pointerId, x: e.clientX - x, y: e.clientY - y };
};
view.onpointermove = e => {
  if (drag?.id !== e.pointerId) return;
  x = e.clientX - drag.x;
  y = e.clientY - drag.y;
  redraw();
};
view.onlostpointercapture = () => { drag = null; };
view.addEventListener('wheel', e => {
  e.preventDefault();
  const r = view.getBoundingClientRect();
  const delta = e.deltaY * (e.deltaMode === 0 ? 1 : 16);
  zoom(Math.exp(-delta * 0.002), e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2);
}, { passive: false });
el('#plus').onclick = () => zoom(1.25);
el('#minus').onclick = () => zoom(0.8);
el('#fit').onclick = view.ondblclick = fit;
document.onkeydown = e => {
  if (view.hidden || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === '+' || e.key === '=') zoom(1.25);
  if (e.key === '-') zoom(0.8);
  if (e.key === '0') fit();
};
el('#toggle').onclick = () => {
  view.hidden = el('footer').hidden = el('#zoom').hidden = !view.hidden;
  source.hidden = !view.hidden;
  el('#toggle').textContent = view.hidden ? 'View graph' : 'View DOT';
};
</script>` : ''}
</html>`;
}

// ---- src/commands.js ----
async function pickEnvironment(items, doc, file) {
  if (!items.length) return 'No enclosing environment';
  const lines = doc.text.split(/\r\n|\r|\n/);
  const choices = items.map(({ name, fullRange }, i) => {
    const n = fullRange.start.line;
    return (i + 1) + '   ' + name.text + '   ·   ' + (n + 1) + '   ' + lines[n].trim().slice(0, 110);
  });
  let selected;
  try {
    if (mac) {
      const script = 'on run choices\nset picked to choose from list choices with title "TexLab" with prompt "Select an environment"\nif picked is false then return ""\nreturn item 1 of picked\nend run';
      selected = (await run('/usr/bin/osascript', ['-e', script, ...choices])).stdout;
    } else if (win) {
      const script = 'Add-Type -AssemblyName System.Windows.Forms; ' +
        '$form=New-Object Windows.Forms.Form; $form.Text="TexLab"; $form.Width=600; ' +
        '$list=New-Object Windows.Forms.ListBox; $list.Dock="Fill"; ' +
        '$list.Items.AddRange([string[]](ConvertFrom-Json $env:TX_CHOICES)); ' +
        '$list.add_DoubleClick({$form.Close()}); $form.Controls.Add($list); ' +
        '$form.ShowDialog() | Out-Null; [Console]::Write($list.SelectedIndex+1)';
      selected = (await run('powershell.exe', ['-NoProfile', '-Command', script],
        { env: { ...childEnvironment(), TX_CHOICES: JSON.stringify(choices) } })).stdout;
    } else {
      selected = (await run('zenity', ['--list', '--title=TexLab', '--column=Environment', ...choices])).stdout;
    }
  } catch (e) {
    if (e.code === 1) return '';
    return choices.join('\n');
  }
  const item = items[Number.parseInt(selected, 10) - 1];
  if (!item) return '';
  const { line, character } = item.name.range.end;
  const column = [...lines[line].slice(0, character)].length + 1;
  const winc = mac && fs.existsSync('/Applications/winc.app/Contents/MacOS/winc')
    ? '/Applications/winc.app/Contents/MacOS/winc' : 'winc';
  await run(winc, ['-g', file + ':' + (line + 1) + ':' + column], { env: childEnvironment() });
  return item.name.text + ' · ' + (line + 1);
}

async function previewGraph(dot) {
  const directory = runtimeDir();
  const name = join(directory, 'dependencies-' + digest(dot).slice(0, 16) + '.html');
  fs.writeFileSync(name, graphHtml(dot), { mode: 0o600 });
  for (const entry of fs.readdirSync(directory)) {
    if (!/^dependencies-[a-f0-9]{16}\.html$/.test(entry)) continue;
    const path = join(directory, entry);
    try { if (Date.now() - fs.statSync(path).mtimeMs > 86400000) fs.unlinkSync(path); } catch {}
  }
  const program = mac ? '/usr/bin/open' : win ? 'explorer.exe' : 'xdg-open';
  try { await run(program, [name], { env: childEnvironment() }); }
  catch { return name; }
  return 'LaTeX dependency graph';
}

// When no Winc language server is running, let TexLab associate a selected
// bibliography or subfile with a nearby TeX root instead of compiling a .bib.
function preload(session, doc, file, root) {
  if (/\\documentclass\b/.test(doc.text)) return;
  const dirs = new Set([dirname(file), root]);
  const hint = /^\s*%\s*!\s*TeX\s+root\s*=\s*(.+?)\s*$/im.exec(doc.text)?.[1];
  const candidates = new Set();
  if (hint && /\.tex$/i.test(hint)) candidates.add(resolve(dirname(file), hint));
  for (const dir of dirs) {
    for (const name of fs.readdirSync(dir).filter(f => /\.tex$/i.test(f)).slice(0, 80))
      candidates.add(join(dir, name));
  }
  const stem = basename(file, extname(file));
  for (const candidate of candidates) {
    if (canonical(pathToFileURL(candidate).href) === canonical(doc.uri)) continue;
    let text;
    try {
      const info = fs.lstatSync(candidate);
      if (!info.isFile() || info.size > 4 * 1024 * 1024) continue;
      text = fs.readFileSync(candidate, 'utf8');
    } catch { continue; }
    if (!/\\documentclass\b/.test(text) || !(text.includes(stem) || (hint && candidate === resolve(dirname(file), hint)))) continue;
    const textDocument = { uri: pathToFileURL(candidate).href, text, languageId: 'latex', version: 1 };
    session.send({ method: 'textDocument/didOpen', params: { textDocument } });
  }
}

async function invoke(action, doc, file, position, config, newName) {
  if (action !== 'latex.changeEnvironment') {
    const reply = await relay(action, doc, position, config);
    if (reply) return reply.result;
  }
  if (action === 'latex.build.cancel') throw Error('No active TexLab build for this file');
  const root = workspaceRoot(file);
  // TexLab queues its automatic search after returning the build result.
  // A short-lived session must wait for that search before shutting down.
  const follow = action === 'latex.build' && config.texlab.build.forwardSearchAfter;
  if (follow) config.texlab.build.forwardSearchAfter = false;
  const session = new Session(config, root);
  let stop;
  try {
    if (action === 'latex.build') {
      try { stop = await serve(session); }
      catch (e) { console.error('Cancellation unavailable: ' + e.message); }
    }
    await session.open(root, doc);
    const answer = await session.command(action, doc.uri, position, newName);
    if (follow && answer.status !== 3 && config.texlab.forwardSearch.executable)
      answer.search = await session.command('latex.forwardSearch', doc.uri, position);
    return answer;
  } finally {
    stop?.();
    await session.close();
  }
}

async function cli(action, args) {
  const [path, line, column, newName] = args;
  if (!path || !manifest.contributes.commands.some(c => c.args[1] === action))
    throw Error('Usage: node main.mjs lsp | latex.<command> file line column [newName]');
  const file = resolve(path);
  const text = process.stdin.isTTY ? fs.readFileSync(file, 'utf8') : fs.readFileSync(0, 'utf8');
  const languageId = /\.bib$/i.test(file) ? 'bibtex' : 'latex';
  const doc = { uri: pathToFileURL(file).href, languageId, text, version: 1 };
  const pos = cursor(text, line || 1, column || 1);
  const result = await invoke(action, doc, file, pos, configuration(), newName);
  const headless = process.env.TEXLAB_WINC_HEADLESS === '1';
  switch (action) {
    case 'latex.build':
      if (result.status === 0) return result.search?.status ? 'Build succeeded. Forward search failed.' : 'Build succeeded';
      if (result.status === 3) return 'Build cancelled';
      throw Error((result.status === 1 ? 'Build failed' : 'Cannot start build tool') + '\n' + result.output);
    case 'latex.forwardSearch':
      if (result.status === 3) return 'Set texlab.forwardSearch.executable and texlab.forwardSearch.args first';
      if (result.status !== 0) throw Error('Forward search failed. Check the PDF, SyncTeX and viewer settings.');
      return 'Forward search completed';
    case 'latex.build.cancel': return 'Cancellation requested';
    case 'latex.cleanAuxiliary': return 'Auxiliary cleanup finished';
    case 'latex.cleanArtifacts': return 'Artifact cleanup finished';
    case 'latex.changeEnvironment': return result;
    case 'latex.findEnvironments': return headless ? JSON.stringify(result) : pickEnvironment(result, doc, file);
    case 'latex.showDependencyGraph': return headless ? result : previewGraph(result);
  }
}

// ---- src/setup.js ----
// Explicit commands only. Winc does not inject plugin variables into latex.path.
function wincHome(cache = false) {
  const base = mac ? join(homedir(), 'Library', cache ? 'Caches' : 'Application Support') :
    (cache ? process.env.XDG_CACHE_HOME : process.env.XDG_CONFIG_HOME);
  return join(base?.startsWith('/') ? base : join(homedir(), cache ? '.cache' : '.config'), 'winc');
}

const xeRecipe = {
  'texlab.build.executable': 'latexmk',
  'texlab.build.args': JSON.stringify(['-xelatex', '-synctex=1', '-interaction=nonstopmode',
    '-file-line-error', '-output-directory=./build', '%f']),
  'texlab.build.auxDirectory': './build',
  'texlab.build.logDirectory': './build',
  'texlab.build.pdfDirectory': './build',
  'texlab.build.filename': '',
};
const nativeViewer = {
  'texlab.build.forwardSearchAfter': false,
  'texlab.forwardSearch.executable': '',
  'texlab.forwardSearch.args': '[]',
};

function configurePreview(action, args) {
  const home = wincHome();
  const file = join(home, 'config.json');
  const script = join(home, 'plugins', manifest.id, 'lib', 'main.mjs');
  if (win || fs.realpathSync(script) !== fileURLToPath(import.meta.url))
    throw Error('Run preview setup from the installed Winc plugin on macOS or Linux.');
  const restore = action === 'preview.restore';
  const dir = join(home, 'backups', manifest.id);
  const baseline = join(dir, 'preview-before.json');
  if (!fs.lstatSync(file).isFile()) throw Error('Expected a regular Winc config.json');
  const raw = fs.readFileSync(file, 'utf8');
  const value = parseJsonc(raw);
  const current = ((value.plugins ??= {}).settings ??= {})[manifest.id] ??= {};
  const commands = (value.lsp ??= {}).commands ??= {};
  value.latex ??= {};
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const before = fs.existsSync(baseline) ? JSON.parse(fs.readFileSync(baseline, 'utf8')) : null;
  const copy = (target, source, key) => {
    if (Object.hasOwn(source ?? {}, key)) target[key] = source[key];
    else delete target[key];
  };
  const backup = before ?? { config: parseJsonc(raw), recipe: false, light: false };
  const previous = backup.config;
  if (restore) {
    if (!before) throw Error('No preview setup to restore.');
    copy(value.latex, previous.latex, 'path');
    if (backup.light) copy(value, previous, 'theme');
    for (const lang of ['latex', 'bibtex']) copy(commands, previous.lsp?.commands, lang);
    for (const key of Object.keys({ ...nativeViewer, ...backup.recipe && xeRecipe }))
      copy(current, previous.plugins?.settings?.[manifest.id], key);
  } else {
    if (args.length !== 2 || !['--light', '--theme'].includes(args[0]) || !['--xelatex', '--keep'].includes(args[1]))
      throw Error('Select the preview options in Winc.');
    fs.chmodSync(script, 0o755);
    value.latex.path = script;
    if (args.includes('--light')) { value.theme = 'light'; backup.light = true; }
    else if (backup.light) { copy(value, previous, 'theme'); backup.light = false; }
    delete commands.latex;
    delete commands.bibtex;
    Object.assign(current, nativeViewer);
    if (args.includes('--xelatex')) { Object.assign(current, xeRecipe); backup.recipe = true; }
  }

  // Save a byte-for-byte backup (including JSONC comments), then atomically
  // replace the configuration. Never change plugin approvals or workspace state.
  const stamp = Date.now() + '-' + randomBytes(4).toString('hex');
  const save = (target, text) => fs.writeFileSync(target, text, { mode: 0o600, flag: 'wx' });
  const replace = (target, data) => {
    const temp = target + '.' + stamp;
    save(temp, JSON.stringify(data, null, 2) + '\n');
    fs.renameSync(temp, target);
  };
  if (fs.readFileSync(file, 'utf8') !== raw) throw Error('Winc settings changed. Please retry.');
  save(join(dir, 'config-' + stamp + '.json'), raw);
  if (!restore) replace(baseline, backup);
  replace(file, value);
  if (restore) fs.unlinkSync(baseline);
  return restore ? 'Previous preview settings restored.' : 'Preview configured. Open a .tex file and press Ctrl+Alt+F.';
}

// ---- src/preview.js ----
// Winc 0.3.798 invokes its LaTeX program in the main document's directory.
// The only outputs we publish are the three files consumed by Winc.
function regularFile(path) {
  try {
    const stat = fs.statSync(path);
    return stat.isFile() ? stat : null;
  } catch { return null; }
}

// Validate both ends without loading a large slide deck into memory.
function completePdf(path) {
  const stat = regularFile(path);
  if (!stat || stat.size < 10) return false;
  const fd = fs.openSync(path, 'r');
  try {
    const bytes = Buffer.alloc(Math.min(2048, stat.size));
    fs.readSync(fd, bytes, 0, 5, 0);
    if (!bytes.subarray(0, 5).equals(Buffer.from('%PDF-'))) return false;
    const count = fs.readSync(fd, bytes, 0, bytes.length, stat.size - bytes.length);
    return bytes.subarray(0, count).includes('%%EOF');
  } finally { fs.closeSync(fd); }
}

function previewSettings() {
  const path = join(wincHome(), 'config.json');
  const values = parseJsonc(fs.readFileSync(path, 'utf8')).plugins?.settings?.[manifest.id] ?? {};
  const env = {};
  for (const [key, value] of Object.entries(values))
    if (key.startsWith('texlab.build.')) env['TX_' + key.replaceAll('.', '_')] = value;
  return configuration([], env).texlab.build;
}

function currentOutput(file, stem, build) {
  const job = (build.filename || build.args.find(a => /^--?jobname=/.test(a))?.split('=')[1]
    || stem).replace(/\.pdf$/i, '');
  if (!job || basename(job) !== job) return;
  const candidates = [build.pdfDirectory, build.auxDirectory, build.logDirectory];
  const find = (suffix, folders = candidates) =>
    folders.map(dir => resolve(dir, job + suffix)).find(regularFile);
  const pdf = find('.pdf', [build.pdfDirectory]);
  const stamp = pdf && regularFile(pdf)?.mtimeMs;
  if (!stamp || stamp < fs.statSync(file).mtimeMs || !completePdf(pdf)) return;
  // latexmk records included chapters, graphics and other inputs in .fls.
  // Ignore generated aux files that are routinely rewritten after the PDF.
  const fls = find('.fls');
  if (fls && regularFile(fls).size < 16 * 1024 * 1024) {
    const inputs = new Set(fs.readFileSync(fls, 'utf8').split(/\r?\n/));
    for (const line of inputs) {
      if (!/^INPUT .+\.(tex|sty|cls|bib|bst|cfg|def|ltx|eps|png|jpe?g|pdf|svg|tikz|csv|dat)$/i.test(line)) continue;
      const path = resolve(line.slice(6));
      if (path !== pdf && (regularFile(path)?.mtimeMs ?? Infinity) > stamp) return;
    }
  }
  return { '.pdf': pdf, '.synctex.gz': find('.synctex.gz'),
    '.log': find('.log', [build.logDirectory, ...candidates]) };
}

async function waitForBuild(file, fresh) {
  // A dirty F5 causes Winc to save and schedule preview just before launching
  // the build command. Give that process a chance to start, then wait for it.
  const doc = { uri: pathToFileURL(file).href, text: '' };
  const busy = async () => (await relay('preview.busy', doc, null, {}).catch(() => null))?.result;
  const sleep = ms => new Promise(done => setTimeout(done, ms));
  const deadline = Date.now() + (fresh ? 0 : 400);
  do {
    if (await busy()) {
      let count = 0;
      do {
        await sleep(125);
        if (++count % 200 === 0) console.error('Waiting for TexLab…');
        if (count >= 28000) throw Error('Timed out waiting for TexLab');
      } while (await busy());
      return true;
    }
    if (Date.now() >= deadline) return false;
    await sleep(80);
  } while (true);
}

async function nativePreview(args) {
  const name = args.at(-1);
  if (!/^\.\/[^/]+\.(?:tex|ltx|latex)$/i.test(name) || !regularFile(name) ||
      !args.at(-2)?.startsWith('-outdir=')) throw Error('Invalid Winc preview arguments');
  const file = resolve(name);
  const stem = basename(file, extname(file));
  const cache = resolve(args.at(-2).slice(8));
  const key = basename(cache);
  if (dirname(cache) !== join(wincHome(true), 'latex') || key.slice(0, -17).normalize() !== stem.normalize()
      || !/-[0-9a-f]{16}$/.test(key) || !fs.lstatSync(cache).isDirectory())
    throw Error('Expected a private Winc LaTeX cache directory');

  const build = previewSettings();
  const waited = await waitForBuild(file, currentOutput(file, stem, build));
  const output = currentOutput(file, stem, build);
  const stage = fs.mkdtempSync(join(cache, '.texlab-'));
  try {
    if (output) {
      for (const [suffix, source] of Object.entries(output))
        if (source) fs.copyFileSync(source, join(stage, stem + suffix));
    } else {
      if (waited) throw Error('TexLab did not produce a current PDF. Check the build output directory.');
      // Do not auto-run the user's F5 command, shell escapes or project RCs.
      // Keep Winc's -norc/-r choices, magic comment and explicit engine flags.
      const forwarded = [...args];
      forwarded[forwarded.length - 2] = '-outdir=' + stage;
      const pdfFlag = forwarded.indexOf('-pdf');
      if (pdfFlag >= 0 && !forwarded.includes('-norc') &&
          !/^\s*%\s*!\s*TeX\s+program\s*=/im.test(fs.readFileSync(file, 'utf8').slice(0, 8192))) {
        const engine = build.args.findLast(a => ['-xelatex', '-lualatex', '-pdf'].includes(a));
        if (engine) forwarded[pdfFlag] = engine;
      }
      const result = spawnSync('latexmk', forwarded, { env: childEnvironment(), stdio: 'inherit' });
      if (result.error) throw result.error;
      if (result.status !== 0) {
        const log = join(stage, stem + '.log');
        if (regularFile(log)) fs.renameSync(log, join(cache, stem + '.log'));
        throw Error('Preview compilation failed');
      }
    }
    const pdf = join(stage, stem + '.pdf');
    if (!completePdf(pdf)) throw Error('No complete PDF generated');
    for (const suffix of ['.log', '.synctex.gz', '.pdf']) {
      const from = join(stage, stem + suffix);
      const to = join(cache, stem + suffix);
      if (regularFile(from)) fs.renameSync(from, to);
      else fs.rmSync(to, { force: true });
    }
  } finally { fs.rmSync(stage, { recursive: true, force: true }); }
}

// ---- src/main.js ----
async function proxy(args) {
  const session = new Session(configuration(args), process.cwd(), true);
  let stop;
  try { stop = await serve(session); }
  catch (error) { console.error('TexLab command channel unavailable:', error.message); }
  readRpc(process.stdin, msg => session.fromEditor(msg), err => session.fail(err));
  process.stdin.once('end', () => {
    session.child.stdin.end();
    setTimeout(() => session.child.kill(), 2000).unref();
  });
  const code = await session.finished;
  stop?.();
  process.stdin.destroy();
  if (code) throw session.failure;
}

export { parseJsonc, configuration, cursor, editText, graphHtml, readRpc, writeRpc, serverOptions, localEdit };

if (process.argv[1] && canonical(pathToFileURL(process.argv[1]).href) === canonical(import.meta.url)) {
  const [action, ...args] = process.argv.slice(2);
  try {
    if (action === 'lsp') await proxy(args);
    else if (action?.startsWith('-')) await nativePreview([action, ...args]);
    else if (action === 'preview.setup' || action === 'preview.restore')
      process.stdout.write(configurePreview(action, args));
    else process.stdout.write(await cli(action, args));
  } catch (e) {
    console.error('TexLab: ' + e.message);
    process.exitCode = 1;
  }
}
