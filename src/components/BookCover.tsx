import type { CSSProperties } from 'react'

// Deterministic shelf covers: the same book always gets the same cover, in
// both themes. Decorative only — the title and author are also in the card.
const COVERS = [
  { bg: '#5f7a6a', ink: '#f6efdf' },
  { bg: '#a65f4e', ink: '#fbf1e4' },
  { bg: '#5c6b8a', ink: '#f3eee0' },
  { bg: '#a98a5a', ink: '#fdf6e6' },
  { bg: '#7c5d7a', ink: '#f8eff0' },
  { bg: '#4f7a80', ink: '#f1f3e9' },
  { bg: '#5a5560', ink: '#f1e9dd' },
]

function coverOf(title: string) {
  let hash = 0
  for (const char of title) hash = (Math.imul(hash, 31) + (char.codePointAt(0) ?? 0)) >>> 0
  return COVERS[hash % COVERS.length]
}

export default function BookCover({
  title,
  author,
  small = false,
}: {
  title: string
  author: string
  small?: boolean
}) {
  const name = title || 'Sin título'
  const cover = coverOf(name)
  const style = { '--cover-bg': cover.bg, '--cover-ink': cover.ink } as CSSProperties

  return (
    <span className={`cover${small ? ' cover--sm' : ''}`} style={style} aria-hidden="true">
      <span className="cover__title">{name}</span>
      {author ? <span className="cover__author">{author}</span> : null}
    </span>
  )
}
