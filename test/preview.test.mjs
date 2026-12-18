// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import {
  copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync,
  rmSync, utimesSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const executable = fileURLToPath(new URL('../plugins/texlab/lib/main.mjs', import.meta.url));
const unix = { skip: !['darwin', 'linux'].includes(process.platform) && 'POSIX native preview adapter' };
const needsTeX = { skip: unix.skip ||
  ['xelatex', 'synctex'].some(name => spawnSync(name, ['--version']).error) && 'Requires XeLaTeX and SyncTeX' };

// Independently reproduce winc-editor/src/tools/latex.rs::out_dir (Winc 0.3.798).
function cacheKey(path) {
  let hash = 0xcbf29ce484222325n;
  for (const byte of Buffer.from(path)) hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 0x100000001b3n);
  return hash.toString(16).padStart(16, '0');
}

function fixture(t, stem = '论文 1') {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'Winc 预览 ')));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const mac = process.platform === 'darwin';
  const settingsDir = join(home, mac ? 'Library/Application Support' : '.config', 'winc');
  const cacheDir = join(home, mac ? 'Library/Caches' : '.cache', 'winc', 'latex');
  const cwd = join(home, 'LaTeX 工程');
  const file = join(cwd, stem + '.tex');
  const cache = join(cacheDir, stem + '-' + cacheKey(file));
  const bin = join(home, 'bin');
  const build = join(cwd, 'build');
  for (const dir of [settingsDir, cwd, cache, bin, build]) mkdirSync(dir, { recursive: true });
  writeFileSync(file, '\\documentclass{article}\n\\begin{document}\nNative preview.\n\\end{document}\n');
  const marker = join(home, 'compiler.json');
  // In fallback tests, record exactly what Winc's compiler received. Never read
  // the user's project config or give a real shell-escape option to a TeX engine.
  writeFileSync(join(bin, 'latexmk'), `#!/usr/bin/env node
const fs = require('node:fs');
fs.writeFileSync(process.env.PREVIEW_PROBE, JSON.stringify({cwd: process.cwd(), args: process.argv.slice(2)}));
console.error('error: ./paper.tex:3: simulated failure');
process.exitCode = 1;
`, { mode: 0o755 });
  const env = {
    ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(TX_|TEXLAB_WINC_)/.test(key))),
    HOME: home, XDG_CONFIG_HOME: join(home, '.config'), XDG_CACHE_HOME: join(home, '.cache'),
    PREVIEW_PROBE: marker, PATH: bin + delimiter + process.env.PATH, NO_COLOR: '1',
  };
  function configure(extra = {}) {
    const settings = {
      'texlab.build.pdfDirectory': './build',
      'texlab.build.auxDirectory': './build',
      'texlab.build.logDirectory': './build',
      ...extra,
    };
    writeFileSync(join(settingsDir, 'config.json'), '{\n  // Winc accepts JSONC\n  "plugins": ' +
      JSON.stringify({ enabled: true, active: { 'xuestrange.texlab': true },
        settings: { 'xuestrange.texlab': settings } }) + ',\n}\n');
  }
  configure();
  function preview(outdir = cache, extra = []) {
    const args = [...extra, '-xelatex', '-synctex=1', '-interaction=nonstopmode', '-file-line-error',
      '-outdir=' + outdir, './' + stem + '.tex'];
    const result = spawnSync(executable, args, { cwd, env, encoding: 'utf8', timeout: 30000 });
    assert.ifError(result.error);
    return { ...result, args };
  }
  return { home, cwd, file, stem, cache, build, marker, configure, preview, env };
}

test('Winc launches the installed executable and reuses the XeLaTeX PDF, log and SyncTeX map', needsTeX, t => {
  const { cwd, file, stem, cache, build, marker, preview, env } = fixture(t, 'paper');
  const latex = spawnSync('xelatex', ['-synctex=1', '-interaction=nonstopmode', '-halt-on-error',
    '-output-directory=build', './paper.tex'], { cwd, env, encoding: 'utf8', timeout: 30000 });
  assert.equal(latex.status, 0, latex.stderr + latex.stdout);
  const result = preview();
  assert.equal(result.status, 0, result.stderr);
  assert.ok(!existsSync(marker), 'a matching fresh PDF must not start another compiler');
  for (const suffix of ['.pdf', '.log', '.synctex.gz']) {
    const output = stem + suffix;
    assert.deepEqual(readFileSync(join(cache, output)), readFileSync(join(build, output)), output);
  }
  const sync = spawnSync('synctex', ['view', '-i', '3:1:' + file, '-o', join(cache, 'paper.pdf')],
    { cwd, env, encoding: 'utf8' });
  assert.equal(sync.status, 0, sync.stderr);
  const point = sync.stdout.match(/Page:1[\r\n]+x:([0-9.]+)[\r\n]+y:([0-9.]+)/);
  assert.ok(point, sync.stdout);
  const back = spawnSync('synctex', ['edit', '-o', ['1', point[1], point[2], join(cache, 'paper.pdf')].join(':')],
    { cwd, env, encoding: 'utf8' });
  assert.equal(back.status, 0, back.stderr);
  assert.match(back.stdout, /Input:.*paper\.tex[\r\n]+Line:3\b/);
});

