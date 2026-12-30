import { describe, expect, it } from 'vitest'
import { analyzeLineRun, decideLineJoin, medianLength } from '../src/core/reflow'

describe('decideLineJoin', () => {
  const typical = 48

  it('joins hyphenated words without leaving the hyphen', () => {
    expect(decideLineJoin('una carta que decía: murmu-', 'raba sin cesar', typical)).toBe('hyphen')
    expect(decideLineJoin('un conflicto socio-', 'político grave', typical)).toBe('hyphen')
  })

  it('breaks after terminal punctuation only when the line is short', () => {
    const shortEnd = 'La casa era grande y vieja.'
    const fullEnd = 'La casa era grande y vieja, pero nadie'
    expect(decideLineJoin(shortEnd, 'Después volvió', typical)).toBe('break')
    expect(decideLineJoin(fullEnd.replace('pero nadie', 'nadie dijo.') + '   ', 'Después', typical)).toBe(
      'break',
    )
    const fullSentence = 'Aquella tarde el viajero traía una carta escrita.'
    expect(decideLineJoin(fullSentence, 'Después volvió', typical)).toBe('space')
  })

  it('merges a terminal line when the next line continues in lowercase', () => {
    expect(decideLineJoin('Terminó el trabajo.', 'y se fue a casa', typical)).toBe('space')
  })

  it('keeps headings, links and dialogue turns apart', () => {
    expect(decideLineJoin('Temor y Temblor', 'Kierkegaard Soren', typical)).toBe('break')
    expect(decideLineJoin('https://TheVirtualLibrary.org', 'Estudio preliminar', typical)).toBe(
      'break',
    )
    expect(decideLineJoin('Aquella tarde el viajero traía una carta.', '—Hola —dijo ella', typical)).toBe(
      'break',
    )
    expect(decideLineJoin('una línea cualquiera que termina con una palabra', '—hasta que llega el momento—', typical)).toBe(
      'space',
    )
  })

  it('does not add a space before closing punctuation', () => {
    expect(decideLineJoin('una frase que se corta justo antes', ', y sigue', typical)).toBe('tight')
  })
})

describe('analyzeLineRun', () => {
  const broken = [
    'La casa estaba al final del camino de tierra',
    'y nadie recordaba quién había plantado el viejo',
    'árbol del jardín. Cada mañana el sol entraba',
    'por la ventana y la luz dibujaba figuras en',
    'el suelo de madera mientras el silencio se',
    'instalaba en la cocina como un huésped que',
    'no necesitaba invitación. Entonces la mujer',
    'abría la puerta y salía a respirar el aire',
    'frío de la montaña.',
    'Los niños corrían hacia el río con sus redes',
    'improvisadas y volvían al mediodía con los',
    'bolsillos llenos de piedras y de historias.',
  ]

  it('detects a run of printed lines disguised as paragraphs', () => {
    const result = analyzeLineRun(broken)
    expect(result.broken).toBe(true)
    expect(result.median).toBeGreaterThan(40)
    expect(result.median).toBeLessThan(55)
    expect(result.joinRatio).toBeGreaterThan(0.55)
  })

  it('leaves normal prose alone', () => {
    const normal = [
      'La casa estaba al final del camino de tierra y nadie recordaba quién había plantado el viejo árbol del jardín.',
      'Cada mañana el sol entraba por la ventana y la luz dibujaba figuras en el suelo de madera.',
      'Los niños corrían hacia el río con sus redes improvisadas y volvían al mediodía.',
      'La abuela los oía desde el porche y sonreía sin decir nada.',
      'Aquella tarde el viajero traía una carta escrita con letra apretada.',
      'Nadie supo nunca de dónde venía ni cuánto tiempo pensaba quedarse en el pueblo.',
      'El silencio volvió a instalarse en la cocina como un huésped que no necesitaba invitación.',
      'Entonces la mujer abrió la puerta y salió a respirar el aire frío de la montaña.',
    ]
    expect(analyzeLineRun(normal).broken).toBe(false)
  })

  it('ignores short runs and spoken dialogue with terminal punctuation', () => {
    expect(analyzeLineRun(broken.slice(0, 5)).broken).toBe(false)
    const dialogue = Array.from({ length: 15 }, (_, index) => `—Hola, ¿cómo estás hoy? —preguntó el número ${index}.`)
    expect(analyzeLineRun(dialogue).broken).toBe(false)
  })

  it('computes median lengths', () => {
    expect(medianLength(['aa', 'bbbb', 'cccccc'])).toBe(4)
    expect(medianLength(['aa', 'bbbb'])).toBe(3)
    expect(medianLength([])).toBe(0)
  })
})
