/**
 * @file InstallCard.tsx
 * @description How to put the phone view on the home screen. On the list it can be closed for good;
 * under "More" it stays available.
 * @author Son Nguyen <hoangson091104@gmail.com>
 */

import { useTranslation } from "react-i18next";
import { Share, X } from "lucide-react";
import { useInstallOffer } from "../../lib/install";

export function InstallCard({ keep = false }: { keep?: boolean }) {
  const { t } = useTranslation("phone");
  const { way, dismissed, dismiss, install } = useInstallOffer();
  if (!way || (dismissed && !keep)) return null;
  return (
    <section
      aria-labelledby="install-title"
      className={`rounded-xl bg-surface-3 p-4 text-[15px] leading-normal text-gray-300 ${keep ? "" : "mt-5"}`}
    >
      <div className="flex items-start gap-2">
        <h2 id="install-title" className="flex-1 text-base font-semibold text-gray-50">
          {t("install.title")}
        </h2>
        {!keep && (
          <button
            type="button"
            onClick={dismiss}
            aria-label={t("install.close")}
            className="-mr-3 -mt-3 flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-muted outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        )}
      </div>
      {way === "ios" ? (
        <ol className="mt-1.5 list-decimal space-y-1 pl-5 marker:text-muted">
          <li>
            {t("install.ios1")}{" "}
            <Share
              className="inline h-[18px] w-[18px] align-[-3px] text-gray-100"
              aria-hidden="true"
            />
          </li>
          <li>{t("install.ios2")}</li>
        </ol>
      ) : (
        <button
          type="button"
          onClick={() => void install()}
          className="mt-3 h-11 rounded-lg bg-indigo-600 px-5 font-semibold text-white outline-none focus-visible:ring-2 focus-visible:ring-white active:bg-indigo-700"
        >
          {t("install.action")}
        </button>
      )}
      <p className="mt-2.5 text-pretty text-sm text-muted">{t("install.again")}</p>
    </section>
  );
}
