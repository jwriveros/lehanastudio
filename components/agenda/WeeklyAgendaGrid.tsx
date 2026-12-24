"use client";

import {
  addDays,
  differenceInMinutes,
  format,
  isSameDay,
  startOfWeek,
} from "date-fns";
import { es } from "date-fns/locale";
import { useEffect, useMemo, useRef, useState } from "react";
import { Camera, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabaseClient";
import AgendaEventCard from "./AgendaEventCard";
import type { CalendarAppointment } from "./types";
import type { SpecialistQuickItem } from "./AgendaHeader";

type SpecialistRow = SpecialistQuickItem;

type FreeSlot = {
  start: Date;
  end: Date;
  minutes: number;
};

const START_HOUR = 7;
const END_HOUR = 22;
const SLOT_MINUTES = 30;
const SLOT_HEIGHT = 36;
const AVAILABILITY_SLOT_HEIGHT = 22; // Alto compacto para el modo Disponibilidad
const LABEL_COL_WIDTH = 190;
const DAY_COL_WIDTH = 220;
const BLOCK2_START_DAY_INDEX = 4; // Viernes
const STORAGE_BUCKET = "especialistas";

const FALLBACK_SPECIALISTS: SpecialistRow[] = [
  { id: "leslie", name: "Leslie Gutierrez", color: "#9F7AEA", avatar_url: null },
  { id: "nary", name: "Nary Cabrales", color: "#4FD1C5", avatar_url: null },
  { id: "andrea", name: "Andrea Garcia", color: "#F6AD55", avatar_url: null },
];

function getInitials(name: string): string {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || "")
    .join("");
}

/**
 * Identifica citas que no bloquean agenda (canceladas, anuladas o no presentadas)
 * para que cuenten como huecos disponibles en el modo Disponibilidad.
 */
function isInactiveStatus(estado?: string | null): boolean {
  const st = String(estado || "").toLowerCase();
  return (
    st.includes("cancelad") ||
    st.includes("anulado") ||
    st.includes("no se present") ||
    st.includes("no asist")
  );
}

/**
 * Calcula los huecos libres de un día restando citas activas
 * (ignora canceladas, anuladas o "no se presentó").
 */
function buildFreeSlotsForDay(
  day: Date,
  dayAppts: CalendarAppointment[],
  startHour = START_HOUR,
  endHour = END_HOUR,
  stepMinutes = SLOT_MINUTES
): FreeSlot[] {
  const dayStart = new Date(day.getFullYear(), day.getMonth(), day.getDate(), startHour, 0, 0);
  const dayEnd = new Date(day.getFullYear(), day.getMonth(), day.getDate(), endHour, 0, 0);

  const busy = dayAppts
    .filter((a) => !isInactiveStatus(a.raw?.estado))
    .map((a) => ({
      start: new Date(Math.max(a.start.getTime(), dayStart.getTime())),
      end: new Date(Math.min(a.end.getTime(), dayEnd.getTime())),
    }))
    .filter((b) => b.end > b.start)
    .sort((a, b) => a.start.getTime() - b.start.getTime());

  const free: FreeSlot[] = [];
  let cursor = dayStart;

  for (const block of busy) {
    if (block.start > cursor) {
      const minutes = Math.round((block.start.getTime() - cursor.getTime()) / 60000);
      if (minutes >= stepMinutes) {
        free.push({ start: new Date(cursor), end: new Date(block.start), minutes });
      }
    }
    if (block.end > cursor) {
      cursor = block.end;
    }
  }

  if (dayEnd > cursor) {
    const minutes = Math.round((dayEnd.getTime() - cursor.getTime()) / 60000);
    if (minutes >= stepMinutes) {
      free.push({ start: new Date(cursor), end: new Date(dayEnd), minutes });
    }
  }

  return free;
}

