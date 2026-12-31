import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts'
import { isAnotherWord, keepTheirWords, sameFacts } from './keep-their-words.ts'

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

Deno.test('the words that agree with a word put back go back with it', () => {
  assertEquals(keepTheirWords('ofrecemos un cuarto compartido', 'Ofrecemos una habitación compartida.'), 'Ofrecemos un cuarto compartido.')
  assertEquals(keepTheirWords('we offer a flat near the club', 'We offer an apartment near the club.'), 'We offer a flat near the club.')
  assertEquals(keepTheirWords('la portera', 'El arquero.'), 'La portera.')
  // An article next to a word that was only spelled right is the answer's to choose.
  assertEquals(keepTheirWords('busco un arkera', 'Busco una arquera.'), 'Busco una arquera.')
})

Deno.test('a long word may be three letters from its right spelling; a date or a day is another word', () => {
  assertEquals(keepTheirWords('we give acomodasion', 'We give accommodation.'), 'We give accommodation.')
  assertEquals(keepTheirWords('necesitamos arkero con experensia i vuena comunicasion', 'Necesitamos arquero con experiencia y buena comunicación.'), 'Necesitamos arquero con experiencia y buena comunicación.')
  assertEquals(keepTheirWords('empieza en febrero', 'Empieza en marzo.'), 'Empieza en febrero.')
  assertEquals(keepTheirWords('partido el sabado', 'Partido el domingo.'), 'Partido el sabado.')
})

Deno.test('sameFacts: the same numbers and the same negations, however they are written', () => {
  for (const [a, b] of [['1450 euros', '1.450 euros'], ['1 450 euros', '1,450 euros'], ['we dont sponsor', "We don't sponsor."], ['we dont sponsor', 'We do not sponsor.'], ['no hace falta titulo', 'No hace falta título.'], ['19:30 a 21:00', '19:30 a 21:00.'], ['si tenes visa mejor, sino lo vemos', 'Si tenés visa mejor, si no, lo vemos.'], ['temporada 2027 300 euros', 'Temporada 2027, 300 euros.'], ['sin experiencia', 'Sin experiencia.'], ['', '']]) {
    assertEquals(sameFacts(a, b), true, `${a} => ${b}`)
  }
  for (const [a, b] of [['pagamos 900', 'Pagamos 1900'], ['pagamos 900', 'Pagamos 90'], ['3 veces', 'Varias veces'], ['no hace falta visa', 'Hace falta visa.'], ['hace falta visa', 'No hace falta visa.'], ['we sponsor visas', "We don't sponsor visas."], ['with experience', 'Without experience.'], ['12 y 30', '30 y 12']]) {
    assertEquals(sameFacts(a, b), false, `${a} => ${b}`)
  }
})
