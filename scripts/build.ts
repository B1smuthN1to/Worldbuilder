export {}
// Keep the two Spindle entries self-contained, including the OFL typefaces.
let fonts = ''
for (const [family, pkg] of [
  ['WBText', 'dm-sans'],
  ['WBBook', 'fraunces'],
]) {
  const file = Bun.file(`node_modules/@fontsource-variable/${pkg}/files/${pkg}-latin-wght-normal.woff2`)
  const data = Buffer.from(await file.arrayBuffer()).toString('base64')
  fonts += `@font-face{font-family:${family};font-weight:100 900;font-display:swap;src:url(data:font/woff2;base64,${data}) format('woff2')}`
}
for (const name of ['backend', 'frontend']) {
  const result = await Bun.build({
    entrypoints: [`src/${name}.ts`],
    outdir: 'dist',
    target: name === 'backend' ? 'bun' : 'browser',
    define: name === 'frontend' ? { __WB_FONTS__: JSON.stringify(fonts) } : {},
  })
  if (!result.success) throw new AggregateError(result.logs)
  console.log(`Built ${name} (${Math.round(result.outputs[0].size / 1024)} KB)`)
}
