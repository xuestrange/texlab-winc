// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../plugins/texlab/lib/main.mjs', import.meta.url));
const manifest = JSON.parse(readFileSync(new URL('../plugins/texlab/plugin.json', import.meta.url), 'utf8'));
const source = String.raw`\documentclass{article}
\begin{document}
Hello from Winc.
\end{document}
`;

function missing(...programs) {
  const absent = programs.filter(name =>
    spawnSync(name, [name === 'latexmk' ? '-v' : '--version'], { timeout: 5000 }).status !== 0
  );
  return absent.length ? 'Requires ' + absent.join(', ') : false;
}

const needsServer = { skip: missing('texlab') };
const needsTeX = { skip: needsServer.skip || missing('latexmk', 'pdflatex') };

function project(t, filename = 'main.tex') {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'texlab winc ')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, filename);
  writeFileSync(file, source);
  // Inherit PATH and TeX installation paths, but never an existing build recipe.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('TX_')));
  for (const setting of manifest.contributes.settings) {
    env['TX_' + setting.key.replaceAll('.', '_')] = String(setting.default);
  }
  env.TEXLAB_WINC_HEADLESS = '1';
  env.TX_texlab_chktex_onOpenAndSave = 'false';
  function run(command, { text = source, line = 3, column = 1, name, settings } = {}) {
    const args = [cli, 'latex.' + command, file, String(line), String(column)];
    if (name !== undefined) args.push(name);
    return new Promise((resolve, reject) => {
      const proc = execFile(process.execPath, args, {
        cwd: dir, env: { ...env, ...settings }, timeout: 30000, maxBuffer: 4 * 1024 * 1024,
      }, (error, stdout, stderr) => {
        if (error) {
          error.message += '\n' + stdout + '\n' + stderr;
          reject(error);
        } else {
          resolve(stdout);
        }
      });
      proc.stdin.on('error', error => { if (error.code !== 'EPIPE') reject(error); });
      proc.stdin.end(text);
    });
  }
  return { dir, file, run };
}

test('environment commands use unsaved text and one-based Unicode columns', needsServer, async t => {
  const { file, run } = project(t, '修改 1.tex');
  // A UTF-16 offset computed directly from the scalar column would land outside itemize.
  const prefix = '🧪'.repeat(32) + String.raw`\begin{itemize}\item `;
  const text = source.replace('Hello from Winc.', prefix + '中文\\end{itemize}');
  const cursor = { text, column: [...prefix].length + 1 };
  const found = JSON.parse(await run('findEnvironments', cursor));
  assert.deepEqual(found.map(env => env.name.text), ['document', 'itemize']);
  const changed = await run('changeEnvironment', { ...cursor, name: 'enumerate' });
  assert.equal(changed, text.replaceAll('{itemize}', '{enumerate}'));
  assert.equal(readFileSync(file, 'utf8'), source, 'only the editor should write the file');
});

test('dependency graph resolves an included file', needsServer, async t => {
  const { dir, file, run } = project(t);
  const text = source.replace('Hello from Winc.', '\\input{chapter}');
  writeFileSync(file, text);
  writeFileSync(join(dir, 'chapter.tex'), 'Chapter one');
  const graph = await run('showDependencyGraph', { text });
  assert.match(graph, /^\s*digraph\b/);
  assert.match(graph, /main\.tex/);
  assert.match(graph, /chapter\.tex/);
  assert.match(graph, /->/);
});

test('latexmk builds a PDF, SyncTeX receives viewer arguments, cleanup respects scope', needsTeX, async t => {
  const { dir, file, run } = project(t);
  const pdf = join(dir, 'main.pdf');
  const aux = join(dir, 'main.aux');
  const viewer = join(dir, 'mock viewer.mjs');
  const captured = join(dir, 'viewer.json');
  writeFileSync(viewer, "import { writeFileSync } from 'node:fs';\n" +
    "writeFileSync(process.argv[2], JSON.stringify(process.argv.slice(3)));\n");
  await run('build');
  assert.equal(readFileSync(pdf).subarray(0, 5).toString(), '%PDF-');
  assert.ok(existsSync(aux));
  assert.ok(existsSync(join(dir, 'main.synctex.gz')));
  await run('forwardSearch', { settings: {
    TX_texlab_forwardSearch_executable: process.execPath,
    TX_texlab_forwardSearch_args: JSON.stringify([viewer, captured, '%l', '%p', '%f']),
  } });
  const [line, output, input] = JSON.parse(readFileSync(captured, 'utf8'));
  assert.equal(line, '3');
  assert.equal(realpathSync(output), pdf);
  assert.equal(realpathSync(input), file);
  await run('cleanAuxiliary');
  assert.ok(!existsSync(aux));
  assert.ok(existsSync(pdf));
  await run('cleanArtifacts');
  assert.ok(!existsSync(pdf));
  assert.equal(readFileSync(file, 'utf8'), source);
  assert.ok(existsSync(viewer));
});

