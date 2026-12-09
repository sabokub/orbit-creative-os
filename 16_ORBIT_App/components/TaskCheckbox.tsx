"use client";

import { useState } from "react";

/**
 * Reversible completion checkbox backed by the Studio Brain (Redis).
 * Native <input type="checkbox"> for keyboard and screen-reader support;
 * disabled while the write is in flight to avoid double toggles.
 */
export default function TaskCheckbox({
  checked,
  label,
  onToggle,
}: {
  checked: boolean;
  label: string;
  onToggle: () => Promise<unknown> | void;
}) {
  const [pending, setPending] = useState(false);

  async function handleChange() {
    if (pending) return;
    setPending(true);
    try {
      await onToggle();
    } catch {
      // The Studio Brain context surfaces the error and restores server state.
    } finally {
      setPending(false);
    }
  }

  return (
    <label className="orbit-check" data-checked={checked} data-pending={pending}>
      <input
        type="checkbox"
        checked={checked}
        disabled={pending}
        onChange={() => void handleChange()}
        aria-label={checked ? `Décocher « ${label} » (rouvrir)` : `Cocher « ${label} » comme terminé`}
      />
      <span aria-hidden="true" className="orbit-check-box">
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3.5 8.5l3 3 6-7" />
        </svg>
      </span>
    </label>
  );
}
