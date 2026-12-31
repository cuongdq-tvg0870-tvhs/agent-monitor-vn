/**
 * @file systemTags.ts
 * @description Splits harness-injected blocks (system reminders, task notifications and the like)
 * out of user message text, so the reading view can fold or hide them. Display only: the text is
 * still rendered as inert text.
 * @author Son Nguyen <hoangson091104@gmail.com>
 */

const TAGS = [
  "system-reminder",
  "task-notification",
  "local-command-caveat",
  "persisted-output",
  "user-prompt-submit-hook",
  "ide_opened_file",
  "ide_selection",
];

/** A closed pair whose opening tag starts a line, so a tag quoted mid-sentence stays in the prose. */
const BLOCK_RE = new RegExp(`(?<=^[ \\t]*)<(${TAGS.join("|")})>([\\s\\S]*?)</\\1>`, "gm");

export type SystemPart =
  | { system: false; text: string }
  | { system: true; tag: string; text: string };

/**
 * @param input - User message text.
 * @returns Prose and system blocks in order; blank prose between blocks is dropped.
 */
export function splitSystemTags(input: string): SystemPart[] {
  const parts: SystemPart[] = [];
  let cursor = 0;
  const prose = (end: number) => {
    const text = input.slice(cursor, end);
    if (text.trim()) parts.push({ system: false, text: text.trim() });
  };
  for (const m of input.matchAll(BLOCK_RE)) {
    prose(m.index);
    parts.push({ system: true, tag: m[1]!, text: m[2]!.trim() });
    cursor = m.index + m[0].length;
  }
  prose(input.length);
  return parts;
}
