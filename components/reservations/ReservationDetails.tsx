"use client";

import React, { useState, useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabaseClient";
import { useUIStore } from "@/lib/uiStore";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import FichaTecnicaEditor from "./FichaTecnicaEditor";

import CustomDialog from "@/components/ui/CustomDIalog";
import {
  User,
  Scissors,
  Calendar,
  Clock,
  Edit,
  Trash2,
  Building,
  DollarSign,
  Ban,
  Undo2,
  ArrowLeft,
  History,
  Loader2,
  Sparkles,
  ChevronDown,
  CheckSquare,
} from "lucide-react";

interface ReservationDetailsProps {
  appointmentData: any | null;
  onEdit: (services?: any[]) => void;
  onSuccess?: () => void;
}

/* =========================================================
   🔹 HELPER: EXTRAER FECHA EXACTA "YYYY-MM-DD" SIN DESFASE UTC
========================================================= */
function extractDatePart(rawDateStr?: string, fallbackDate?: Date | string): string {
  if (rawDateStr) {
    const match = String(rawDateStr).match(/^(\d{4}-\d{2}-\d{2})/);
    if (match) return match[1];
  }
  const d = fallbackDate ? new Date(fallbackDate) : new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/* =========================================================
   🔹 HELPER: FORMATEAR HORA DE CADA SERVICIO INDIVIDUAL
========================================================= */
function formatServiceTime(rawDateStr?: string): string {
  if (!rawDateStr) return "";
  const match = String(rawDateStr).match(/[T ](\d{2}):(\d{2})/);
  if (!match) return "";
  const hours24 = parseInt(match[1], 10);
  const mins = match[2];
  const period = hours24 >= 12 ? "PM" : "AM";
  const hours12 = hours24 % 12 || 12;
  return `${hours12}:${mins} ${period}`;
}

/* =========================================================
   🔹 HELPER: ESTILOS VISUALES DE ESTADO POR SERVICIO
========================================================= */
const INACTIVE_STATUSES = ["cita cancelada", "no se presentó", "pago anulado"];

function getServiceBadgeInfo(estado?: string): { label: string; classes: string } {
  const st = (estado || "Nueva reserva creada").trim().toLowerCase();
  if (st === "cita pagada") {
    return {
      label: "Pagada",
      classes:
        "bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800/60",
    };
  }
  if (st === "cita confirmada") {
    return {
      label: "Confirmada",
      classes:
        "bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 border-rose-200 dark:border-rose-800/60",
    };
  }
  if (st === "cita cancelada") {
    return {
      label: "Cancelada",
      classes:
        "bg-zinc-100 dark:bg-zinc-800 text-zinc-500 dark:text-zinc-400 border-zinc-200 dark:border-zinc-700",
    };
  }
  if (st === "no se presentó") {
    return {
      label: "No asistió",
      classes:
        "bg-purple-50 dark:bg-purple-950/50 text-purple-600 dark:text-purple-400 border-purple-200 dark:border-purple-800/60",
    };
  }
  if (st === "pago anulado") {
    return {
      label: "Pago anulado",
      classes:
        "bg-orange-50 dark:bg-orange-950/50 text-orange-600 dark:text-orange-400 border-orange-200 dark:border-orange-800/60",
    };
  }
  return {
    label: "Pendiente",
    classes:
      "bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400 border-amber-200 dark:border-amber-800/60",
  };
}

export default function ReservationDetails({
  appointmentData,
  onEdit,
  onSuccess,
}: ReservationDetailsProps) {
  const router = useRouter();
  const closeReservationDrawer = useUIStore((s) => s.closeReservationDrawer);
  const [associatedServices, setAssociatedServices] = useState<any[]>([]);
  const [selectedServiceIds, setSelectedServiceIds] = useState<number[]>([]);
  const [isEditingPrices, setIsEditingPrices] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [loadingServices, setLoadingServices] = useState(false);

  const [showHistory, setShowHistory] = useState(false);
  const [isAuthorized, setIsAuthorized] = useState(false);
  const [showCancelMenu, setShowCancelMenu] = useState(false);
  const [sendCancellationWhatsapp, setSendCancellationWhatsapp] = useState(true);

  const [pendingStatusChange, setPendingStatusChange] = useState<{
    targetStatus: string;
    ids: number[];
    countText: string;
  } | null>(null);

  const [dialog, setDialog] = useState<{
    isOpen: boolean;
    type: "alert" | "confirm";
    variant?: "danger" | "warning" | "info" | "success";
    title: string;
    message: string;
    onConfirm?: () => void;
  }>({
    isOpen: false,
    type: "alert",
    title: "",
    message: "",
  });

  const showAlert = (
    title: string,
    message: string,
    variant: "danger" | "warning" | "info" | "success" = "danger"
  ) => {
    setDialog({ isOpen: true, type: "alert", variant, title, message });
  };

  const showConfirm = (
    title: string,
    message: string,
    onConfirm: () => void,
    variant: "danger" | "warning" | "info" | "success" = "warning"
  ) => {
    setDialog({ isOpen: true, type: "confirm", variant, title, message, onConfirm });
  };

  const data = appointmentData?.raw || {};

  /* VERIFICACIÓN DE PERMISOS DE USUARIO */
  useEffect(() => {
    if (typeof window === "undefined") return;

    const verificarPermisosLocalStorage = () => {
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
            if (
              jsonParseado?.state?.session?.email?.toLowerCase().trim() === emailObjetivo ||
              jsonParseado?.user?.email?.toLowerCase().trim() === emailObjetivo
            ) {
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
        console.error("Error leyendo permisos en localStorage:", error);
      }

      setIsAuthorized(accesoConcedido);
    };

    verificarPermisosLocalStorage();
  }, [appointmentData]);

  const toggleSelectService = (id: number) => {
    setSelectedServiceIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleSelectAll = () => {
    if (selectedServiceIds.length === associatedServices.length) {
      setSelectedServiceIds([]);
    } else {
      setSelectedServiceIds(associatedServices.map((s) => s.id));
    }
  };

  /* =========================================================
     🌸 CARGA DE SERVICIOS CONSOLIDADOS + SELECCIÓN INICIAL INTELIGENTE
  ========================================================= */
  useEffect(() => {
    let isMounted = true;

    async function fetchAllCustomerServices() {
      if (!appointmentData?.id) return;

      setLoadingServices(true);
      try {
        const datePart = extractDatePart(data?.appointment_at, appointmentData.start);
        const startOfDay = `${datePart} 00:00:00`;
        const endOfDay = `${datePart} 23:59:59`;

        const cleanPhone = String(data?.celular ?? "").replace(/\D/g, "");
        const nombreCliente = data?.cliente;
        const groupId = data?.appointment_id;

        const mergedMap = new Map<number, any>();

        if (cleanPhone) {
          const { data: byPhone, error: phoneErr } = await supabase
            .from("appointments")
            .select("*")
            .eq("celular", cleanPhone)
            .gte("appointment_at", startOfDay)
            .lte("appointment_at", endOfDay)
            .order("appointment_at", { ascending: true });

          if (phoneErr) throw phoneErr;
          (byPhone || []).forEach((row) => mergedMap.set(Number(row.id), row));
        }

        if (groupId) {
          const { data: byGroup, error: groupErr } = await supabase
            .from("appointments")
            .select("*")
            .eq("appointment_id", groupId)
            .gte("appointment_at", startOfDay)
            .lte("appointment_at", endOfDay)
            .order("appointment_at", { ascending: true });

          if (groupErr) throw groupErr;
          (byGroup || []).forEach((row) => mergedMap.set(Number(row.id), row));
        }

        if (mergedMap.size === 0) {
          let fallbackQuery = supabase.from("appointments").select("*");
          if (nombreCliente) {
            fallbackQuery = fallbackQuery
              .eq("cliente", nombreCliente)
              .gte("appointment_at", startOfDay)
              .lte("appointment_at", endOfDay);
          } else {
            fallbackQuery = fallbackQuery.eq("id", appointmentData.id);
          }
          const { data: fallbackList, error: fbErr } = await fallbackQuery.order("appointment_at", {
            ascending: true,
          });
          if (fbErr) throw fbErr;
          (fallbackList || []).forEach((row) => mergedMap.set(Number(row.id), row));
        }

        const list = Array.from(mergedMap.values()).sort((a, b) =>
          String(a.appointment_at || "").localeCompare(String(b.appointment_at || ""))
        );

        if (isMounted) {
          const initialized =
            list.length > 0
              ? list.map((item) => ({
                  ...item,
                  price: item.price || 0,
                  descuento: item.descuento || 0,
                  abono: item.abono || 0,
                }))
              : [
                  {
                    ...data,
                    id: Number(appointmentData.id),
                    price: data.price || 0,
                    descuento: data.descuento || 0,
                    abono: data.abono || 0,
                  },
                ];

          setAssociatedServices(initialized);

          // Selección inteligente inicial (se ejecuta UNA sola vez al cargar):
          // Si hay servicios pendientes por cobrar, marcamos solo los pendientes para no cobrar dos veces.
          // Si todos ya están pagados (o inactivos), los marcamos todos.
          const pendingIds = initialized
            .filter((s) => {
              const st = String(s.estado || "").toLowerCase();
              return st !== "cita pagada" && !INACTIVE_STATUSES.includes(st);
            })
            .map((s) => s.id);

          if (pendingIds.length > 0) {
            setSelectedServiceIds(pendingIds);
          } else {
            setSelectedServiceIds(initialized.map((s) => s.id));
          }
        }
      } catch (err) {
        console.error("Error al cargar servicios consolidados:", err);
      } finally {
        if (isMounted) setLoadingServices(false);
      }
    }

    fetchAllCustomerServices();

    return () => {
      isMounted = false;
      setAssociatedServices([]);
      setSelectedServiceIds([]);
      setIsEditingPrices(false);
    };
  }, [appointmentData, data.appointment_id, data.celular, data.cliente, data.appointment_at]);

  /* =========================================================
     🔹 RESUMEN DE ESTADO GLOBAL Y SUBCONJUNTOS SELECCIONADOS
  ========================================================= */
  const summaryBadge = useMemo(() => {
    if (associatedServices.length === 0) {
      const st = data.estado || "Reserva";
      const info = getServiceBadgeInfo(st);
      return { text: st, classes: info.classes };
    }

    const activeOrPaid = associatedServices.filter(
      (s) => !INACTIVE_STATUSES.includes(String(s.estado || "").toLowerCase())
    );
    const paidCount = associatedServices.filter(
      (s) => String(s.estado || "").toLowerCase() === "cita pagada"
    ).length;

    const uniqueStatuses = Array.from(
      new Set(associatedServices.map((s) => String(s.estado || "Nueva reserva creada").trim()))
    );

    if (uniqueStatuses.length === 1) {
      const info = getServiceBadgeInfo(uniqueStatuses[0]);
      return { text: uniqueStatuses[0], classes: info.classes };
    }

    if (paidCount > 0 && paidCount < Math.max(1, activeOrPaid.length)) {
      return {
        text: `Pago Parcial (${paidCount}/${activeOrPaid.length})`,
        classes:
          "bg-sky-50 dark:bg-sky-950/40 text-sky-600 dark:text-sky-400 border-sky-200 dark:border-sky-800/60",
      };
    }

    return {
      text: "Estados Mixtos",
      classes:
        "bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 border-indigo-200 dark:border-indigo-800/60",
    };
  }, [associatedServices, data.estado]);

  // Servicios actualmente marcados con el checkbox
  const selectedServices = useMemo(
    () => associatedServices.filter((s) => selectedServiceIds.includes(s.id)),
    [associatedServices, selectedServiceIds]
  );

  // De los marcados: cuáles están pendientes por cobrar
  const selectedPayableServices = useMemo(
    () =>
      selectedServices.filter((s) => {
        const st = String(s.estado || "").toLowerCase();
        return st !== "cita pagada" && !INACTIVE_STATUSES.includes(st);
      }),
    [selectedServices]
  );

  // De los marcados: cuáles ya están pagados (elegibles para Anular Pago)
  const selectedPaidServices = useMemo(
    () =>
      selectedServices.filter(
        (s) => String(s.estado || "").toLowerCase() === "cita pagada"
      ),
    [selectedServices]
  );

  /* ACTUALIZACIÓN LOCAL DE VALORES FINANCIEROS */
  const updateServiceFinance = (id: number, field: string, val: string) => {
    setAssociatedServices((prev) =>
      prev.map((s) => {
        if (s.id === id) {
          const updated = { ...s, [field]: val };
          const base = Number(updated.price) || 0;
          const descPercent = Number(updated.descuento) || 0;
          const descAmount = base * (descPercent / 100);
          updated.price_final = Math.max(0, base - descAmount);
          return updated;
        }
        return s;
      })
    );
  };

  /* CÁLCULO DINÁMICO DEL TOTAL DE LOS CHECKBOXES SELECCIONADOS */
  const currentTotal = useMemo(() => {
    // Si estamos en el paso de editar precios para cobrar, sumamos solo los que se van a cobrar
    const listToSum = isEditingPrices ? selectedPayableServices : selectedServices;
    return listToSum.reduce((acc, s) => {
      const base = Number(s.price) || 0;
      const descPercent = Number(s.descuento) || 0;
      const descAmount = base * (descPercent / 100);
      return acc + Math.max(0, base - descAmount);
    }, 0);
  }, [isEditingPrices, selectedPayableServices, selectedServices]);

  /* =========================================================
     💳 COBRAR SERVICIOS PENDIENTES SELECCIONADOS
  ========================================================= */
  const handlePaySelected = async () => {
    if (!isAuthorized) return;

    if (selectedPayableServices.length === 0) {
      showAlert(
        "Atención",
        "Selecciona al menos un servicio pendiente para registrar el cobro.",
        "warning"
      );
      return;
    }

    if (!isEditingPrices) {
      setIsEditingPrices(true);
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch("/api/bookings/mark-as-paid", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          appointmentId: selectedPayableServices[0].id,
          serviceUpdates: selectedPayableServices.map((s) => {
            const base = Number(s.price) || 0;
            const descPercent = Number(s.descuento) || 0;
            const abonoVal = Number(s.abono) || 0;
            const descAmount = base * (descPercent / 100);
            const priceFinal = Math.max(0, base - descAmount);

            return {
              id: s.id,
              price: base,
              descuento: descPercent,
              abono: abonoVal,
              price_final: priceFinal,
            };
          }),
        }),
      });

      if (!res.ok) throw new Error();

      onSuccess?.();
      router.refresh();
      closeReservationDrawer();
    } catch (error) {
      showAlert("Error", "No se pudo registrar el pago de los servicios seleccionados.");
    } finally {
      setIsSubmitting(false);
    }
  };

  /* =========================================================
     ↩️ ANULAR PAGO SOLO DE LOS SERVICIOS PAGADOS SELECCIONADOS
  ========================================================= */
  const handleUnpaySelected = () => {
    if (!isAuthorized) return;

    if (selectedPaidServices.length === 0) {
      showAlert(
        "Atención",
        "Selecciona al menos un servicio pagado para anular su pago.",
        "warning"
      );
      return;
    }

    const nombres = selectedPaidServices.map((s) => s.servicio).join(", ");
    showConfirm(
      "Anular Pago Seleccionado",
      `¿Confirmas anular el pago únicamente de: ${nombres}?`,
      async () => {
        setIsSubmitting(true);
        try {
          const res = await fetch("/api/bookings/unpay", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              appointmentIds: selectedPaidServices.map((s) => s.id),
            }),
          });

          if (!res.ok) throw new Error();

          onSuccess?.();
          router.refresh();
          closeReservationDrawer();
        } catch (err) {
          showAlert("Error", "No se pudo anular el pago de los servicios seleccionados.");
        } finally {
          setIsSubmitting(false);
        }
      },
      "warning"
    );
  };

  /* =========================================================
     🔄 CAMBIAR ESTADO SOLO DE LOS SERVICIOS SELECCIONADOS
  ========================================================= */
  const handleStatusChange = (targetStatus: string) => {
    if (!isAuthorized) return;

    if (selectedServices.length === 0) {
      showAlert(
        "Atención",
        "Por favor, marca con el check al menos un servicio para cambiar su estado.",
        "warning"
      );
      setShowCancelMenu(false);
      return;
    }

    const ids = selectedServices.map((s) => s.id).filter(Boolean);
    const countText =
      selectedServices.length === associatedServices.length && associatedServices.length > 1
        ? `todos los servicios (${selectedServices.length})`
        : `${selectedServices.length} servicio(s) seleccionado(s)`;

    setShowCancelMenu(false);
    setSendCancellationWhatsapp(targetStatus === "Cita cancelada");
    setPendingStatusChange({ targetStatus, ids, countText });
  };

  /* ELIMINAR SERVICIOS SELECCIONADOS (O TODA LA RESERVA SI TODOS ESTÁN MARCADOS) */
  const handleDelete = () => {
    if (!isAuthorized) return;

    const idsToDelete =
      selectedServices.length > 0
        ? selectedServices.map((s) => s.id).filter(Boolean)
        : [appointmentData.id];

    const msg =
      idsToDelete.length < associatedServices.length
        ? `⚠️ ¿Eliminar permanentemente los ${idsToDelete.length} servicio(s) seleccionados?`
        : "⚠️ ¿Eliminar permanentemente toda esta reserva del día? Esta acción no se puede deshacer.";

    showConfirm(
      "Eliminar Reserva",
      msg,
      async () => {
        setIsSubmitting(true);
        try {
          const { error } = await supabase
            .from("appointments")
            .delete()
            .in("id", idsToDelete);

          if (error) throw error;

          onSuccess?.();
          router.refresh();
          closeReservationDrawer();
        } catch (error: any) {
          showAlert("Error al Eliminar", error.message || "Ocurrió un error inesperado.");
        } finally {
          setIsSubmitting(false);
        }
      },
      "danger"
    );
  };

  // Hora inicial del primer servicio del día para el resumen superior
  const firstServiceTime =
    associatedServices.length > 0
      ? formatServiceTime(associatedServices[0].appointment_at)
      : appointmentData?.start
      ? format(appointmentData.start, "h:mm aa", { locale: es })
      : "—";

  return (
    <div className="flex h-full w-full overflow-hidden bg-zinc-50/50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 font-sans antialiased">
      
      {/* PANEL IZQUIERDO DESLIZABLE (FICHA TÉCNICA Y PERFIL) */}
      {showHistory && data.celular && (
        <div className="absolute left-0 top-0 z-40 h-full w-full sm:w-[420px] border-r border-zinc-200/80 dark:border-zinc-800 bg-white/95 dark:bg-zinc-900/95 backdrop-blur-md overflow-y-auto animate-in slide-in-from-left duration-300 flex flex-col shadow-2xl custom-scrollbar">          
          <div className="sticky top-0 z-20 bg-white/90 p-4 backdrop-blur-md dark:bg-zinc-900/90 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setShowHistory(false)}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-rose-500 text-white rounded-xl text-xs font-bold shadow-xs hover:bg-rose-600 transition-all cursor-pointer shrink-0 active:scale-95"
              title="Volver a los Detalles de la Reserva"
            >
              <ArrowLeft size={15} />
              <span>Regresar</span>
            </button>

            <h2 className="text-xs font-extrabold uppercase tracking-wider text-zinc-900 dark:text-zinc-100 truncate">
              Perfil del Cliente
            </h2>
          </div>

          <div className="p-4 flex-1 overflow-y-auto">
            <FichaTecnicaEditor celular={String(data.celular)} />
          </div>
        </div>
      )}

      {/* PANEL DERECHO: DETALLES PRINCIPALES */}
      <div className="flex-1 flex flex-col gap-5 p-4 sm:p-6 overflow-y-auto h-full custom-scrollbar w-full">
        
        {/* SECCIÓN CLIENTE Y ESTADO CONSOLIDADO */}
        <div className="flex items-center justify-between border-b border-zinc-200/80 dark:border-zinc-800 pb-4 gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2.5 bg-rose-500/10 text-rose-500 rounded-2xl border border-rose-500/20 shrink-0">
              <User size={18} />
            </div>
            <div className="min-w-0">
              <p className="text-[10px] text-zinc-400 uppercase font-black tracking-wider">Cliente</p>
              <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                <p className="text-base font-extrabold dark:text-white leading-none uppercase truncate">
                  {data.cliente}
                </p>
                {data.celular && (
                  <button
                    type="button"
                    onClick={() => setShowHistory(!showHistory)}
                    className={`flex items-center gap-1 px-2.5 py-1 rounded-2xl text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer ${
                      showHistory 
                        ? "bg-rose-500 text-white shadow-md shadow-rose-500/20" 
                        : "bg-rose-500/10 text-rose-500 border border-rose-500/20 hover:bg-rose-500/20"
                    }`}
                  >
                    <History size={11} />
                    {showHistory ? "Ocultar Ficha" : "Ficha Técnica"}
                  </button>
                )}
              </div>
            </div>
          </div>

          <span className={`px-3 py-1 rounded-full text-[10px] font-extrabold uppercase tracking-wider border shrink-0 ${summaryBadge.classes}`}>
            {summaryBadge.text}
          </span>
        </div>

        {/* METADATOS DE LA CITA */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-white dark:bg-zinc-900/90 p-4 rounded-3xl border border-zinc-200/80 dark:border-zinc-800 shadow-2xs">
          <div className="flex items-center gap-2">
            <Calendar size={15} className="text-rose-500 shrink-0" />
            <span className="text-xs font-bold text-zinc-700 dark:text-zinc-300">
              {appointmentData?.start ? format(appointmentData.start, "PPP", { locale: es }) : "—"}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Clock size={15} className="text-rose-500 shrink-0" />
            <span className="text-xs font-bold text-zinc-700 dark:text-zinc-300">
              {firstServiceTime}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Building size={15} className="text-rose-500 shrink-0" />
            <span className="text-xs font-bold text-zinc-700 dark:text-zinc-300">{data.sede || "Santa Marta"}</span>
          </div>
        </div>

        {/* SERVICIOS Y DESGLOSE DE PRECIOS CON ESTADO INDIVIDUAL */}
        <div className="bg-white dark:bg-zinc-900/90 p-5 rounded-3xl border border-zinc-200/80 dark:border-zinc-800 shadow-2xs space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-[10px] font-black uppercase text-zinc-400 tracking-wider flex items-center gap-1.5">
              <Sparkles size={14} className="text-rose-500" />
              Servicios Contratados
            </p>

            {associatedServices.length > 1 && (
              <button
                type="button"
                onClick={toggleSelectAll}
                className="inline-flex items-center gap-1 text-[10px] font-extrabold text-rose-500 hover:underline cursor-pointer"
              >
                <CheckSquare size={12} />
                {selectedServiceIds.length === associatedServices.length
                  ? "Desmarcar todos"
                  : "Seleccionar todos"}
              </button>
            )}
          </div>

          {loadingServices ? (
            <div className="flex items-center justify-center py-6 gap-2 text-zinc-400 text-xs italic">
              <Loader2 size={18} className="animate-spin text-rose-500" /> Cargando servicios...
            </div>
          ) : (
            <div className="space-y-3">
              {associatedServices.map((s) => {
                const isSelected = selectedServiceIds.includes(s.id);
                const serviceStatusLower = String(s.estado || "").toLowerCase();
                const isServicePaid = serviceStatusLower === "cita pagada";
                const badgeInfo = getServiceBadgeInfo(s.estado);
                const serviceHour = formatServiceTime(s.appointment_at);

                const base = Number(s.price) || 0;
                const desc = Number(s.descuento) || 0;
                const priceFinalCalculated = Math.max(0, base - (base * (desc / 100)));

                return (
                  <div
                    key={s.id}
                    className={`p-3 rounded-2xl border transition-all space-y-2 ${
                      isSelected
                        ? "bg-zinc-50/90 dark:bg-zinc-950 border-rose-200/80 dark:border-zinc-700"
                        : "bg-zinc-50/40 dark:bg-zinc-950/40 border-zinc-200/50 dark:border-zinc-800/60 opacity-75"
                    }`}
                  >
                    <div className="flex justify-between items-center gap-3">
                      <div className="flex items-center gap-3 overflow-hidden flex-1">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelectService(s.id)}
                          className="w-4 h-4 rounded-md border-zinc-300 text-rose-500 focus:ring-rose-400 dark:bg-zinc-900 dark:border-zinc-700 cursor-pointer shrink-0"
                        />

                        <div className="flex flex-col overflow-hidden flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span
                              className={`text-xs font-extrabold truncate transition-opacity ${
                                isSelected
                                  ? "text-zinc-800 dark:text-zinc-100"
                                  : "text-zinc-400 dark:text-zinc-500"
                              }`}
                            >
                              {s.servicio}
                            </span>

                            {/* INSIGNIA DE ESTADO REAL DE ESTE SERVICIO */}
                            <span
                              className={`px-2 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-wider border ${badgeInfo.classes}`}
                            >
                              {badgeInfo.label}
                            </span>
                          </div>

                          <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                            <div className="flex items-center gap-1">
                              <Scissors size={11} className="text-rose-500" />
                              <span className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider">
                                {s.especialista || "Sin asignar"}
                              </span>
                            </div>

                            {serviceHour && (
                              <span className="text-[10px] font-bold text-zinc-400">
                                • {serviceHour}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {!isEditingPrices && (
                        <span
                          className={`text-xs font-black shrink-0 ${
                            isServicePaid
                              ? "text-emerald-600 dark:text-emerald-400"
                              : isSelected
                              ? "text-rose-500"
                              : "text-zinc-400"
                          }`}
                        >
                          ${priceFinalCalculated.toLocaleString("es-CO")}
                        </span>
                      )}
                    </div>

                    {/* CAMPOS DE EDICIÓN FINANCIERA (SOLO PARA SERVICIOS PENDIENTES SELECCIONADOS AL COBRAR) */}
                    {isEditingPrices && isSelected && !isServicePaid && (
                      <div className="grid grid-cols-3 gap-2 pt-2 border-t border-zinc-200/60 dark:border-zinc-800">
                        <div>
                          <label className="text-[9px] font-black uppercase text-zinc-400 block mb-0.5">Precio Base</label>
                          <div className="flex items-center bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl px-2 py-1">
                            <span className="text-[10px] text-zinc-400 mr-0.5">$</span>
                            <input
                              type="text"
                              inputMode="numeric"
                              value={s.price || 0}
                              onChange={(e) => updateServiceFinance(s.id, "price", e.target.value)}
                              className="w-full bg-transparent text-xs font-bold outline-none"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="text-[9px] font-black uppercase text-zinc-400 block mb-0.5">Desc (%)</label>
                          <div className="flex items-center bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl px-2 py-1">
                            <input
                              type="text"
                              inputMode="numeric"
                              value={s.descuento || 0}
                              onChange={(e) => updateServiceFinance(s.id, "descuento", e.target.value)}
                              className="w-full bg-transparent text-xs font-bold outline-none text-center"
                            />
                            <span className="text-[10px] text-zinc-400">%</span>
                          </div>
                        </div>

                        <div>
                          <label className="text-[9px] font-black uppercase text-zinc-400 block mb-0.5">Abono ($)</label>
                          <div className="flex items-center bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 rounded-xl px-2 py-1">
                            <span className="text-[10px] text-zinc-400 mr-0.5">$</span>
                            <input
                              type="text"
                              inputMode="numeric"
                              value={s.abono || 0}
                              onChange={(e) => updateServiceFinance(s.id, "abono", e.target.value)}
                              className="w-full bg-transparent text-xs font-bold outline-none"
                            />
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}

              <div className="pt-3 border-t border-dashed border-zinc-200 dark:border-zinc-800 flex justify-between items-center">
                <span className="text-[10px] font-black uppercase tracking-wider text-zinc-400">
                  {isEditingPrices ? "Total a Cobrar Ahora" : "Total Seleccionado"}
                </span>
                <span className="text-lg font-black text-rose-500">
                  ${currentTotal.toLocaleString("es-CO")} COP
                </span>
              </div>
            </div>
          )}
        </div>

        {/* BOTONERA DE ACCIONES DINÁMICA SEGÚN LOS CHECKBOXES SELECCIONADOS */}
        <div className="mt-auto pt-4">
          <div className="flex flex-col gap-2.5">
            <div className="flex gap-2 flex-wrap sm:flex-nowrap">
              {isEditingPrices && (
                <button
                  type="button"
                  onClick={() => setIsEditingPrices(false)}
                  className="px-3.5 py-3 bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300 rounded-2xl hover:bg-zinc-200 transition-all cursor-pointer active:scale-95"
                  title="Volver"
                >
                  <ArrowLeft size={16} />
                </button>
              )}

              {/* BOTÓN COBRAR: Visible si hay al menos 1 servicio pendiente seleccionado (o si no hay ninguno pagado seleccionado) */}
              {(selectedPayableServices.length > 0 || selectedPaidServices.length === 0) && (
                <button
                  type="button"
                  onClick={handlePaySelected}
                  disabled={
                    isSubmitting ||
                    selectedPayableServices.length === 0 ||
                    !isAuthorized
                  }
                  className="flex-1 flex items-center justify-center gap-2 py-3 px-3 rounded-2xl text-xs font-black uppercase tracking-wider text-white transition-all shadow-md active:scale-95 cursor-pointer bg-emerald-600 hover:bg-emerald-700 shadow-emerald-600/20 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <DollarSign size={15} />
                  {isEditingPrices
                    ? `Confirmar Pago (${selectedPayableServices.length})`
                    : associatedServices.length > 1 && selectedPayableServices.length > 0
                    ? `Cobrar (${selectedPayableServices.length})`
                    : "Cobrar Cita"}
                </button>
              )}

              {/* BOTÓN ANULAR PAGO: Visible cuando hay servicios pagados marcados con el checkbox */}
              {!isEditingPrices && selectedPaidServices.length > 0 && (
                <button
                  type="button"
                  onClick={handleUnpaySelected}
                  disabled={isSubmitting || !isAuthorized}
                  className="flex-1 flex items-center justify-center gap-2 py-3 px-3 rounded-2xl text-xs font-black uppercase tracking-wider text-white transition-all shadow-md active:scale-95 cursor-pointer bg-rose-500 hover:bg-rose-600 shadow-rose-500/20 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <Undo2 size={15} />
                  {associatedServices.length > 1
                    ? `Anular Pago (${selectedPaidServices.length})`
                    : "Anular Pago"}
                </button>
              )}

              {/* BOTÓN EDITAR CITA */}
              {!isEditingPrices && (
                <button
                  type="button"
                  onClick={() => onEdit(associatedServices)}
                  disabled={isSubmitting || !isAuthorized}
                  className="p-3 bg-gradient-to-r from-rose-500 to-pink-500 hover:from-rose-600 hover:to-pink-600 text-white rounded-2xl shadow-md shadow-rose-500/20 active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center cursor-pointer shrink-0"
                  title="Editar Cita"
                >
                  {isSubmitting ? <Loader2 size={16} className="animate-spin" /> : <Edit size={16} />}
                </button>
              )}
            </div>

            <div className="flex gap-2">
              {/* SELECTOR DE CAMBIO DE ESTADO (APLICA A LOS CHECKBOXES SELECCIONADOS) */}
              <div className="relative flex-1">
                <button
                  type="button"
                  onClick={() => setShowCancelMenu(!showCancelMenu)}
                  disabled={
                    isSubmitting ||
                    selectedServices.length === 0 ||
                    !isAuthorized
                  }
                  className="w-full flex items-center justify-center gap-1.5 py-2.5 border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 rounded-2xl text-xs font-bold text-zinc-600 dark:text-zinc-400 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-zinc-50 dark:hover:bg-zinc-900 transition-all cursor-pointer active:scale-95"
                >
                  <Ban size={14} />
                  <span>
                    {associatedServices.length > 1
                      ? `Cambiar Estado (${selectedServices.length} selec.)`
                      : "Cambiar Estado"}
                  </span>
                  <ChevronDown size={12} />
                </button>

                {showCancelMenu && (
                  <div className="absolute bottom-full mb-2 left-0 w-full bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl shadow-xl overflow-hidden z-50">
                    <button
                      type="button"
                      onClick={() => handleStatusChange("Cita confirmada")}
                      className="w-full text-left px-4 py-2.5 text-xs font-bold text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 transition-colors cursor-pointer"
                    >
                      Confirmar Cita
                    </button>
                    <button
                      type="button"
                      onClick={() => handleStatusChange("Nueva reserva creada")}
                      className="w-full text-left px-4 py-2.5 text-xs font-bold text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/30 transition-colors cursor-pointer"
                    >
                      Marcar como Nueva Reserva
                    </button>
                    <button
                      type="button"
                      onClick={() => handleStatusChange("Cita cancelada")}
                      className="w-full text-left px-4 py-2.5 text-xs font-bold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors cursor-pointer"
                    >
                      Cancelar Cita
                    </button>
                    <button
                      type="button"
                      onClick={() => handleStatusChange("No se presentó")}
                      className="w-full text-left px-4 py-2.5 text-xs font-bold text-purple-600 hover:bg-purple-50 dark:hover:bg-purple-950/30 transition-colors cursor-pointer"
                    >
                      No se presentó
                    </button>
                    <button
                      type="button"
                      onClick={() => handleStatusChange("Pago anulado")}
                      className="w-full text-left px-4 py-2.5 text-xs font-bold text-orange-600 hover:bg-orange-50 dark:hover:bg-orange-950/30 transition-colors cursor-pointer"
                    >
                      Pago anulado
                    </button>
                  </div>
                )}
              </div>
              
              {/* ELIMINAR RESERVA */}
              <button
                type="button"
                onClick={handleDelete}
                disabled={isSubmitting || !isAuthorized}
                className="p-2.5 text-zinc-400 hover:text-rose-500 hover:bg-rose-500/10 rounded-2xl transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                title="Eliminar servicios seleccionados"
              >
                <Trash2 size={16} />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* MODAL DE ALERTA Y CONFIRMACIÓN ESTILIZADO */}
      <CustomDialog
        isOpen={dialog.isOpen}
        type={dialog.type}
        variant={dialog.variant}
        title={dialog.title}
        message={dialog.message}
        onConfirm={dialog.onConfirm}
        onClose={() => setDialog((prev) => ({ ...prev, isOpen: false }))}
      />
      {pendingStatusChange && (
      <div className="fixed inset-0 z-[160] flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
        <div className="w-full max-w-sm rounded-3xl bg-white dark:bg-zinc-900 p-6 shadow-2xl border border-zinc-200 dark:border-zinc-800 space-y-4">
          <h3 className="text-base font-extrabold">Confirmar Cambio de Estado</h3>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            ¿Deseas cambiar el estado de {pendingStatusChange.countText} a &apos;{pendingStatusChange.targetStatus}&apos;?
          </p>

          {pendingStatusChange.targetStatus === "Cita cancelada" && (
            <button
              type="button"
              onClick={() => setSendCancellationWhatsapp((prev) => !prev)}
              className="w-full flex items-center justify-between p-3 rounded-2xl border border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400 cursor-pointer"
            >
              <span className="text-xs font-extrabold">
                Enviar aviso de cancelación por WhatsApp
              </span>
              <span
                className={`w-9 h-5 rounded-full relative transition-colors ${
                  sendCancellationWhatsapp ? "bg-rose-500" : "bg-zinc-300 dark:bg-zinc-700"
                }`}
              >
                <span
                  className={`block w-4 h-4 bg-white rounded-full transition-transform mt-0.5 ${
                    sendCancellationWhatsapp ? "translate-x-4.5" : "translate-x-0.5"
                  }`}
                />
              </span>
            </button>
          )}

          <div className="flex gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => setPendingStatusChange(null)}
              className="flex-1 py-2.5 px-4 text-xs font-bold bg-zinc-100 dark:bg-zinc-800 rounded-2xl cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={isSubmitting}
              onClick={async () => {
                const { targetStatus, ids } = pendingStatusChange;
                setPendingStatusChange(null);
                setIsSubmitting(true);
                try {
                  const res = await fetch("/api/bookings/cancel", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      appointmentId: ids[0],
                      appointmentIds: ids,
                      estado: targetStatus,
                      notifyWhatsapp:
                        targetStatus === "Cita cancelada" ? sendCancellationWhatsapp : false,
                    }),
                  });
                  if (!res.ok) throw new Error();
                  onSuccess?.();
                  router.refresh();
                  closeReservationDrawer();
                } catch {
                  showAlert("Error", "Ocurrió un error al actualizar el estado.");
                } finally {
                  setIsSubmitting(false);
                }
              }}
              className="flex-1 py-2.5 px-4 text-xs font-bold bg-rose-500 hover:bg-rose-600 text-white rounded-2xl cursor-pointer"
            >
              Confirmar
            </button>
          </div>
        </div>
      </div>
    )}
    </div>
    
  );
}