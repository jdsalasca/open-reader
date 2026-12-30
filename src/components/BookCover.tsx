import type { CSSProperties } from 'react'
import { coverOf } from '../core/covers'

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
