import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { isAnotherWord, keepTheirWords } from './keep-their-words.ts'

Deno.test('a spelling fix, an ending and a written-out abbreviation are not another word', () => {
  for (const [was, now] of [['kiero', 'quiero'], ['bamos', 'vamos'], ['esperiensia', 'experiencia'], ['seleccion', 'selección'], ['dont', "don't"], ['train', 'training'], ['player', 'players'], ['juegan', 'juega'], ['x', 'por'], ['tmb', 'también'], ['feb', 'February'], ['Club', 'club']]) {
    assertEquals(isAnotherWord(was, now), false, `${was} -> ${now}`)
  }
})

Deno.test('a synonym, a regional word and a longer form are another word', () => {
  for (const [was, now] of [['guardameta', 'arquera'], ['keeper', 'goalkeeper'], ['profe', 'profesora'], ['coche', 'auto'], ['piso', 'departamento'], ['chicas', 'mujeres'], ['physio', 'physiotherapist'], ['squad', 'team']]) {
    assertEquals(isAnotherWord(was, now), true, `${was} -> ${now}`)
  }
})

Deno.test('the club\'s word comes back where another took its place, and every fix around it stays', () => {
  assertEquals(
    keepTheirWords('buscamos guardameta para el primer ekipo,tenemos profe y coche del club', 'Buscamos arquera para el primer equipo, tenemos profesora y auto del club.'),
    'Buscamos guardameta para el primer equipo, tenemos profe y coche del club.',
  )
  // The capital of the sentence start goes to the word that returns.
  assertEquals(keepTheirWords('keeper wanted for the first squad', 'Goalkeeper wanted for the first team.'), 'Keeper wanted for the first squad.')
  // Two in a row, each word for word.
  assertEquals(keepTheirWords('la profe y la guardameta entrenan', 'La profesora y la arquera entrenan.'), 'La profe y la guardameta entrenan.')
})

Deno.test('an answer that keeps every word is returned as it is, new sentences and all', () => {
  const answer = 'Buscamos guardameta para el primer equipo. Los entrenamientos son tres veces por semana.'
  assertEquals(keepTheirWords('buscamos guardameta para el primer equipo', answer), answer)
  assertEquals(keepTheirWords('', answer), answer)
  assertEquals(keepTheirWords('algo', ''), '')
})

Deno.test('a sentence Hockia AI rewrote is left alone: only word for word counts', () => {
  // Three words became five: no place to put a word back, and nothing is forced.
  const answer = 'We are looking for somebody to mind the goal.'
  assertEquals(keepTheirWords('need keeper asap', answer), answer)
})

Deno.test('numbers, symbols and line breaks are never touched', () => {
  const original = '- 1.450 euros x mes\n- 3 tardes [martes y jueves]\n- piso compartido'
  const answer = '- 1.450 euros por mes\n- 3 tardes [martes y jueves]\n- departamento compartido'
  assertEquals(keepTheirWords(original, answer), '- 1.450 euros por mes\n- 3 tardes [martes y jueves]\n- piso compartido')
})

Deno.test('a full description is compared in well under a second', () => {
  // 330 different words (digits are not part of a word, so the difference is in letters).
  const letters = 'abcdefghijklmnopqrstuvwxyz'
  const text = Array.from({ length: 330 }, (_, k) => `pala${letters[k % 26]}${letters[Math.floor(k / 26)]}bra`).join(' ')
  const t0 = performance.now()
  assertEquals(keepTheirWords(text, text.replace('palafabra ', 'vocablo ')).includes('vocablo'), false)
  assertEquals(performance.now() - t0 < 500, true)
})

Deno.test('small words that came or went do not hide a swapped word', () => {
  assertEquals(keepTheirWords('We are search keeper for the squad', 'We are searching for a goalkeeper for the team.'), 'We are searching for a keeper for the squad.')
  assertEquals(keepTheirWords('pagamos 900 euros + cuarto con otra jugadora', 'Pagamos 900 euros más habitación con otra jugadora.'), 'Pagamos 900 euros más cuarto con otra jugadora.')
  // Not the same number of longer words on each side: nothing is forced.
  const answer = 'Buscamos una persona que entrene al equipo.'
  assertEquals(keepTheirWords('buscamos profe', answer), answer)
})
