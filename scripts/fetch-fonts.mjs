// Baja de Google las fuentes del sitio y las deja en public/fonts, para que la
// app no dependa de un tercero. Se ejecuta a mano cuando cambien las familias:
//
//     node scripts/fetch-fonts.mjs
//
// Solo se guardan los subconjuntos latin y latin-ext: la interfaz está en
// español, inglés y chino, y los glifos CJK no vienen en estas familias (los
// pone el sistema). Así pasan de 58 archivos a los que de verdad se usan.
import { mkdirSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const out = join(root, 'public', 'fonts')
const KEEP = new Set(['latin', 'latin-ext'])
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36'

const families = [
  'family=Atkinson+Hyperlegible:ital,wght@0,400;0,700;1,400',
  'family=Fraunces:ital,opsz,wght@0,9..144,400..900;1,9..144,400..900',
  'family=IBM+Plex+Mono:wght@400;500',
  'family=IBM+Plex+Sans:wght@400;500;600',
  'family=Literata:ital,opsz,wght@0,7..72,400;0,7..72,600;1,7..72,400',
  'family=Silkscreen:wght@400;700',
  'family=Source+Serif+4:ital,opsz,wght@0,8..60,400;0,8..60,600;1,8..60,400',
  'display=swap',
]

const cssUrl = `https://fonts.googleapis.com/css2?${families.join('&')}`

async function get(url, as = 'text') {
  const res = await fetch(url, { headers: { 'User-Agent': UA } })
  if (!res.ok) throw new Error(`${res.status} ${url}`)
  return as === 'text' ? res.text() : new Uint8Array(await res.arrayBuffer())
}

const css = await get(cssUrl)
mkdirSync(out, { recursive: true })

// el CSS viene como comentario /* subset */ seguido de uno o más @font-face
const chunks = css.split(/\/\*\s*([a-z-]+)\s*\*\//)
const kept = []
const seen = new Map()

for (let i = 1; i < chunks.length; i += 2) {
  const subset = chunks[i]
  const block = chunks[i + 1]
  if (!KEEP.has(subset)) continue

  const urls = [...block.matchAll(/url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\)/g)]
  let rewritten = block
  for (const [whole, remote] of urls) {
    let local = seen.get(remote)
    if (!local) {
      local = `${basename(remote)}`
      writeFileSync(join(out, local), await get(remote, 'binary'))
      seen.set(remote, local)
    }
    rewritten = rewritten.replace(whole, `url(/fonts/${local})`)
  }
  kept.push(`/* ${subset} */${rewritten}`)
}

mkdirSync(out, { recursive: true })
writeFileSync(join(out, 'fonts.css'), kept.join('\n'))
console.log(`[fonts] ${seen.size} woff2 · ${kept.length} bloques @font-face`)
