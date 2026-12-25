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
import { supabase } from "@/lib/supabaseClient";
import AgendaEventCard from "./AgendaEventCard";
import type { CalendarAppointment } from "./types";

/* =========================
   TIPOS DE DATOS
========================= */
type TooltipInfo = {
  cliente: string;
  servicio: string;
  estado?: string;
  hora?: string;
  especialista?: string;
};

interface SpecialistRow {
  id?: string;
  name: string;
  shortTitle: string;
  horario_semanal?: any;
}

interface SpecialistOverrideRow {
  id: number | string;
  specialist_id?: string | null;
  especialista?: string | null;
  date: string; // "YYYY-MM-DD"
  type: string; // "blocked" | "assigned_sede" | etc.
  reason?: string | null;
  start_time?: string | null; // Ej: "09:00:00"
  end_time?: string | null;   // Ej: "19:00:00"
  sede?: string | null;
}

/* =========================
   CONFIGURACIÓN DE LA REJILLA
   (Conserva medidas visuales originales)
========================= */
const START_HOUR = 7;
const END_HOUR = 22;
const SLOT_MINUTES = 30;
const SLOT_HEIGHT_NORMAL = 52;
const SLOT_HEIGHT_COMPACT = 34;
const HEADER_HEIGHT = 72;
const VISUAL_GAP = 2;
const TIME_COL_WIDTH = 64;
const DAY_MIN_WIDTH = 340; // Ancho original conservado por día
const BLOCK2_START_DAY_INDEX = 4; // Viernes (0=Lun .. 4=Vie)

// Última hora máxima permitida para mostrar disponibilidad (18 * 60 = 6:00 PM inclusive)
const MAX_LAST_SLOT_MINUTES = 18 * 60;
const DEFAULT_OPEN_MINUTES = 9 * 60; // 9:00 AM por defecto si no hay inicio explícito

// Respeta horario_semanal de app_users en Modo Disponibilidad
const RESPECT_WEEKLY_SCHEDULE_IN_AVAILABILITY = true;

// Si es true, sombrea sutilmente los bloqueos de specialist_overrides también en vista normal
const SHOW_BLOCKS_IN_NORMAL_MODE = true;

const FALLBACK_SPECIALISTS: SpecialistRow[] = [
  { name: "Leslie Gutierrez", shortTitle: "Leslie" },
  { name: "Nary Cabrales", shortTitle: "Nary" },
  { name: "Andrea Garcia", shortTitle: "Andrea" },
];

const DAYS_KEYS_ES = [
  "domingo",
  "lunes",
  "martes",
  "miercoles",
  "jueves",
  "viernes",
  "sabado",
];

/* =========================
   FUNCIONES AUXILIARES
========================= */

