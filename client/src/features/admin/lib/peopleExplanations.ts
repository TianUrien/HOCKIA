/** The explanations behind the "i" of Usuarios and its detail pages. */
import type { Explanation } from '../components/portal/PortalParts'

const make = (title: string, measures: string, how: string, colour?: string): Explanation => ({
  title,
  parts: [['Qué mide', measures], ['Cómo se calcula', how], ...(colour ? [['Cuándo cambia de color', colour] as [string, string]] : [])],
})

export const PEOPLE_EXPLAIN = {
  groups: make('Quiénes son', 'Todas las personas y clubes que se registraron, en cuatro grupos.', 'Cada cuenta está en un solo grupo. Un miembro terminó su registro, no está bloqueado y no es menor de 18. No cuenta las cuentas de prueba, ni a quienes entraron y no eligieron su rol.'),
  where: make('Jugadores por club', 'Cuántos jugadores hay por cada club en ese país.', 'Usa el país donde vive cada persona. Si no lo puso, su nacionalidad. Inglaterra, Escocia, Gales e Irlanda del Norte cuentan como Reino Unido.', 'Verde: igual o menos que el promedio de Hockia. Amarillo: hasta un cuarto por encima. Rojo: más de un cuarto por encima, o ningún club.'),
  signup: make('Registro', 'Cuántas personas terminan de registrarse.', 'Cuenta a quienes crearon su cuenta en los últimos 30 días, también a las que entraron y no eligieron su rol.', 'Verde: llega al 90%. Amarillo: desde el 68%. Rojo: menos. La meta es fija para que un mes flojo no parezca bueno solo porque el anterior fue peor.'),
  origins: make('Cómo llegaron', 'De dónde vinieron los miembros nuevos de los últimos 30 días.', 'Es lo primero que Hockia supo de cada uno: un enlace, un buscador o una tienda. En gris: no sabemos de dónde vinieron. Apple no le dice a Hockia el origen de una descarga.', 'Compara de cuántos sabemos el origen, contra los 30 días anteriores. No cuenta los registros en iPhone: con ellos el número no se podría mejorar.'),
  roles: make('Por rol', 'Cuántos miembros hay de cada rol.', 'Cada miembro tiene un solo rol.'),
  months: make('Miembros nuevos por mes', 'Cuántas personas y clubes terminaron su registro cada mes.', 'Solo cuenta a quienes hoy son miembros. El mes en curso va en violeta claro.', 'Se comparan los últimos 30 días con los 30 anteriores. Verde: igual o más. Amarillo: hasta un cuarto menos. Rojo: menos todavía.'),
  unfinished: make('Registro sin terminar', 'Personas y clubes que eligieron su rol y no completaron su perfil.', 'Cuenta los emails de recordatorio que les llegaron. Los que rebotaron no cuentan. Hockia envía hasta tres: al día 1, al 3 y al 7. No incluye a menores de 18.'),
  age: make('Edad confirmada', 'Jugadores, entrenadores y árbitros que pusieron su fecha de nacimiento.', 'A los clubes y a las marcas no se les pide. Aquí nunca se muestra la fecha de nadie.', 'La meta es el 100%: es una regla de seguridad. Verde: todos. Amarillo: desde el 75%. Rojo: menos.'),
  devices: make('Desde qué dispositivo entran', 'Los dispositivos que usaron los miembros que entraron en los últimos 30 días.', 'Una persona puede usar más de uno. Un iPad con el navegador se presenta como una Mac, así que cuenta como computadora. No se compara con antes: cada visita reemplaza a la anterior y no queda historia.'),
  players: make('Qué jugadores hay', 'Qué parte de los jugadores es de cada género y posición, y qué parte de las oportunidades abiertas los busca.', 'Usa el género y la posición principal que puso cada jugador, y lo que pide cada oportunidad.', 'Compara los dos porcentajes de cada género. Verde: hay tantos como buscan, o más. Amarillo: falta hasta un cuarto. Rojo: falta más. Las posiciones no llevan color aquí: hombres y mujeres juntos esconderían lo que falta de cada lado.'),
  clubs: make('Clubes por país', 'Dónde están los clubes registrados, y cuántos tienen una oportunidad abierta.', 'Usa el país del club. Un club con varias oportunidades cuenta una vez.'),
  gender: make('Hombres y mujeres', 'Qué hacen los jugadores y las jugadoras, y qué buscan los clubes.', 'Vuelven al mes: abrieron Hockia entre 30 y 36 días después de registrarse. Les escribió: un club o entrenador empezó un chat con ellos hace entre 3 y 33 días. No se lee ningún mensaje.', 'Vuelven al mes: se compara con todos los jugadores. Postulaciones por oportunidad: se compara con el promedio de todas las oportunidades abiertas.'),
  positions: make('Por posición', 'Cuántos hay de cada posición, y cuántas postulaciones recibe cada oportunidad abierta.', 'Usa la posición principal del jugador y la que pide la oportunidad.', 'Verde: igual o más que el promedio. Amarillo: hasta un cuarto menos. Rojo: menos todavía. En gris: hay una sola oportunidad abierta.'),
  genderMonths: make('Jugadores nuevos por mes', 'Cuántos hombres y cuántas mujeres terminaron su registro cada mes.', 'Solo jugadores que hoy son miembros y pusieron su género.'),
}
/** Países adds one column to the same card. */
export const COUNTRIES_EXPLAIN: Explanation = { ...PEOPLE_EXPLAIN.where, title: 'Personas y clubes por país', parts: [...PEOPLE_EXPLAIN.where.parts, ['Vuelven al mes', 'Cuántos abrieron Hockia entre 30 y 36 días después de registrarse. Solo cuenta a quienes ya pasaron esos días. Es distinto de la meta de Objetivos, que mira la cuarta semana.']] }
