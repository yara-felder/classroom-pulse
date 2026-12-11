import React from "react";
import { useAuth } from "@/context/AuthContext";

const sampleClass =
  "shrink-0 inline-flex items-center rounded-full border border-amber-300 bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-900";

export const SampleBadge = () => {
  const { user } = useAuth();
  if (!user?.isDemo) return null;
  return (
    <span data-testid="sample-badge" className={sampleClass}>
      Sample
    </span>
  );
};

export const SampleBanner = () => {
  const { user } = useAuth();
  if (!user?.isDemo) return null;
  return (
    <div
      data-testid="sample-banner"
      role="status"
      className="border-t border-amber-300 bg-amber-100 px-4 py-2 text-center text-xs font-semibold text-amber-950 sm:text-sm"
    >
      Sample data. Students, goals, logs, and parent digests in this demo are not real records.
    </div>
  );
};