function normalizeText(value: unknown): string {
  return String(value || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
}

function getShortSpecialistTitle(fullName: string): string {
  const clean = String(fullName || "").trim();
  if (!clean) return "Esp.";

  const firstWord = clean.split(/\s+/)[0];
  if (normalizeText(firstWord) === "yucelis") return "Yuce";

  return firstWord.length > 9 ? `${firstWord.slice(0, 8)}.` : firstWord;
}

function isInactiveAppointment(item: CalendarAppointment): boolean {
  const st = normalizeText(item.raw?.estado);
  return (
    st.includes("cancelad") ||
    st.includes("no se presento") ||
    st.includes("anulad")
  );
}

function safeParseSchedule(rawSchedule: any): Record<string, any> | null {
  if (!rawSchedule) return null;
  let current = rawSchedule;

  while (typeof current === "string") {
    const trimmed = current.trim();
    if (!trimmed) return null;
    try {
      const unquoted =
        trimmed.startsWith('"') && trimmed.endsWith('"')
          ? trimmed.slice(1, -1).replace(/\\"/g, '"')
          : trimmed;
      current = JSON.parse(unquoted);
    } catch {
      try {
        current = JSON.parse(trimmed);
      } catch {
        return null;
      }
    }
  }

  return typeof current === "object" && current !== null ? current : null;
}

/**
 * Convierte cadenas "HH:mm" o "HH:mm:ss" (ej. "18:00" o "19:00:00") a minutos del día.
 */
function timeStrToMinutes(timeStr?: string | null, fallback = 0): number {
  if (!timeStr) return fallback;
  const clean = String(timeStr).trim().split(" ")[0].split("T").pop() || "";
  const parts = clean.split(":");
  const hh = parseInt(parts[0], 10);
  const mm = parseInt(parts[1] || "0", 10);
  if (Number.isNaN(hh)) return fallback;
  return hh * 60 + (Number.isNaN(mm) ? 0 : mm);
}

/**
 * Evalúa si la HORA DE INICIO del slot está dentro del horario de la especialista,
 * incluyendo la hora exacta de cierre (ej. si fin = "18:00", las 6:00 PM SÍ entra)
 * y respetando el tope máximo general de las 6:00 PM (MAX_LAST_SLOT_MINUTES).
 */
function isWithinSpecialistSchedule(
  scheduleObj: Record<string, any> | null,
  dayDate: Date,
  slotStartMinutes: number
): boolean {
  // Nunca mostrar disponibilidad más allá del tope máximo configurado (6:00 PM)
  if (slotStartMinutes > MAX_LAST_SLOT_MINUTES) return false;

  if (!RESPECT_WEEKLY_SCHEDULE_IN_AVAILABILITY || !scheduleObj) {
    return slotStartMinutes >= DEFAULT_OPEN_MINUTES;
  }
  if (Object.keys(scheduleObj).length === 0) {
    return slotStartMinutes >= DEFAULT_OPEN_MINUTES;
  }

  const dayKey = DAYS_KEYS_ES[dayDate.getDay()];
  const dayConfig = scheduleObj[dayKey];

  if (!dayConfig) return false;
  if (dayConfig.estado && String(dayConfig.estado).toLowerCase() !== "abierto") {
    return false;
  }

  const openMin = timeStrToMinutes(dayConfig.inicio, DEFAULT_OPEN_MINUTES);
  const rawCloseMin = timeStrToMinutes(dayConfig.fin, MAX_LAST_SLOT_MINUTES);
  const effectiveCloseMin = Math.min(rawCloseMin, MAX_LAST_SLOT_MINUTES);

  // `<=` permite que si el cierre es 18:00 (6:00 PM), aparezca disponible el turno de las 6:00 PM
  return slotStartMinutes >= openMin && slotStartMinutes <= effectiveCloseMin;
}

/**
 * Verifica si un bloque de tiempo está bloqueado en `specialist_overrides`
 * (ya sea por `type === "blocked"` o por estar asignada a otra sede distinta).
 */
function getSlotOverrideBlock(params: {
  overrides: SpecialistOverrideRow[];
  specialist: SpecialistRow;
  dateStr: string;
  slotStartMin: number;
  slotEndMin: number;
  sedeFilter?: string;
}): SpecialistOverrideRow | null {
  const { overrides, specialist, dateStr, slotStartMin, slotEndMin, sedeFilter } =
    params;
  if (!overrides || overrides.length === 0) return null;

  const spNorm = normalizeText(specialist.name);
  const activeSedeNorm =
    sedeFilter && normalizeText(sedeFilter) !== "todas"
      ? normalizeText(sedeFilter)
      : "";

  for (const rule of overrides) {
    if (rule.date !== dateStr) continue;

    const matchesId =
      Boolean(specialist.id && rule.specialist_id) &&
      String(specialist.id) === String(rule.specialist_id);
    const matchesName =
      Boolean(rule.especialista) && normalizeText(rule.especialista) === spNorm;

    if (!matchesId && !matchesName) continue;

    const bStartMin = timeStrToMinutes(rule.start_time, 0);
    const bEndMin = timeStrToMinutes(rule.end_time, 24 * 60);

    // Hay solapamiento si el inicio del slot es menor al fin del bloqueo y el fin del slot es mayor al inicio
    const overlapsTime = slotStartMin < bEndMin && slotEndMin > bStartMin;
    if (!overlapsTime) continue;

    const ruleType = normalizeText(rule.type);

    // 1. Bloqueo directo de agenda (ej. festivos, permisos, horas no disponibles)
    if (ruleType === "blocked") {
      return rule;
    }

    // 2. Si hay filtro de sede activo y la especialista fue asignada a OTRA sede en ese horario
    if (
      activeSedeNorm &&
      ruleType === "assigned_sede" &&
      rule.sede &&
      normalizeText(rule.sede) !== activeSedeNorm
    ) {
      return rule;
    }
  }

  return null;
}

/* =========================
   COMPONENTE PRINCIPAL
========================= */
export default function WeeklyAgendaGrid({
  appointments = [],
  currentDate = new Date(),
  tooltip,
  onViewDetails,
  onCreateFromSlot,
  specialistFilter = [],
  sedeFilter,
  weekBlock = "block1",
  availabilityOnly = false,
  specialists: externalSpecialists,
}: {
  appointments: CalendarAppointment[];
  currentDate: Date;
  tooltip?: TooltipInfo;
  onViewDetails?: (appt: CalendarAppointment) => void;
  onCreateFromSlot?: (data: { especialista: string; start: Date }) => void;
  specialistFilter?: string[];
  sedeFilter?: string;
  weekBlock?: "block1" | "block2";
  availabilityOnly?: boolean;
  specialists?: Array<{ id?: string; name: string; role?: string; horario_semanal?: any }>;
}) {
  const [now, setNow] = useState<Date>(() => new Date());
  const [dbSpecialists, setDbSpecialists] =
    useState<SpecialistRow[]>(FALLBACK_SPECIALISTS);
  const [overrides, setOverrides] = useState<SpecialistOverrideRow[]>([]);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const dayRefs = useRef<Array<HTMLDivElement | null>>([]);
  const hasMountedRef = useRef(false);

  // 1. Reloj para indicador de hora actual
  useEffect(() => {
    const interval = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(interval);
  }, []);

  // 2. Carga dinámica de especialistas desde `app_users`
  useEffect(() => {
    let isMounted = true;

    async function loadSpecialists() {
      // Aunque recibamos externalSpecialists sin horario_semanal, consultamos app_users
      // para asegurarnos de tener siempre `id` y `horario_semanal` actualizados.
      const { data, error } = await supabase
        .from("app_users")
        .select("id, name, role, horario_semanal")
        .eq("role", "ESPECIALISTA")
        .order("name", { ascending: true });

      if (!isMounted) return;

      if (!error && data && data.length > 0) {
        const mapped: SpecialistRow[] = data
          .filter((row) => row.name && String(row.name).trim().length > 0)
          .map((row) => ({
            id: row.id,
            name: String(row.name).trim(),
            shortTitle: getShortSpecialistTitle(String(row.name)),
            horario_semanal: safeParseSchedule(row.horario_semanal),
          }));

        if (mapped.length > 0) {
          setDbSpecialists(mapped);
          return;
        }
      }

      // Respaldo si el padre envió especialistas y falló la red
      if (Array.isArray(externalSpecialists) && externalSpecialists.length > 0) {
        const mapped = externalSpecialists
          .filter(
            (u) => !u.role || String(u.role).toUpperCase() === "ESPECIALISTA"
          )
          .map((u) => ({
            id: u.id,
            name: u.name,
            shortTitle: getShortSpecialistTitle(u.name),
            horario_semanal: safeParseSchedule(u.horario_semanal),
          }));
        if (mapped.length > 0) setDbSpecialists(mapped);
      }
    }

    loadSpecialists();

    return () => {
      isMounted = false;
    };
  }, [externalSpecialists]);

  const validCurrentDate =
    currentDate instanceof Date && !isNaN(currentDate.getTime())
      ? currentDate
      : new Date();

  const weekStart = startOfWeek(validCurrentDate, { weekStartsOn: 1 });
  const days = useMemo(
    () => Array.from({ length: 7 }).map((_, i) => addDays(weekStart, i)),
    [weekStart]
  );

  const weekStartStr = format(days[0], "yyyy-MM-dd");
  const weekEndStr = format(days[6], "yyyy-MM-dd");

  // 3. Carga automática de bloqueos y novedades (`specialist_overrides`) para la semana visible
  useEffect(() => {
    let isMounted = true;

    async function loadWeekOverrides() {
      const { data, error } = await supabase
        .from("specialist_overrides")
        .select(
          "id, specialist_id, especialista, date, type, reason, start_time, end_time, sede"
        )
        .gte("date", weekStartStr)
        .lte("date", weekEndStr);

      if (!isMounted) return;
      if (!error && Array.isArray(data)) {
        setOverrides(data as SpecialistOverrideRow[]);
      }
    }

    loadWeekOverrides();

    return () => {
      isMounted = false;
    };
  }, [weekStartStr, weekEndStr, appointments]);

  // 4. Desplazamiento horizontal rápido entre Lunes-Jueves (block1) y Viernes-Domingo (block2)
  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;

    const behavior: ScrollBehavior = hasMountedRef.current ? "smooth" : "auto";
    hasMountedRef.current = true;

    if (weekBlock === "block1") {
      container.scrollTo({ left: 0, behavior });
      return;
    }

    const fridayEl = dayRefs.current[BLOCK2_START_DAY_INDEX];
    if (fridayEl) {
      const targetLeft = Math.max(0, fridayEl.offsetLeft - TIME_COL_WIDTH);
      container.scrollTo({ left: targetLeft, behavior });
    }
  }, [weekBlock, weekStartStr]);

  const slotHeight = availabilityOnly ? SLOT_HEIGHT_COMPACT : SLOT_HEIGHT_NORMAL;

  const hours: number[] = useMemo(() => {
    const list: number[] = [];
    for (let h = START_HOUR; h < END_HOUR; h += SLOT_MINUTES / 60) {
      list.push(h);
    }
    return list;
  }, []);

  const totalHeight = hours.length * slotHeight;

  const nowMinutesFromStart = differenceInMinutes(
    now,
    new Date(now.getFullYear(), now.getMonth(), now.getDate(), START_HOUR, 0)
  );
  const safeNowMinutes = isNaN(nowMinutesFromStart) ? 0 : nowMinutesFromStart;
  const nowTop = (safeNowMinutes / SLOT_MINUTES) * slotHeight;

  // 5. Especialistas activas según el filtro del encabezado
  const activeSpecialists = useMemo(() => {
    if (!specialistFilter || specialistFilter.length === 0) {
      return dbSpecialists;
    }
    const normalizedFilterSet = new Set(specialistFilter.map(normalizeText));
    const filtered = dbSpecialists.filter((sp) =>
      normalizedFilterSet.has(normalizeText(sp.name))
    );
    return filtered.length > 0 ? filtered : dbSpecialists;
  }, [dbSpecialists, specialistFilter]);

  const safeSpecialistCount = Math.max(1, activeSpecialists.length);

  const specialistIndexMap = useMemo(() => {
    const map = new Map<string, number>();
    activeSpecialists.forEach((sp, idx) => {
      map.set(normalizeText(sp.name), idx);
    });
    return map;
  }, [activeSpecialists]);

  const gridTemplateColumns = `${TIME_COL_WIDTH}px repeat(${days.length}, minmax(${DAY_MIN_WIDTH}px, 1fr))`;

  return (
    <div
      ref={scrollContainerRef}
      className="w-full overflow-x-auto pb-4 font-sans antialiased scroll-smooth"
    >
      <div className="w-max min-w-full border border-gray-200 dark:border-gray-800 rounded-2xl bg-white dark:bg-gray-950 overflow-y-auto max-h-[calc(100vh-210px)]">
        {/* ENCABEZADO PEGAJOSO */}
        <div
          className="sticky top-0 z-30 grid border-b border-gray-200 bg-gray-50 dark:border-gray-800 dark:bg-gray-900 shadow-sm"
          style={{
            gridTemplateColumns,
            minHeight: HEADER_HEIGHT,
          }}
        >
          <div className="sticky left-0 z-40 border-r border-gray-200 dark:border-gray-800 bg-gray-100 dark:bg-gray-900 flex items-center justify-center text-[10px] font-black text-gray-400">
            HORA
          </div>

          {days.map((day, dayIdx) => {
            const isToday = isSameDay(day, now);
            return (
              <div
                key={day.toISOString()}
                className={`flex flex-col border-r border-gray-300 dark:border-gray-800 last:border-r-0 bg-gray-50 dark:bg-gray-900 ${
                  dayIdx === BLOCK2_START_DAY_INDEX
                    ? "border-l-2 border-l-rose-400/70 dark:border-l-rose-500/60"
                    : ""
                }`}
              >
                <div className="flex flex-row items-center justify-center gap-1.5 py-2 border-b border-gray-200 dark:border-gray-700">
                  <span className="text-[10px] sm:text-xs font-bold uppercase text-gray-600 dark:text-gray-400 truncate">
                    {format(day, "EEEE", { locale: es })}
                  </span>
                  <div
                    className={`flex h-5 w-5 sm:h-6 sm:w-6 items-center justify-center rounded-full text-[10px] sm:text-xs font-bold ${
                      isToday
                        ? "bg-rose-500 text-white"
                        : "text-gray-800 dark:text-gray-200"
                    }`}
                  >
                    {format(day, "dd")}
                  </div>
                </div>

                {/* Subcolumnas dinámicas cargadas desde app_users */}
                <div
                  className="grid flex-1 w-full"
                  style={{
                    gridTemplateColumns: `repeat(${safeSpecialistCount}, minmax(0, 1fr))`,
                  }}
                >
                  {activeSpecialists.map((sp) => (
                    <div
                      key={sp.id || sp.name}
                      title={sp.name}
                      className="flex items-center justify-center px-1 border-r last:border-r-0 border-gray-200 text-[9px] sm:text-[10px] font-bold text-gray-500 bg-white dark:bg-gray-800/50 dark:border-gray-700 dark:text-gray-300 truncate"
                    >
                      {sp.shortTitle}
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>

        {/* CUERPO PRINCIPAL DE LA REJILLA */}
        <div
          className="grid"
          style={{
            gridTemplateColumns,
          }}
        >
          {/* Columna lateral de horas */}
          <div className="sticky left-0 z-20 border-r border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-950">
            <div className="relative" style={{ height: totalHeight }}>
              {hours.map((h, i) => (
                <div
                  key={i}
                  style={{ height: slotHeight }}
                  className="flex items-start justify-end pr-2 pt-1 text-[10px] sm:text-xs font-medium text-gray-400 dark:text-gray-500"
                >
                  {format(
                    new Date(0, 0, 0, Math.floor(h), (h % 1) * 60),
                    "h:mm a"
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Columnas por día (Lunes a Domingo) */}
          {days.map((day, dayIdx) => {
            const dayDateStr = format(day, "yyyy-MM-dd");

            const dayAppointments = (appointments || []).filter(
              (a) =>
                a?.start &&
                a.start.getFullYear() === day.getFullYear() &&
                a.start.getMonth() === day.getMonth() &&
                a.start.getDate() === day.getDate() &&
                specialistIndexMap.has(normalizeText(a.raw?.especialista))
            );

            const activeBlockingAppts = dayAppointments.filter(
              (a) => !isInactiveAppointment(a)
            );

            return (
              <div
                key={day.toISOString()}
                ref={(el) => {
                  dayRefs.current[dayIdx] = el;
                }}
                className={`relative border-r border-gray-200 dark:border-gray-800 last:border-r-0 bg-white dark:bg-gray-950 ${
                  dayIdx === BLOCK2_START_DAY_INDEX
                    ? "border-l-2 border-l-rose-400/70 dark:border-l-rose-500/60"
                    : ""
                }`}
              >
                {/* Cuadrícula de slots por especialista */}
                <div
                  className="absolute inset-0 z-0"
                  style={{
                    height: totalHeight,
                    backgroundImage: `repeating-linear-gradient(to bottom, transparent, transparent ${
                      slotHeight - 1
                    }px, rgba(0,0,0,0.03) ${slotHeight}px)`,
                  }}
                >
                  <div
                    className="grid h-full"
                    style={{
                      gridTemplateColumns: `repeat(${safeSpecialistCount}, minmax(0, 1fr))`,
                    }}
                  >
                    {activeSpecialists.map((sp) => {
                      const spNorm = normalizeText(sp.name);
                      const spBlockingAppts = activeBlockingAppts.filter(
                        (a) => normalizeText(a.raw?.especialista) === spNorm
                      );

                      return (
                        <div
                          key={sp.id || sp.name}
                          className="border-r border-gray-200/50 dark:border-gray-700/50 last:border-r-0"
                        >
                          {hours.map((h, idx) => {
                            const slotStart = new Date(day);
                            const slotHour = Math.floor(h);
                            const slotMin = (h % 1) * 60;
                            slotStart.setHours(slotHour, slotMin, 0, 0);

                            const slotEnd = new Date(
                              slotStart.getTime() + SLOT_MINUTES * 60_000
                            );

                            const startMinutesOfDay = slotHour * 60 + slotMin;
                            const endMinutesOfDay =
                              startMinutesOfDay + SLOT_MINUTES;

                            // Revisamos si existe bloqueo en `specialist_overrides` para este día/hora
                            const overrideBlock = getSlotOverrideBlock({
                              overrides,
                              specialist: sp,
                              dateStr: dayDateStr,
                              slotStartMin: startMinutesOfDay,
                              slotEndMin: endMinutesOfDay,
                              sedeFilter,
                            });

                            if (!availabilityOnly) {
                              // MODO NORMAL
                              if (SHOW_BLOCKS_IN_NORMAL_MODE && overrideBlock) {
                                return (
                                  <div
                                    key={idx}
                                    style={{ height: slotHeight }}
                                    title={
                                      overrideBlock.reason
                                        ? `No disponible: ${overrideBlock.reason}`
                                        : `Horario bloqueado (${sp.name})`
                                    }
                                    onClick={() =>
                                      onCreateFromSlot?.({
                                        especialista: sp.name,
                                        start: slotStart,
                                      })
                                    }
                                    className="cursor-pointer bg-gray-100/60 dark:bg-gray-900/60 hover:bg-rose-50/50 dark:hover:bg-rose-950/20 transition-colors"
                                  />
                                );
                              }

                              return (
                                <div
                                  key={idx}
                                  className="cursor-pointer transition-colors hover:bg-rose-50/50 dark:hover:bg-rose-950/20"
                                  style={{ height: slotHeight }}
                                  onClick={() =>
                                    onCreateFromSlot?.({
                                      especialista: sp.name,
                                      start: slotStart,
                                    })
                                  }
                                />
                              );
                            }

                            // MODO DISPONIBILIDAD:
                            // 1) ¿Hay cita activa?
                            const isOccupiedByActiveAppt = spBlockingAppts.some(
                              (appt) =>
                                slotStart < appt.end && appt.start < slotEnd
                            );

                            // 2) ¿Está dentro del horario laboral (incluyendo 6:00 PM si fin = 18:00)?
                            const isOpenInSchedule = isWithinSpecialistSchedule(
                              sp.horario_semanal || null,
                              day,
                              startMinutesOfDay
                            );

                            // 3) ¿Está libre de citas, dentro de horario y SIN bloqueo en specialist_overrides?
                            const isSlotFree =
                              !isOccupiedByActiveAppt &&
                              isOpenInSchedule &&
                              !overrideBlock;

                            if (!isSlotFree) {
                              let label = "—";
                              if (overrideBlock) {
                                label =
                                  normalizeText(overrideBlock.type) === "blocked"
                                    ? "Bloq."
                                    : overrideBlock.sede || "Otra sede";
                              } else if (isOccupiedByActiveAppt) {
                                label = "Ocupado";
                              }

                              return (
                                <div
                                  key={idx}
                                  style={{ height: slotHeight }}
                                  title={
                                    overrideBlock?.reason
                                      ? `Bloqueado: ${overrideBlock.reason}`
                                      : undefined
                                  }
                                  className="bg-gray-100/75 dark:bg-gray-900/75 px-1 flex items-center justify-center select-none"
                                >
                                  <span className="text-[8px] font-semibold text-gray-300 dark:text-gray-600 truncate">
                                    {label}
                                  </span>
                                </div>
                              );
                            }

                            // Bloque LIBRE (llega hasta las 6:00 PM si su cierre es 18:00)
                            return (
                              <div
                                key={idx}
                                style={{ height: slotHeight }}
                                onClick={() =>
                                  onCreateFromSlot?.({
                                    especialista: sp.name,
                                    start: slotStart,
                                  })
                                }
                                title={`Disponible con ${sp.name} a las ${format(
                                  slotStart,
                                  "h:mm a"
                                )}`}
                                className="p-0.5 cursor-pointer group flex items-center justify-center"
                              >
                                <div className="w-full h-full rounded-md border border-emerald-200/80 dark:border-emerald-800/60 bg-emerald-50/80 dark:bg-emerald-950/35 group-hover:bg-emerald-500 group-hover:border-emerald-500 transition-colors flex items-center justify-center px-1">
                                  <span className="text-[9px] font-bold text-emerald-700 dark:text-emerald-300 group-hover:text-white truncate">
                                    {format(slotStart, "h:mm")}
                                  </span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Línea de hora actual */}
                {isSameDay(day, now) &&
                  nowTop > 0 &&
                  nowTop <= totalHeight &&
                  !isNaN(nowTop) && (
                    <div
                      className="absolute left-0 right-0 z-15 flex items-center pointer-events-none"
                      style={{
                        top: nowTop,
                        transform: "translateY(-1px)",
                      }}
                    >
                      <div className="h-0.5 w-full bg-rose-500" />
                      <div className="-ml-1 h-2 w-2 rounded-full bg-rose-500" />
                    </div>
                  )}

                {/* Tarjetas de citas (ocultas en Modo Disponibilidad) */}
                {!availabilityOnly && (
                  <div
                    className="relative z-10 pointer-events-none"
                    style={{ height: totalHeight }}
                  >
                    {dayAppointments.map((appt) => {
                      const rawMinutes = differenceInMinutes(
                        appt.start,
                        new Date(
                          appt.start.getFullYear(),
                          appt.start.getMonth(),
                          appt.start.getDate(),
                          START_HOUR,
                          0
                        )
                      );
                      const minutesFromStart = isNaN(rawMinutes)
                        ? 0
                        : rawMinutes;

                      const calculatedTop =
                        (minutesFromStart / SLOT_MINUTES) * slotHeight +
                        VISUAL_GAP / 2;
                      const top = isNaN(calculatedTop) ? 0 : calculatedTop;

                      const rawDuration = differenceInMinutes(
                        appt.end,
                        appt.start
                      );
                      const durationMinutes =
                        isNaN(rawDuration) || rawDuration <= 0
                          ? 30
                          : rawDuration;

                      const calculatedHeight =
                        (durationMinutes / SLOT_MINUTES) * slotHeight -
                        VISUAL_GAP;
                      const height = isNaN(calculatedHeight)
                        ? slotHeight
                        : calculatedHeight;

                      const apptIsInactive = isInactiveAppointment(appt);
                      const apptSpecNorm = normalizeText(appt.raw?.especialista);

                      const collidingAppts = dayAppointments
                        .filter(
                          (a) =>
                            normalizeText(a.raw?.especialista) === apptSpecNorm
                        )
                        .filter((a) => appt.start < a.end && a.start < appt.end)
                        .sort((a, b) => {
                          const aInact = isInactiveAppointment(a);
                          const bInact = isInactiveAppointment(b);
                          if (aInact !== bInact) return aInact ? -1 : 1;
                          return a.start.getTime() - b.start.getTime();
                        });

                      const collisionIndex = Math.max(
                        0,
                        collidingAppts.findIndex((a) => a.id === appt.id)
                      );
                      const totalCollisions = Math.max(
                        1,
                        collidingAppts.length
                      );

                      const specialistIndex =
                        specialistIndexMap.get(apptSpecNorm) ?? 0;

                      const baseWidth = 100 / safeSpecialistCount;
                      const leftBase = specialistIndex * baseWidth;

                      const cardWidthPercent =
                        totalCollisions > 1
                          ? baseWidth * 0.68
                          : baseWidth * 0.96;

                      const offsetShift =
                        totalCollisions > 1
                          ? Math.min(
                              collisionIndex * (baseWidth * 0.15),
                              baseWidth * 0.28
                            )
                          : 0;

                      const itemLeft = leftBase + offsetShift;

                      return (
                        <div
                          key={appt.id}
                          className={`absolute pointer-events-auto transition-all duration-200 ${
                            apptIsInactive
                              ? "hover:z-10"
                              : "hover:z-25 hover:scale-[1.02]"
                          }`}
                          style={{
                            top,
                            height,
                            width: `${cardWidthPercent}%`,
                            left: `calc(${itemLeft}% + 2px)`,
                            maxWidth: `calc(${baseWidth}% - 4px)`,
                            zIndex: apptIsInactive ? 1 : 5 + collisionIndex,
                          }}
                        >
                          <AgendaEventCard
                            appointment={appt}
                            onViewDetails={onViewDetails}
                            style={{
                              top: 0,
                              height: "100%",
                              width: "100%",
                              left: 0,
                              backgroundColor: appt.bg_color || "#f43f5e",
                              boxShadow:
                                totalCollisions > 1
                                  ? "-3px 4px 10px rgba(0,0,0,0.2)"
                                  : "none",
                            }}
                          />
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}