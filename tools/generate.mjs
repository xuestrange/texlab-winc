// SPDX-License-Identifier: GPL-3.0-only
// Run from any folder. Optionally check against a fresh copy of the pinned package.json.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';

const root = new URL('../plugins/texlab/', import.meta.url);
const snapshot = new URL('upstream.json', import.meta.url);
function save(file, data) {
  writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
}
if (process.argv[2]) {
  const raw = readFileSync(process.argv[2]);
  assert.equal(createHash('sha256').update(raw).digest('hex'), 'fca51d6535bf41cda51a0d7ae545154cf07c20d9d136745cd4eaf8b24b4de458',
    'Expected unmodified texlab-vscode package.json from the pinned revision');
  const { version, contributes } = JSON.parse(raw);
  const { configuration, commands, keybindings } = contributes;
  save(snapshot, {
    version, revision: 'c8d3ecd629616aee74a31ce4280436f9b6ab7343',
    properties: configuration[0].properties, commands, keybindings,
  });
}
const upstream = JSON.parse(readFileSync(snapshot));
const id = 'xuestrange.texlab';
const script = '${plugin:dir}/lib/main.mjs';
const languages = ['latex', 'bibtex'];
const en = {}, zh = {};
function localized(key, english, chinese) {
  assert(english && chinese, 'Missing translation for ' + key);
  en[key] = english;
  zh[key] = chinese;
  return '%' + key + '%';
}

const descriptions = {
  'build.executable': 'LaTeX 编译程序的名称或路径。',
  'build.args': '传给编译程序的参数。%f 代表主文件。',
  'build.forwardSearchAfter': '编译后执行正向搜索。',
  'build.onSave': '保存文件后自动编译。',
  'build.useFileList': '同时使用 .fls 文件识别项目依赖。',
  'build.auxDirectory': '存放辅助文件的目录。',
  'build.logDirectory': '存放编译日志的目录。',
  'build.pdfDirectory': '存放输出文件的目录。',
  'build.filename': '覆盖输出文件名。TexLab 5.26.0 正向搜索时使用完整 PDF 文件名。',
  'forwardSearch.executable': '支持 SyncTeX 的 PDF 阅读器或定位程序路径。',
  'forwardSearch.args': '传给 PDF 阅读器的参数。%p、%f、%l 分别代表 PDF、源文件和行号。',
  'chktex.onOpenAndSave': '打开和保存文件时运行 ChkTeX 检查。',
  'chktex.onEdit': '编辑文件时运行 ChkTeX 检查。',
  'chktex.additionalArgs': '传给 ChkTeX 的附加参数。',
  'server.trace': '启用语言服务器的详细跟踪日志。',
  'server.logFile': '语言服务器的日志文件路径。',
  'server.path': 'TexLab 可执行文件的完整路径。留空时自动查找。',
  bibtexFormatter: '设置 BibTeX 格式化工具。',
  formatterLineLength: '每行最多字符数。设为 0 可取消限制。',
  latexFormatter: '设置 LaTeX 格式化工具。',
  'latexindent.local': '设置 latexindent 的 --local 参数。',
  'latexindent.modifyLineBreaks': '启用 latexindent 的 --modifylinebreaks 参数。',
  'latexindent.replacement': '设置 latexindent 的替换参数。',
  'diagnostics.allowedPatterns': '只显示匹配任一正则表达式的诊断信息。',
  'diagnostics.ignoredPatterns': '隐藏匹配任一正则表达式的诊断信息。',
  'symbols.allowedPatterns': '只显示匹配任一正则表达式的符号。',
  'symbols.ignoredPatterns': '隐藏匹配任一正则表达式的符号。',
  'symbols.customEnvironments': '将指定的自定义环境作为文档符号。',
  'hover.symbols': '选择悬停时数学符号等命令的显示方式。',
  'completion.matcher': '设置筛选补全候选项的匹配算法。',
  'inlayHints.labelDefinitions': '在 \\label 命令旁显示行内提示。',
  'inlayHints.labelReferences': '在 \\ref 等标签引用旁显示行内提示。',
  'inlayHints.maxLength': '行内提示的最大长度。留空时不截断。',
  'experimental.followPackageLinks': '解析宏包依赖并将其加入依赖图。',
  'experimental.mathEnvironments': '补充数学环境名。',
  'experimental.enumEnvironments': '补充枚举环境名。',
  'experimental.verbatimEnvironments': '不报告这些逐字输出环境中的诊断信息。',
  'experimental.citationCommands': '自定义引用 BibTeX 条目的命令。',
  'experimental.labelDefinitionCommands': '自定义用于定义标签的命令。',
  'experimental.labelReferenceCommands': '自定义用于引用标签的命令。',
  'experimental.labelReferenceRangeCommands': '自定义与 \\crefrange 类似的标签范围引用命令。',
  'experimental.labelDefinitionPrefixes': '自定义带前缀的标签定义命令。',
  'experimental.labelReferencePrefixes': '自定义带前缀的标签引用命令。',
  'experimental.glossaryReferenceCommands': '自定义引用术语表条目的命令。',
};

