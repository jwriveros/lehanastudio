"use client";

import {
  addDays,
  differenceInMinutes,
  format,
  isSameDay,
  startOfWeek,
} from "date-fns";
import { es } from "date-fns/locale";
import {
  Check,
  Loader2,
  Minus,
  Plus,
  RotateCcw,
  Save,
  SlidersHorizontal,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import AgendaEventCard from "./AgendaEventCard";
import type { SpecialistQuickItem } from "./AgendaHeader";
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
  id: string;
  name: string;
  shortTitle: string;
  avatar_url?: string | null;
  color?: string | null;
  horario_semanal?: Record<string, any> | null;
}

interface SpecialistOverrideRow {
  id: number | string;
  specialist_id?: string | null;
  especialista?: string | null;
  date: string; // "YYYY-MM-DD"
  type: string; // "blocked" | "assigned_sede" | etc.
  reason?: string | null;
  start_time?: string | null; // Ej: "09:00:00"
  end_time?: string | null; // Ej: "19:00:00"
  sede?: string | null;
}

/**
 * Propiedades exactas sincronizadas con `components/agenda/AgendaLayout.tsx`
 */
export interface WeeklyAgendaGridProps {
  appointments: CalendarAppointment[];
  currentDate: Date;
  tooltip?: TooltipInfo;
  onViewDetails?: (appt: CalendarAppointment) => void;
  onCreateFromSlot?: (data: { especialista: string; start: Date }) => void;
  specialistFilter?: string[];
  locationFilter?: string[];
  sedeFilter?: string;
  weekBlock?: "block1" | "block2";
  onSpecialistsLoaded?: (specialists: SpecialistQuickItem[]) => void;
  jumpToSpecialistId?: string | null;
  jumpTick?: number;
  availabilityOnly?: boolean;
  specialists?: Array<{
    id?: string;
    name: string;
    role?: string;
    avatar_url?: string | null;
    color?: string | null;
    horario_semanal?: any;
  }>;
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

const DESKTOP_TIME_COL_WIDTH = 64;
const MOBILE_TIME_COL_WIDTH = 52;
const DESKTOP_DAY_MIN_WIDTH = 340; // Ancho original por día conservado en escritorio

// Altura vertical fija en móvil (no cambia al ajustar el ancho horizontal)
const MOBILE_FIXED_SLOT_HEIGHT = 30;
const MIN_MOBILE_DAY_WIDTH = 72;
const MAX_MOBILE_DAY_WIDTH = 220;
const WIDTH_STEP = 12;
const LOCAL_WIDTH_STORAGE_KEY = "lehana_mobile_agenda_day_width_v1";

const BLOCK2_START_DAY_INDEX = 4; // Viernes (0=Lun, 1=Mar, 2=Mié, 3=Jue, 4=Vie)

// Tope máximo para último turno disponible: 6:00 PM (18 * 60 = 1080 min) inclusive
const MAX_LAST_SLOT_MINUTES = 18 * 60;
const DEFAULT_OPEN_MINUTES = 9 * 60;

const RESPECT_WEEKLY_SCHEDULE_IN_AVAILABILITY = true;
const SHOW_BLOCKS_IN_NORMAL_MODE = true;

// Resaltado visual temporal cuando se pulsa un botón rápido de especialista en AgendaHeader
const HIGHLIGHT_JUMPED_SPECIALIST = true;
const HIGHLIGHT_DURATION_MS = 3500;

const FALLBACK_SPECIALISTS: SpecialistRow[] = [
  { id: "fallback-leslie", name: "Leslie Gutierrez", shortTitle: "Leslie" },
  { id: "fallback-nary", name: "Nary Cabrales", shortTitle: "Nary" },
  { id: "fallback-andrea", name: "Andrea Garcia", shortTitle: "Andrea" },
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

/**
 * Genera el nombre corto para el encabezado de la subcolumna (ej. "Leslie", "Yuce", "Nary").
 */
function getShortSpecialistTitle(fullName: string): string {
  const clean = String(fullName || "").trim();
  if (!clean) return "Esp.";

  const firstWord = clean.split(/\s+/)[0];
  if (normalizeText(firstWord) === "yucelis") return "Yuce";

  return firstWord.length > 9 ? `${firstWord.slice(0, 8)}.` : firstWord;
}

/**
 * Las citas canceladas, anuladas o con inasistencia NO bloquean disponibilidad.
 */
function isInactiveAppointment(item: CalendarAppointment): boolean {
  const st = normalizeText(item.raw?.estado);
  return (
    st.includes("cancelad") ||
    st.includes("no se presento") ||
    st.includes("anulad")
  );
}

/**
 * Desempaqueta de forma segura el JSON `horario_semanal` de `app_users`
 * incluso cuando está doblemente escapado como string en la base de datos.
 */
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
 * Convierte horas "HH:mm" o "HH:mm:ss" a minutos desde medianoche.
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
 * Verifica si la hora de inicio del bloque cae dentro de la jornada abierta de la especialista,
 * permitiendo el turno exacto de cierre (ej. 6:00 PM cuando `fin` es "18:00").
 */
function isWithinSpecialistSchedule(
  scheduleObj: Record<string, any> | null,
  dayDate: Date,
  slotStartMinutes: number
): boolean {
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

  return slotStartMinutes >= openMin && slotStartMinutes <= effectiveCloseMin;
}

/**
 * Busca si existe un bloqueo o cambio de sede en `specialist_overrides` para ese día y rango horario.
 */
function getSlotOverrideBlock(params: {
  overrides: SpecialistOverrideRow[];
  specialist: SpecialistRow;
  dateStr: string;
  slotStartMin: number;
  slotEndMin: number;
  activeSedes?: string[];
}): SpecialistOverrideRow | null {
  const {
    overrides,
    specialist,
    dateStr,
    slotStartMin,
    slotEndMin,
    activeSedes = [],
  } = params;

  if (!overrides || overrides.length === 0) return null;

  const spNorm = normalizeText(specialist.name);
  const normalizedSedes = activeSedes
    .map(normalizeText)
    .filter((s) => s && s !== "todas");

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

    const overlapsTime = slotStartMin < bEndMin && slotEndMin > bStartMin;
    if (!overlapsTime) continue;

    const ruleType = normalizeText(rule.type);

    if (ruleType === "blocked") {
      return rule;
    }

    if (
      normalizedSedes.length > 0 &&
      ruleType === "assigned_sede" &&
      rule.sede &&
      !normalizedSedes.includes(normalizeText(rule.sede))
    ) {
      return rule;
    }
  }

  return null;
}

/**
 * Obtiene la clave del usuario desde localStorage para guardar preferencias en Supabase.
 */
function resolveUserKeyFromStorage(): string {
  if (typeof window === "undefined") return "default_user";
  const targetEmail = "lesliegutierrezpmu@gmail.com";
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key) continue;
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      try {
        const parsed = JSON.parse(raw);
        const email =
          parsed?.state?.session?.email || parsed?.user?.email || parsed?.email;
        if (email && String(email).includes("@")) {
          return String(email).toLowerCase().trim();
        }
      } catch {
        if (raw.toLowerCase().includes(targetEmail)) return targetEmail;
      }
    }
  } catch {
    // Ignorar error de acceso a storage
  }
  return targetEmail;
}

