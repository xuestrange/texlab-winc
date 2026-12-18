// Winc packages only files explicitly referenced by the plugin manifest.
// Concatenation keeps the installed code readable without a build dependency.
import { readFileSync, writeFileSync } from 'node:fs';
const sources = ['config', 'text', 'rpc', 'ipc', 'graph', 'commands', 'main'];
const bundled = sources.map(name => {
  const body = readFileSync(new URL('../src/' + name + '.js', import.meta.url), 'utf8');
  return '// ---- src/' + name + '.js ----\n' + body.trimEnd() + '\n';
});
writeFileSync(new URL('../plugins/texlab/lib/main.mjs', import.meta.url),
  '// GPL-3.0-only. Generated from src/ by tools/bundle.mjs.\n' + bundled.join('\n'));
