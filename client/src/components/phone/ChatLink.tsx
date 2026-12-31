/**
 * @file ChatLink.tsx
 * @description Opens a session in Claude through Remote Control. The dashboard itself never writes
 * to a session; without a link there is no button, only a line saying how to get one.
 * @author Son Nguyen <hoangson091104@gmail.com>
 */

import { useTranslation } from "react-i18next";
import { MessageSquareText } from "lucide-react";
import { chatUrlOf } from "../../lib/phone";
import type { ProjectSession } from "../../lib/projectTree";

const LOOK = {
  /** The main action at the bottom of the phone's session screen. */
  bar: "h-12 w-full rounded-xl bg-indigo-600 text-base font-semibold text-white active:bg-indigo-700",
  /** Under a question in the phone's list. */
  card: "h-11 rounded-lg bg-indigo-600 px-4 text-[15px] font-semibold text-white active:bg-indigo-700",
  /** In the desktop panel's header. */
  panel:
    "h-8 rounded-md bg-indigo-600 px-3 text-[13px] font-medium text-white transition-colors hover:bg-indigo-500",
  /** In a desktop row: icon only. */
  icon: "h-6 w-6 rounded-md text-yellow-200 transition-colors hover:bg-yellow-400/20 hover:text-yellow-50",
};

export function ChatLink({
  session,
  look,
  tabIndex,
}: {
  session: ProjectSession;
  look: keyof typeof LOOK;
  tabIndex?: number;
}) {
  const { t } = useTranslation("phone");
  const url = chatUrlOf(session);
  if (!url) return null;
  const label = t("chat.label", { title: session.title });
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      tabIndex={tabIndex}
      title={look === "bar" || look === "card" ? undefined : t("chat.title")}
      aria-label={label}
      // A row underneath would take the click, or Enter, as "open this session".
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
      className={`inline-flex shrink-0 items-center justify-center gap-2 outline-none focus-visible:ring-2 focus-visible:ring-white/80 ${LOOK[look]}`}
    >
      <MessageSquareText
        className={look === "icon" || look === "panel" ? "h-3.5 w-3.5" : "h-[18px] w-[18px]"}
        aria-hidden="true"
      />
      {look !== "icon" && t("chat.action")}
    </a>
  );
}
