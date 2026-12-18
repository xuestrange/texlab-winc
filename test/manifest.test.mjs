// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { configuration } from '../plugins/texlab/lib/main.mjs';

const read = path => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const upstream = read('../tools/upstream.json');
const plugin = read('../plugins/texlab/plugin.json');
const { commands: allCommands, settings, languageServers, keybindings, inputs, menus } = plugin.contributes;
const commands = allCommands.filter(c => c.args[1].startsWith('latex.'));
const properties = Object.entries(upstream.properties);
const variable = key => 'TX_' + key.replaceAll('.', '_');

function nested(entries) {
  const config = {};
  for (const [key, value] of entries) {
    const parts = key.split('.');
    const leaf = parts.pop();
    const parent = parts.reduce((obj, name) => obj[name] ??= {}, config);
    parent[leaf] = value;
  }
  return config;
}

test('all 44 setting names, effective defaults and enum choices match TexLab 5.26.0', () => {
  assert.equal(upstream.version, '5.26.0');
  assert.equal(settings.length, 44);
  assert.deepEqual(settings.map(field => field.key), Object.keys(upstream.properties));
  for (const field of settings)
    assert.deepEqual(field.options, upstream.properties[field.key].enum, field.key);
  const expected = nested(properties.map(([key, schema]) => [key, schema.default]));
  assert.deepEqual(configuration([], {}), expected);
  const env = Object.fromEntries(settings.map(field => [variable(field.key), String(field.default)]));
  assert.deepEqual(configuration([], env), expected);
  const args = Object.entries(env).map(([name, value]) => name + '=' + value);
  assert.deepEqual(configuration(args, {}), expected);
});

test('settings propagate via both the LSP arguments and the command environment', () => {
  const references = Object.fromEntries(properties.map(([key]) => [variable(key), '${setting:' + key + '}']));
  for (const command of commands) assert.deepEqual(command.env, references, command.id);
  for (const language of ['latex', 'bibtex']) {
    for (const platform of ['macos', 'windows', 'linux']) {
      const entries = languageServers.filter(s => s.language === language && s.platforms.includes(platform));
      assert.equal(entries.length, 1);
      const server = entries[0];
      const args = server.args ?? server.command.split(' ');
      assert.ok(args.includes('lsp'));
      assert.deepEqual(args.slice(args.indexOf('lsp') + 1),
        Object.entries(references).map(([name, value]) => name + '=' + value));
    }
  }
  const custom = {
    'texlab.build.executable': '/TeX Live/编译🧪',
    'texlab.build.onSave': true,
    'texlab.build.args': ['-xelatex', '-jobname=one file', '%f'],
    'texlab.forwardSearch.executable': '/Applications/Skim.app/Contents/SharedSupport/displayline',
    'texlab.symbols.customEnvironments': [{ name: 'theorem', displayName: '定理' }],
    'texlab.experimental.labelReferencePrefixes': [['eqref', 'eq:']],
    'texlab.diagnostics.ignoredPatterns': ['^Overfull \\\\hbox'],
    'texlab.inlayHints.maxLength': 60,
    'texlab.formatterLineLength': 0,
    'texlab.completion.matcher': 'prefix',
  };
  const env = Object.fromEntries(Object.entries(custom).map(([key, value]) =>
    [variable(key), typeof value === 'string' ? value : JSON.stringify(value)]));
  const args = Object.entries(env).map(([name, value]) => name + '=' + value);
  const expected = nested(properties.map(([key, schema]) => [key, custom[key] ?? schema.default]));
  assert.deepEqual(configuration([], env), expected);
  assert.deepEqual(configuration(args, { TX_texlab_build_executable: 'overridden' }), expected);
  assert.throws(() => configuration([], { TX_texlab_build_args: 'oops' }), /texlab\.build\.args/);
});

