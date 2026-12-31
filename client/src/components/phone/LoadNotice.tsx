/**
 * @file LoadNotice.tsx
 * @description Says that the list could not be refreshed, and from when the data on screen is.
 * @author Son Nguyen <hoangson091104@gmail.com>
 */

import { useTranslation } from "react-i18next";
import { WifiOff } from "lucide-react";
import { clock } from "../projects/shared";
import type { TreeState } from "../projects/useProjectTree";

export function LoadNotice({ tree, className = "" }: { tree: TreeState; className?: string }) {
  const { t, i18n } = useTranslation("phone");
  if (!tree.lost || !tree.data) return null;
  const time = clock(tree.updatedAt, i18n.language);
  // A server that answers with an error is reachable; saying "no connection" would mislead.
  const answered = tree.error !== null && !tree.offline;
  return (
    <div
      role="alert"
      className={`flex items-center gap-2.5 bg-red-500/15 text-red-200 ${className}`}
    >
      <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1 break-words">
        {answered ? t("stale.failed", { time, error: tree.error }) : t("stale.offline", { time })}
      </span>
      <button
        type="button"
        onClick={tree.retry}
        className="-my-1 min-h-11 shrink-0 rounded-md px-2.5 font-medium outline-none hover:bg-red-500/20 focus-visible:ring-2 focus-visible:ring-red-300 lg:min-h-7"
      >
        {t("stale.retry")}
      </button>
    </div>
  );
}
