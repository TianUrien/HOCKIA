/** Uso > Quién le escribe a quién (new admin portal, slice C). Counts and names; never message text. */
import { useState } from 'react'
import { getUsageMessages } from '../api/portalApi'
import { MIN_CASES, n, percent } from '../lib/portal'
import { DETAIL_EXPLAIN as WHY, answeredTone, pairsSection, playersWritten, senderTone, sendersTitle, wantedSection, type ChatPerson, type MessagesData } from '../lib/usageDetails'
import { BackToUsage, ColourLegend, DataTable, Judged, PageState, PersonName, ShareBars, TitledCard, Unread, pillLink } from '../components/portal/PortalParts'
import { usePortalRead } from '../hooks/usePortalRead'

const line = 'mt-4 border-t border-[#ECECF1] pt-4 text-[16px] leading-[1.45]'
const small = 'mt-3 text-[15.5px] leading-[1.45] text-[#5B5B66]'

export function AdminUsageMessages() {
  const { data, failed, retry } = usePortalRead(getUsageMessages, 'Quién le escribe a quién')
  return (
    <div className="text-[#17171C]" data-testid="admin-usage-messages">
      <BackToUsage />
      <h1 className="text-[28px] font-bold tracking-[-0.02em] sm:text-[32px]">Quién le escribe a quién</h1>
      <p className="mb-5 mt-1.5 text-[16.5px] leading-[1.45] text-[#5B5B66]">Chats nuevos entre miembros en 30 días, y si recibieron respuesta en los 3 días siguientes. No se lee ningún mensaje.</p>
      <ColourLegend />
      {data ? (
        <div className="grid grid-cols-1 gap-[18px]">
          <Pairs pairs={data.pairs} />
          <div className="grid grid-cols-1 items-start gap-[18px] xl:grid-cols-2">
            <Wanted wanted={data.wanted} people={data.silent_people} />
            <div className="grid grid-cols-1 gap-[18px]"><Players p={data.players} /><Senders senders={data.senders} /></div>
          </div>
        </div>
      ) : <PageState failed={failed} retry={retry} />}
    </div>
  )
}

function Pairs({ pairs }: { pairs: MessagesData['pairs'] }) {
  if (!pairs) return <Unread label="Por rol" />
  const card = pairsSection(pairs)
  return (
    <TitledCard label="Por rol" title={card.title} explanation={WHY.pairs}>
      <DataTable caption="Chats nuevos y respuestas, por rol" head={['Quién escribió', 'Chats nuevos', 'Respondidos']} rows={card.rows.map((r) => ({
        key: r.label, cells: [r.label, <span key="c" className="font-normal text-[#5B5B66]">{n(r.chats)}</span>, r.share.tone ? <Judged key="s" value={r.share.text} tone={r.share.tone} /> : r.share.text],
      }))} />
      {card.reference && <p className={small}>{card.reference}</p>}
    </TitledCard>
  )
}

const said = (p: ChatPerson) => (p.wrote < MIN_CASES ? `${n(p.answered)} de ${n(p.wrote)}` : percent(p.answered, p.wrote) ?? '')

function Wanted({ wanted, people }: { wanted: MessagesData['wanted']; people: number | null }) {
  const [all, setAll] = useState(false)
  if (!wanted) return <Unread label="Los clubes y entrenadores más buscados" />
  const card = wantedSection(wanted, people)
  return (
    <TitledCard label="Los clubes y entrenadores más buscados" title={card.title} explanation={WHY.wanted}>
      {wanted.length > 0 && (
        <DataTable caption="Clubes y entrenadores que recibieron más chats nuevos" head={['Nombre', 'Les escribieron', 'Respondieron']} rows={(all ? card.rows : card.rows.slice(0, card.first)).map((p) => {
          const tone = answeredTone(p)
          return { key: p.id, cells: [<PersonName key="name" id={p.id} name={p.name} />, n(p.wrote), tone ? <Judged key="a" value={p.answered === 0 ? 'A nadie' : said(p)} tone={tone} /> : said(p)] }
        })} />
      )}
      {wanted.length > card.first && <button type="button" onClick={() => setAll(!all)} aria-expanded={all} className={pillLink}>{all ? 'Ver menos' : `Ver los ${n(wanted.length)}`}</button>}
      {card.todo && (
        <div className={line}>
          <p><b>Qué hacer:</b> {card.todo}</p>
          <p><b>Cuidado:</b> algunos responden aceptando o rechazando la postulación, no en el chat.</p>
        </div>
      )}
    </TitledCard>
  )
}

function Players({ p }: { p: MessagesData['players'] }) {
  if (!p) return <Unread label="Los jugadores más buscados" />
  const card = playersWritten(p)
  return (
    <TitledCard label="Los jugadores más buscados" title={card.title} explanation={WHY.players}>
      <p className="mt-1 text-[16px] leading-[1.45] text-[#5B5B66]">A cuántos les escribió primero un club o un entrenador.</p>
      <ShareBars rows={card.rows} />
      {card.list.length > 0 && <DataTable caption="Jugadores a los que más les escribieron" head={['Nombre', 'Le escribieron']} rows={card.list.map((r) => ({ key: r.id, cells: [<PersonName key="name" id={r.id} name={r.name} under={r.under} />, n(r.wrote)] }))} />}
    </TitledCard>
  )
}

function Senders({ senders }: { senders: MessagesData['senders'] }) {
  if (!senders) return <Unread label="Los que más escriben" />
  return (
    <TitledCard label="Los que más escriben" title={sendersTitle(senders)} explanation={WHY.senders}>
      {senders.length > 0 && (
        <>
          <DataTable caption="Quiénes empezaron más chats" head={['Nombre', 'Le escribió a', 'Le respondieron']} rows={senders.map((p) => {
            const tone = senderTone(p)
            return { key: p.id, cells: [<PersonName key="name" id={p.id} name={p.name} />, n(p.wrote), tone ? <Judged key="a" value={said(p)} tone={tone} /> : said(p)] }
          })} />
          <p className={small}>Rojo: le escribió a 10 personas o más y le respondió menos de 1 de cada 5.</p>
        </>
      )}
    </TitledCard>
  )
}
