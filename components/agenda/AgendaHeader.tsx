"use client";

import React, { useMemo, useState, useEffect, useRef, useCallback } from "react";
import { createPortal } from "react-dom";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import { DayPicker } from "react-day-picker";
import "react-day-picker/dist/style.css";
import { FilterDropdown } from "./FilterDropdown";
import CreateBookingDrawer from "./CreateBookingDrawer";
import UnpaidBookingsModal from "./UnpaidBookingsModal";
import CustomizeAgendaButton from "./CustomizeAgendaButton";
import {
  ChevronLeft,
  ChevronRight,
  CalendarDays,
  Plus,
  DollarSign,
  CalendarCheck2,
} from "lucide-react";

export interface SpecialistQuickItem {
  id: string;
  name: string;
  color?: string | null;
  avatar_url?: string | null;
}

interface Props {
  currentDate: Date;
  onPrev: () => void;
  onNext: () => void;
  onToday: () => void;
  onDateChange: (date: Date) => void;
  view: "day" | "week" | "month";
  setView: (v: "day" | "week" | "month") => void;
  weekBlock?: "block1" | "block2";
  setWeekBlock?: (block: "block1" | "block2") => void;
  locationFilter: string[];
  setLocationFilter: (v: string[]) => void;
  statusFilter: string[];
  setStatusFilter: (v: string[]) => void;
  specialistFilter: string[];
  setSpecialistFilter: (v: string[]) => void;
  serviceFilter: string[];
  setServiceFilter: (v: string[]) => void;
  specialistsQuickList?: SpecialistQuickItem[];
  activeSpecialistJump?: string;
  onJumpToSpecialist?: (specialistId: string) => void;
  availabilityOnly?: boolean;
  onToggleAvailability?: () => void;
}

