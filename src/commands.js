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
