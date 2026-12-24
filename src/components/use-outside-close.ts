"use client";

import { useRef } from "react";

// A tap on the dimmed area closes a <dialog>. Only when the press began there too: selecting text in a field and letting go
// outside the pop-up also ends in a click on the dialog, and that must not close it (2026-12-24).
export function useOutsideClose() {
  const pressedOutside = useRef(false);
  return {
    onPointerDown: (e: React.PointerEvent<HTMLDialogElement>) => { pressedOutside.current = e.target === e.currentTarget; },
    onClick: (e: React.MouseEvent<HTMLDialogElement>) => {
      if (pressedOutside.current && e.target === e.currentTarget) e.currentTarget.close();
      pressedOutside.current = false;
    },
  };
}
