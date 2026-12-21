/**
 * The founder-approved text of /about and /faq (approved 2026-11-20; draft
 * in the description of PR 576). One source for the React pages, the server
 * body for crawlers without JavaScript and the FAQPage JSON-LD, so the three
 * cannot drift. Spanish (founder 2026-12-20: the site in two languages) says the
 * same as the English, answer by answer.
 *
 * The answer about countries is the one computed part: the number is read
 * from the world directory each time, never hand-written, and the "every
 * week" clause is dropped when the directory does not support it.
 *
 * Pure: no DOM and no network here, so it is unit-tested.
 */
import { escapeHtml, jsonForScript } from './opportunityHead'

type Lang = 'en' | 'es'

/** What the world directory says right now. */
export interface DirectoryFacts {
  /** Countries with at least one club; null when it could not be read. */
  countries: number | null
  /** At least one club was added in each of the last WEEKS_CHECKED weeks. */
  addedEveryWeek: boolean
}

export const UNKNOWN_FACTS: DirectoryFacts = { countries: null, addedEveryWeek: false }
export const WEEKS_CHECKED = 4
const WEEK_MS = 7 * 24 * 60 * 60 * 1000

/** The last WEEKS_CHECKED seven-day windows ending at `now`, newest first. */
export function weekWindows(now: Date): { from: string; to: string }[] {
  return Array.from({ length: WEEKS_CHECKED }, (_, i) => ({
    from: new Date(now.getTime() - (i + 1) * WEEK_MS).toISOString(),
    to: new Date(now.getTime() - i * WEEK_MS).toISOString(),
  }))
}

/** Facts from the two reads; any failed read gives the unknown facts. */
export function directoryFacts(clubsPerCountry: (number | null)[] | null, clubsAddedPerWeek: (boolean | null)[]): DirectoryFacts {
  if (!clubsPerCountry) return UNKNOWN_FACTS
  const countries = clubsPerCountry.filter((n) => (n ?? 0) > 0).length
  if (countries === 0) return UNKNOWN_FACTS
  return { countries, addedEveryWeek: clubsAddedPerWeek.length === WEEKS_CHECKED && clubsAddedPerWeek.every((w) => w === true) }
}

export function countriesAnswer(facts: DirectoryFacts, lang: Lang = 'en'): string {
  if (lang === 'es') {
    if (facts.countries === null || facts.countries <= 0) return 'Hockia está abierta a todo el mundo.'
    const listed = `Hockia está abierta a todo el mundo. El directorio tiene clubes de ${facts.countries} países`
    return facts.addedEveryWeek ? `${listed}, y todas las semanas se suman clubes nuevos.` : `${listed}.`
  }
  if (facts.countries === null || facts.countries <= 0) return 'Hockia is open worldwide.'
  const listed = `Hockia is open worldwide. The directory lists clubs in ${facts.countries} countries`
  return facts.addedEveryWeek ? `${listed}, and new clubs are added every week.` : `${listed}.`
}

export interface FaqItem {
  id: string
  question: string
  answer: string
}

function faqItemsEs(facts: DirectoryFacts): FaqItem[] {
  return [
    { id: 'what', question: '¿Qué es Hockia?', answer: 'Hockia es la red del hockey sobre césped: un lugar donde jugadores/as, entrenadores/as, clubes, árbitros/as y marcas tienen su perfil, se encuentran y trabajan juntos. Funciona en la web, en inhockia.com, y como app para iPhone y Android.' },
    { id: 'free', question: '¿Hockia es gratis?', answer: 'Sí. Crear un perfil, ver oportunidades y postularse, y publicar oportunidades como club es gratis.' },
    { id: 'who-for', question: '¿Para quién es Hockia?', answer: 'Para jugadores/as, entrenadores/as, clubes, árbitros/as y marcas de hockey sobre césped, de cualquier nivel y de cualquier país.' },
    { id: 'clubs', question: '¿Cómo buscan los clubes en Hockia?', answer: 'El club crea su perfil, publica una oportunidad para un/a jugador/a o entrenador/a con el lugar, las fechas y lo que ofrece, y recibe postulaciones. Después revisa el perfil de cada postulante y responde dentro de Hockia.' },
    { id: 'abroad', question: '¿Puedo encontrar un club de hockey en otro país?', answer: 'Sí. La página de oportunidades muestra las que hay en clubes de otros países, con lo que ofrece cada uno (por ejemplo vivienda, vuelos o ayuda con la visa, cuando el club los da). El directorio mundial muestra clubes y ligas por país.' },
    { id: 'countries', question: '¿En qué países está Hockia?', answer: countriesAnswer(facts, 'es') },
    { id: 'apply', question: '¿Cómo me postulo a una oportunidad?', answer: 'Crea un perfil gratis, abre la oportunidad y postúlate. El club ve tu perfil, tu trayectoria como jugador/a o entrenador/a y tus referencias.' },
    { id: 'sport', question: '¿Hockia es de hockey sobre césped o sobre hielo?', answer: 'Solo de hockey sobre césped.' },
    { id: 'app', question: '¿Cómo consigo la app?', answer: 'Hockia está en App Store y Google Play, y funciona en cualquier navegador en inhockia.com.' },
    { id: 'who-runs', question: '¿Quién está detrás de Hockia?', answer: 'Hockia fue fundada por Cristian Urien y la hace un equipo chico e independiente de gente del hockey sobre césped.' },
  ]
}

