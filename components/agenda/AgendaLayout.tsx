"use client";

import { useEffect, useMemo, useState, useCallback, useRef } from "react";
import { supabase } from "@/lib/supabaseClient";

import AgendaShell from "./AgendaShell";
import { AgendaHeader, type SpecialistQuickItem } from "./AgendaHeader";

import WeeklyAgendaGrid from "./WeeklyAgendaGrid";
import MonthlyAgendaGrid from "./MonthlyAgendaGrid";
import DailyAgendaGrid from "./DailyAgendaGrid";
import ReservationDrawer from "@/components/reservations/ReservationDrawer";
import { useUIStore } from "@/lib/uiStore";
import { CalendarAppointment, AgendaAppointmentDB } from "./types";
import { Loader2 } from "lucide-react";

/* =========================================================
   🔹 FUNCIONES AUXILIARES DE FECHAS
========================================================= */
function parseLocalDate(dateString: string) {
  const [date, time = "00:00:00"] = dateString.split("T");
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm, ss] = time.split(":").map(Number);
  return new Date(y, m - 1, d, hh, mm, ss || 0);
}

function startOfDay(d: Date) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0);
}

function startOfWeek(d: Date) {
  const date = new Date(d);
  const day = (date.getDay() + 6) % 7;
  date.setDate(date.getDate() - day);
  return startOfDay(date);
}

function startOfMonth(d: Date) {
  return new Date(d.getFullYear(), d.getMonth(), 1, 0, 0, 0);
}

function normalizeLocalDate(d: Date) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12, 0, 0);
}

function toLocalDateTimeString(d: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ` +
    `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
  );
}

function getBlockForDate(date: Date): "block1" | "block2" {
  const day = date.getDay();
  return day === 0 || day >= 5 ? "block2" : "block1";
}

