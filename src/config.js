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