export function faqItems(facts: DirectoryFacts, lang: Lang = 'en'): FaqItem[] {
  if (lang === 'es') return faqItemsEs(facts)
  return [
    { id: 'what', question: 'What is Hockia?', answer: 'Hockia is the field hockey network: a place where players, coaches, clubs, umpires and brands have a profile, find each other and work together. It runs on the web at inhockia.com and as an app for iPhone and Android.' },
    { id: 'free', question: 'Is Hockia free?', answer: 'Yes. Creating a profile, browsing and applying to roles, and publishing roles as a club are free.' },
    { id: 'who-for', question: 'Who is Hockia for?', answer: 'Field hockey players, coaches, clubs, umpires and brands, at any level and in any country.' },
    { id: 'clubs', question: 'How do clubs recruit on Hockia?', answer: "A club creates its profile, publishes an open role for a player or a coach with the location, dates and what it offers, and receives applications from members. The club reviews each applicant's profile and replies inside Hockia." },
    { id: 'abroad', question: 'Can I find a field hockey club abroad?', answer: 'Yes. The opportunities page lists open roles at clubs in other countries, with what each club offers (for example housing, flights or visa support when the club provides them). The world directory lists clubs and leagues by country.' },
    { id: 'countries', question: 'Which countries does Hockia cover?', answer: countriesAnswer(facts) },
    { id: 'apply', question: 'How do I apply for a role?', answer: 'Create a free profile, open the role and apply. The club sees your profile, playing or coaching history and references.' },
    { id: 'sport', question: 'Is Hockia for field hockey or ice hockey?', answer: 'Field hockey only.' },
    { id: 'app', question: 'How do I get the app?', answer: 'Hockia is on the App Store and Google Play, and works in any browser at inhockia.com.' },
    { id: 'who-runs', question: 'Who runs Hockia?', answer: 'Hockia was founded by Cristian Urien and is built by a small independent team of field hockey people.' },
  ]
}

/** /about shows the answers about Hockia itself, in this order; /faq shows all ten. */
const ABOUT_IDS = ['what', 'who-for', 'free', 'sport', 'app', 'who-runs']

export function aboutItems(facts: DirectoryFacts, lang: Lang = 'en'): FaqItem[] {
  const all = faqItems(facts, lang)
  return ABOUT_IDS.map((id) => all.find((i) => i.id === id)).filter((i): i is FaqItem => Boolean(i))
}

export const HEADINGS: Record<Lang, { about: string; faq: string }> = {
  en: { about: 'About Hockia', faq: 'Frequently asked questions' },
  es: { about: 'Qué es Hockia', faq: 'Preguntas frecuentes' },
}

const LINKS: Record<Lang, string> = {
  en:
    '<p><a href="/about">About Hockia</a> | <a href="/faq">Frequently asked questions</a> | <a href="/opportunities">Open field hockey roles</a> | ' +
    '<a href="/world">Field hockey clubs by country</a> | <a href="/community">Community</a> | <a href="/signup">Join Hockia free</a></p>',
  es:
    '<p><a href="/es/about">Qué es Hockia</a> | <a href="/es/faq">Preguntas frecuentes</a> | <a href="/opportunities">Oportunidades abiertas</a> | ' +
    '<a href="/world">Clubes por país</a> | <a href="/community">Comunidad</a> | <a href="/signup">Únete gratis</a></p>',
}

function itemsHtml(items: FaqItem[]): string {
  return items.map((i) => `<h2>${escapeHtml(i.question)}</h2>\n<p>${escapeHtml(i.answer)}</p>`).join('\n')
}

/** Body of /faq and /about for crawlers without JavaScript. */
export function faqBody(facts: DirectoryFacts, lang: Lang = 'en'): string {
  return [`<h1>${HEADINGS[lang].faq}</h1>`, itemsHtml(faqItems(facts, lang)), LINKS[lang]].join('\n')
}

export function aboutBody(facts: DirectoryFacts, lang: Lang = 'en'): string {
  return [`<h1>${HEADINGS[lang].about}</h1>`, itemsHtml(aboutItems(facts, lang)), LINKS[lang]].join('\n')
}

/**
 * The prerendered /faq (scripts/prerender-landing.mjs) is written without the
 * country count. This puts today's in its sentence, and hands the same numbers
 * to the app (hooks/useDirectoryFacts), so the words on screen never change.
 */
export function fillCountries(html: string, facts: DirectoryFacts, lang: Lang = 'en'): string {
  if (facts.countries === null) return html
  return html
    .replace(`>${escapeHtml(countriesAnswer(UNKNOWN_FACTS, lang))}<`, () => `>${escapeHtml(countriesAnswer(facts, lang))}<`)
    .replace('</head>', () => `<script>window.__DIRECTORY_FACTS__=${jsonForScript(facts)}</script>\n</head>`)
}

/** schema.org FAQPage: the same questions and answers as the page shows. */
export function faqJsonLd(facts: DirectoryFacts, siteUrl: string, lang: Lang = 'en'): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    url: `${siteUrl}${lang === 'es' ? '/es' : ''}/faq`,
    inLanguage: lang,
    mainEntity: faqItems(facts, lang).map((i) => ({ '@type': 'Question', name: i.question, acceptedAnswer: { '@type': 'Answer', text: i.answer } })),
  }
}

/** schema.org AboutPage pointing at the Organization the home page declares. No person fields. */
export function aboutJsonLd(siteUrl: string, lang: Lang = 'en'): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'AboutPage',
    url: `${siteUrl}${lang === 'es' ? '/es' : ''}/about`,
    name: HEADINGS[lang].about,
    inLanguage: lang,
    about: { '@id': 'https://inhockia.com/#organization' },
  }
}

/** Adds one JSON-LD block to the head of a rendered page. */
export function injectJsonLd(html: string, data: Record<string, unknown>): string {
  return html.replace('</head>', () => `<script type="application/ld+json" data-server="1">${jsonForScript(data)}</script>\n</head>`)
}
