import { MIRA_MENTION } from './constants.ts';

// Do not discard a narrator, condition or negation before a mention. A greeting
// and an optional polite lead-in are the only prose allowed before a command.
const DIRECT_OPENING =
  /^(?:(?:hi|hey|hello|thanks(?: for the update)?|привет|спасибо|добрый день|доброе утро)[,!.]? ?)?(?:please|could you|can you|пожалуйста|плиз|можешь)?[,!]?$/iu;

/** Only the routing view is masked. The assistant still gets the original question and snippets. */
function visibleProse(body: string): string {
  const prose: string[] = [];
  let fence = '';
  let quoted = false;
  let ticks = 0;
  const markdown = body
    .replaceAll(/<!--[\s\S]*?(?:-->|$)/g, ' ')
    .replaceAll(/<(pre|code|blockquote)\b[^>]*>[\s\S]*?(?:<\/\1>|$)/gi, ' ');
  for (const line of markdown.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (fence) {
      const closes = trimmed.startsWith(fence) && trimmed === fence[0]?.repeat(trimmed.length);
      if (closes)
        fence = '';
      continue;
    }
    if (trimmed === '>>>') {
      quoted = !quoted;
      continue;
    }
    const excluded = trimmed.startsWith('>') || /^(?: {4}|\t)/.test(line);
    if (quoted || excluded)
      continue;
    const opening = /^(?:`{3,}|~{3,})/.exec(trimmed);
    if (opening && !ticks) {
      fence = opening[0];
      continue;
    }

    let visible = '';
    for (const part of line.split(/(`+)/))
      if (part.startsWith('`')) {
        if (!ticks) {
          ticks = part.length;
          visible += '…';
        } else if (ticks === part.length)
          ticks = 0;
      } else if (!ticks)
        visible += part;
    prose.push(visible);
  }
  return prose.join('\n');
}

export function miraRequest(body: string): string | undefined {
  if (!MIRA_MENTION.test(body))
    return undefined;

  const text = visibleProse(body);
  const tag = MIRA_MENTION.exec(text);
  if (!tag)
    return undefined;
  const request = text.slice(tag.index + tag[0].length).trim();
  const before = text.slice(0, tag.index).trim();
  // A trailing tag addresses a question, never a command from before the tag.
  if (!request && before.endsWith('?'))
    return '?';
  const opening = before.replaceAll(/\s+/g, ' ');
  if (before && !DIRECT_OPENING.test(opening))
    return undefined;
  // A bare mention on a separate line does not hide the addressed command below.
  return request
    .replace(/^@mira(?=\s|$)/i, '')
    .replace(/^[,:]\s*/, '')
    .trim();
}
