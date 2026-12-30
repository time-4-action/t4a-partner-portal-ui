/**
 * A product picture that never breaks the page: an address the picture service may not
 * load (see lib/imageHosts.js) and a picture that fails to load both show a placeholder.
 *
 * @module ProductImage
 */

"use client";

import { useState } from "react";
import Image from "next/image";
import { isAllowedImage } from "@/lib/imageHosts";

export function PlaceholderImg({ iconClassName = "w-10 h-10" }) {
  return (
    <div className="w-full h-full flex items-center justify-center bg-muted">
      <svg className={`${iconClassName} text-muted-foreground/40`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
      </svg>
    </div>
  );
}

/** Takes the props of next/image, plus `iconClassName` for the size of the placeholder's icon. */
export default function ProductImage({ src, alt, iconClassName, ...props }) {
  // Keeps the address, not a flag: the gallery shows another picture in the same place.
  const [failedSrc, setFailedSrc] = useState(null);

  if (!isAllowedImage(src) || failedSrc === src) return <PlaceholderImg iconClassName={iconClassName} />;
  return <Image src={src} alt={alt} {...props} onError={() => setFailedSrc(src)} />;
}
