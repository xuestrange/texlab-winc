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
