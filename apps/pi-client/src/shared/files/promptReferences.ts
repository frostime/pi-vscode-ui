/** Explicit Composer references; ordinary Markdown code is never a file attachment. */
export interface PromptReference {
  from: number;
  to: number;
  path: string;
  contentFrom: number;
  contentTo: number;
}

const REFERENCE_LOCATION_SUFFIX = /(?::\d+(?:-\d+|:\d+)?|#L\d+(?:-L\d+)?)$/i;

export function promptReferenceLabel(path: string): { name: string; lines: string } {
  const trimmed = path.replace(/[\\/]+$/, "");
  const filename = trimmed.split(/[\\/]/).at(-1) || path;
  const lines = REFERENCE_LOCATION_SUFFIX.exec(filename)?.[0] ?? "";
  return { name: lines ? filename.slice(0, -lines.length) : filename, lines };
}

export function formatPromptReference(path: string, range?: { start: number; end: number }): string {
  const reference = range ? `${path}:${range.start}-${range.end}` : path;
  const ticks = "`".repeat(Math.max(0, ...[...reference.matchAll(/`+/g)].map(match => match[0].length)) + 1);
  const padded = reference.startsWith("`") || reference.endsWith("`")
    || (reference.startsWith(" ") && reference.endsWith(" ") && reference.trim().length > 0);
  return `ref:${ticks}${padded ? " " : ""}${reference}${padded ? " " : ""}${ticks}`;
}

function closingTicksInRange(text: string, from: number, limit: number, count: number): { from: number; to: number } | null {
  for (let i = from; i < limit;) {
    if (text[i] !== "`") {
      i++;
      continue;
    }
    let j = i + 1;
    while (j < limit && text[j] === "`") j++;
    if (j - i === count) return { from: i, to: j };
    i = j;
  }
  return null;
}

/** Matches a single-line explicit `ref:\`...\`` reference starting at `from` within `[from, lineEnd]`. */
export function matchPromptReferenceAt(text: string, from: number, lineEnd: number): PromptReference | null {
  if (from < 0 || from + 4 >= lineEnd) return null;
  if (!text.startsWith("ref:", from)) return null;
  if (from > 0 && /\w/.test(text[from - 1]!)) return null;
  if (text[from + 4] !== "`") return null;

  let contentFrom = from + 4;
  while (contentFrom < lineEnd && text[contentFrom] === "`") contentFrom++;
  const tickCount = contentFrom - (from + 4);
  const closing = closingTicksInRange(text, contentFrom, lineEnd, tickCount);
  if (!closing) return null;

  let path = text.slice(contentFrom, closing.from);
  if (path.startsWith(" ") && path.endsWith(" ") && path.trim().length > 0) {
    path = path.slice(1, -1);
  }
  if (!path.trim()) return null;
  return { from, to: closing.to, path, contentFrom, contentTo: closing.from };
}

export function findPromptReferences(text: string): PromptReference[] {
  if (!text.includes("ref:")) return [];
  const result: PromptReference[] = [];
  let fence: { character: string; count: number } | null = null;
  let end = text.indexOf("\n");
  if (end < 0) end = text.length;

  for (let position = 0; position < text.length;) {
    if (position > end) {
      end = text.indexOf("\n", position);
      if (end < 0) end = text.length;
    }
    if (position === 0 || text[position - 1] === "\n") {
      // Quoted fenced examples are source text too, not actionable references.
      const sourceLine = text.slice(position, end);
      const boundary = /^(?: {0,3}> ?)* {0,3}(`{3,}|~{3,})(.*)$/.exec(sourceLine);
      const run = boundary?.[1];
      if (fence) {
        if (run?.[0] === fence.character && run.length >= fence.count && !boundary?.[2]?.trim()) fence = null;
        position = end + 1;
        continue;
      }
      if (/^ {4,}(?:`{3,}|~{3,})/.test(sourceLine)) {
        position = end + 1;
        continue;
      }
      // CommonMark §4.5: backtick code fence info strings cannot contain backticks.
      if (run && (run[0] !== "`" || !boundary?.[2]?.includes("`"))) {
        fence = { character: run[0]!, count: run.length };
        position = end + 1;
        continue;
      }
    }

    const reference = matchPromptReferenceAt(text, position, end);
    if (reference) {
      result.push(reference);
      position = reference.to;
      continue;
    }

    if (text[position] === "`") {
      let after = position + 1;
      while (after < text.length && text[after] === "`") after++;
      const closing = closingTicksInRange(text, after, text.length, after - position);
      const spansParagraphs = closing !== null && /\n\s*\n/.test(text.slice(after, closing.from));
      position = closing && !spansParagraphs ? closing.to : after;
    } else {
      position++;
    }
  }
  return result;
}
