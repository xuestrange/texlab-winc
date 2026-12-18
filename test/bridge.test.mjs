import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import { configuration, cursor, editText, graphHtml, localEdit, readRpc, writeRpc, serverOptions }
  from '../plugins/texlab/lib/main.mjs';

test('framing preserves split byte sequences and coalesced messages', () => {
  const chunks = [], input = new PassThrough(), received = [], errors = [];
  const capture = { write: str => chunks.push(Buffer.from(str)) };
  writeRpc(capture, { id: 0, result: '中文 🧪' });
  writeRpc(capture, { method: 'initialized', params: {} });
  readRpc(input, m => received.push(m), e => errors.push(e));
  const bytes = Buffer.concat(chunks);
  const cut = bytes.indexOf(Buffer.from('🧪')) + 2;
  input.write(bytes.subarray(0, 7));
  input.write(bytes.subarray(7, cut));
  assert.equal(received.length, 0);
  input.write(bytes.subarray(cut));
  assert.deepEqual(received, [
    { jsonrpc: '2.0', id: 0, result: '中文 🧪' },
    { jsonrpc: '2.0', method: 'initialized', params: {} },
  ]);
  assert.deepEqual(errors, []);
  input.end('Content-Length: -7\r\n\r\n');
  assert.match(errors[0].message, /header/);
});

test('CRLF and Unicode edits are ordered, bounds checked and confined to one buffer', () => {
  const text = '🧪中文\r\n12345\r\n';
  const pos = (line, character) => ({ line, character });
  const replace = (line, a, b, newText) => ({ newText, range: { start: pos(line, a), end: pos(line, b) } });
  assert.deepEqual(cursor(text, 1, 3), pos(0, 3));
  const edits = [replace(0, 2, 3, '测试'), replace(1, 0, 3, 'A')];
  assert.equal(editText(text, edits), '🧪测试文\r\nA45\r\n');
  assert.throws(() => editText(text, [replace(0, 0, 5, '')]), /outside/);
  assert.throws(() => editText(text, [replace(1, 1, 4, ''), ...edits]), /overlapping/);
  assert.throws(() => localEdit({ text, uri: 'file:///one.tex' }, { changes: { 'file:///other.tex': edits } }));
  assert.throws(() => localEdit({ text, uri: 'file:///one.tex' }, { documentChanges: [{ kind: 'delete' }] }));
});

test('custom server arguments preserve spaces and reject malformed configuration', () => {
  const conf = configuration([], {
    TX_texlab_server_path: '/Example Folder/texlab', TX_texlab_server_trace: 'true',
    TX_texlab_server_logFile: '/Example Folder/调试.log',
  });
  const { program, args, env } = serverOptions(conf);
  assert.equal(program, '/Example Folder/texlab');
  assert.deepEqual(args, ['-vvvv', '--log-file', '/Example Folder/调试.log']);
  assert.equal(env.ELECTRON_RUN_AS_NODE, undefined);
  for (const [name, value] of Object.entries({
    symbols_customEnvironments: '[{"name":"proposition","label":"false"}]',
    experimental_labelReferencePrefixes: '["plain-string"]',
    completion_matcher: 'other', build_onSave: 'maybe', build_args: '[0]',
    inlayHints_maxLength: '-4', formatterLineLength: '3.14',
  })) assert.throws(() => configuration([], { ['TX_texlab_' + name]: value }), /texlab\./);
});

test('offline graph source is escaped, downloadable, and safe when rendering fails', () => {
  const input = '</code><script>throw 1</script>';
  const html = graphHtml(input);
  assert.ok(!html.includes(input));
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(html.includes(Buffer.from(input).toString('base64')));
  assert.match(html, /default-src 'none'/);
});

test('Graphviz renders local labels and offline zoom controls', {
  skip: spawnSync('dot', ['-V']).status !== 0 && 'Requires Graphviz',
}, () => {
  const html = graphHtml('digraph G { a [label="file:///path/main.tex"]; b [label="file:///path/sub%20file.tex"]; a -> b; }');
  const svg = Buffer.from(html.match(/src="data:image\/svg\+xml;base64,([^"]+)"/)[1], 'base64').toString();
  assert.match(svg, /sub file.tex/);
  assert.ok(!svg.includes('file:///path'));
  assert.match(html, /id="plus"/);
  assert.match(html, /onpointermove/);
});
