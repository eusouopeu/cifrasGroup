import { expect, it } from 'vitest'
import { parseChord } from './chord'
import { allVoicings, voicingDegrees } from './voicings'

it.each(['C9', 'D7(9)', 'G7(9)', 'C7M(9)', 'Am7(9)', 'E7(#9)', 'Cadd9', 'Em(add9)'])('%s: toda digitação tem a terça', (symbol) => {
  const c = parseChord(symbol)!
  const third = c.triad === 'min' ? 'b3' : '3'
  const voicings = allVoicings(symbol, 12)
  expect(voicings.length).toBeGreaterThan(0)
  for (const v of voicings) expect(voicingDegrees(v, c.rootPc)).toContain(third)
})
