/**
 * The explanations behind the "i" of each goal (texts approved 2026-12-23).
 * Hoy and Objetivos open the same ones; the numbers inside are live.
 */
import type { Explanation } from '../components/portal/PortalParts'
import type { GoalsData } from './goals'
import { monthName, n, type TodayData } from './portal'

/** The colour rule said with the goal's own numbers. */
function colourRule(goal: number, counted = false): string {
  if (!counted) return `Verde: llega al ${n(goal)}%. Amarillo: le falta hasta un cuarto, desde el ${n(goal * 0.75)}%. Rojo: menos del ${n(goal * 0.75)}%.`
  // Things that are counted one by one: whole numbers only.
  const from = Math.ceil(goal * 0.75)
  const yellow = from >= goal - 1 ? n(from) : from === goal - 2 ? `${n(from)} o ${n(goal - 1)}` : `de ${n(from)} a ${n(goal - 1)}`
  return `Verde: llega a ${n(goal)}. Amarillo: ${yellow}. Rojo: menos de ${n(from)}.`
}

export const GOAL_EXPLAIN = {
  answers: (d: TodayData): Explanation => ({
    title: 'Postulaciones que los clubes responden en 14 días',
    parts: [
      ['Qué mide', 'Cuántas postulaciones reciben una decisión o un mensaje del club en 14 días.'],
      ['Por qué importa', 'Sin respuesta no hay fichaje. Un jugador al que nadie contesta puede dejar de postularse.'],
      ['Qué valida', 'Que los clubes participan, y no solo publican.'],
      ['Qué no demuestra', `Que la respuesta sea positiva. Un “esta vez no” también cuenta. Además, pocos clubes mueven mucho este número${d.answers?.top_publishers ? `: ${n(d.answers.top_publishers.publishers)} ${d.answers.top_publishers.publishers === 1 ? 'tiene' : 'tienen'} ${n(d.answers.top_publishers.waiting)} de las ${n(d.answers.waiting)} postulaciones en espera` : ''}.`],
      ['Por qué 60%', 'Para que recibir respuesta sea lo normal.'],
      ['Cuándo cambia de color', colourRule(60)],
      ['Cómo se calcula', `Postulaciones enviadas hace 14 a 44 días.${d.answers ? ` Hoy: ${n(d.answers.answered)} respondidas de ${n(d.answers.sent)}.` : ''} Los cierres automáticos no cuentan. Si alguien elimina su cuenta, deja de contarse, también en los meses anteriores.`],
    ],
  }),
  signings: (d: TodayData): Explanation => ({
    title: 'Jugadores que ficharon por un club',
    parts: [
      ['Qué mide', 'Fichajes que un club marcó en Hockia y que el jugador confirmó.'],
      ['Por qué importa', 'Es el motivo por el que existe Hockia. Todo lo demás es un paso previo a que un jugador encuentre club.'],
      ['Qué valida', 'Que Hockia logra fichajes reales, y no solo visitas o mensajes.'],
      ['Qué no demuestra', 'Que sea fácil de repetir a gran escala. Y si alguien ficha y no lo confirma, no se cuenta.'],
      ['Por qué 10', 'Uno puede ser casualidad. Diez, en 3 países o más, muestran que funciona en lugares distintos.'],
      ['Cuándo cambia de color', 'Verde: llega a 10, en 3 países o más. Amarillo: 8 o 9, o 10 en menos países. Rojo: menos de 8.'],
      ['Cómo se calcula', `Total de fichajes confirmados por las dos partes desde el inicio.${d.signings ? ` Hoy: ${n(d.signings.confirmed)}.` : ''} El país es el de la oportunidad.`],
    ],
  }),
  back: (d: TodayData): Explanation => ({
    title: 'Personas nuevas que vuelven en su cuarta semana',
    parts: [
      ['Qué mide', 'Cuántas personas nuevas abren Hockia entre 21 y 27 días después de registrarse.'],
      ['Por qué importa', 'Registrarse una vez es curiosidad. Volver casi un mes después indica que les sirve.'],
      ['Qué valida', 'Que Hockia mantiene el interés. Si la gente no vuelve, sumar usuarios no alcanza.'],
      ['Qué no demuestra', 'Por qué vuelven, ni si seguirán dentro de seis meses.'],
      ['Por qué 40%', 'La meta es sostener el 40% aunque entre mucha más gente.'],
      ['Cuándo cambia de color', colourRule(40)],
      ['Cómo se calcula', `Por mes de registro.${d.return?.month && d.return.measurable != null && d.return.returned != null ? ` Hoy: ${n(d.return.returned)} de ${n(d.return.measurable)} personas de ${monthName(d.return.month)}${d.return.month_complete ? '' : ', un mes que todavía no está completo'}.` : ''} Si alguien elimina su cuenta, deja de contarse, también en los meses anteriores.`],
    ],
  }),
}

