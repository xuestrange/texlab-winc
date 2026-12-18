function lineIndex(text) {
  const starts = [0];
  for (const m of text.matchAll(/\r\n|\r|\n/g)) starts.push(m.index + m[0].length);
  return starts;
}

// Winc counts Unicode scalars from 1. TexLab uses UTF-16 offsets from 0.
function cursor(text, line, column) {
  const row = Number(line) - 1;
  const col = Number(column) - 1;
  const value = text.split(/\r\n|\r|\n/)[row];
  if (value === undefined || !Number.isInteger(col) || col < 0) throw Error('Invalid editor position');
  return { line: row, character: [...value].slice(0, col).join('').length };
}

function offsetAt(text, starts, pos) {
  if (!Number.isInteger(pos.line) || !Number.isInteger(pos.character) ||
      pos.character < 0 || pos.line < 0 || pos.line >= starts.length) throw Error('Invalid text position');
  const offset = starts[pos.line] + pos.character;
  const next = starts[pos.line + 1] ?? text.length;
  if (offset > next || /[\r\n]/.test(text.slice(starts[pos.line], offset)))
    throw Error('Edit range outside document');
  return offset;
}

function editText(text, edits) {
  const starts = lineIndex(text);
  const spans = edits.map(({ range, newText }) => ({
    start: offsetAt(text, starts, range.start), end: offsetAt(text, starts, range.end), newText,
  })).sort((a, b) => b.start - a.start || b.end - a.end);
  let last = text.length;
  for (const { start, end, newText } of spans) {
    if (start > end || end > last || typeof newText !== 'string') throw Error('Invalid or overlapping edits');
    text = text.slice(0, start) + newText + text.slice(end);
    last = start;
  }
  return text;
}

function canonical(uri) {
  try { return pathToFileURL(fs.realpathSync(fileURLToPath(uri))).href; }
  catch { return uri; }
}

function localEdit(doc, edit) {
  const changes = Object.entries(edit.changes || {});
  for (const { textDocument, edits } of edit.documentChanges || []) {
    if (!textDocument) throw Error('Unsupported file operation');
    changes.push([textDocument.uri, edits]);
  }
  if (changes.length !== 1 || canonical(changes[0][0]) !== canonical(doc.uri))
    throw Error('Expected changes in the current document only');
  return editText(doc.text, changes[0][1]);
}
