/**
 * @file QrCode.tsx
 * @description A QR code drawn as SVG in the page. The text never leaves the browser.
 * @author Son Nguyen <hoangson091104@gmail.com>
 */

import { useMemo } from "react";
import qrcode from "qrcode-generator";

/** Light border the standard asks for, in modules. */
const QUIET = 4;

export function QrCode({ text, label }: { text: string; label: string }) {
  const { size, path } = useMemo(() => {
    const qr = qrcode(0, "M");
    qr.addData(text);
    qr.make();
    const count = qr.getModuleCount();
    let d = "";
    for (let y = 0; y < count; y++) {
      for (let x = 0; x < count; x++) {
        if (qr.isDark(y, x)) d += `M${x + QUIET} ${y + QUIET}h1v1h-1z`;
      }
    }
    return { size: count + QUIET * 2, path: d };
  }, [text]);
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${size} ${size}`}
      shapeRendering="crispEdges"
      className="h-auto w-full rounded-lg bg-white"
    >
      <path d={path} fill="#000" />
    </svg>
  );
}