test('custom PDF names and split output folders are mapped to the Winc source stem, stale sidecars are dropped',
  needsTeX, t => {
    const { cwd, stem, cache, build, marker, preview, env, configure } = fixture(t);
    const aux = join(cwd, '辅助 文件');
    const logs = join(cwd, '日志');
    mkdirSync(aux);
    mkdirSync(logs);
    configure({ 'texlab.build.filename': 'slides.pdf', 'texlab.build.auxDirectory': './辅助 文件',
      'texlab.build.logDirectory': './日志' });
    const latex = spawnSync('xelatex', ['-synctex=1', '-interaction=nonstopmode', '-halt-on-error',
      '-jobname=slides', '-output-directory=build', './' + stem + '.tex'], { cwd, env, encoding: 'utf8', timeout: 30000 });
    assert.equal(latex.status, 0, latex.stderr + latex.stdout);
    for (const [dir, suffix] of [[aux, '.synctex.gz'], [logs, '.log']]) {
      const from = join(build, 'slides' + suffix);
      copyFileSync(from, join(dir, 'slides' + suffix));
      rmSync(from);
    }
    let result = preview();
    assert.equal(result.status, 0, result.stderr);
    for (const [dir, suffix] of [[build, '.pdf'], [aux, '.synctex.gz'], [logs, '.log']]) {
      assert.deepEqual(readFileSync(join(cache, stem + suffix)), readFileSync(join(dir, 'slides' + suffix)));
    }
    rmSync(join(aux, 'slides.synctex.gz'));
    rmSync(join(logs, 'slides.log'));
    result = preview();
    assert.equal(result.status, 0, result.stderr);
    assert.ok(!existsSync(join(cache, stem + '.synctex.gz')));
    assert.ok(!existsSync(join(cache, stem + '.log')));
    assert.deepEqual(readFileSync(join(cache, stem + '.pdf')), readFileSync(join(build, 'slides.pdf')));
    assert.ok(!existsSync(marker));
  });

test('reject a preview destination outside the Winc cache before writing or launching latexmk', unix, t => {
  const { home, stem, build, marker, preview } = fixture(t);
  const other = join(home, 'work files');
  mkdirSync(other);
  writeFileSync(join(build, stem + '.pdf'), '%PDF-1.4\n%%EOF\n');
  writeFileSync(join(other, stem + '.pdf'), 'unchanged');
  assert.notEqual(preview(other).status, 0);
  assert.equal(readFileSync(join(other, stem + '.pdf'), 'utf8'), 'unchanged');
  assert.ok(!existsSync(marker));
});

test('a first preview without a project PDF runs latexmk in Winc’s private cache', {
  skip: needsTeX.skip || spawnSync('latexmk', ['-v']).status !== 0 && 'Requires latexmk',
}, t => {
  const { cache, cwd, env, preview } = fixture(t, 'paper');
  env.PATH = process.env.PATH; // Use the real compiler for this test.
  const result = preview();
  assert.equal(result.status, 0, result.stderr + result.stdout);
  assert.equal(readFileSync(join(cache, 'paper.pdf')).subarray(0, 5).toString(), '%PDF-');
  assert.ok(existsSync(join(cache, 'paper.synctex.gz')));
  assert.ok(!existsSync(join(cwd, 'paper.pdf')));
});

test('stale output falls back to Winc arguments with -norc and preserves the last good cache on failure', unix, t => {
  const { home, cwd, stem, cache, build, marker, preview, configure } = fixture(t, 'paper');
  configure({ 'texlab.build.args': JSON.stringify(['--shell-escape', '%f']) });
  const stale = join(build, stem + '.pdf'), previous = join(cache, stem + '.pdf');
  writeFileSync(stale, '%PDF-1.4\nstale\n%%EOF\n');
  utimesSync(stale, 1, 1);
  writeFileSync(previous, 'previously displayed PDF');
  writeFileSync(join(cwd, '.latexmkrc'), '# unapproved project configuration\n');
  const userRc = join(home, '.latexmkrc');
  writeFileSync(userRc, '# user preferences\n');
  const result = preview(cache, ['-norc', '-r', userRc]);
  assert.notEqual(result.status, 0);
  assert.ok(existsSync(marker), result.stderr);
  const invocation = JSON.parse(readFileSync(marker));
  assert.equal(realpathSync(invocation.cwd), cwd);
  const out = invocation.args.at(-2);
  assert.match(out, /^-outdir=/);
  const destination = resolve(cwd, out.slice('-outdir='.length));
  assert.ok(destination === cache || dirname(destination) === cache, 'fallback must stay inside the cache');
  const expected = [...result.args];
  expected[expected.length - 2] = out; // Allow a staging directory for atomic replacement.
  assert.deepEqual(invocation.args, expected);
  assert.equal(readFileSync(previous, 'utf8'), 'previously displayed PDF');
});