/** Goal 4. A sentence that a live number would make false is left out. */
export function publishAgainExplanation(p: GoalsData['publishers']): Explanation {
  const missing = p ? p.goal - p.twice : 0
  const enough = p != null && missing > 0 && p.once >= missing
  return {
    title: 'Clubes y entrenadores que vuelven a publicar',
    parts: [
      ['Qué mide', 'Clubes y entrenadores que publicaron oportunidades en dos meses distintos o más.'],
      ['Por qué importa', 'Las oportunidades son lo que atrae a los jugadores. Sin clubes que vuelvan, no hay nada nuevo que ver.'],
      ['Qué valida', 'Que los clubes encuentran motivos para volver. Como no pagan, es la mejor señal de valor que tenemos.'],
      ['Qué no demuestra', 'Que la primera búsqueda haya salido bien. Y un club que ya completó su equipo puede no volver hasta la próxima temporada.'],
      ['Por qué 20', `Era casi el triple de lo que había al fijar la meta.${enough ? ` Ya hay ${n(p.once)} que publicaron en un solo mes: con ${n(missing)} de ellos alcanza.` : ''}`],
      ['Cuándo cambia de color', colourRule(20, true)],
      ['Cómo se calcula', 'Total desde el inicio. Publicar dos veces en el mismo mes cuenta como un solo mes.'],
    ],
  }
}

export const PLAYER_PLAN: Explanation = {
  title: 'Jugadores con plan pago',
  now: 'Todavía no se vende. Meta: 10',
  parts: [
    ['Qué mide', 'Jugadores con un plan activo y pagado. Las pruebas gratis y los reembolsos no cuentan.'],
    ['Por qué importa', 'Decir “yo lo pagaría” es fácil. Pagar es la prueba real de que algo vale.'],
    ['Qué valida', 'Que algunos jugadores pagan por Hockia, a un precio concreto.'],
    ['Qué no demuestra', 'Que el negocio ya sea rentable, ni que el precio sea el definitivo.'],
    ['Por qué 10', 'Es una primera prueba, no una meta de ingresos. Busca saber si alguien paga, y a qué precio.'],
    ['Qué falta antes', 'Definir el precio y qué incluye, la revisión legal y tu aprobación del plan. Hoy no hay nada en venta.'],
  ],
}

export const BRAND_PILOT: Explanation = {
  title: 'Marcas que pagan una prueba',
  now: 'Todavía no se vende. Meta: 2',
  parts: [
    ['Qué mide', 'Marcas que hicieron un pago real por una prueba en Hockia.'],
    ['Por qué importa', 'Si las marcas pagan, los ingresos no dependen solo de los jugadores.'],
    ['Qué valida', 'Que al menos dos marcas ven suficiente valor como para pagar una prueba.'],
    ['Qué no demuestra', 'Que vayan a renovar, ni que sus campañas funcionen.'],
    ['Por qué 2', 'Una puede ser un favor. Dos marcas distintas muestran un interés más serio.'],
    ['Qué falta antes', 'Una oferta aprobada por ti y la revisión de Legal sobre publicidad y privacidad.'],
  ],
}
