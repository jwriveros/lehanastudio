"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import { supabase } from "@/lib/supabaseClient";
import { useSessionStore } from "@/lib/sessionStore";
import { useUIStore } from "@/lib/uiStore";
import ReservationDrawer from "@/components/reservations/ReservationDrawer";
import { 
  Loader2, Calendar as CalendarIcon,
  TrendingUp, CheckCircle2, Clock, Filter, Sparkles, User,
  X, ChevronRight
} from "lucide-react";

import "react-date-range/dist/styles.css";
import "react-date-range/dist/theme/default.css";
import { DateRange, RangeKeyDict } from "react-date-range";
import { format } from "date-fns";
import { es } from "date-fns/locale";

/* =========================================================
   🔹 PÁGINA PRINCIPAL: MIS INFORMES (OPTIMIZADA MÓVIL + TODOS LOS ESTADOS)
========================================================= */
export default function MisInformes() {
  const { session } = useSessionStore();
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState({ totalPeriodo: 0, hoy: 0, totalCitas: 0, confirmadas: 0 });
  const [appointments, setAppointments] = useState<any[]>([]);
  const [activePeriod, setActivePeriod] = useState<'hoy' | 'semana' | 'mes' | 'custom'>('hoy');

  // 🌸 ESTADOS PARA REACT-DATE-RANGE UNIFICADO
  const [showCalendar, setShowCalendar] = useState(false);
  const calendarRef = useRef<HTMLDivElement>(null);

  const [dateRange, setDateRange] = useState([
    {
      startDate: new Date(),
      endDate: new Date(),
      key: "selection",
    },
  ]);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (calendarRef.current && !calendarRef.current.contains(event.target as Node)) {
        setShowCalendar(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleSelectRange = (ranges: RangeKeyDict) => {
    const selection = ranges.selection;
    setActivePeriod('custom');
    setDateRange([
      {
        startDate: selection.startDate || new Date(),
        endDate: selection.endDate || new Date(),
        key: "selection",
      },
    ]);
  };

  // ESTADOS DEL DRAWER LATERAL
  const isReservationDrawerOpen = useUIStore((state) => state.isReservationDrawerOpen);
  const closeReservationDrawer = useUIStore((state) => state.closeReservationDrawer);
  const openReservationDrawer = useUIStore((state) => state.openReservationDrawer);
  const [selectedAppointment, setSelectedAppointment] = useState<any | null>(null);

  // LÓGICA DE PERIODOS RÁPIDOS
  const setQuickPeriod = (period: 'hoy' | 'semana' | 'mes') => {
    setActivePeriod(period);
    const now = new Date();
    let start = new Date();
    let end = new Date();

    if (period === 'hoy') {
      start = new Date();
      end = new Date();
    } else if (period === 'semana') {
      const day = now.getDay();
      const diff = now.getDate() - day + (day === 0 ? -6 : 1);
      start = new Date(now.getFullYear(), now.getMonth(), diff);
      end = new Date(start);
      end.setDate(start.getDate() + 6);
    } else if (period === 'mes') {
      start = new Date(now.getFullYear(), now.getMonth(), 1);
      end = new Date(now.getFullYear(), now.getMonth() + 1, 0);
    }

    setDateRange([
      {
        startDate: start,
        endDate: end,
        key: "selection",
      },
    ]);
  };

  const formatTimeSafe = (dateStr: string) => {
    if (!dateStr) return "--:--";
    const parts = dateStr.split(/[ T]/);
    if (parts.length < 2) return "--:--";
    const [hours, minutes] = parts[1].split(':');
    let h = parseInt(hours, 10);
    const ampm = h >= 12 ? 'PM' : 'AM';
    h = h % 12;
    h = h ? h : 12;
    return `${h}:${minutes} ${ampm}`;
  };

  const parseLocalDate = (dateString: string) => {
    const [date, time = "00:00:00"] = dateString.split(/[ T]/);
    const [y, m, d] = date.split("-").map(Number);
    const [hh, mm, ss] = time.split(":").map(Number);
    return new Date(y, m - 1, d, hh, mm, ss || 0);
  };

  const handleRowClick = (cita: any) => {
    const start = parseLocalDate(cita.appointment_at);
    const duration = Number(cita.duration || 60);
    const end = new Date(start.getTime() + duration * 60000);

    setSelectedAppointment({
      id: String(cita.id),
      title: cita.servicio,
      start,
      end,
      bg_color: cita.bg_color,
      raw: { 
        ...cita, 
        appointment_at_local: start.toISOString()
      },
    });
    openReservationDrawer();
  };

  // 🎯 ESTILOS PARA TODOS LOS ESTADOS Y BANDERA DE TACHADO
  const getStatusStyles = (estadoStr: string) => {
    const normalize = estadoStr?.toLowerCase().trim();
    
    if (normalize === 'cita pagada') {
      return {
        label: "Pagada",
        isStrikethrough: false,
        classes: "bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900/30 font-extrabold"
      };
    }
    if (normalize === 'cita confirmada') {
      return {
        label: "Confirmada",
        isStrikethrough: false,
        classes: "bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-900/30 font-extrabold"
      };
    }
    if (normalize === 'nueva reserva creada') {
      return {
        label: "Nueva Reserva",
        isStrikethrough: false,
        classes: "bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 border border-amber-200 dark:border-amber-900/30 font-extrabold"
      };
    }
    if (normalize === 'cita cancelada') {
      return {
        label: "Cancelada",
        isStrikethrough: true, // 👈 Tachar nombre
        classes: "bg-zinc-100 dark:bg-zinc-800/80 text-zinc-500 dark:text-zinc-400 border border-zinc-200 dark:border-zinc-700 font-extrabold"
      };
    }
    if (normalize === 'no se presentó' || normalize === 'no se presento') {
      return {
        label: "No se presentó",
        isStrikethrough: true, // 👈 Tachar nombre
        classes: "bg-purple-50 dark:bg-purple-950/50 text-purple-600 dark:text-purple-400 border border-purple-200 dark:border-purple-900/30 font-extrabold"
      };
    }
    if (normalize === 'pago anulado') {
      return {
        label: "Pago anulado",
        isStrikethrough: false,
        classes: "bg-orange-50 dark:bg-orange-950/50 text-orange-600 dark:text-orange-400 border border-orange-200 dark:border-orange-900/30 font-extrabold"
      };
    }
    return {
      label: estadoStr || "Sin estado",
      isStrikethrough: false,
      classes: "bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400 font-bold"
    };
  };

  const fetchData = useCallback(async () => {
    if (!session) return;
    setLoading(true);

    const startStr = format(dateRange[0].startDate, "yyyy-MM-dd");
    const endStr = format(dateRange[0].endDate, "yyyy-MM-dd");

    try {
      // 🎯 INCLUIMOS TODOS LOS ESTADOS DEL SISTEMA
      const { data: citas } = await supabase
        .from('appointments')
        .select('*')
        .eq('especialista', session.name)
        .in('estado', [
          'Cita pagada',
          'Cita confirmada',
          'Nueva reserva creada',
          'Cita cancelada',
          'No se presentó',
          'Pago anulado',
        ])
        .gte('appointment_at', `${startStr} 00:00:00`)
        .lte('appointment_at', `${endStr} 23:59:59`)
        .order('appointment_at', { ascending: true });

      if (citas) {
        let totalP = 0, totalH = 0, countConf = 0;
        const currentToday = new Date().toLocaleDateString('en-CA');

        citas.forEach(cita => {
          const estadoNorm = cita.estado?.toLowerCase().trim();

          if (estadoNorm === 'cita pagada') {
            const porcentaje = session.excepciones_comision?.[cita.servicio] ?? session.comision_base ?? 40;
            const comisionFactor = porcentaje / 100;
            const valorReal = Number(cita.price_final ?? cita.price) || 0;
            const gananciaEfectiva = valorReal * comisionFactor;

            totalP += gananciaEfectiva;

            const fechaCitacorta = cita.appointment_at ? cita.appointment_at.split(/[ T]/)[0] : '';
            if (fechaCitacorta === currentToday) {
              totalH += gananciaEfectiva;
            }
          }

          if (estadoNorm === 'cita confirmada' || estadoNorm === 'nueva reserva creada') {
            countConf++;
          }
        });

        setStats({ totalPeriodo: totalP, hoy: totalH, totalCitas: citas.length, confirmadas: countConf });
        setAppointments(citas);
      }
    } finally { 
      setLoading(false); 
    }
  }, [session, dateRange]);

  useEffect(() => { fetchData(); }, [fetchData]);

  return (
    <main className="p-3.5 sm:p-6 md:p-8 max-w-7xl mx-auto space-y-5 sm:space-y-6 text-zinc-900 dark:text-zinc-100 font-sans antialiased animate-in fade-in duration-500">
      
      {/* ENCABEZADO RESPONSIVO */}
      <header className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 sm:gap-6 border-b border-zinc-200/80 dark:border-zinc-800/80 pb-5 sm:pb-6">
        <div className="space-y-1">
          <div className="flex items-center gap-1.5 text-rose-500">
            <Sparkles size={16} />
            <span className="text-[11px] sm:text-xs font-bold tracking-wider uppercase text-rose-500">
              Reporte de Comisiones
            </span>
          </div>
          <h1 className="text-2xl sm:text-3xl md:text-4xl font-extrabold tracking-tight text-zinc-900 dark:text-zinc-50">
            Mis Informes
          </h1>
          <p className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 flex flex-wrap items-center gap-1.5">
            <User size={13} className="text-rose-500 shrink-0" />
            <span>Especialista:</span>
            <span className="text-rose-500 font-extrabold">{session?.name}</span>
            <span className="text-zinc-400">({session?.comision_base || 40}% base)</span>
          </p>
        </div>

        {/* SELECTORES DE FECHA Y RANGOS RÁPIDOS (ADAPTADOS A MÓVIL) */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 sm:gap-3 w-full xl:w-auto">
          
          {/* BOTONES RÁPIDOS FULL WIDTH EN MÓVIL */}
          <div className="grid grid-cols-3 sm:flex bg-white dark:bg-zinc-900 rounded-2xl p-1 shadow-xs border border-zinc-200/80 dark:border-zinc-800">
            <button 
              type="button"
              onClick={() => setQuickPeriod('hoy')} 
              className={`px-3 sm:px-4 py-2 text-[10px] font-extrabold uppercase rounded-xl transition-all cursor-pointer ${
                activePeriod === 'hoy' ? 'bg-rose-500 text-white shadow-2xs' : 'hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-600 dark:text-zinc-300'
              }`}
            >
              Hoy
            </button>
            <button 
              type="button"
              onClick={() => setQuickPeriod('semana')} 
              className={`px-3 sm:px-4 py-2 text-[10px] font-extrabold uppercase rounded-xl transition-all cursor-pointer ${
                activePeriod === 'semana' ? 'bg-rose-500 text-white shadow-2xs' : 'hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-600 dark:text-zinc-300'
              }`}
            >
              Semana
            </button>
            <button 
              type="button"
              onClick={() => setQuickPeriod('mes')} 
              className={`px-3 sm:px-4 py-2 text-[10px] font-extrabold uppercase rounded-xl transition-all cursor-pointer ${
                activePeriod === 'mes' ? 'bg-rose-500 text-white shadow-2xs' : 'hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-600 dark:text-zinc-300'
              }`}
            >
              Mes
            </button>
          </div>

          {/* 🎯 SELECTOR DE CALENDARIO CON MODAL CENTRADO EN MÓVIL */}
          <div className="relative w-full sm:w-auto" ref={calendarRef}>
            <button
              type="button"
              onClick={() => setShowCalendar(!showCalendar)}
              className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl shadow-xs hover:border-rose-400 transition-all text-xs font-bold text-zinc-700 dark:text-zinc-200 cursor-pointer"
            >
              <CalendarIcon size={15} className="text-rose-500 shrink-0" />
              <span className="truncate">
                {format(dateRange[0].startDate, "dd MMM yyyy", { locale: es })} —{" "}
                {format(dateRange[0].endDate, "dd MMM yyyy", { locale: es })}
              </span>
            </button>

            {showCalendar && (
              <>
                {/* Backdrop oscuro solo en móvil para mejor enfoque */}
                <div 
                  className="fixed inset-0 bg-black/40 backdrop-blur-2xs z-40 sm:hidden" 
                  onClick={() => setShowCalendar(false)}
                />

                <div className="fixed inset-x-3 top-1/2 -translate-y-1/2 sm:translate-y-0 sm:inset-auto sm:absolute sm:top-12 sm:right-0 z-50 bg-white dark:bg-zinc-900 p-4 sm:p-5 rounded-3xl shadow-2xl border border-zinc-200 dark:border-zinc-800 animate-in fade-in zoom-in-95 duration-200 text-zinc-900 dark:text-zinc-100 max-w-[360px] mx-auto sm:max-w-none">
                  <div className="flex justify-between items-center mb-3 pb-2 border-b border-zinc-100 dark:border-zinc-800">
                    <span className="text-xs font-extrabold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider">
                      Seleccionar Rango
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowCalendar(false)}
                      className="p-1.5 rounded-xl text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                    >
                      <X size={16} />
                    </button>
                  </div>

                  <div className="overflow-x-auto rounded-2xl border border-zinc-100 dark:border-zinc-800 
                    [&_.rdrCalendarWrapper]:!bg-transparent 
                    [&_.rdrCalendarWrapper]:!w-full
                    [&_.rdrMonth]:!bg-transparent 
                    [&_.rdrMonth]:!w-full
                    [&_.rdrDayNumber]:!relative
                    [&_.rdrDayNumber]:!z-10
                    [&_.rdrDayNumber_span]:!relative
                    [&_.rdrDayNumber_span]:!z-10
                    [&_.rdrDayInRange]:!bg-rose-500/20 
                    [&_.rdrDayInRange_.rdrDayNumber_span]:!text-rose-600 
                    [&_.rdrSelected]:!bg-rose-500 
                    [&_.rdrSelected_.rdrDayNumber_span]:!text-white
                    [&_.rdrDayStartPreview]:!bg-rose-500 
                    [&_.rdrDayEndPreview]:!bg-rose-500 
                    [&_.rdrDayInPreview]:!bg-rose-500/20
                    [&_.rdrDay:hover_.rdrDayNumber_span]:!text-white
                    [&_.rdrDayHovered_.rdrDayNumber_span]:!text-white
                    [&_.rdrDayStartPreview~.rdrDayNumber_span]:!text-white
                    [&_.rdrDayEndPreview~.rdrDayNumber_span]:!text-white">
                    <DateRange
                      editableDateInputs={false}
                      onChange={handleSelectRange}
                      moveRangeOnFirstSelection={false}
                      ranges={dateRange}
                      locale={es}
                      rangeColors={["#ec7c8f"]}
                    />
                  </div>

                  <div className="mt-4 pt-3 border-t border-zinc-100 dark:border-zinc-800 flex justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        setShowCalendar(false);
                        fetchData();
                      }}
                      className="w-full sm:w-auto px-5 py-2.5 bg-gradient-to-r from-rose-500 to-pink-500 hover:from-rose-600 hover:to-pink-600 text-white font-bold text-xs rounded-xl shadow-md shadow-rose-500/20 transition-all cursor-pointer"
                    >
                      Aplicar Rango
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>

        </div>
      </header>

      {/* TARJETAS DE ESTADÍSTICAS (2 COLUMNAS COMPACTAS EN MÓVIL, 4 EN ESCRITORIO) */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <StatCard 
          title="Ganancia Período" 
          value={`$${stats.totalPeriodo.toLocaleString('es-CO')}`} 
          color="text-rose-500" 
          icon={<TrendingUp size={16}/>} 
        />
        <StatCard 
          title="Pagado Hoy" 
          value={`$${stats.hoy.toLocaleString('es-CO')}`} 
          color="text-emerald-600 dark:text-emerald-400" 
          icon={<CheckCircle2 size={16}/>} 
        />
        <StatCard 
          title="Citas en Lista" 
          value={stats.totalCitas} 
          color="text-zinc-900 dark:text-zinc-100" 
          icon={<CalendarIcon size={16}/>} 
        />
        <StatCard 
          title="Por Confirmar" 
          value={stats.confirmadas} 
          color="text-amber-600 dark:text-amber-400" 
          icon={<Clock size={16}/>} 
        />
      </section>

      {/* LISTADO DE CITAS: TARJETAS EN MÓVIL + TABLA EN ESCRITORIO */}
      <section className="bg-white dark:bg-zinc-900/90 rounded-3xl border border-zinc-200/80 dark:border-zinc-800 shadow-xs overflow-hidden">
        {loading ? (
          <div className="p-16 sm:p-24 flex flex-col items-center justify-center gap-3">
            <Loader2 className="animate-spin text-rose-500" size={32} />
            <span className="text-xs font-bold text-zinc-400">Calculando comisiones...</span>
          </div>
        ) : appointments.length === 0 ? (
          <div className="p-16 sm:p-20 text-center flex flex-col items-center gap-3">
            <div className="w-14 h-14 bg-rose-50 dark:bg-rose-950/40 text-rose-500 rounded-2xl flex items-center justify-center">
              <Filter size={22}/>
            </div>
            <p className="text-zinc-500 dark:text-zinc-400 text-xs font-semibold">
              No hay citas registradas para este rango de fechas.
            </p>
          </div>
        ) : (
          <>
            {/* 📱 VISTA MÓVIL (TARJETAS SIN SCROLL HORIZONTAL) */}
            <div className="divide-y divide-zinc-100 dark:divide-zinc-800/80 md:hidden">
              {appointments.map((cita) => {
                const badge = getStatusStyles(cita.estado);
                const esPagada = cita.estado?.toLowerCase().trim() === 'cita pagada';
                const porcentaje = session?.excepciones_comision?.[cita.servicio] ?? session?.comision_base ?? 40;
                const valorReal = Number(cita.price_final ?? cita.price) || 0;
                const gananciaCalculada = valorReal * (porcentaje / 100);

                return (
                  <div
                    key={cita.id}
                    onClick={() => handleRowClick(cita)}
                    className="p-4 active:bg-rose-50/60 dark:active:bg-rose-950/20 transition-colors cursor-pointer flex items-center justify-between gap-3"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      {/* Fecha compacta */}
                      <div className="w-10 h-11 rounded-2xl bg-rose-50 dark:bg-rose-950/40 text-rose-500 font-extrabold flex flex-col items-center justify-center shrink-0 mt-0.5">
                        <span className="text-xs leading-none">{cita.appointment_at.split(/[- T]/)[2]}</span>
                        <span className="text-[8px] uppercase mt-0.5">
                          {new Date(cita.appointment_at.replace(' ', 'T')).toLocaleString('es-CO', { month: 'short' })}
                        </span>
                      </div>

                      {/* Datos de la clienta */}
                      <div className="min-w-0 space-y-1">
                        <p className={`text-xs font-extrabold uppercase truncate ${
                          badge.isStrikethrough 
                            ? 'line-through text-zinc-400 dark:text-zinc-500' 
                            : 'text-zinc-900 dark:text-zinc-100'
                        }`}>
                          {cita.cliente}
                        </p>
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400 font-medium truncate">
                          {cita.servicio}
                        </p>
                        <div className="flex flex-wrap items-center gap-2 pt-0.5">
                          <span className="text-[10px] font-bold text-zinc-500 flex items-center gap-1">
                            <Clock size={11} className="text-zinc-400" />
                            {formatTimeSafe(cita.appointment_at)}
                          </span>
                          <span className={`px-2 py-0.5 rounded-full text-[9px] uppercase tracking-wider ${badge.classes}`}>
                            {badge.label}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Ganancia + Flecha */}
                    <div className="flex items-center gap-1.5 shrink-0">
                      <div className="text-right">
                        <span className={`text-xs font-black block ${esPagada ? 'text-rose-500' : 'text-zinc-400'}`}>
                          {esPagada ? `+$${gananciaCalculada.toLocaleString('es-CO')}` : '$0'}
                        </span>
                        <span className="text-[9px] font-bold text-zinc-400 uppercase">COP</span>
                      </div>
                      <ChevronRight size={15} className="text-zinc-300 dark:text-zinc-600" />
                    </div>
                  </div>
                );
              })}
            </div>

            {/* 💻 VISTA ESCRITORIO (TABLA CLÁSICA) */}
            <div className="hidden md:block overflow-x-auto min-h-[420px]">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-zinc-50/80 dark:bg-zinc-800/40 text-[11px] font-bold text-zinc-400 border-b border-zinc-100 dark:border-zinc-800 uppercase tracking-wider">
                    <th className="px-6 py-4">Fecha / Hora</th>
                    <th className="px-6 py-4">Cliente & Servicio</th>
                    <th className="px-6 py-4 text-center">Estado</th>
                    <th className="px-6 py-4 text-right">Tu Ganancia</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/60 text-xs">
                  {appointments.map((cita) => {
                    const badge = getStatusStyles(cita.estado);
                    const esPagada = cita.estado?.toLowerCase().trim() === 'cita pagada';

                    const porcentaje = session?.excepciones_comision?.[cita.servicio] ?? session?.comision_base ?? 40;
                    const valorReal = Number(cita.price_final ?? cita.price) || 0;
                    const gananciaCalculada = valorReal * (porcentaje / 100);

                    return (
                      <tr 
                        key={cita.id} 
                        onClick={() => handleRowClick(cita)}
                        className="group cursor-pointer hover:bg-rose-50/40 dark:hover:bg-rose-950/20 transition-all duration-200"
                      >
                        <td className="px-6 py-4">
                          <div className="flex items-center gap-3">
                            <div className="w-9 h-9 rounded-2xl bg-rose-50 dark:bg-rose-950/40 text-rose-500 font-extrabold flex flex-col items-center justify-center shrink-0">
                              <span className="text-xs">{cita.appointment_at.split(/[- T]/)[2]}</span>
                              <span className="text-[8px] uppercase">
                                {new Date(cita.appointment_at.replace(' ', 'T')).toLocaleString('es-CO', { month: 'short' })}
                              </span>
                            </div>
                            <span className="text-xs font-bold text-zinc-600 dark:text-zinc-300 flex items-center gap-1">
                              <Clock size={12} className="text-zinc-400" /> {formatTimeSafe(cita.appointment_at)} 
                            </span>
                          </div>
                        </td>

                        <td className="px-6 py-4">
                          <div className="flex flex-col">
                            <span className={`text-xs font-bold transition-colors uppercase ${
                              badge.isStrikethrough
                                ? 'line-through text-zinc-400 dark:text-zinc-500'
                                : 'text-zinc-900 dark:text-zinc-100 group-hover:text-rose-500'
                            }`}>
                              {cita.cliente}
                            </span>
                            <span className="text-[11px] text-zinc-400 font-medium">
                              {cita.servicio}
                            </span>
                          </div>
                        </td>

                        <td className="px-6 py-4 text-center">
                          <span className={`px-3 py-1 rounded-full text-[10px] uppercase tracking-wider ${badge.classes}`}>
                            {badge.label}
                          </span>
                        </td>

                        <td className="px-6 py-4 text-right font-extrabold">
                          <span className={esPagada ? 'text-rose-500 text-sm' : 'text-zinc-400'}>
                            {esPagada ? `+$${gananciaCalculada.toLocaleString('es-CO')} COP` : '$0 COP'}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {/* DRAWER LATERAL DE CITAS */}
      <ReservationDrawer
        isOpen={isReservationDrawerOpen}
        onClose={() => { closeReservationDrawer(); setSelectedAppointment(null); }}
        appointmentData={selectedAppointment}
        onSuccess={fetchData}
      />
    </main>
  );
}

function StatCard({ title, value, color, icon }: any) {
  return (
    <div className="bg-white dark:bg-zinc-900/90 p-3.5 sm:p-5 rounded-3xl border border-zinc-200/80 dark:border-zinc-800 shadow-xs space-y-1.5 sm:space-y-2">
      <div className="flex items-center justify-between gap-1">
        <p className="text-[9px] sm:text-[10px] font-black text-zinc-400 uppercase tracking-wider truncate">{title}</p>
        <div className="p-1.5 sm:p-2 bg-rose-500/10 text-rose-500 rounded-xl border border-rose-500/20 shrink-0">{icon}</div>
      </div>
      <p className={`text-lg sm:text-2xl font-extrabold tracking-tight truncate ${color}`}>{value}</p>
    </div>
  );
}