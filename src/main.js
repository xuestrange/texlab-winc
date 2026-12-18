async function proxy(args) {
  const session = new Session(configuration(args), process.cwd(), true);
  let stop;
  try { stop = await serve(session); }
  catch (error) { console.error('TexLab command channel unavailable:', error.message); }
  readRpc(process.stdin, msg => session.fromEditor(msg), err => session.fail(err));
  process.stdin.once('end', () => {
    session.child.stdin.end();
    setTimeout(() => session.child.kill(), 2000).unref();
  });
  const code = await session.finished;
  stop?.();
  process.stdin.destroy();
  if (code) throw session.failure;
}

export { parseJsonc, configuration, cursor, editText, graphHtml, readRpc, writeRpc, serverOptions, localEdit };

if (process.argv[1] && canonical(pathToFileURL(process.argv[1]).href) === canonical(import.meta.url)) {
  const [action, ...args] = process.argv.slice(2);
  try {
    if (action === 'lsp') await proxy(args);
    else if (action?.startsWith('-')) await nativePreview([action, ...args]);
    else if (action === 'preview.setup' || action === 'preview.restore')
      process.stdout.write(configurePreview(action, args));
    else process.stdout.write(await cli(action, args));
  } catch (e) {
    console.error('TexLab: ' + e.message);
    process.exitCode = 1;
  }
}
