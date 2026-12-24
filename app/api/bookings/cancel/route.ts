import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseClient";

const DEFAULT_COUNTRY_CODE = "57";

function formatAppointmentDateTime(rawDateStr?: string | null) {
  if (!rawDateStr) {
    return { fechaConHora: "", hora: "" };
  }
  const normalized = String(rawDateStr).replace(" ", "T");
  const dateObj = new Date(normalized);
  if (isNaN(dateObj.getTime())) {
    return { fechaConHora: String(rawDateStr), hora: "" };
  }

  const soloFecha = dateObj.toLocaleDateString("es-CO", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

  const hora = dateObj
    .toLocaleTimeString("es-CO", {
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
      timeZone: "UTC",
    })
    .toUpperCase();

  return {
    fechaConHora: `${soloFecha} a las ${hora}`,
    hora,
  };
}

export async function POST(request: Request) {
  try {
    const payload = await request.json();
    const {
      appointmentId,
      appointmentIds,
      estado,
      notifyWhatsapp = true,
    } = payload;

    const targetStatus = estado || "Cita cancelada";
    const shouldNotify = Boolean(notifyWhatsapp);

    if (!supabaseAdmin) {
      return NextResponse.json(
        { error: "Error de Configuración: supabaseAdmin no disponible." },
        { status: 500 }
      );
    }

    const hasArrayIds = Array.isArray(appointmentIds) && appointmentIds.length > 0;
    const referenceId = hasArrayIds ? appointmentIds[0] : appointmentId;

    if (!referenceId) {
      return NextResponse.json(
        { error: "Falta 'appointmentId' o 'appointmentIds' en el payload." },
        { status: 400 }
      );
    }

    const { data: current, error: fetchError } = await supabaseAdmin
      .from("appointments")
      .select("appointment_id, cliente, celular, servicio, especialista, appointment_at, indicativo, sede")
      .eq("id", referenceId)
      .single();

    if (fetchError || !current) {
      return NextResponse.json(
        {
          error: "No se encontró la cita con el ID proporcionado.",
          details: fetchError?.message,
        },
        { status: 404 }
      );
    }

    const updateData = {
      estado: targetStatus,
      updated_at: new Date().toISOString(),
    };

    let updateQuery = supabaseAdmin.from("appointments").update(updateData);

    if (hasArrayIds) {
      updateQuery = updateQuery.in("id", appointmentIds);
    } else {
      const groupId = current.appointment_id;
      const cleanPhone = String(current.celular ?? "").replace(/\D/g, "");
      const dateMatch = String(current.appointment_at ?? "").match(/^(\d{4}-\d{2}-\d{2})/);
      const datePart = dateMatch ? dateMatch[1] : null;

      if (cleanPhone && datePart) {
        updateQuery = updateQuery
          .eq("celular", cleanPhone)
          .gte("appointment_at", `${datePart} 00:00:00`)
          .lte("appointment_at", `${datePart} 23:59:59`);
      } else if (groupId) {
        updateQuery = updateQuery.eq("appointment_id", groupId);
      } else {
        updateQuery = updateQuery.eq("id", referenceId);
      }
    }

    const { error: updateError, data: updatedRows } = await updateQuery.select();

    if (updateError) {
      console.error("DB Error al actualizar estado (Admin Client):", updateError);
      return NextResponse.json(
        { error: "Error en DB", details: updateError.message },
        { status: 500 }
      );
    }

    const isCancelledStatus = targetStatus.trim().toLowerCase() === "cita cancelada";
    let whatsappSent = false;

    if (process.env.N8N_WEBHOOK_URL && updatedRows && updatedRows.length > 0 && isCancelledStatus && shouldNotify) {
      try {
        const contactRow =
          updatedRows.find((r: any) => String(r.celular || "").replace(/\D/g, "").length > 0) ||
          updatedRows[0];
        const mainAppt = updatedRows[0];
        const rawPhone = String(contactRow.celular || "").replace(/\D/g, "");
        const rawIndicativo = String(contactRow.indicativo || DEFAULT_COUNTRY_CODE).replace(/\D/g, "");
        const fullPhone = `+${rawIndicativo}${rawPhone}`;

        const { fechaConHora, hora } = formatAppointmentDateTime(mainAppt.appointment_at);

        const detalleServicios = updatedRows
          .map((row: any) => {
            const rowTime = formatAppointmentDateTime(row.appointment_at).hora;
            const esp = row.especialista ? ` - ${row.especialista}` : "";
            return `• ${row.servicio}${rowTime ? ` (${rowTime}${esp})` : esp}`;
          })
          .join(" | ");

        await fetch(process.env.N8N_WEBHOOK_URL, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "CANCELLED",
            nuevoEstado: targetStatus,
            status: targetStatus,
            customerName: contactRow.cliente || mainAppt.cliente,
            customerPhone: fullPhone,
            servicio: mainAppt.servicio,
            detalleServicios,
            totalServicios: updatedRows.length,
            especialista: mainAppt.especialista,
            sede: mainAppt.sede || current.sede,
            appointmentId: mainAppt.id,
            appointmentIds: updatedRows.map((r: any) => r.id),
            groupId: mainAppt.appointment_id,
            fecha: fechaConHora || mainAppt.appointment_at,
            hora,
          }),
        });
        whatsappSent = true;
      } catch (webhookError) {
        console.error("❌ Error enviando cancelación a n8n:", webhookError);
      }
    }

    return NextResponse.json({
      success: true,
      whatsappSent,
      message: `Se actualizaron ${updatedRows?.length || 0} servicio(s) a '${targetStatus}'.`,
      updatedCount: updatedRows?.length || 0,
    });
  } catch (e: any) {
    console.error("API Processing Error (cancel):", e);
    return NextResponse.json(
      { error: "Error interno", details: e.message },
      { status: 500 }
    );
  }
}