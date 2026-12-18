// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

test('installed setup backs up JSONC, restores managed values and keeps unrelated edits', {
  skip: process.platform === 'win32',
}, t => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'texlab-setup-')));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const winc = join(home, process.platform === 'darwin' ? 'Library/Application Support' : '.config', 'winc');
  const id = 'xuestrange.texlab';
  const install = join(winc, 'plugins', id);
  cpSync(fileURLToPath(new URL('../plugins/texlab', import.meta.url)), install, { recursive: true });
  const script = join(install, 'lib', 'main.mjs');
  const run = (...args) => spawnSync(process.execPath, [script, ...args], {
    env: { ...process.env, HOME: home, XDG_CONFIG_HOME: join(home, '.config') }, encoding: 'utf8',
  });
  const config = join(winc, 'config.json');
  const read = () => JSON.parse(readFileSync(config, 'utf8'));
  const initial = { theme: 'auto', latex: { path: '/custom/latexmk', focusMode: true },
    lsp: { commands: { latex: '/custom/texlab', rust: 'rust-analyzer' }, autoStart: false },
    plugins: { settings: { [id]: { 'texlab.build.args': '["%f"]',
      'texlab.forwardSearch.executable': 'old-viewer', 'texlab.build.forwardSearchAfter': true } } } };
  const raw = '// original formatting\n' + JSON.stringify(initial);
  writeFileSync(config, raw);
  const setup = run('preview.setup', '--light', '--xelatex');
  assert.equal(setup.status, 0, setup.stderr);
  const changed = read();
  assert.equal(changed.theme, 'light');
  assert.equal(changed.latex.path, script);
  assert.equal(changed.latex.focusMode, true);
  assert.deepEqual(changed.lsp, { commands: { rust: 'rust-analyzer' }, autoStart: false });
  const settings = changed.plugins.settings[id];
  assert.equal(settings['texlab.build.forwardSearchAfter'], false);
  assert.equal(settings['texlab.forwardSearch.executable'], '');
  const args = JSON.parse(settings['texlab.build.args']);
  assert.ok(args.includes('-xelatex') && args.includes('-synctex=1') && !args.includes('--shell-escape'));
  const backups = join(winc, 'backups', id);
  assert.ok(readdirSync(backups).some(f => readFileSync(join(backups, f), 'utf8') === raw));
  changed.editor = { size: 18 };
  writeFileSync(config, JSON.stringify(changed));
  assert.equal(run('preview.setup', '--theme', '--keep').status, 0);
  assert.equal(read().theme, 'auto');
  assert.equal(run('preview.restore').status, 0);
  assert.deepEqual(read(), { ...initial, editor: changed.editor });
  assert.notEqual(run('preview.restore').status, 0);
  writeFileSync(config, 'invalid configuration');
  assert.notEqual(run('preview.setup', '--light', '--xelatex').status, 0);
  assert.equal(readFileSync(config, 'utf8'), 'invalid configuration');
});
