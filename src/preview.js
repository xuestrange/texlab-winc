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
