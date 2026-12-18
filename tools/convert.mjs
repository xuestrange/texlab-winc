// Convert VS Code's user settings to a Winc JSON fragment. No config writes.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { configuration } from '../plugins/texlab/lib/main.mjs';

const manifest = JSON.parse(readFileSync(new URL('../plugins/texlab/plugin.json', import.meta.url)));
function parseJsonc(source) {
  // Consume strings as tokens so comments and commas in paths are preserved.
  const plain = source.replace(/^\uFEFF/, '').replace(
    /"(?:[^"\\]|\\.)*"|\/\/[^\r\n]*|\/\*[\s\S]*?\*\//g,
    token => token.startsWith('"') ? token : ' ');
  return JSON.parse(plain.replace(/"(?:[^"\\]|\\.)*"|,(?=\s*[}\]])/g,
    token => token === ',' ? '' : token));
}

export function convert(source) {
  const input = parseJsonc(source);
  const values = {}, env = {};
  for (const field of manifest.contributes.settings) {
    if (!Object.hasOwn(input, field.key)) continue;
    const value = input[field.key];
    if (value == null && field.placeholder) values[field.key] = '';
    else if (field.multiline) values[field.key] = JSON.stringify(value);
    else if (field.key === 'texlab.inlayHints.maxLength') values[field.key] = String(value);
    else values[field.key] = value;
    const kind = field.type === 'choice' ? 'string' : field.type;
    if (typeof values[field.key] !== kind) throw Error('Invalid value for ' + field.key);
    env['TX_' + field.key.replaceAll('.', '_')] = String(values[field.key]);
  }
  configuration([], env); // validate before returning anything
  return { plugins: { settings: { [manifest.id]: values } } };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    if (!process.argv[2]) throw Error('Usage: node tools/convert.mjs path/to/settings.json');
    const result = convert(readFileSync(process.argv[2], 'utf8'));
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    console.error(error instanceof SyntaxError ? 'Cannot parse JSON with comments' : error.message);
    process.exitCode = 1;
  }
}
