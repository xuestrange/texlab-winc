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