/* =========================================================
   🔹 COMPONENTE PRINCIPAL
========================================================= */
export default function AgendaLayout() {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [appointments, setAppointments] = useState<AgendaAppointmentDB[]>([]);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState<"day" | "week" | "month">("week");
  const [currentDate, setCurrentDate] = useState(normalizeLocalDate(new Date()));

  // Detecta el bloque inicial según la fecha de hoy
  const [weekBlock, setWeekBlock] = useState<"block1" | "block2">(() =>
    getBlockForDate(normalizeLocalDate(new Date()))
  );

  // Modo Disponibilidad: oculta citas ocupadas y muestra solo huecos libres compactados
  const [availabilityOnly, setAvailabilityOnly] = useState(false);

  const calendarRef = useRef<any>(null);
  const [statusFilter, setStatusFilter] = useState<string[]>([]);
  const [specialistFilter, setSpecialistFilter] = useState<string[]>([]);
  const [serviceFilter, setServiceFilter] = useState<string[]>([]);
  const [locationFilter, setLocationFilter] = useState<string[]>([]);

  // Estado puente para botones rápidos de especialistas en AgendaHeader <-> WeeklyAgendaGrid
  const [specialistsQuickList, setSpecialistsQuickList] = useState<SpecialistQuickItem[]>([]);
  const [activeSpecialistJump, setActiveSpecialistJump] = useState<string>("all");
  const [jumpTick, setJumpTick] = useState<number>(0);

  const isReservationDrawerOpen = useUIStore((state) => state.isReservationDrawerOpen);
  const closeReservationDrawer = useUIStore((state) => state.closeReservationDrawer);
  const openReservationDrawer = useUIStore((state) => state.openReservationDrawer);
  const [editingAppointment, setEditingAppointment] = useState<CalendarAppointment | null>(null);

  const [isAuthorized, setIsAuthorized] = useState(false);

  const toggleSidebar = () => setSidebarCollapsed((v) => !v);

  const handleToggleAvailability = useCallback(() => {
    setAvailabilityOnly((prev) => !prev);
  }, []);

  const handleJumpToSpecialist = useCallback((specialistId: string) => {
    setActiveSpecialistJump(specialistId);
    setJumpTick((prev) => prev + 1);
  }, []);

  useEffect(() => {
    setWeekBlock(getBlockForDate(currentDate));
  }, [currentDate]);

  /* SCANNER DE SEGURIDAD DIRECTO DEL LOCALSTORAGE */
  useEffect(() => {
    if (typeof window === "undefined") return;

    const verificarPermisosAgenda = () => {
      const emailObjetivo = "lesliegutierrezpmu@gmail.com";
      let accesoConcedido = false;

      try {
        for (let i = 0; i < localStorage.length; i++) {
          const llave = localStorage.key(i);
          if (!llave) continue;

          const contenido = localStorage.getItem(llave);
          if (!contenido) continue;

          try {
            const jsonParseado = JSON.parse(contenido);
            if (jsonParseado?.state?.session?.email?.toLowerCase().trim() === emailObjetivo) {
              accesoConcedido = true;
              break;
            }
            if (jsonParseado?.user?.email?.toLowerCase().trim() === emailObjetivo) {
              accesoConcedido = true;
              break;
            }
          } catch (e) {}

          if (contenido.toLowerCase().includes(emailObjetivo)) {
            accesoConcedido = true;
            break;
          }
        }
      } catch (error) {
        console.error("Error leyendo LocalStorage en AgendaLayout:", error);
      }

      setIsAuthorized(accesoConcedido);
    };

    verificarPermisosAgenda();
  }, []);

  const handleDateChange = (date: Date) => {
    setCurrentDate(date);
    if (calendarRef.current) {
      const calendarApi = calendarRef.current.getApi();
      calendarApi.gotoDate(date);
    }
  };

  /* =========================================================
     FETCH DE CITAS DESDE SUPABASE
  ========================================================= */
  const fetchAppointments = useCallback(async () => {
    setLoading(true);
    let from: Date;
    let to: Date;

    if (viewMode === "day") {
      from = startOfDay(currentDate);
      to = new Date(from.getTime() + 86400000);
    } else if (viewMode === "week") {
      from = startOfWeek(currentDate);
      to = new Date(from.getTime() + 86400000 * 7);
    } else {
      from = startOfMonth(currentDate);
      to = new Date(from.getFullYear(), from.getMonth() + 1, 1);
    }

    const { data, error } = await supabase
      .from("appointments")
      .select(
        "id, cliente, celular, servicio, especialista, appointment_at, estado, sede, bg_color, duration, price, appointment_id"
      )
      .gte("appointment_at", toLocalDateTimeString(from))
      .lt("appointment_at", toLocalDateTimeString(to))
      .order("appointment_at", { ascending: true });

    setAppointments(error ? [] : (data as any) ?? []);
    setLoading(false);
  }, [currentDate, viewMode]);

  useEffect(() => {
    fetchAppointments();
  }, [fetchAppointments]);

  /* =========================================================
     MANEJADORES DE EVENTOS
  ========================================================= */
  const handleViewAppointment = (appointment: CalendarAppointment) => {
    setEditingAppointment(appointment);
    openReservationDrawer();
  };

  const handleCreateFromSlot = ({
    especialista,
    start,
  }: {
    especialista: string;
    start: Date;
  }) => {
    setEditingAppointment({
      id: "new",
      title: "",
      start,
      end: new Date(start.getTime() + 60 * 60000),
      raw: {
        especialista,
        appointment_at_local: start,
      },
    });
    openReservationDrawer();
  };

  /* =========================================================
     MAPEADO Y FILTRADO DE CITAS
  ========================================================= */
  const calendarAppointments = useMemo(() => {
    const groupTotals: Record<string, number> = {};
    appointments.forEach((a) => {
      if (a.appointment_id) {
        groupTotals[a.appointment_id] = (groupTotals[a.appointment_id] || 0) + Number(a.price || 0);
      }
    });

    return appointments
      .filter((a) => {
        const locationMatch = locationFilter.length === 0 || locationFilter.includes(a.sede);
        const statusMatch = statusFilter.length === 0 || statusFilter.includes(a.estado);
        const specialistMatch = specialistFilter.length === 0 || specialistFilter.includes(a.especialista);
        const serviceMatch = serviceFilter.length === 0 || serviceFilter.includes(a.servicio);
        return locationMatch && statusMatch && specialistMatch && serviceMatch;
      })
      .map((a) => {
        const start = parseLocalDate(a.appointment_at);
        const end = new Date(start.getTime() + Number(a.duration || 60) * 60000);

        const totalCalculado = a.appointment_id ? groupTotals[a.appointment_id] : Number(a.price || 0);

        return {
          id: String(a.id),
          title: a.servicio,
          start,
          end,
          bg_color: a.bg_color,
          raw: {
            ...a,
            appointment_at_local: start.toISOString(),
            groupTotal: totalCalculado,
          },
        };
      });
  }, [appointments, locationFilter, statusFilter, specialistFilter, serviceFilter]);

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-zinc-50/50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 font-sans antialiased">
      <AgendaShell
        header={
          <AgendaHeader
            currentDate={currentDate}
            onToday={() => setCurrentDate(normalizeLocalDate(new Date()))}
            onPrev={() =>
              setCurrentDate((d) =>
                normalizeLocalDate(new Date(d.getTime() - 86400000 * (viewMode === "week" ? 7 : 1)))
              )
            }
            onNext={() =>
              setCurrentDate((d) =>
                normalizeLocalDate(new Date(d.getTime() + 86400000 * (viewMode === "week" ? 7 : 1)))
              )
            }
            view={viewMode}
            setView={setViewMode}
            weekBlock={weekBlock}
            setWeekBlock={setWeekBlock}
            locationFilter={locationFilter}
            setLocationFilter={setLocationFilter}
            statusFilter={statusFilter}
            setStatusFilter={setStatusFilter}
            specialistFilter={specialistFilter}
            setSpecialistFilter={setSpecialistFilter}
            serviceFilter={serviceFilter}
            setServiceFilter={setServiceFilter}
            onDateChange={handleDateChange}
            specialistsQuickList={specialistsQuickList}
            activeSpecialistJump={activeSpecialistJump}
            onJumpToSpecialist={handleJumpToSpecialist}
            availabilityOnly={availabilityOnly}
            onToggleAvailability={handleToggleAvailability}
          />
        }
        agenda={
          loading ? (
            <div className="flex h-full w-full items-center justify-center p-20 flex-col gap-3">
              <Loader2 size={32} className="animate-spin text-rose-500" />
              <span className="text-xs font-bold text-zinc-400">Actualizando agenda...</span>
            </div>
          ) : (
            <div className="h-full w-full">
              {viewMode === "day" ? (
                <DailyAgendaGrid
                  appointments={calendarAppointments}
                  currentDate={currentDate}
                  onViewDetails={handleViewAppointment}
                  onCreateFromSlot={isAuthorized ? handleCreateFromSlot : undefined}
                />
              ) : viewMode === "month" ? (
                <MonthlyAgendaGrid appointments={calendarAppointments} currentDate={currentDate} />
              ) : (
                <WeeklyAgendaGrid
                  appointments={calendarAppointments}
                  currentDate={currentDate}
                  onViewDetails={handleViewAppointment}
                  onCreateFromSlot={isAuthorized ? handleCreateFromSlot : undefined}
                  specialistFilter={specialistFilter}
                  weekBlock={weekBlock}
                  onSpecialistsLoaded={setSpecialistsQuickList}
                  jumpToSpecialistId={activeSpecialistJump}
                  jumpTick={jumpTick}
                  availabilityOnly={availabilityOnly}
                />
              )}
            </div>
          )
        }
      />

      <ReservationDrawer
        isOpen={isReservationDrawerOpen}
        onClose={() => {
          closeReservationDrawer();
          setEditingAppointment(null);
        }}
        appointmentData={editingAppointment}
        onSuccess={fetchAppointments}
      />
    </div>
  );
}