/**
 * @file Unreachable.tsx
 * @description Shown when the first load fails. The installed app opens without a connection, so
 * this is where the reader learns what to check; it goes away by itself once the machine answers.
 * @author Son Nguyen <hoangson091104@gmail.com>
 */

import { useTranslation } from "react-i18next";
import { CloudOff, RefreshCw } from "lucide-react";
import type { TreeState } from "../projects/useProjectTree";

export function Unreachable({ tree }: { tree: TreeState }) {
  const { t } = useTranslation("phone");
  return (
    <div role="alert" className="mx-auto max-w-sm px-2 py-14 text-[15px] text-muted">
      <CloudOff className="h-8 w-8 text-gray-300" aria-hidden="true" />
      <h2 className="mt-4 text-left text-xl font-semibold text-gray-50">
        {t(tree.offline ? "offline.title" : "projects:error.title")}
      </h2>
      {tree.offline ? (
        <>
          <p className="mt-2 text-left">{t("offline.check")}</p>
          <ul className="mt-2 list-disc space-y-1.5 pl-5 text-left text-base text-gray-200 marker:text-muted">
            <li>{t("offline.awake")}</li>
            <li>{t("offline.running")}</li>
            <li>{t("offline.tailscale")}</li>
          </ul>
          <p className="mt-4 text-left">{t("offline.auto")}</p>
        </>
      ) : (
        <p className="mt-2 break-words text-left">{tree.error}</p>
      )}
      <button
        type="button"
        onClick={tree.retry}
        className="mt-6 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-surface-4 text-base font-medium text-gray-50 outline-none focus-visible:ring-2 focus-visible:ring-accent active:bg-surface-5"
      >
        <RefreshCw className="h-[18px] w-[18px]" aria-hidden="true" />
        {t("stale.retry")}
      </button>
    </div>
  );
}