function setting([key, schema]) {
  const short = key.slice('texlab.'.length);
  assert(Object.hasOwn(descriptions, short), key);
  let english = schema.description;
  let chinese = descriptions[short];
  const field = { key, title: key, type: schema.type, default: schema.default };
  if (schema.enum) {
    Object.assign(field, { type: 'choice', options: schema.enum });
  } else if (schema.type === 'integer') {
    Object.assign(field, { type: 'number', integer: true, min: 0 });
  } else if (schema.default === null) {
    Object.assign(field, {
      type: 'string', default: '',
      placeholder: localized('value.unset', 'Unset (null)', '未设置（null）'),
    });
    if (short === 'inlayHints.maxLength') {
      field.pattern = '[0-9]*';
      field.patternMessage = localized('value.length', 'Enter a non-negative integer or leave blank.',
        '请输入非负整数或留空。');
    }
  } else if (schema.type === 'array') {
    Object.assign(field, { type: 'string', multiline: true, default: JSON.stringify(schema.default) });
    if (short === 'symbols.customEnvironments') {
      english += ' Enter a JSON array of objects.';
      chinese += '请输入 JSON 对象数组。';
    } else if (short.endsWith('Prefixes')) {
      english += ' Enter a JSON array of [command, prefix] pairs.';
      chinese += '请输入 JSON 数组，每项为 ["命令", "前缀"]。';
    } else {
      english += ' Enter a JSON array of strings.';
      chinese += '请输入 JSON 字符串数组。';
    }
  }
  field.description = localized(key + '.description', english, chinese);
  return field;
}
const settings = Object.entries(upstream.properties).map(setting);
assert.equal(settings.length, 44);
const env = Object.fromEntries(settings.map(({ key }) => [
  'TX_' + key.replaceAll('.', '_'), '${setting:' + key + '}',
]));

// A Winc 0.3.798 language server can expand setting references only in its
// command line. Its environment is literal and plugin:dir is unavailable.
// Keep all values as independent arguments. No user data is part of JS code.
const parameters = Object.entries(env).map(([name, value]) => name + '=' + value);
const path = 'winc/plugins/' + id + '/lib/main.mjs';
const bootstrap = [
  "const {join,isAbsolute}=require('node:path'),env=process.env,home=require('node:os').homedir();",
  "const xdg=env.XDG_CONFIG_HOME||'';",
  "const base=process.platform==='win32'?(env.APPDATA||home):(isAbsolute(xdg)?xdg:join(home,'.config'));",
  "if(!isAbsolute(base))throw Error('Invalid Winc config path');",
  "process.argv[1]=join(base,'" + path + "');",
  "import(require('node:url').pathToFileURL(process.argv[1]).href);",
].join('');
const languageServers = languages.flatMap(language => [
  {
    language, platforms: ['macos'], localBin: [],
    command: "node ~/Library/'Application Support'/" + path + ' lsp ' + parameters.join(' '),
  },
  {
    language, platforms: ['linux', 'windows'], localBin: [],
    command: 'node', args: ['-e', bootstrap, 'texlab-winc', 'lsp', ...parameters],
  },
]);