test('the eight editor commands, input, menu and both shortcuts point to the intended actions', () => {
  assert.equal(commands.length, 8);
  assert.deepEqual(commands.map(item => item.args[1]), upstream.commands.map(item => item.command));
  const ids = new Map(commands.map(item => [item.args[1], plugin.id + '.' + item.id]));
  assert.equal(new Set(ids.values()).size, 8);
  for (const item of commands) {
    assert.equal(item.command, 'node');
    assert.equal(item.shell, false);
    assert.equal(item.in, 'background');
    assert.equal(item.args[0], '${plugin:dir}/lib/main.mjs');
    assert.deepEqual(item.args.slice(2, 5), ['${file:path}', '${selection:startLine}', '${selection:startColumn}']);
    if (item.args[1] === 'latex.build') assert.equal(item.save, 'file');
    if (item.args[1] === 'latex.changeEnvironment') {
      assert.equal(item.args[5], '${input:newName}');
      assert.equal(item.stdin, 'document');
      assert.equal(item.output, 'replaceDocument');
      assert.ok(inputs.some(input => input.key === 'newName' && input.required));
    }
  }
  assert.ok(menus.some(m => m.where.includes('editor') && m.command === 'showPreviewSplit'));
  assert.equal(keybindings.length, 2);
  for (const source of upstream.keybindings) {
    const expected = source.command === 'latex.build' ? ids.get(source.command) : 'showPreviewSplit';
    const binding = keybindings.find(b => b.command === expected);
    assert.equal(binding.key, source.key);
    assert.equal(binding.key, source.mac);
    assert.deepEqual(binding.language, source.command === 'latex.build' ? ['latex', 'bibtex'] : 'latex');
  }
});

test('every localized string resolves in both English and Chinese', () => {
  const references = new Set(Array.from(JSON.stringify(plugin).matchAll(/"%([\w.-]+)%"/g), m => m[1]));
  assert.ok(references.size >= 44 + 8);
  for (const locale of ['zh-CN', 'en-US']) {
    const messages = read('../plugins/texlab/locales/' + locale + '.json');
    for (const key of references) assert.ok(messages[key]?.trim(), locale + ' ' + key);
  }
});

import { convert } from '../tools/convert.mjs';

test('VS Code migration preserves explicit settings and omits unrelated or commented entries', () => {
  const source = String.raw`{
    // "texlab.build.executable": "commented out",
    /* previous viewer */
    "private.token": "never copied",
    "texlab.server.path": null,
    "texlab.build.args": ["-synctex=1", "-pdf", "%f",],
    "texlab.inlayHints.maxLength": 50,
    "texlab.experimental.citationCommands": ["\\citet"],
    "texlab.diagnostics.ignoredPatterns": ["a//b", "c/*d", ",}", "e\"f"],
  }`;
  assert.deepEqual(convert(source), { plugins: { settings: { [plugin.id]: {
    'texlab.server.path': '', 'texlab.build.args': '["-synctex=1","-pdf","%f"]',
    'texlab.inlayHints.maxLength': '50', 'texlab.experimental.citationCommands': JSON.stringify(['\\citet']),
    'texlab.diagnostics.ignoredPatterns': JSON.stringify(['a//b', 'c/*d', ',}', 'e"f']),
  } } } });
  assert.throws(() => convert('{"texlab.build.onSave":"yes"}'), /texlab.build.onSave/);
});

test('split preview is accessible from the toolbar, editor menu and shortcut, F5 still builds', () => {
  const { buttons } = plugin.contributes;
  assert.ok(buttons.some(b => b.command === 'showPreviewSplit' && b.where === 'toolbar'));
  assert.ok(menus.some(b => b.command === 'showPreviewSplit' && b.where.includes('editor')));
  assert.ok(keybindings.some(b => b.command === 'showPreviewSplit' && b.key === 'ctrl+alt+f'));
  assert.ok(keybindings.some(b => b.command === plugin.id + '.build' && b.key === 'f5'));
  for (const action of ['preview.setup', 'preview.restore']) {
    const entry = allCommands.find(c => c.args[1] === action);
    assert.ok(entry.confirm);
    assert.equal(entry.when.remote, false);
    assert.equal(entry.shell, false);
    assert.ok(!entry.runOnSave);
  }
});

test('migration uses the internal preview by default with an explicit opt-in for external programs', () => {
  const viewer = { 'texlab.forwardSearch.executable': 'displayline', 'texlab.forwardSearch.args': ['%p'],
    'texlab.build.forwardSearchAfter': true };
  const source = JSON.stringify(viewer);
  assert.deepEqual(convert(source).plugins.settings[plugin.id], {});
  assert.deepEqual(convert(source, { external: true }).plugins.settings[plugin.id], {
    ...viewer, 'texlab.forwardSearch.args': '["%p"]',
  });
});
