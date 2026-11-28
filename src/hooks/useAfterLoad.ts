"use client";

import { useEffect, useState } from "react";
import { onAfterLoad } from "@/lib/afterLoad";

export { onAfterLoad };

/**
 * `false` until the page has loaded and gone idle. Decorative, below-the-fold
 * assets wait for it so they never compete with the first screen (LCP) for bandwidth.
 */
export function useAfterLoad(): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => onAfterLoad(() => setReady(true)), []);
  return ready;
}
