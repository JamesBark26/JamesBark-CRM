"use client";

// Bloquea el clic derecho en todo el CRM, excepto en campos de texto
// (para poder copiar/pegar al escribir mensajes).
import { useEffect } from "react";

export function NoContextMenu() {
  useEffect(() => {
    const onMenu = (e: MouseEvent) => {
      const el = e.target as HTMLElement | null;
      if (el?.closest('input, textarea, [contenteditable="true"]')) return;
      e.preventDefault();
    };
    document.addEventListener("contextmenu", onMenu);
    return () => document.removeEventListener("contextmenu", onMenu);
  }, []);
  return null;
}