/* =========================
   COMPONENTE PRINCIPAL
========================= */
export default function WeeklyAgendaGrid({
  appointments = [],
  currentDate = new Date(),
  onViewDetails,
  onCreateFromSlot,
  specialistFilter = [],
  locationFilter = [],
  sedeFilter,
  weekBlock = "block1",
  onSpecialistsLoaded,
  jumpToSpecialistId = "all",
  jumpTick = 0,
  availabilityOnly = false,
  specialists: externalSpecialists,
}: WeeklyAgendaGridProps) {
  const [now, setNow] = useState<Date>(() => new Date());
  const [isMobile, setIsMobile] = useState<boolean>(false);
  const [viewportWidth, setViewportWidth] = useState<number>(1280);

  // Ajuste horizontal persistente para móvil (la altura se mantiene fija)
  const [mobileDayWidth, setMobileDayWidth] = useState<number | null>(null);
  const [showMobileControls, setShowMobileControls] = useState<boolean>(false);
  const [savingPrefs, setSavingPrefs] = useState<boolean>(false);
  const [savedFeedback, setSavedFeedback] = useState<string | null>(null);

  const [dbSpecialists, setDbSpecialists] =
    useState<SpecialistRow[]>(FALLBACK_SPECIALISTS);
  const [overrides, setOverrides] = useState<SpecialistOverrideRow[]>([]);
  const [highlightedSpecToken, setHighlightedSpecToken] = useState<string | null>(
    null
  );

  // Unificamos filtro de sede si viene como arreglo (`locationFilter`) o string (`sedeFilter`)
  const effectiveSedes = useMemo(() => {
    if (Array.isArray(locationFilter) && locationFilter.length > 0) {
      return locationFilter;
    }
    return sedeFilter ? [sedeFilter] : [];
  }, [locationFilter, sedeFilter]);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const dayRefs = useRef<Array<HTMLDivElement | null>>([]);
  const hasMountedRef = useRef(false);

  // Referencia estable para no re-ejecutar el fetch de Supabase si el padre recrea el callback
  const onSpecialistsLoadedRef = useRef(onSpecialistsLoaded);
  useEffect(() => {
    onSpecialistsLoadedRef.current = onSpecialistsLoaded;
  }, [onSpecialistsLoaded]);

  // Detectar ancho de pantalla (móvil < 768px)
  useEffect(() => {
    const updateSize = () => {
      const w = window.innerWidth;
      setViewportWidth(w);
      setIsMobile(w < 768);
    };
    updateSize();
    window.addEventListener("resize", updateSize);
    return () => window.removeEventListener("resize", updateSize);
  }, []);

  // Cargar ancho horizontal guardado: primero Supabase, luego localStorage
  useEffect(() => {
    let active = true;
    const userKey = resolveUserKeyFromStorage();

    const localSaved = window.localStorage.getItem(LOCAL_WIDTH_STORAGE_KEY);
    if (localSaved) {
      const parsed = Number(localSaved);
      if (
        Number.isFinite(parsed) &&
        parsed >= MIN_MOBILE_DAY_WIDTH &&
        parsed <= MAX_MOBILE_DAY_WIDTH
      ) {
        setMobileDayWidth(parsed);
      }
    }

    async function loadRemoteWidth() {
      const { data, error } = await supabase
        .from("agenda_user_preferences")
        .select("mobile_day_min_width")
        .eq("user_key", userKey)
        .maybeSingle();

      if (!active || error || !data?.mobile_day_min_width) return;
      const remoteVal = Number(data.mobile_day_min_width);
      if (
        Number.isFinite(remoteVal) &&
        remoteVal >= MIN_MOBILE_DAY_WIDTH &&
        remoteVal <= MAX_MOBILE_DAY_WIDTH
      ) {
        setMobileDayWidth(remoteVal);
        window.localStorage.setItem(LOCAL_WIDTH_STORAGE_KEY, String(remoteVal));
      }
    }

    loadRemoteWidth();
    return () => {
      active = false;
    };
  }, []);

  // 1. Actualización por minuto de la línea de hora actual
  useEffect(() => {
    const interval = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(interval);
  }, []);

  // 2. Resaltado de subcolumna cuando el usuario pulsa una especialista rápida en AgendaHeader
  useEffect(() => {
    if (
      !jumpToSpecialistId ||
      normalizeText(jumpToSpecialistId) === "all" ||
      jumpTick === 0
    ) {
      setHighlightedSpecToken(null);
      return;
    }

    const cleanTarget = String(jumpToSpecialistId).trim();
    if (!cleanTarget || !HIGHLIGHT_JUMPED_SPECIALIST) return;

    setHighlightedSpecToken(cleanTarget);

    const timer = setTimeout(() => {
      setHighlightedSpecToken(null);
    }, HIGHLIGHT_DURATION_MS);

    return () => clearTimeout(timer);
  }, [jumpToSpecialistId, jumpTick]);

  // 3. Carga dinámica de especialistas desde `app_users` y sincronización con `AgendaHeader`
  useEffect(() => {
    let isMounted = true;

    async function loadSpecialists() {
      const { data, error } = await supabase
        .from("app_users")
        .select("id, name, role, avatar_url, color, horario_semanal")
        .eq("role", "ESPECIALISTA")
        .order("name", { ascending: true });

      if (!isMounted) return;

      if (!error && data && data.length > 0) {
        const cleanRows = data.filter(
          (row) => row.name && String(row.name).trim().length > 0
        );

        const mapped: SpecialistRow[] = cleanRows.map((row) => {
          const cleanName = String(row.name).trim();
          return {
            id: String(row.id),
            name: cleanName,
            shortTitle: getShortSpecialistTitle(cleanName),
            avatar_url: row.avatar_url ?? null,
            color: row.color ?? null,
            horario_semanal: safeParseSchedule(row.horario_semanal),
          };
        });

        if (mapped.length > 0) {
          setDbSpecialists(mapped);

          const quickListPayload = mapped.map((sp) => ({
            id: sp.id,
            name: sp.name,
            shortName: sp.shortTitle,
            avatar_url: sp.avatar_url ?? null,
            color: sp.color ?? null,
          })) as unknown as SpecialistQuickItem[];

          onSpecialistsLoadedRef.current?.(quickListPayload);
          return;
        }
      }

      if (Array.isArray(externalSpecialists) && externalSpecialists.length > 0) {
        const mapped: SpecialistRow[] = externalSpecialists
          .filter(
            (u) => !u.role || String(u.role).toUpperCase() === "ESPECIALISTA"
          )
          .map((u, index) => {
            const cleanName = String(u.name || "").trim();
            return {
              id: u.id ? String(u.id) : `ext-${index}`,
              name: cleanName,
              shortTitle: getShortSpecialistTitle(cleanName),
              avatar_url: u.avatar_url ?? null,
              color: u.color ?? null,
              horario_semanal: safeParseSchedule(u.horario_semanal),
            };
          });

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

  // 4. Consulta de bloqueos y novedades (`specialist_overrides`) para la semana actual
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

  const timeColWidth = isMobile
    ? MOBILE_TIME_COL_WIDTH
    : DESKTOP_TIME_COL_WIDTH;

  // Ancho base compacto para que quepan lunes-jueves en pantalla
  const compactMobileDayWidth = useMemo(() => {
    const usable = Math.max(260, viewportWidth - MOBILE_TIME_COL_WIDTH - 24);
    return Math.max(MIN_MOBILE_DAY_WIDTH, Math.floor(usable / 4));
  }, [viewportWidth]);

  const effectiveMobileDayWidth = mobileDayWidth ?? compactMobileDayWidth;
  const dayMinWidth = isMobile ? effectiveMobileDayWidth : DESKTOP_DAY_MIN_WIDTH;

  const handleSaveMobilePrefs = async () => {
    setSavingPrefs(true);
    setSavedFeedback(null);
    const userKey = resolveUserKeyFromStorage();
    const widthToSave = effectiveMobileDayWidth;

    try {
      window.localStorage.setItem(LOCAL_WIDTH_STORAGE_KEY, String(widthToSave));
      const { error } = await supabase.from("agenda_user_preferences").upsert(
        {
          user_key: userKey,
          mobile_slot_height: MOBILE_FIXED_SLOT_HEIGHT,
          mobile_day_min_width: widthToSave,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_key" }
      );
      setSavedFeedback(
        error ? "Guardado local" : "Guardado permanentemente"
      );
    } catch {
      setSavedFeedback("Guardado local");
    } finally {
      setSavingPrefs(false);
      setTimeout(() => setSavedFeedback(null), 2600);
    }
  };

  // 5. Desplazamiento horizontal entre Lunes-Jueves (block1) y Viernes-Domingo (block2)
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
      const targetLeft = Math.max(0, fridayEl.offsetLeft - timeColWidth);
      container.scrollTo({ left: targetLeft, behavior });
    }
  }, [weekBlock, weekStartStr, timeColWidth]);

  // Altura fija en móvil; en escritorio respeta modo disponibilidad o normal
  const slotHeight = isMobile
    ? MOBILE_FIXED_SLOT_HEIGHT
    : availabilityOnly
    ? SLOT_HEIGHT_COMPACT
    : SLOT_HEIGHT_NORMAL;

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

  // 6. Filtrado de especialistas activas según `specialistFilter`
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

  const isSpecialistHighlighted = (sp: SpecialistRow): boolean => {
    if (!highlightedSpecToken) return false;
    if (String(sp.id) === highlightedSpecToken) return true;
    return normalizeText(sp.name) === normalizeText(highlightedSpecToken);
  };

  const gridTemplateColumns = `${timeColWidth}px repeat(${days.length}, minmax(${dayMinWidth}px, 1fr))`;

  return (
    <div className="w-full space-y-2 font-sans antialiased">
      {/* BARRA DE AJUSTE HORIZONTAL PARA MÓVIL */}
      {isMobile && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <button
            type="button"
            onClick={() => setShowMobileControls((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 px-3 py-1.5 text-[11px] font-bold text-gray-700 dark:text-gray-200"
          >
            <SlidersHorizontal size={13} className="text-rose-500" />
            Modificar ancho ({effectiveMobileDayWidth}%)
          </button>

          {savedFeedback && (
            <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
              <Check size={12} />
              {savedFeedback}
            </span>
          )}
        </div>
      )}

      {isMobile && showMobileControls && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-gray-200 dark:border-gray-800 bg-gray-50 dark:bg-gray-900 p-2.5 text-xs">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                setMobileDayWidth((w) =>
                  Math.max(
                    MIN_MOBILE_DAY_WIDTH,
                    (w ?? compactMobileDayWidth) - WIDTH_STEP
                  )
                )
              }
              className="rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 p-1.5"
              title="Hacer columnas más angostas (lunes-jueves)"
            >
              <Minus size={13} />
            </button>
            <span className="min-w-[54px] text-center font-mono text-[11px] font-bold">
              {effectiveMobileDayWidth}px
            </span>
            <button
              type="button"
              onClick={() =>
                setMobileDayWidth((w) =>
                  Math.min(
                    MAX_MOBILE_DAY_WIDTH,
                    (w ?? compactMobileDayWidth) + WIDTH_STEP
                  )
                )
              }
              className="rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 p-1.5"
              title="Ensanchar columnas horizontalmente"
            >
              <Plus size={13} />
            </button>
            <button
              type="button"
              onClick={() => setMobileDayWidth(null)}
              className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-1.5 text-gray-500"
              title="Restablecer a lunes-jueves"
            >
              <RotateCcw size={13} />
            </button>
          </div>

          <button
            type="button"
            disabled={savingPrefs}
            onClick={handleSaveMobilePrefs}
            className="inline-flex items-center gap-1.5 rounded-xl bg-rose-500 hover:bg-rose-600 px-3 py-1.5 text-[11px] font-bold text-white disabled:opacity-60"
          >
            {savingPrefs ? (
              <Loader2 size={13} className="animate-spin" />
            ) : (
              <Save size={13} />
            )}
            Guardar
          </button>
        </div>
      )}

      <div
        ref={scrollContainerRef}
        className="w-full overflow-x-auto pb-4 scroll-smooth"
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
                  {/* Nombre y número del día */}
                  <div className="flex flex-row items-center justify-center gap-1.5 py-2 border-b border-gray-200 dark:border-gray-700">
                    <span className="text-[10px] sm:text-xs font-bold uppercase text-gray-600 dark:text-gray-400 truncate">
                      {format(day, isMobile ? "EEE" : "EEEE", { locale: es })}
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

                  {/* Subcolumnas dinámicas de Especialistas desde app_users */}
                  <div
                    className="grid flex-1 w-full"
                    style={{
                      gridTemplateColumns: `repeat(${safeSpecialistCount}, minmax(0, 1fr))`,
                    }}
                  >
                    {activeSpecialists.map((sp) => {
                      const highlighted = isSpecialistHighlighted(sp);
                      return (
                        <div
                          key={sp.id}
                          title={sp.name}
                          className={`flex items-center justify-center px-1 border-r last:border-r-0 border-gray-200 dark:border-gray-700 text-[9px] sm:text-[10px] font-bold truncate transition-colors duration-300 ${
                            highlighted
                              ? "bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300"
                              : "text-gray-500 bg-white dark:bg-gray-800/50 dark:text-gray-300"
                          }`}
                        >
                          {isMobile ? sp.shortTitle.slice(0, 3) : sp.shortTitle}
                        </div>
                      );
                    })}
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
            {/* Columna lateral de horas fija al deslizar */}
            <div className="sticky left-0 z-20 border-r border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-950 shadow-[2px_0_6px_rgba(0,0,0,0.04)]">
              <div className="relative" style={{ height: totalHeight }}>
                {hours.map((h, i) => (
                  <div
                    key={i}
                    style={{ height: slotHeight }}
                    className="flex items-start justify-end pr-2 pt-1 text-[10px] sm:text-xs font-medium text-gray-400 dark:text-gray-500 tabular-nums"
                  >
                    {format(
                      new Date(0, 0, 0, Math.floor(h), (h % 1) * 60),
                      isMobile ? "H:mm" : "h:mm a"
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
                        const highlighted = isSpecialistHighlighted(sp);
                        const spBlockingAppts = activeBlockingAppts.filter(
                          (a) => normalizeText(a.raw?.especialista) === spNorm
                        );

                        return (
                          <div
                            key={sp.id}
                            className={`border-r border-gray-200/50 dark:border-gray-700/50 last:border-r-0 transition-colors duration-300 ${
                              highlighted
                                ? "bg-rose-50/35 dark:bg-rose-950/15"
                                : ""
                            }`}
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

                              const overrideBlock = getSlotOverrideBlock({
                                overrides,
                                specialist: sp,
                                dateStr: dayDateStr,
                                slotStartMin: startMinutesOfDay,
                                slotEndMin: endMinutesOfDay,
                                activeSedes: effectiveSedes,
                              });

                              if (!availabilityOnly) {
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
                                      className={`bg-gray-100/60 dark:bg-gray-900/60 transition-colors ${
                                        onCreateFromSlot
                                          ? "cursor-pointer hover:bg-rose-50/50 dark:hover:bg-rose-950/20"
                                          : ""
                                      }`}
                                    />
                                  );
                                }

                                return (
                                  <div
                                    key={idx}
                                    className={`transition-colors ${
                                      onCreateFromSlot
                                        ? "cursor-pointer hover:bg-rose-50/50 dark:hover:bg-rose-950/20"
                                        : ""
                                    }`}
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

                              // MODO DISPONIBILIDAD
                              const isOccupiedByActiveAppt =
                                spBlockingAppts.some(
                                  (appt) =>
                                    slotStart < appt.end && appt.start < slotEnd
                                );

                              const isOpenInSchedule = isWithinSpecialistSchedule(
                                sp.horario_semanal || null,
                                day,
                                startMinutesOfDay
                              );

                              const isSlotFree =
                                !isOccupiedByActiveAppt &&
                                isOpenInSchedule &&
                                !overrideBlock;

                              if (!isSlotFree) {
                                let label = "—";
                                if (overrideBlock) {
                                  label =
                                    normalizeText(overrideBlock.type) ===
                                    "blocked"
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
                                  className={`p-0.5 group flex items-center justify-center ${
                                    onCreateFromSlot ? "cursor-pointer" : ""
                                  }`}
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
                          .filter(
                            (a) => appt.start < a.end && a.start < appt.end
                          )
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
    </div>
  );
}