test('cancel reaches the active TexLab process from another invocation', needsServer, async t => {
  const { dir, run } = project(t);
  const ready = join(dir, 'compiler.ready');
  const compiler = join(dir, 'slow compiler.mjs');
  writeFileSync(compiler, "import { writeFileSync } from 'node:fs';\n" +
    "writeFileSync(process.argv[2], 'ready');\nsetTimeout(() => process.exit(1), 15000);\n");
  const build = run('build', { settings: {
    TX_texlab_build_executable: process.execPath,
    TX_texlab_build_args: JSON.stringify([compiler, ready, '%f']),
  } });
  async function cancelWhenReady() {
    const deadline = Date.now() + 10000;
    while (!existsSync(ready)) {
      assert.ok(Date.now() < deadline, 'Timed out waiting for compiler');
      const ended = await Promise.race([build.then(() => true), delay(50, false)]);
      assert.ok(!ended, 'Build ended before running the configured compiler');
    }
    await run('build.cancel');
  }
  const [result, cancellation] = await Promise.allSettled([build, cancelWhenReady()]);
  if (cancellation.status === 'rejected') throw cancellation.reason;
  if (result.status === 'rejected') throw result.reason;
  assert.match(result.value, /Build cancelled/i);
});

test('standalone .bib builds its parent .tex using configured server path and trace', needsServer, async t => {
  const { dir, file, run } = project(t, 'references.bib');
  const text = '@book{hello,\n title = {Winc},\n year = {2026}\n}\n';
  writeFileSync(file, text);
  const main = join(dir, 'paper.tex');
  writeFileSync(main, source.replace('Hello from Winc.', '\\bibliography{references}'));
  const trace = join(dir, 'server.log');
  const marker = join(dir, 'target');
  const compiler = join(dir, 'target.cjs');
  writeFileSync(compiler, "require('node:fs').writeFileSync(process.argv[2], process.argv[3])");
  await run('build', { text, settings: {
    TX_texlab_server_path: 'texlab', TX_texlab_server_trace: 'true', TX_texlab_server_logFile: trace,
    TX_texlab_build_executable: process.execPath,
    TX_texlab_build_args: JSON.stringify([compiler, marker, '%f']),
  } });
  assert.equal(realpathSync(readFileSync(marker, 'utf8')), main);
  assert.match(readFileSync(trace, 'utf8'), /textDocument\/build/);
});

test('XeLaTeX, custom output directory and automatic forward search complete before exit',
  { skip: needsTeX.skip || missing('xelatex') }, async t => {
    const { dir, file, run } = project(t);
    const capture = join(dir, 'viewer-args');
    const viewer = join(dir, 'echo.cjs');
    writeFileSync(viewer, "require('node:fs').writeFileSync(process.argv[2],JSON.stringify(process.argv.slice(3)))");
    const settings = {
      TX_texlab_build_args: JSON.stringify(['-xelatex', '-synctex=1', '-interaction=nonstopmode', '-output-directory=./build', '%f']),
      TX_texlab_build_pdfDirectory: './build', TX_texlab_build_auxDirectory: './build',
      TX_texlab_build_logDirectory: './build', TX_texlab_build_forwardSearchAfter: 'true',
      TX_texlab_forwardSearch_executable: process.execPath,
      TX_texlab_forwardSearch_args: JSON.stringify([viewer, capture, '-r', '%l', '%p', '%f']),
    };
    await run('build', { settings });
    const [option, line, pdf, input] = JSON.parse(readFileSync(capture));
    assert.deepEqual([option, line, realpathSync(pdf), realpathSync(input)], ['-r', '3', join(dir,'build','main.pdf'), file]);
    assert.ok(existsSync(join(dir, 'build', 'main.synctex.gz')));
    const sync = spawnSync('synctex', ['view', '-i', '3:1:' + file, '-o', pdf], { cwd: dir, encoding: 'utf8' });
    assert.equal(sync.status, 0, sync.stderr);
    assert.match(sync.stdout, /Page:1[\r\n]+x:[0-9.]+[\r\n]+y:[0-9.]+/);
    await run('cleanAuxiliary', { settings });
    assert.ok(existsSync(pdf));
    assert.ok(!existsSync(join(dir, 'build', 'main.aux')));
    await run('cleanArtifacts', { settings });
    assert.ok(!existsSync(pdf));
  });

test('errors and unconfigured search remain visible', needsServer, async t => {
  const { run, dir } = project(t);
  assert.match(await run('forwardSearch'), /texlab\.forwardSearch\.executable/);
  await assert.rejects(run('build', { settings: { TX_texlab_build_executable: join(dir, 'absent') } }), /Cannot start build tool/);
  await assert.rejects(run('build', { settings: {
    TX_texlab_build_executable: process.execPath,
    TX_texlab_build_args: JSON.stringify(['-e', 'process.exit(1)']),
  } }), /Build failed/);
  await assert.rejects(run('findEnvironments', { settings: { TX_texlab_server_path: join(dir, 'absent') } }), /ENOENT/);
  await assert.rejects(run('changeEnvironment', { name: 'unsafe}' }), /Invalid environment name/);
});
