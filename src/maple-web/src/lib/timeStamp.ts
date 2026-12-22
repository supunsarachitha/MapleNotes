/**
 * The time added when a note opens for writing on Home (Settings → Editing → Add the time when a note opens). An
 * empty note becomes the time and a new line; a note with text gets a blank line, then the time and a new line, so the
 * caret (at the end) sits on the line after the time.
 */
export function stampText(body: string, time: string): string {
  const kept = body.replace(/\n+$/, "");
  return kept.trim().length === 0 ? `${time}\n` : `${kept}\n\n${time}\n`;
}

/** A stamp added when the note opened: the text before it, and the text with it, to tell whether anything was typed. */
export interface TimeStamp {
  base: string;
  stamped: string;
}

/** Stamps `body`; a stamp still untouched from an earlier opening is replaced rather than stacked. */
export function restamp(text: string, previous: TimeStamp | null, time: string): TimeStamp {
  const base = previous && text === previous.stamped ? previous.base : text;
  return { base, stamped: stampText(base, time) };
}
