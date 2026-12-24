import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseClient";

export async function POST(request: Request) {
  try {
    const payload = await request.json();
    // Aceptamos appointmentIds (arreglo de servicios seleccionados) o appointmentId individual
    const { appointmentId, appointmentIds, estado } = payload;

    const targetStatus = estado || "Cita cancelada";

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

    // 1. Buscamos la cita de referencia para validar existencia y datos de notificación
    const { data: current, error: fetchError } = await supabaseAdmin
      .from("appointments")
      .select("appointment_id, cliente, celular, servicio, especialista, appointment_at, indicativo")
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

    // 2. Si recibimos una selección específica de checkboxes (appointmentIds), actualizamos SOLO esos IDs.
    //    De lo contrario, aplicamos el respaldo por celular + mismo día o groupId.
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

    // 3. Notificar a n8n para avisar al cliente
    if (process.env.N8N_WEBHOOK_URL && updatedRows && updatedRows.length > 0) {
      try {
        const mainAppt = updatedRows[0];
        const rawPhone = String(mainAppt.celular || "").replace(/\D/g, "");
        const rawIndicativo = String(mainAppt.indicativo || "57").replace(/\D/g, "");
        const fullPhone = `+${rawIndicativo}${rawPhone}`;

        await fetch(process.env.N8N_WEBHOOK_URL, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "STATUS_CHANGED",
            nuevoEstado: targetStatus,
            customerName: mainAppt.cliente,
            customerPhone: fullPhone,
            servicio: mainAppt.servicio,
            especialista: mainAppt.especialista,
            appointmentId: mainAppt.id,
            groupId: mainAppt.appointment_id,
            fecha: mainAppt.appointment_at,
          }),
        });
      } catch (webhookError) {
        console.error("❌ Error enviando a n8n:", webhookError);
      }
    }

    return NextResponse.json({
      success: true,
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