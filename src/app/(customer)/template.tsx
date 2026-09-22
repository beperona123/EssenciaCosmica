"use client";

import { motion } from "framer-motion";
import type { ReactNode } from "react";

// Next.js remounts `template.tsx` on every navigation within its route group
// (unlike `layout.tsx`, which persists) — this is what gives every customer
// page a fresh entrance animation automatically, with no per-page code.
export default function CustomerTemplate({ children }: { children: ReactNode }) {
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
