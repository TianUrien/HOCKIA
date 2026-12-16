/** A phrase placed after a comma starts in lower case: "Posted 11 Nov, starts immediately". Never for names or places. */
export const midSentence = (s: string): string => s.charAt(0).toLocaleLowerCase() + s.slice(1)
