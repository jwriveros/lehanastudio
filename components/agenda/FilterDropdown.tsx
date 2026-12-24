"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, Check } from "lucide-react";

export interface FilterOption {
  label: string;
  value: string;
}

interface FilterDropdownProps {
  label: string;
  options: FilterOption[];
  selected: string[];
  onChange: (values: string[]) => void;
}

const MENU_WIDTH = 220;
const VERTICAL_GAP = 8;

export function FilterDropdown({
  label,
  options,
  selected,
  onChange,
}: FilterDropdownProps) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number }>({
    top: 0,
    left: 0,
  });

  const buttonRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  // Calcula la posición del menú debajo del botón evitando desbordes laterales
  const updatePosition = useCallback(() => {
    if (typeof window === "undefined" || !buttonRef.current) return;
    const rect = buttonRef.current.getBoundingClientRect();
    const margin = 12;

    const preferredLeft = rect.right - MENU_WIDTH;
    const clampedLeft = Math.max(
      margin,
      Math.min(preferredLeft, window.innerWidth - MENU_WIDTH - margin)
    );

    setCoords({
      top: rect.bottom + VERTICAL_GAP,
      left: clampedLeft,
    });
  }, []);

  useEffect(() => {
    if (!open) return;
    updatePosition();

    const handleSync = () => updatePosition();
    window.addEventListener("resize", handleSync);
    window.addEventListener("scroll", handleSync, true);

    return () => {
      window.removeEventListener("resize", handleSync);
      window.removeEventListener("scroll", handleSync, true);
    };
  }, [open, updatePosition]);

  const toggleValue = (value: string) => {
    if (value === "Todas") {
      onChange(["Todas"]);
      return;
    }

    const cleanSelected = selected.filter((v) => v !== "Todas");
    const exists = cleanSelected.includes(value);
    const next = exists
      ? cleanSelected.filter((v) => v !== value)
      : [...cleanSelected, value];

    onChange(next);
  };

  const activeCount = selected.filter((v) => v !== "Todas").length;

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => {
          if (!open) updatePosition();
          setOpen((prev) => !prev);
        }}
        aria-expanded={open}
        className={`flex h-9 items-center gap-1.5 rounded-2xl border px-3 text-xs font-bold transition-all cursor-pointer shrink-0 ${
          open || activeCount > 0
            ? "border-amber-400 bg-amber-50/70 text-amber-900 dark:bg-amber-950/30 dark:text-amber-200"
            : "border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-200"
        }`}
      >
        <span>{label}</span>
        {activeCount > 0 && (
          <span className="rounded-full bg-rose-500 px-1.5 py-0.5 text-[10px] font-black text-white leading-none">
            {activeCount}
          </span>
        )}
        <ChevronDown
          size={14}
          className={`transition-transform duration-150 ${open ? "rotate-180" : ""}`}
        />
      </button>

      {open &&
        mounted &&
        createPortal(
          <div
            className="fixed inset-0 z-[999] bg-transparent"
            onClick={() => setOpen(false)}
          >
            <div
              style={{
                position: "fixed",
                top: coords.top,
                left: coords.left,
                width: MENU_WIDTH,
              }}
              onClick={(e) => e.stopPropagation()}
              className="rounded-3xl border border-zinc-200 bg-white p-2 text-zinc-900 shadow-2xl dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100 animate-in fade-in zoom-in-95 duration-150"
            >
              <div className="px-3 py-2 text-[10px] font-extrabold uppercase tracking-wider text-zinc-400">
                Filtrar por {label.toLowerCase()}
              </div>

              <div className="flex flex-col gap-0.5 max-h-64 overflow-y-auto">
                {options.map((opt) => {
                  const isChecked = selected.includes(opt.value);
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => toggleValue(opt.value)}
                      className={`flex w-full items-center justify-between rounded-2xl px-3 py-2 text-left text-xs font-semibold transition-colors cursor-pointer ${
                        isChecked
                          ? "bg-rose-500/10 text-rose-600 dark:text-rose-300"
                          : "hover:bg-zinc-100 dark:hover:bg-zinc-800"
                      }`}
                    >
                      <span className="truncate">{opt.label}</span>
                      {isChecked && <Check size={14} className="shrink-0 text-rose-500" />}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}