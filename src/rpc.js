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
