"use client";

import { motion } from "framer-motion";
import { use, useId, useLayoutEffect, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { useOptionalTransition } from "@/reusable/providers/TransitionProvider";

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
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.3, ease: "easeOut" }}
    >
      {children}
    </motion.div>
  );
}