test('an invalid or interrupted PDF cannot replace the last good preview', unix, t => {
  const { stem, cache, build, marker, preview } = fixture(t);
  const cached = join(cache, stem + '.pdf');
  const good = '%PDF-1.4\n% last good preview\n%%EOF\n';
  writeFileSync(cached, good);
  for (const invalid of ['unrelated content\n%%EOF\n', '%PDF-1.4\n% interrupted build\n']) {
    writeFileSync(join(build, stem + '.pdf'), invalid);
    const result = preview();
    assert.notEqual(result.status, 0);
    assert.ok(existsSync(marker), 'invalid output should trigger Winc’s compiler');
    assert.equal(readFileSync(cached, 'utf8'), good);
    rmSync(marker);
  }
});

test('the .fls input list invalidates a PDF after an included chapter changes, ignoring auxiliary writes', unix, t => {
  const { cwd, file, stem, cache, build, marker, preview } = fixture(t);
  const chapter = join(cwd, '章节 1.tex');
  const aux = join(build, stem + '.aux');
  const output = join(build, stem + '.pdf');
  const pdf = '%PDF-1.4\n% chapter version 1\n%%EOF\n';
  writeFileSync(chapter, 'Chapter 1');
  writeFileSync(output, pdf);
  writeFileSync(aux, '\\relax\n');
  writeFileSync(join(build, stem + '.fls'), [`PWD ${cwd}`, `INPUT ./${stem}.tex`, 'INPUT ./章节 1.tex',
    `INPUT ${aux}`, `OUTPUT ${output}`, ''].join('\n'));
  // Explicit mtimes keep this deterministic on coarse-grained filesystems.
  utimesSync(file, 10, 10);
  utimesSync(chapter, 10, 10);
  utimesSync(output, 20, 20);
  utimesSync(aux, 30, 30);
  const first = preview();
  assert.equal(first.status, 0, first.stderr);
  assert.ok(!existsSync(marker));
  writeFileSync(chapter, 'Revised chapter');
  utimesSync(chapter, 40, 40);
  assert.notEqual(preview().status, 0);
  assert.ok(existsSync(marker), 'a newer included file should trigger Winc’s compiler');
  assert.equal(readFileSync(join(cache, stem + '.pdf'), 'utf8'), pdf);
});

test('preview waits for an in-flight TexLab build instead of launching a second compiler', {
  skip: unix.skip || spawnSync('texlab', ['--version']).status !== 0 && 'Requires texlab',
}, async t => {
  const { cwd, file, build, cache, marker, configure, env, preview } = fixture(t, 'paper');
  const compiler = join(cwd, 'delayed compiler.mjs');
  const ready = join(cwd, 'started');
  const target = join(build, 'paper.pdf');
  const pdf = '%PDF-1.4\n% Coordinated TexLab output\n%%EOF\n';
  writeFileSync(compiler, `import { appendFileSync, writeFileSync } from 'node:fs';
appendFileSync(process.argv[2], 'started\\n');
setTimeout(() => writeFileSync(process.argv[3], ${JSON.stringify(pdf)}), 1000);
`);
  const args = JSON.stringify([compiler, ready, target]);
  configure({ 'texlab.build.executable': process.execPath, 'texlab.build.args': args });
  const run = new Promise((res, reject) => {
    const child = execFile(process.execPath, [executable, 'latex.build', file, '3', '1'], {
      cwd, timeout: 30000, env: {
        ...env, TEXLAB_WINC_HEADLESS: '1', TX_texlab_chktex_onOpenAndSave: 'false',
        TX_texlab_build_executable: process.execPath, TX_texlab_build_args: args,
        TX_texlab_build_pdfDirectory: './build', TX_texlab_build_auxDirectory: './build',
        TX_texlab_build_logDirectory: './build',
      },
    }, (error, stdout) => error ? reject(error) : res(stdout));
    child.stdin.end(readFileSync(file));
  });
  async function previewDuringBuild() {
    const deadline = Date.now() + 10000;
    while (!existsSync(ready)) {
      assert.ok(Date.now() < deadline, 'Timed out waiting for the compiler');
      const ended = await Promise.race([run.then(() => true), delay(25, false)]);
      assert.ok(!ended, 'Build ended before running the configured compiler');
    }
    assert.ok(!existsSync(target), 'preview must start before the PDF is ready');
    return preview();
  }
  const [built, displayed] = await Promise.allSettled([run, previewDuringBuild()]);
  if (built.status === 'rejected') throw built.reason;
  if (displayed.status === 'rejected') throw displayed.reason;
  assert.match(built.value, /Build succeeded/);
  assert.equal(displayed.value.status, 0, displayed.value.stderr);
  assert.ok(!existsSync(marker), 'latexmk must not run alongside TexLab');
  assert.equal(readFileSync(ready, 'utf8'), 'started\n');
  assert.equal(readFileSync(join(cache, 'paper.pdf'), 'utf8'), pdf);
});
