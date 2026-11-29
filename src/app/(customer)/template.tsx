"use client";

import { m } from "framer-motion";
import { use, useEffect, useId, useLayoutEffect, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { useOptionalTransition } from "@/reusable/providers/TransitionProvider";

// Set once the first template has mounted in this browser tab. Before that, the
// page is the server HTML of the first document load: it must be visible as sent
// (opacity 0 would keep it out of the first paint and out of LCP until hydration).
// Effects never run on the server, so every server render is a "first" render.
let firstTemplateMounted = false;

function CurtainWaiter({ gate }: { gate: Promise<void> }) {
  use(gate);
  return null;
}

// Next.js remounts `template.tsx` on navigation (and `React.Activity` cleans up
// its layout effects while hidden), so checking whether this instance is already
// visible keeps the outgoing page mounted while holding any incoming or revived
// route until the rising curtain covers the viewport.
export default function CustomerTemplate({ children }: { children: ReactNode }) {
  const transition = useOptionalTransition();
  const instanceId = useId();
  const pathname = usePathname();
  const registerVisibleTemplate = transition?.registerVisibleTemplate;
  const [isFirstDocumentLoad] = useState(
    () =>
      !firstTemplateMounted &&
      (transition?.initialPathname == null || transition.initialPathname === pathname),
  );

  useEffect(() => {
    firstTemplateMounted = true;
  }, []);

  useLayoutEffect(() => {
    if (!registerVisibleTemplate) return;
    return registerVisibleTemplate(instanceId);
  }, [registerVisibleTemplate, instanceId]);

  // A sibling route under the same layout reuses this instance, so it is
  // already "visible"; its pathname differing from the navigation source is
  // what marks it as the incoming route.
  const isIncoming =
    !transition?.isTemplateVisible?.(instanceId) ||
    (transition.curtainSourcePath != null && pathname !== transition.curtainSourcePath);
  if (transition?.curtainGatePromise && isIncoming) {
    return <CurtainWaiter gate={transition.curtainGatePromise} />;
  }

  return (
    <m.div
      initial={isFirstDocumentLoad ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.3, ease: "easeOut" }}
    >
      {children}
    </m.div>
  );
}
