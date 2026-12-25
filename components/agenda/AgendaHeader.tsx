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
  CheckCircle2,
  SlidersHorizontal,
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
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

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

  const activeFiltersCount =
    locationFilter.length +
    statusFilter.length +
    specialistFilter.length +
    serviceFilter.length;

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

  const filterDropdowns = (
    <>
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
    </>
  );

  return (
    <>
      <header className="relative z-50 flex flex-col gap-1.5 sm:gap-2.5 border-b border-zinc-200/80 bg-white px-2.5 py-2 sm:px-4 sm:py-3 dark:border-zinc-800 dark:bg-zinc-900/90 backdrop-blur-md font-sans text-zinc-900 dark:text-zinc-100 overflow-visible">
        {/* FILA PRINCIPAL */}
        <div className="flex items-center justify-between gap-1.5 sm:flex-wrap min-w-0 overflow-x-auto sm:overflow-visible no-scrollbar">
          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setIsCreateOpen(true)}
              className="flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center rounded-xl sm:rounded-2xl bg-gradient-to-r from-rose-500 to-pink-500 text-white shadow-sm transition-all hover:from-rose-600 hover:to-pink-600 active:scale-95 cursor-pointer shrink-0"
              title="Crear Reserva"
              aria-label="Crear Reserva"
            >
              <Plus size={16} />
            </button>

            <button
              type="button"
              onClick={onToday}
              className="flex h-8 sm:h-9 items-center gap-1 rounded-xl sm:rounded-2xl border border-zinc-200 bg-zinc-50 px-2 sm:px-3 text-[11px] sm:text-xs font-bold text-zinc-700 transition-all hover:bg-zinc-100 active:scale-95 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-200 cursor-pointer shrink-0"
              title="Ir a hoy"
            >
              <CalendarDays size={13} className="text-rose-500" />
              <span className="hidden sm:inline">Hoy</span>
            </button>

            <button
              type="button"
              onClick={() => setUnpaidModalOpen(true)}
              className="relative flex h-8 sm:h-9 items-center gap-1 rounded-xl sm:rounded-2xl bg-rose-500/10 border border-rose-500/20 px-2 sm:px-3 text-[11px] sm:text-xs font-extrabold text-rose-500 hover:bg-rose-500/20 transition-all active:scale-95 cursor-pointer shrink-0"
              title="Citas pendientes por pagar"
            >
              <DollarSign size={13} />
              <span className="hidden sm:inline">Por pagar</span>
              {unpaidCount > 0 && (
                <span className="px-1 py-0.5 rounded-full bg-rose-500 text-white text-[9px] sm:text-[10px] font-black leading-none">
                  {unpaidCount}
                </span>
              )}
            </button>

            {/* Disponibilidad: check en móvil, texto completo en escritorio */}
            <button
              type="button"
              onClick={handleToggleAvailability}
              aria-pressed={isAvailabilityActive}
              className={`flex h-8 sm:h-9 items-center gap-1 rounded-xl sm:rounded-2xl border px-2 sm:px-3 text-[11px] sm:text-xs font-extrabold transition-all active:scale-95 cursor-pointer shrink-0 ${
                isAvailabilityActive
                  ? "bg-emerald-600 text-white border-emerald-600 shadow-xs"
                  : "bg-emerald-500/10 border-emerald-500/25 text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300"
              }`}
              title="Mostrar solo espacios disponibles"
              aria-label="Disponibilidad"
            >
              <CheckCircle2 size={14} />
              <span className="hidden sm:inline">
                {isAvailabilityActive ? "Disponibles" : "Disponibilidad"}
              </span>
            </button>

            {/* Selector de Fecha: calendario en móvil, mes/año en escritorio */}
            <div className="flex h-8 sm:h-9 items-center rounded-xl sm:rounded-2xl bg-zinc-100/80 dark:bg-zinc-950 border border-zinc-200/60 dark:border-zinc-800/80 p-0.5 shrink-0">
              <button
                type="button"
                onClick={onPrev}
                className="rounded-lg sm:rounded-xl p-1 sm:p-1.5 text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-100 transition-all cursor-pointer"
                aria-label="Anterior"
              >
                <ChevronLeft size={14} />
              </button>

              <button
                ref={dateButtonRef}
                type="button"
                onClick={() => {
                  if (!showPicker) updatePickerPosition();
                  setShowPicker((prev) => !prev);
                }}
                className="px-1.5 sm:px-2.5 py-1 text-[11px] sm:text-xs font-black uppercase tracking-wider text-zinc-800 dark:text-zinc-100 hover:text-rose-500 transition-colors cursor-pointer whitespace-nowrap flex items-center gap-1"
                title={label}
              >
                <CalendarDays size={13} className="sm:hidden text-zinc-600 dark:text-zinc-300" />
                <span className="hidden sm:inline">{label}</span>
              </button>

              <button
                type="button"
                onClick={onNext}
                className="rounded-lg sm:rounded-xl p-1 sm:p-1.5 text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-100 transition-all cursor-pointer"
                aria-label="Siguiente"
              >
                <ChevronRight size={14} />
              </button>
            </div>

            {/* Selector de Vista */}
            <div className="flex h-8 sm:h-9 overflow-hidden rounded-xl sm:rounded-2xl border border-zinc-200/80 bg-zinc-100/80 p-0.5 text-xs dark:border-zinc-800 dark:bg-zinc-950 shrink-0">
              {(["day", "week", "month"] as const).map((v) => (
                <button
                  type="button"
                  key={v}
                  onClick={() => setView(v)}
                  className={`px-1.5 sm:px-2.5 py-1 transition-all font-extrabold uppercase rounded-lg sm:rounded-xl text-[9px] sm:text-[10px] tracking-wider cursor-pointer ${
                    view === v
                      ? "bg-white dark:bg-zinc-800 text-rose-500 dark:text-rose-400 shadow-xs"
                      : "text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200"
                  }`}
                >
                  {v === "day" ? "D" : v === "week" ? "S" : "M"}
                </button>
              ))}
            </div>

            {/* Botón colapsable de filtros solo en móvil */}
            <button
              type="button"
              onClick={() => setMobileFiltersOpen((prev) => !prev)}
              className="sm:hidden flex h-8 items-center gap-1 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2 text-[10px] font-bold text-zinc-700 dark:text-zinc-200 shrink-0"
              aria-expanded={mobileFiltersOpen}
              title="Filtros"
            >
              <SlidersHorizontal size={12} className="text-rose-500" />
              {activeFiltersCount > 0 && (
                <span className="px-1 rounded-full bg-rose-500 text-white text-[9px] font-black">
                  {activeFiltersCount}
                </span>
              )}
            </button>
          </div>

          {/* FILTROS EN ESCRITORIO */}
          <div className="hidden sm:flex flex-wrap items-center gap-1.5 sm:gap-2 shrink-0">
            {filterDropdowns}
          </div>
        </div>

        {/* PANEL DESPLEGABLE DE FILTROS EN MÓVIL */}
        {mobileFiltersOpen && (
          <div className="flex sm:hidden flex-wrap items-center gap-1.5 pt-1.5 border-t border-zinc-100 dark:border-zinc-800">
            {filterDropdowns}
          </div>
        )}

        {/* BANDA INFERIOR: Bloques de días + especialistas */}
        {view === "week" && (
          <div className="flex flex-nowrap items-center gap-1.5 sm:gap-2 overflow-x-auto pt-1.5 sm:pt-2 border-t border-zinc-100 dark:border-zinc-800/80 pb-0.5 no-scrollbar">
            <div className="flex items-center gap-1 sm:gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setWeekBlock?.("block1")}
                className={`px-2.5 sm:px-3.5 py-1 rounded-xl sm:rounded-2xl text-[9px] sm:text-[10px] font-extrabold uppercase tracking-wider transition-all cursor-pointer whitespace-nowrap ${
                  weekBlock === "block1"
                    ? "bg-rose-500 text-white shadow-xs"
                    : "bg-zinc-100 dark:bg-zinc-950 text-zinc-500"
                }`}
              >
                <span className="sm:hidden">Lun–Jue</span>
                <span className="hidden sm:inline">Lunes a Jueves</span>
              </button>

              <button
                type="button"
                onClick={() => setWeekBlock?.("block2")}
                className={`px-2.5 sm:px-3.5 py-1 rounded-xl sm:rounded-2xl text-[9px] sm:text-[10px] font-extrabold uppercase tracking-wider transition-all cursor-pointer whitespace-nowrap ${
                  weekBlock === "block2"
                    ? "bg-rose-500 text-white shadow-xs"
                    : "bg-zinc-100 dark:bg-zinc-950 text-zinc-500"
                }`}
              >
                <span className="sm:hidden">Vie–Dom</span>
                <span className="hidden sm:inline">Viernes a Domingo</span>
              </button>
            </div>

            {specialistsQuickList.length > 0 && (
              <div className="flex flex-nowrap items-center gap-1 pl-1.5 border-l border-zinc-200 dark:border-zinc-800 shrink-0">
                <button
                  type="button"
                  onClick={() => onJumpToSpecialist?.("all")}
                  className={`px-2 py-1 rounded-xl text-[9px] sm:text-[10px] font-extrabold border transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                    activeSpecialistJump === "all"
                      ? "bg-zinc-900 text-white border-zinc-900 dark:bg-white dark:text-zinc-900"
                      : "bg-white text-zinc-700 border-zinc-200 dark:bg-zinc-950 dark:text-zinc-200 dark:border-zinc-800"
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
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-xl text-[9px] sm:text-[10px] font-extrabold border transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                        isSelected
                          ? "bg-rose-500 text-white border-rose-500"
                          : "bg-white text-zinc-700 border-zinc-200 dark:bg-zinc-950 dark:text-zinc-200 dark:border-zinc-800"
                      }`}
                    >
                      {spec.avatar_url ? (
                        <img
                          src={spec.avatar_url}
                          alt={spec.name}
                          className="h-3.5 w-3.5 rounded-full object-cover shrink-0"
                        />
                      ) : (
                        <span
                          className="h-2 w-2 rounded-full shrink-0"
                          style={{ backgroundColor: spec.color || "#f43f5e" }}
                        />
                      )}
                      <span>{spec.name.split(" ")[0]}</span>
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
              className="w-full max-w-[320px] sm:max-w-[300px] rounded-3xl border border-zinc-200 bg-white p-3.5 text-zinc-900 shadow-2xl dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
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
                    "p-1.5 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-500 cursor-pointer",
                  button_next:
                    "p-1.5 rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-500 cursor-pointer",
                  month_grid: "w-full border-collapse",
                  weekdays:
                    "grid grid-cols-7 border-b border-zinc-100 dark:border-zinc-800 pb-1.5 mb-1",
                  weekday: "text-zinc-400 font-bold text-[10px] uppercase text-center",
                  weeks: "flex flex-col gap-1",
                  week: "grid grid-cols-7 gap-1",
                  day: "h-9 w-full text-xs font-bold rounded-xl transition-all hover:bg-rose-50 dark:hover:bg-rose-950/30 flex items-center justify-center cursor-pointer",
                  selected:
                    "bg-rose-500 text-white hover:bg-rose-600 font-black",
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