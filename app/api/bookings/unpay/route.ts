import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseClient";

/**
 * Estado al que regresa un servicio cuando se anula su pago.
 * Puedes cambiarlo a "Cita confirmada" si prefieres ese estado tras anular un cobro.
 */
const REVERT_STATUS = "Nueva reserva creada";

export async function POST(request: Request) {
  try {
    // 1. Leemos el cuerpo de la petición.
    // Soportamos tanto 'appointmentIds' (lista de checkboxes seleccionados en ReservationDetails)
    // como 'appointmentId' (ID único enviado por componentes individuales).
    const body = await request.json();
    const { appointmentId, appointmentIds } = body;

    // 2. Verificamos que el cliente administrador de Supabase esté disponible en el servidor
    if (!supabaseAdmin) {
      return NextResponse.json(
        { error: "Error de Configuración: Admin client no disponible." },
        { status: 500 }
      );
    }

    // 3. Unificamos los IDs recibidos en un arreglo limpio de números válidos
    const idsToUnpay: number[] =
      Array.isArray(appointmentIds) && appointmentIds.length > 0
        ? appointmentIds.map((id) => Number(id)).filter((id) => !isNaN(id) && id > 0)
        : appointmentId !== undefined && appointmentId !== null && appointmentId !== ""
        ? [Number(appointmentId)].filter((id) => !isNaN(id) && id > 0)
        : [];

    if (idsToUnpay.length === 0) {
      return NextResponse.json(
        { error: "Falta 'appointmentId' o 'appointmentIds' válido en el payload." },
        { status: 400 }
      );
    }

    // 4. Verificamos primero en Supabase que las citas existan (conservando tu validación 404 original)
    const { data: existingRows, error: fetchError } = await supabaseAdmin
      .from("appointments")
      .select("id, appointment_id, celular, appointment_at, servicio, estado")
      .in("id", idsToUnpay);

    if (fetchError) {
      console.error("DB Error al consultar citas en unpay:", fetchError);
      return NextResponse.json(
        {
          error: "Error al consultar la cita en la base de datos.",
          details: fetchError.message,
        },
        { status: 500 }
      );
    }

    if (!existingRows || existingRows.length === 0) {
      return NextResponse.json(
        { error: "No se encontró ninguna cita con los IDs proporcionados." },
        { status: 404 }
      );
    }

    // 5. Preparamos los campos a actualizar para revertir el pago
    const updateData = {
      estado: REVERT_STATUS,
      updated_at: new Date().toISOString(),
    };

    // 6. Actualizamos únicamente las filas seleccionadas por el usuario
    const validIds = existingRows.map((row) => row.id);
    const { data: updatedRows, error: updateError } = await supabaseAdmin
      .from("appointments")
      .update(updateData)
      .in("id", validIds)
      .select();

    if (updateError) {
      console.error("DB Error al anular pago:", updateError);
      return NextResponse.json(
        {
          error: "Error en la base de datos al actualizar la cita.",
          details: updateError.message,
        },
        { status: 500 }
      );
    }

    // 7. Respondemos al frontend con el resultado detallado
    const count = updatedRows?.length || 0;
    return NextResponse.json({
      success: true,
      message:
        count > 1
          ? `Pago anulado en ${count} servicios seleccionados exitosamente.`
          : "Pago anulado y servicio restablecido exitosamente.",
      updatedCount: count,
    });
  } catch (e: any) {
    console.error("API Processing Error (unpay):", e);
    return NextResponse.json(
      { error: "Internal server error.", details: e.message },
      { status: 500 }
    );
  }
}