export function AgendaHeader({
  currentDate,
  onPrev,
  onNext,
  onToday,
  onDateChange,
  view,
  setView,
  weekBlock = "block1",
  setWeekBlock,
  locationFilter,
  setLocationFilter,
  statusFilter,
  setStatusFilter,
  specialistFilter,
  setSpecialistFilter,
  serviceFilter,
  setServiceFilter,
  specialistsQuickList = [],
  activeSpecialistJump = "all",
  onJumpToSpecialist,
  availabilityOnly = false,
  onToggleAvailability,
}: Props) {
  const [showPicker, setShowPicker] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [unpaidModalOpen, setUnpaidModalOpen] = useState(false);
  const [unpaidCount, setUnpaidCount] = useState(0);
  const [localAvailability, setLocalAvailability] = useState(false);

  // Usa el estado global si viene de AgendaLayout; si no, usa respaldo local
  const isAvailabilityActive = onToggleAvailability ? availabilityOnly : localAvailability;
  const handleToggleAvailability = () => {
    if (onToggleAvailability) {
      onToggleAvailability();
    } else {
      setLocalAvailability((prev) => !prev);
    }
  };

  const dateButtonRef = useRef<HTMLButtonElement | null>(null);
  const [pickerPosition, setPickerPosition] = useState<{
    top: number;
    left: number;
    isMobile: boolean;
  }>({
    top: 0,
    left: 0,
    isMobile: false,
  });

  useEffect(() => {
    setMounted(true);
  }, []);

  // Calcula la posición del calendario debajo del botón de fecha (o centrado en móvil)
  const updatePickerPosition = useCallback(() => {
    if (typeof window === "undefined") return;
    const isMobile = window.innerWidth < 640;

    if (isMobile || !dateButtonRef.current) {
      setPickerPosition({ top: 0, left: 0, isMobile: true });
      return;
    }

    const rect = dateButtonRef.current.getBoundingClientRect();
    const pickerWidth = 300;
    const margin = 12;
    const verticalOffset = 8;

    const maxLeft = window.innerWidth - pickerWidth - margin;
    const clampedLeft = Math.max(margin, Math.min(rect.left, maxLeft));

    setPickerPosition({
      top: rect.bottom + verticalOffset,
      left: clampedLeft,
      isMobile: false,
    });
  }, []);

  useEffect(() => {
    if (!showPicker) return;
    updatePickerPosition();

    const handleReposition = () => updatePickerPosition();
    window.addEventListener("resize", handleReposition);
    window.addEventListener("scroll", handleReposition, true);

    return () => {
      window.removeEventListener("resize", handleReposition);
      window.removeEventListener("scroll", handleReposition, true);
    };
  }, [showPicker, updatePickerPosition]);

  // Consulta el conteo de citas pendientes por pagar de ayer hacia atrás
  const fetchUnpaidCount = async () => {
    try {
      const res = await fetch("/api/bookings/unpaid-past");
      const json = await res.json();
      if (json.ok) {
        setUnpaidCount(json.total_unpaid || 0);
      }
    } catch (err) {
      console.error("Error obteniendo el conteo de citas por pagar:", err);
    }
  };

  useEffect(() => {
    fetchUnpaidCount();
  }, []);

  const label = useMemo(() => {
    if (view === "day") {
      const formattedDay = format(currentDate, "eeee d 'de' MMMM", { locale: es });
      return formattedDay.charAt(0).toUpperCase() + formattedDay.slice(1);
    }
    return format(currentDate, "MMMM yyyy", { locale: es }).toUpperCase();
  }, [currentDate, view]);

  const handleDateSelect = (date: Date | undefined) => {
    if (date) {
      onDateChange?.(date);
      setShowPicker(false);
    }
  };

  const handleSpecialistChange = (newValues: string[]) => {
    if (newValues.length === 0) {
      setSpecialistFilter([]);
      return;
    }

    const hizoClicEnTodas = newValues.includes("Todas") && specialistFilter.length > 0;

    if (hizoClicEnTodas) {
      setSpecialistFilter([]);
    } else {
      const valoresReales = newValues.filter((val) => val !== "Todas");
      setSpecialistFilter(valoresReales);
    }
  };

  return (
    <>
      <header className="relative z-50 flex flex-col gap-2.5 border-b border-zinc-200/80 bg-white p-3 sm:px-4 sm:py-3 dark:border-zinc-800 dark:bg-zinc-900/90 backdrop-blur-md font-sans text-zinc-900 dark:text-zinc-100 overflow-visible">
        {/* FILA SUPERIOR: Controles principales + filtros sin recortes */}
        <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setIsCreateOpen(true)}
              className="flex h-9 w-9 items-center justify-center rounded-2xl bg-gradient-to-r from-rose-500 to-pink-500 text-white shadow-md shadow-rose-500/20 transition-all hover:from-rose-600 hover:to-pink-600 active:scale-95 cursor-pointer shrink-0"
              title="Crear Reserva"
              aria-label="Crear Reserva"
            >
              <Plus size={18} />
            </button>

            <button
              type="button"
              onClick={onToday}
              className="flex h-9 items-center gap-1.5 rounded-2xl border border-zinc-200 bg-zinc-50 px-3 text-xs font-bold text-zinc-700 transition-all hover:bg-zinc-100 active:scale-95 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-200 dark:hover:bg-zinc-800 cursor-pointer shrink-0"
            >
              <CalendarDays size={14} className="text-rose-500" />
              <span>Hoy</span>
            </button>

            <button
              type="button"
              onClick={() => setUnpaidModalOpen(true)}
              className="relative flex h-9 items-center gap-1.5 rounded-2xl bg-rose-500/10 border border-rose-500/20 px-3 text-xs font-extrabold text-rose-500 hover:bg-rose-500/20 transition-all active:scale-95 cursor-pointer shrink-0"
              title="Ver citas de ayer hacia atrás pendientes por pagar"
            >
              <DollarSign size={14} />
              <span>Por pagar</span>
              {unpaidCount > 0 && (
                <span className="ml-0.5 px-1.5 py-0.5 rounded-full bg-rose-500 text-white text-[10px] font-black shadow-xs leading-none">
                  {unpaidCount}
                </span>
              )}
            </button>

            {/* Botón Disponibilidad */}
            <button
              type="button"
              onClick={handleToggleAvailability}
              aria-pressed={isAvailabilityActive}
              className={`flex h-9 items-center gap-1.5 rounded-2xl border px-3 text-xs font-extrabold transition-all active:scale-95 cursor-pointer shrink-0 ${
                isAvailabilityActive
                  ? "bg-emerald-600 text-white border-emerald-600 shadow-sm"
                  : "bg-emerald-500/10 border-emerald-500/25 text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300"
              }`}
              title="Mostrar solo espacios disponibles"
            >
              <CalendarCheck2 size={14} />
              <span>{isAvailabilityActive ? "Disponibles" : "Disponibilidad"}</span>
            </button>

            {/* Selector de Fecha */}
            <div className="flex h-9 items-center rounded-2xl bg-zinc-100/80 dark:bg-zinc-950 border border-zinc-200/60 dark:border-zinc-800/80 p-0.5 shrink-0">
              <button
                type="button"
                onClick={onPrev}
                className="rounded-xl p-1.5 text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-100 hover:bg-white dark:hover:bg-zinc-800 transition-all cursor-pointer"
                aria-label="Anterior"
              >
                <ChevronLeft size={15} />
              </button>

              <div className="relative">
                <button
                  ref={dateButtonRef}
                  type="button"
                  onClick={() => {
                    if (!showPicker) updatePickerPosition();
                    setShowPicker((prev) => !prev);
                  }}
                  className="px-2.5 py-1 text-xs font-black uppercase tracking-wider text-zinc-800 dark:text-zinc-100 hover:text-rose-500 transition-colors cursor-pointer whitespace-nowrap"
                >
                  {label}
                </button>
              </div>

              <button
                type="button"
                onClick={onNext}
                className="rounded-xl p-1.5 text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-100 hover:bg-white dark:hover:bg-zinc-800 transition-all cursor-pointer"
                aria-label="Siguiente"
              >
                <ChevronRight size={15} />
              </button>
            </div>

            {/* Selector de Vista */}
            <div className="flex h-9 overflow-hidden rounded-2xl border border-zinc-200/80 bg-zinc-100/80 p-0.5 text-xs dark:border-zinc-800 dark:bg-zinc-950 shrink-0">
              {(["day", "week", "month"] as const).map((v) => (
                <button
                  type="button"
                  key={v}
                  onClick={() => setView(v)}
                  className={`px-2.5 py-1 transition-all font-extrabold uppercase rounded-xl text-[10px] tracking-wider cursor-pointer ${
                    view === v
                      ? "bg-white dark:bg-zinc-800 text-rose-500 dark:text-rose-400 shadow-xs"
                      : "text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200"
                  }`}
                >
                  {v === "day" ? "Día" : v === "week" ? "Sem" : "Mes"}
                </button>
              ))}
            </div>
          </div>

          {/* FILTROS GLOBALES + PERSONALIZAR */}
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 shrink-0">
            <FilterDropdown
              label="Sede"
              options={[
                { label: "Marquetalia", value: "Marquetalia" },
                { label: "Buga", value: "Buga" },
                { label: "Santa Marta", value: "Santa Marta" },
              ]}
              selected={locationFilter}
              onChange={setLocationFilter}
            />

            <FilterDropdown
              label="Estado"
              options={[
                { label: "Nueva reserva creada", value: "Nueva reserva creada" },
                { label: "Cita confirmada", value: "Cita confirmada" },
                { label: "Cita pagada", value: "Cita pagada" },
                { label: "Cita cancelada", value: "Cita cancelada" },
              ]}
              selected={statusFilter}
              onChange={setStatusFilter}
            />

            <FilterDropdown
              label="Especialista"
              options={[
                { label: "Todas", value: "Todas" },
                { label: "Leslie Gutierrez", value: "Leslie Gutierrez" },
                { label: "Nary Cabrales", value: "Nary Cabrales" },
                { label: "Yucelis Moscote", value: "Yucelis Moscote" },
                { label: "Andrea Garcia", value: "Andrea Garcia" },
              ]}
              selected={specialistFilter.length === 0 ? ["Todas"] : specialistFilter}
              onChange={handleSpecialistChange}
            />

            <div className="shrink-0">
              <CustomizeAgendaButton />
            </div>
          </div>
        </div>

        {/* BANDA INFERIOR: Bloques de días + acceso rápido horizontal a especialistas en una sola línea */}
        {view === "week" && (
          <div className="flex flex-nowrap items-center gap-2 overflow-x-auto pt-2 border-t border-zinc-100 dark:border-zinc-800/80 pb-0.5">
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setWeekBlock?.("block1")}
                className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-2xl text-[10px] font-extrabold uppercase tracking-wider transition-all cursor-pointer whitespace-nowrap ${
                  weekBlock === "block1"
                    ? "bg-rose-500 text-white shadow-md shadow-rose-500/20"
                    : "bg-zinc-100 dark:bg-zinc-950 text-zinc-500 hover:bg-zinc-200 dark:hover:bg-zinc-800"
                }`}
              >
                <span>Lunes a Jueves</span>
              </button>

              <button
                type="button"
                onClick={() => setWeekBlock?.("block2")}
                className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-2xl text-[10px] font-extrabold uppercase tracking-wider transition-all cursor-pointer whitespace-nowrap ${
                  weekBlock === "block2"
                    ? "bg-rose-500 text-white shadow-md shadow-rose-500/20"
                    : "bg-zinc-100 dark:bg-zinc-950 text-zinc-500 hover:bg-zinc-200 dark:hover:bg-zinc-800"
                }`}
              >
                <span>Viernes a Domingo</span>
              </button>
            </div>

            {specialistsQuickList.length > 0 && (
              <div className="flex flex-nowrap items-center gap-1.5 pl-2 border-l border-zinc-200 dark:border-zinc-800 shrink-0">
                <button
                  type="button"
                  onClick={() => onJumpToSpecialist?.("all")}
                  className={`px-2.5 py-1.5 rounded-2xl text-[10px] font-extrabold border transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                    activeSpecialistJump === "all"
                      ? "bg-zinc-900 text-white border-zinc-900 dark:bg-white dark:text-zinc-900"
                      : "bg-white text-zinc-700 border-zinc-200 hover:border-rose-300 dark:bg-zinc-950 dark:text-zinc-200 dark:border-zinc-800"
                  }`}
                >
                  Todas ({specialistsQuickList.length})
                </button>

                {specialistsQuickList.map((spec) => {
                  const isSelected = activeSpecialistJump === spec.id;
                  return (
                    <button
                      key={spec.id}
                      type="button"
                      onClick={() => onJumpToSpecialist?.(spec.id)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-2xl text-[10px] font-extrabold border transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                        isSelected
                          ? "bg-rose-500 text-white border-rose-500"
                          : "bg-white text-zinc-700 border-zinc-200 hover:border-rose-300 dark:bg-zinc-950 dark:text-zinc-200 dark:border-zinc-800"
                      }`}
                    >
                      {spec.avatar_url ? (
                        <img
                          src={spec.avatar_url}
                          alt={spec.name}
                          className="h-4 w-4 rounded-full object-cover shrink-0"
                        />
                      ) : (
                        <span
                          className="h-2.5 w-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: spec.color || "#f43f5e" }}
                        />
                      )}
                      <span>{spec.name}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </header>

      {/* PORTAL DEL CALENDARIO */}
      {showPicker &&
        mounted &&
        createPortal(
          <div
            className={`fixed inset-0 z-[999] ${
              pickerPosition.isMobile
                ? "flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs"
                : "bg-transparent"
            }`}
            onClick={() => setShowPicker(false)}
          >
            <div
              style={
                pickerPosition.isMobile
                  ? undefined
                  : {
                      position: "fixed",
                      top: pickerPosition.top,
                      left: pickerPosition.left,
                      width: 300,
                    }
              }
              className="w-full max-w-[320px] sm:max-w-[300px] rounded-3xl border border-zinc-200 bg-white p-3.5 text-zinc-900 shadow-2xl dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100 animate-in fade-in zoom-in-95 duration-150"
              onClick={(e) => e.stopPropagation()}
            >
              <DayPicker
                mode="single"
                selected={currentDate}
                onSelect={handleDateSelect}
                locale={es as any}
                classNames={{
                  root: "w-full",
                  months: "flex flex-col w-full",
                  month: "flex flex-col w-full space-y-3",
                  month_caption: "flex justify-between items-center px-1 mb-1",
                  caption_label:
                    "text-xs font-extrabold uppercase tracking-wider text-zinc-900 dark:text-zinc-100",
                  nav: "flex items-center gap-1",
                  button_previous:
                    "p-1.5 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-500 hover:text-zinc-900 dark:hover:text-white cursor-pointer",
                  button_next:
                    "p-1.5 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-500 hover:text-zinc-900 dark:hover:text-white cursor-pointer",
                  month_grid: "w-full border-collapse",
                  weekdays:
                    "grid grid-cols-7 border-b border-zinc-100 dark:border-zinc-800 pb-1.5 mb-1",
                  weekday: "text-zinc-400 font-bold text-[10px] uppercase text-center",
                  weeks: "flex flex-col gap-1",
                  week: "grid grid-cols-7 gap-1",
                  day: "h-9 w-full text-xs font-bold rounded-xl transition-all hover:bg-rose-50 dark:hover:bg-rose-950/30 flex items-center justify-center cursor-pointer",
                  selected:
                    "bg-rose-500 text-white hover:bg-rose-600 shadow-md shadow-rose-500/20 font-black",
                  today: "text-rose-500 font-black ring-1 ring-rose-500/40 rounded-xl",
                }}
                components={{
                  Chevron: (props) => {
                    if (props.orientation === "left") return <ChevronLeft size={16} />;
                    return <ChevronRight size={16} />;
                  },
                }}
              />
            </div>
          </div>,
          document.body
        )}

      <CreateBookingDrawer
        open={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
      />

      <UnpaidBookingsModal
        isOpen={unpaidModalOpen}
        onClose={() => {
          setUnpaidModalOpen(false);
          fetchUnpaidCount();
        }}
        onSelectBookingDate={(selectedDate) => {
          onDateChange?.(selectedDate);
        }}
      />
    </>
  );
}