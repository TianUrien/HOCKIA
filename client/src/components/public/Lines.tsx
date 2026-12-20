import { Fragment } from 'react'

/** A heading whose line breaks are part of the copy. */
export default function Lines({ children }: { children: string }) {
  return children.split('\n').map((line, i) => <Fragment key={line}>{i > 0 && <> <br /></>}{line}</Fragment>)
}
