// Presupuesto de peso: falla si el build engorda más de lo pactado.
// Se corre después de `npm run build` (o con `npm run budget`).
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { join } from 'node:path'

const DIST = 'dist/assets'

// Techos con margen sobre lo que hay hoy. Si un cambio los pasa, o se justifica
// y se suben a mano, o no entra.
const MAIN_KB = 130 // entry (index-*.js) comprimido
const LAZY_KB = 450 // el trozo más grande cargado bajo demanda (pdf.js)
const TOTAL_KB = 1400 // todo el JS + CSS del build

const files = readdirSync(DIST).filter((name) => /\.(js|css)$/.test(name))
const rows = files.map((name) => {
  const raw = readFileSync(join(DIST, name))
  return {
    name,
    kb: Math.round(gzipSync(raw).length / 1024),
    bytes: statSync(join(DIST, name)).size,
  }
})

const entry = rows.find((row) => /^index-.*\.js$/.test(row.name))
const largest = rows.reduce((a, b) => (b.kb > a.kb ? b : a))
const total = rows.reduce((sum, row) => sum + row.kb, 0)

const problems = []
if (entry && entry.kb > MAIN_KB) problems.push(`entry ${entry.kb} kB > ${MAIN_KB} kB`)
if (largest.kb > LAZY_KB) problems.push(`${largest.name} ${largest.kb} kB > ${LAZY_KB} kB`)
if (total > TOTAL_KB) problems.push(`total ${total} kB > ${TOTAL_KB} kB`)

console.log(`entry ${entry?.kb ?? '?'} kB · mayor ${largest.name} ${largest.kb} kB · total ${total} kB`)
if (problems.length) {
  console.error('presupuesto excedido:\n  ' + problems.join('\n  '))
  process.exit(1)
}