const actions = {
  'latex.build': ['build', '编译文件'],
  'latex.build.cancel': ['cancel-build', '取消编译'],
  'latex.forwardSearch': ['forward-search', '正向搜索（外部阅读器）'],
  'latex.cleanAuxiliary': ['clean-auxiliary', '清理辅助文件（latexmk）'],
  'latex.cleanArtifacts': ['clean-artifacts', '清理全部编译产物（latexmk）'],
  'latex.changeEnvironment': ['change-environment', '更改环境名'],
  'latex.findEnvironments': ['find-environments', '查找所在环境'],
  'latex.showDependencyGraph': ['show-dependency-graph', '显示依赖图'],
};
const commandId = action => id + '.' + actions[action][0];
const commands = upstream.commands.map(({ command, title }) => {
  const [local, chinese] = actions[command];
  const change = command === 'latex.changeEnvironment';
  const texOnly = change || command === 'latex.findEnvironments' || command === 'latex.forwardSearch';
  const args = [script, command, '${file:path}', '${selection:startLine}', '${selection:startColumn}'];
  if (change) args.push('${input:newName}');
  return {
    id: local, title: localized('command.' + local, 'LaTeX: ' + title, 'LaTeX · ' + chinese),
    shell: false, command: 'node', args, env, cwd: '${file:dir}',
    in: 'background', save: command === 'latex.build' ? 'file' : 'none',
    stdin: 'document', output: change ? 'replaceDocument' : 'notify',
    when: { languages: texOnly ? ['latex'] : languages },
  };
});
assert.equal(commands.length, 8);
const nativePreview = 'showPreviewSplit';
const nativeTitle = localized('button.preview', 'TexLab · Split PDF preview', 'TexLab · 分栏预览 PDF');
const previewOptions = [
  { key: 'daylight', type: 'boolean', default: true, remember: true, flag: '--light', offFlag: '--theme',
    title: localized('preview.day', 'Always use light mode throughout Winc', '始终使用白天模式（整个 Winc）') },
  { key: 'xelatex', type: 'boolean', default: false, remember: true, flag: '--xelatex', offFlag: '--keep',
    title: localized('preview.xe', 'Replace build recipe with XeLaTeX + SyncTeX in build/', '将编译设置替换为 XeLaTeX + SyncTeX，输出至 build/') },
];
const setup = [
  { id: 'setup-preview', args: [script, 'preview.setup', '${input:daylight}', '${input:xelatex}'],
    title: localized('preview.setup', 'TexLab · Configure split PDF preview', 'TexLab · 配置分栏预览'),
    confirm: localized('preview.confirm', 'Back up Winc settings, enable the global PDF adapter, use the plugin language servers and disable external viewing? This updates config.json.',
      '备份并更新 Winc 的 config.json，启用全局分栏预览适配器和插件语言服务，关闭外部阅读器？') },
  { id: 'restore-preview', args: [script, 'preview.restore'],
    title: localized('preview.restore', 'TexLab · Restore pre-preview settings', 'TexLab · 恢复分栏配置前的设置'),
    confirm: localized('preview.undo', 'Restore the settings managed by preview setup from the first backup?', '从首次备份恢复分栏配置命令管理的设置？') },
].map(entry => ({ ...entry, command: 'node', in: 'background', shell: false, output: 'notify',
  when: { remote: false, platforms: ['macos', 'linux'] } }));
const manifest = {
  $schema: 'https://winc.si/schema/plugin.schema.json',
  manifestVersion: 1, type: 'declarative', license: 'GPL-3.0-only',
  id, name: 'TexLab', version: '0.2.0', winc: '>=0.3.798',
  description: localized('plugin.description',
    'LaTeX and BibTeX language support, builds and SyncTeX powered by TexLab.',
    '通过 TexLab 提供 LaTeX 与 BibTeX 语言支持、编译和 SyncTeX 正向搜索。'),
  permissions: [{ kind: 'process', command: 'node' }],
  requires: [{ program: 'node', url: 'https://nodejs.org/',
    message: localized('require.node', 'Install Node.js to run the TexLab bridge.',
      '请安装 Node.js 以运行 TexLab 插件。') }],
  contributes: {
    languages: [{ id: 'bibtex', name: 'BibTeX', extensions: ['bib'], grammar: 'languages/bibtex.syntax' }],
    settings, languageServers,
    inputs: [...previewOptions, {
      key: 'newName', title: localized('input.newName', 'Change Environment', '更改环境名'),
      placeholder: localized('input.nameHint', 'New name', '输入新的环境名'),
      type: 'text', required: true, remember: false, pattern: '[^{}\\\\\\r\\n]+',
    }],
    commands: [...commands, ...setup],
    keybindings: upstream.keybindings.map(({ command, key }) => ({
      key, command: command === 'latex.build' ? commandId(command) : nativePreview, language: command === 'latex.build' ? languages : 'latex',
    })),
    menus: [
      { command: nativePreview, title: nativeTitle, icon: 'winc:preview', where: ['editor', 'selection'], when: { languages: ['latex'] } },
      { command: commandId('latex.build'), where: ['editor'], when: { languages } },
      { command: id + '.setup-preview', where: ['editor'], when: { languages: ['latex'], remote: false, platforms: ['macos', 'linux'] } },
    ],
    buttons: [{
      command: nativePreview, where: 'toolbar', icon: 'winc:preview', title: nativeTitle, when: { languages: ['latex'] },
    }, {
      command: commandId('latex.build.cancel'), where: 'statusBar', icon: 'winc:stop',
      title: localized('button.cancel', 'TexLab · Cancel build', 'TexLab · 取消编译'), when: { languages },
    }],
  },
};

mkdirSync(new URL('locales/', root), { recursive: true });
save(new URL('plugin.json', root), manifest);
save(new URL('locales/en-US.json', root), en);
save(new URL('locales/zh-CN.json', root), zh);