export default function WeeklyAgendaGrid({
  appointments = [],
  currentDate = new Date(),
  onViewDetails,
  onCreateFromSlot,
  specialistFilter = [],
  weekBlock = "block1",
  onSpecialistsLoaded,
  jumpToSpecialistId = "all",
  jumpTick = 0,
  availabilityOnly = false,
}: {
  appointments: CalendarAppointment[];
  currentDate: Date;
  onViewDetails?: (appt: CalendarAppointment) => void;
  onCreateFromSlot?: (data: { especialista: string; start: Date }) => void;
  specialistFilter?: string[];
  weekBlock?: "block1" | "block2";
  onSpecialistsLoaded?: (list: SpecialistQuickItem[]) => void;
  jumpToSpecialistId?: string;
  jumpTick?: number;
  availabilityOnly?: boolean;
}) {
  const [now, setNow] = useState<Date>(() => new Date());
  const [specialists, setSpecialists] = useState<SpecialistRow[]>(FALLBACK_SPECIALISTS);
  const [uploadingId, setUploadingId] = useState<string | null>(null);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const verticalContainerRef = useRef<HTMLDivElement | null>(null);
  const dayHeaderRefs = useRef<Array<HTMLDivElement | null>>([]);
  const rowRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const fileInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);

  // Sincronizar especialistas con rol ESPECIALISTA desde app_users y notificar a AgendaHeader
  useEffect(() => {
    let active = true;
    (async () => {
      const { data, error } = await supabase
        .from("app_users")
        .select("id, name, color, role, avatar_url")
        .eq("role", "ESPECIALISTA")
        .order("name", { ascending: true });

      if (!active) return;
      if (!error && data && data.length > 0) {
        const mapped: SpecialistRow[] = data.map((u: any) => ({
          id: u.id,
          name: u.name,
          color: u.color || "#f43f5e",
          avatar_url: u.avatar_url || null,
        }));
        setSpecialists(mapped);
        onSpecialistsLoaded?.(mapped);
      } else {
        onSpecialistsLoaded?.(FALLBACK_SPECIALISTS);
      }
    })();
    return () => {
      active = false;
    };
  }, [onSpecialistsLoaded]);

  const validDate =
    currentDate instanceof Date && !isNaN(currentDate.getTime()) ? currentDate : new Date();
  const weekStart = startOfWeek(validDate, { weekStartsOn: 1 });
  const days = useMemo(
    () => Array.from({ length: 7 }).map((_, i) => addDays(weekStart, i)),
    [weekStart]
  );

  // Salto rápido horizontal con Lunes-Jueves / Viernes-Domingo
  useEffect(() => {
    const container = scrollRef.current;
    if (!container) return;
    if (weekBlock === "block1") {
      container.scrollTo({ left: 0, behavior: "smooth" });
      return;
    }
    const fridayEl = dayHeaderRefs.current[BLOCK2_START_DAY_INDEX];
    if (fridayEl) {
      container.scrollTo({
        left: Math.max(0, fridayEl.offsetLeft - LABEL_COL_WIDTH),
        behavior: "smooth",
      });
    }
  }, [weekBlock, weekStart]);

  // Desplazamiento vertical disparado desde los botones de AgendaHeader
  useEffect(() => {
    if (jumpTick === 0) return;
    const container = verticalContainerRef.current;
    if (!container) return;

    if (jumpToSpecialistId === "all") {
      container.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }

    const rowEl = rowRefs.current[jumpToSpecialistId];
    if (rowEl) {
      const targetTop = Math.max(0, rowEl.offsetTop - 56);
      container.scrollTo({ top: targetTop, behavior: "smooth" });
    }
  }, [jumpToSpecialistId, jumpTick]);

  const visibleSpecialists = useMemo(() => {
    if (!specialistFilter || specialistFilter.length === 0) return specialists;
    return specialists.filter((s) => specialistFilter.includes(s.name));
  }, [specialists, specialistFilter]);

  const hours = useMemo(() => {
    const list: number[] = [];
    for (let h = START_HOUR; h < END_HOUR; h += SLOT_MINUTES / 60) list.push(h);
    return list;
  }, []);

  const activeSlotHeight = availabilityOnly ? AVAILABILITY_SLOT_HEIGHT : SLOT_HEIGHT;
  const totalSlotsHeight = hours.length * activeSlotHeight;
  const gridCols = `${LABEL_COL_WIDTH}px repeat(${days.length}, minmax(${DAY_COL_WIDTH}px, 1fr))`;

  // Subir imagen de perfil y guardar URL en app_users.avatar_url
  const handleUploadAvatar = async (spec: SpecialistRow, file?: File) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Selecciona un archivo de imagen válido.");
      return;
    }

    setUploadingId(spec.id);
    try {
      const ext = file.name.split(".").pop()?.toLowerCase() || "png";
      const safeName = spec.name.toLowerCase().replace(/[^a-z0-9]+/g, "_");
      const filePath = `${safeName}_${Date.now()}.${ext}`;

      const { error: uploadError } = await supabase.storage
        .from(STORAGE_BUCKET)
        .upload(filePath, file, { upsert: true });

      if (uploadError) {
        throw new Error(uploadError.message);
      }

      const { data: publicUrlData } = supabase.storage
        .from(STORAGE_BUCKET)
        .getPublicUrl(filePath);

      const publicUrl = publicUrlData?.publicUrl;
      if (!publicUrl) {
        throw new Error("No se pudo obtener la URL pública de la imagen.");
      }

      const { error: updateError } = await supabase
        .from("app_users")
        .update({ avatar_url: publicUrl })
        .eq("id", spec.id);

      if (updateError) {
        throw new Error(updateError.message);
      }

      const updatedList = specialists.map((item) =>
        item.id === spec.id ? { ...item, avatar_url: publicUrl } : item
      );
      setSpecialists(updatedList);
      onSpecialistsLoaded?.(updatedList);
      toast.success(`Foto actualizada para ${spec.name}`);
    } catch (err: any) {
      toast.error(`No se pudo guardar la imagen: ${err?.message || "error"}`);
    } finally {
      setUploadingId(null);
    }
  };

  return (
    <div className="flex flex-col w-full font-sans antialiased">
      {/* Contenedor horizontal continuo */}
      <div ref={scrollRef} className="w-full overflow-x-auto pb-4">
        <div
          ref={verticalContainerRef}
          className="w-max min-w-full rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-950 overflow-y-auto max-h-[calc(100vh-210px)] relative"
        >
          {/* Encabezado de días */}
          <div
            className="sticky top-0 z-40 grid border-b-2 border-gray-300 dark:border-gray-700 bg-gray-50 dark:bg-gray-900"
            style={{ gridTemplateColumns: gridCols }}
          >
            <div className="sticky left-0 z-50 flex items-center justify-center border-r border-gray-200 dark:border-gray-800 bg-gray-100 dark:bg-gray-900 text-[10px] font-black uppercase text-gray-500">
              Especialista
            </div>
            {days.map((day, idx) => {
              const isToday = isSameDay(day, now);
              return (
                <div
                  key={day.toISOString()}
                  ref={(el) => {
                    dayHeaderRefs.current[idx] = el;
                  }}
                  className={`flex items-center justify-center gap-1.5 py-2.5 border-r last:border-r-0 border-gray-200 dark:border-gray-800 ${
                    idx === BLOCK2_START_DAY_INDEX ? "border-l-2 border-l-rose-400" : ""
                  }`}
                >
                  <span className="text-[11px] font-bold uppercase text-gray-600 dark:text-gray-300">
                    {format(day, "EEEE", { locale: es })}
                  </span>
                  <span
                    className={`flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold ${
                      isToday ? "bg-rose-500 text-white" : "text-gray-800 dark:text-gray-200"
                    }`}
                  >
                    {format(day, "dd")}
                  </span>
                </div>
              );
            })}
          </div>

          {/* Filas horizontales con división marcada entre especialistas */}
          <div className="relative z-10">
            {visibleSpecialists.map((spec, specIdx) => {
              const accentColor = spec.color || "#f43f5e";
              return (
                <div
                  key={spec.id}
                  ref={(el) => {
                    rowRefs.current[spec.id] = el;
                  }}
                  className={`grid ${specIdx > 0 ? "border-t-4" : ""}`}
                  style={{
                    gridTemplateColumns: gridCols,
                    borderTopColor: specIdx > 0 ? accentColor : undefined,
                  }}
                >
                  {/* Columna fija izquierda: solo imagen + nombre */}
                  <div className="sticky left-0 z-20 flex items-center justify-between gap-2 border-r border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-950 px-3 py-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {spec.avatar_url ? (
                        <img
                          src={spec.avatar_url}
                          alt={spec.name}
                          className="h-9 w-9 rounded-full object-cover border-2 shrink-0"
                          style={{ borderColor: accentColor }}
                        />
                      ) : (
                        <div
                          className="flex h-9 w-9 items-center justify-center rounded-full text-xs font-black text-white shrink-0"
                          style={{ backgroundColor: accentColor }}
                        >
                          {getInitials(spec.name)}
                        </div>
                      )}
                      <span className="text-xs font-extrabold text-gray-900 dark:text-gray-100 truncate">
                        {spec.name}
                      </span>
                    </div>

                    <input
                      ref={(el) => {
                        fileInputRefs.current[spec.id] = el;
                      }}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        handleUploadAvatar(spec, file);
                        e.target.value = "";
                      }}
                    />

                    <button
                      type="button"
                      disabled={uploadingId === spec.id}
                      onClick={() => fileInputRefs.current[spec.id]?.click()}
                      className="p-1.5 rounded-lg border border-gray-200 dark:border-gray-800 text-gray-500 hover:text-rose-500 hover:border-rose-300 transition-colors cursor-pointer shrink-0 disabled:opacity-50"
                      title={`Agregar o cambiar foto de ${spec.name}`}
                    >
                      {uploadingId === spec.id ? (
                        <Loader2 size={14} className="animate-spin" />
                      ) : (
                        <Camera size={14} />
                      )}
                    </button>
                  </div>

                  {/* Celdas Lunes a Domingo para esa especialista */}
                  {days.map((day, dayIdx) => {
                    const daySpecAppts = (appointments || []).filter(
                      (a) =>
                        a?.start &&
                        isSameDay(a.start, day) &&
                        a.raw?.especialista === spec.name
                    );

                    const dayStartRef = new Date(
                      day.getFullYear(),
                      day.getMonth(),
                      day.getDate(),
                      START_HOUR,
                      0,
                      0
                    );
                    const freeSlots = availabilityOnly
                      ? buildFreeSlotsForDay(day, daySpecAppts)
                      : [];

                    return (
                      <div
                        key={`${spec.id}-${day.toISOString()}`}
                        className={`relative border-r last:border-r-0 border-gray-200 dark:border-gray-800 ${
                          dayIdx === BLOCK2_START_DAY_INDEX ? "border-l-2 border-l-rose-400" : ""
                        }`}
                        style={{ height: totalSlotsHeight }}
                      >
                        {availabilityOnly ? (
                          /* MODO DISPONIBILIDAD: filas compactas y bloques libres clicables */
                          <div className="relative h-full w-full p-0.5">
                            {freeSlots.map((slot, idx) => {
                              const minsFromStart = Math.max(
                                0,
                                Math.round(
                                  (slot.start.getTime() - dayStartRef.getTime()) / 60000
                                )
                              );
                              const top = (minsFromStart / SLOT_MINUTES) * activeSlotHeight;
                              const height = Math.max(
                                20,
                                (slot.minutes / SLOT_MINUTES) * activeSlotHeight - 2
                              );

                              return (
                                <button
                                  key={idx}
                                  type="button"
                                  onClick={() =>
                                    onCreateFromSlot?.({
                                      especialista: spec.name,
                                      start: slot.start,
                                    })
                                  }
                                  style={{ top, height }}
                                  className="absolute left-0.5 right-0.5 rounded-lg border border-dashed border-emerald-500/60 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-800 dark:text-emerald-200 px-1.5 py-0.5 text-left transition-colors cursor-pointer flex items-center justify-between gap-1 overflow-hidden"
                                >
                                  <span className="text-[9px] font-black uppercase shrink-0">
                                    Libre
                                  </span>
                                  <span className="text-[9px] font-semibold truncate">
                                    {format(slot.start, "h:mm a")} – {format(slot.end, "h:mm a")}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        ) : (
                          /* MODO NORMAL: slots clicables + tarjetas de citas */
                          <>
                            <div
                              className="grid h-full"
                              style={{ gridTemplateRows: `repeat(${hours.length}, minmax(0, 1fr))` }}
                            >
                              {hours.map((h, i) => {
                                const slotStart = new Date(day);
                                slotStart.setHours(Math.floor(h), (h % 1) * 60, 0, 0);
                                return (
                                  <div
                                    key={i}
                                    onClick={() =>
                                      onCreateFromSlot?.({
                                        especialista: spec.name,
                                        start: slotStart,
                                      })
                                    }
                                    className="border-b border-gray-100 dark:border-gray-900 hover:bg-rose-50/40 dark:hover:bg-rose-950/20 cursor-pointer px-1.5 flex items-center text-[9px] text-gray-400"
                                  >
                                    {i % 2 === 0
                                      ? format(new Date(0, 0, 0, Math.floor(h), 0), "h a")
                                      : ""}
                                  </div>
                                );
                              })}
                            </div>

                            {daySpecAppts.map((appt) => {
                              const minsFromStart = Math.max(
                                0,
                                differenceInMinutes(appt.start, dayStartRef)
                              );
                              const durationMins = Math.max(
                                30,
                                differenceInMinutes(appt.end, appt.start) || 30
                              );
                              const top = (minsFromStart / SLOT_MINUTES) * activeSlotHeight;
                              const height = (durationMins / SLOT_MINUTES) * activeSlotHeight;

                              return (
                                <AgendaEventCard
                                  key={appt.id}
                                  appointment={appt}
                                  onViewDetails={onViewDetails}
                                  style={{
                                    top,
                                    height: Math.max(28, height - 2),
                                    left: 4,
                                    right: 4,
                                    backgroundColor: appt.bg_color || accentColor,
                                  }}
                                />
                              );
                            })}
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}