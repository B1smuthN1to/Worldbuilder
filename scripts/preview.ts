export async function preview() {
  const bundle = await Bun.build({ entrypoints: ['scripts/demo.ts'], target: 'browser', format: 'iife' })
  if (!bundle.success) throw new AggregateError(bundle.logs)
  const code = `${await Bun.file('dist/frontend.js').text()}\nfunction startBackend(spindle){\n${await Bun.file('dist/backend.js').text()}\n}\n;${await bundle.outputs[0].text()}`
  const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Worldbuilder · Offline preview</title>
<style>*{box-sizing:border-box}body{display:grid;place-items:center;background:#193c34;margin:0;min-height:100dvh;font:13px system-ui;color:#fef5df}section{display:flex;flex-direction:column;width:min(100vw,460px);height:min(100dvh,940px);padding:12px 0 18px;gap:12px}header{display:flex;gap:8px;align-items:center;justify-content:space-between;padding-inline:8px}select{font:inherit;border:1px solid #fff4;color:inherit;background:#23483d;border-radius:6px;padding:6px}#drawer{min-height:0;flex:1;border-radius:16px;overflow:hidden;box-shadow:0 12px 50px #0003}@media(max-width:460px){section{padding-bottom:0}#drawer{border-radius:0}}</style>
<section><header>Offline demo · Mock model<select aria-label="Demo chat"><option value="valley">The Amber Vale</option><option value="opening">New chat</option><option value="">No chat</option></select></header><div id="drawer"></div></section>
<script type="module">${code.replace(/<\/script/gi, '<\\/script')}</script></html>`
  await Bun.write('preview.html', html)
}
if (import.meta.main) await preview()
