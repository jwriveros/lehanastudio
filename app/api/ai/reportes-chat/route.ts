import { NextRequest, NextResponse } from "next/server";
import { GoogleGenAI, mcpToTool } from "@google/genai";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { SSEClientTransport } from "@modelcontextprotocol/sdk/client/sse.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { createClient } from "@supabase/supabase-js";

/* =========================================================
   🔹 CONFIGURACIÓN DE MODELO Y TARIFAS (USD por 1M tokens)
========================================================= */
const MODEL_NAME = "gemini-2.5-flash";
const TEMPERATURE = 0.2;
const MAX_HISTORY_TURNS = 8;

const INPUT_PRICE_PER_1M_USD = 0.30;
const OUTPUT_PRICE_PER_1M_USD = 2.50; // Aplica a salida + pensamiento (thoughts)
const DEFAULT_USD_TO_COP = 4200;

type ChatTurn = {
  role: "user" | "assistant";
  content: string;
};

/**
 * Crea un cliente ligero de Supabase para registrar auditoría de tokens desde el servidor.
 */
function getAuditSupabaseClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseKey) return null;

  return createClient(supabaseUrl, supabaseKey, {
    auth: { persistSession: false },
  });
}

export async function POST(request: NextRequest) {
  let mcpClient: Client | null = null;

  try {
    const apiKey = process.env.GEMINI_API_KEY;
    const mcpUrl = process.env.N8N_MCP_URL;

    if (!apiKey || !mcpUrl) {
      return NextResponse.json(
        { error: "Faltan GEMINI_API_KEY o N8N_MCP_URL en las variables de entorno." },
        { status: 500 }
      );
    }

    const body = await request.json();
    const message = typeof body?.message === "string" ? body.message.trim() : "";

    const rawHistory: ChatTurn[] = Array.isArray(body?.history) ? body.history : [];
    const cleanHistory = rawHistory
      .filter(
        (t) =>
          t &&
          (t.role === "user" || t.role === "assistant") &&
          typeof t.content === "string" &&
          t.content.trim().length > 0
      )
      .slice(-MAX_HISTORY_TURNS);

    if (!message) {
      return NextResponse.json(
        { error: "El mensaje es obligatorio." },
        { status: 400 }
      );
    }

    // 1. Conectar con el servidor MCP de n8n
    mcpClient = new Client({
      name: "lehanastudio-reportes",
      version: "1.4.0",
    });

    const url = new URL(mcpUrl);
    try {
      await mcpClient.connect(new StreamableHTTPClientTransport(url));
    } catch {
      await mcpClient.connect(new SSEClientTransport(url));
    }

    // 2. Fecha y día en hora Colombia
    const ai = new GoogleGenAI({ apiKey });

    const now = new Date();
    const fechaISO = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Bogota",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(now);

    const diaSemana = new Intl.DateTimeFormat("es-CO", {
      timeZone: "America/Bogota",
      weekday: "long",
    }).format(now);

    const systemInstruction = `
Eres la Inteligencia Artificial analista de negocios y finanzas de Lehana Studio CRM.
FECHA ACTUAL: ${diaSemana}, ${fechaISO} (Moneda: COP, Sedes: Marquetalia, Buga, Santa Marta).

REGLAS CRÍTICAS:
1. NUNCA le preguntes al usuario qué día es hoy ni pidas confirmaciones de fecha; usa SIEMPRE ${fechaISO} como "hoy".
2. HORA EXACTA DE SUPABASE (SIN CONVERSIÓN DE ZONA HORARIA): 'appointment_at' ya está en hora local de Colombia aunque muestre +00/UTC. NUNCA uses 'AT TIME ZONE' ni restes/sumes horas.
3. Usa SIEMPRE la herramienta SQL del MCP antes de responder. Ejecuta ÚNICAMENTE SELECT o WITH. Nunca inventes cifras.
4. COMISIONES POR ESPECIALISTA Y SERVICIO (NO USAR 50% FIJO):
   - Consulta siempre 'app_users' (name, comision_base, excepciones_comision) y cruza con 'appointments.especialista' y 'appointments.servicio'.
   - Nunca selecciones ni muestres 'password'.
   - 'excepciones_comision' contiene excepciones por palabra clave de servicio (ej. '{"Dermapen": 40}' aplica a servicios como "Facial Dermapen"). Si el servicio incluye esa clave (sin importar mayúsculas/tildes), usa ese % para la especialista; si no, usa 'comision_base' (Leslie Gutierrez = 100, demás = 50 por defecto).
   - Lehana Studio es Leslie: si comision_pct >= 100, el estudio recibe el 100% del monto; si es menor (ej. 40%), la especialista recibe 40% y Lehana Studio recibe el restante (60%).
   - Estados válidos para ingresos: ('FINALIZADO', 'Cita pagada', 'Finalizado', 'CITA PAGADA').
   - Monto base por cita: COALESCE(NULLIF(regexp_replace(COALESCE(price_final, price::text, '0'), '[^0-9.-]', '', 'g'), '')::numeric, 0).
5. GASTOS Y BALANCE:
   - Gastos del período: SUM(valor) en 'expenses' por 'fecha'.
   - Balance final: ingresos_estudio - gastos_periodo.
   - Menciona 'recurring_expenses' por separado como referencia.
6. CONTEO DE CLIENTES (por teléfono): usa COUNT(DISTINCT COALESCE(NULLIF(TRIM(full_phone), ''), NULLIF(TRIM(celular), ''), LOWER(TRIM(cliente)))).
7. Usa el historial previo solo para resolver referencias, respaldando siempre los números con SQL.
8. Responde de forma amable, ejecutiva y clara con tablas o listas en Markdown.
    `.trim();

    // 3. Construir contenido con historial si existe
    const historyBlock =
      cleanHistory.length > 0
        ? "Historial reciente:\n" +
          cleanHistory
            .map((t) => `${t.role === "assistant" ? "Asistente" : "Dueña"}: ${t.content.trim()}`)
            .join("\n") +
          "\n\n"
        : "";

    const contents = `${historyBlock}Consulta actual: ${message}`;

    // 4. Ejecutar Gemini con herramientas MCP
    const response = await ai.models.generateContent({
      model: MODEL_NAME,
      contents,
      config: {
        systemInstruction,
        temperature: TEMPERATURE,
        tools: [mcpToTool(mcpClient)],
      },
    });

    // 5. Extraer tokens y calcular costo exacto de la consulta
    const usage = response.usageMetadata;
    const inputTokens = usage?.promptTokenCount ?? 0;
    const outputTokens = usage?.candidatesTokenCount ?? 0;
    const thoughtTokens = usage?.thoughtsTokenCount ?? 0;
    const totalTokens =
      usage?.totalTokenCount ?? inputTokens + outputTokens + thoughtTokens;

    const usdToCopRate = Number(process.env.AI_USD_TO_COP) || DEFAULT_USD_TO_COP;

    const inputCostUsd = (inputTokens / 1_000_000) * INPUT_PRICE_PER_1M_USD;
    const outputAndThoughtCostUsd =
      ((outputTokens + thoughtTokens) / 1_000_000) * OUTPUT_PRICE_PER_1M_USD;

    const totalCostUsd = Number((inputCostUsd + outputAndThoughtCostUsd).toFixed(6));
    const totalCostCop = Number((totalCostUsd * usdToCopRate).toFixed(2));

    const tokensInfo = {
      entrada: inputTokens,
      salida: outputTokens,
      pensamiento: thoughtTokens,
      total: totalTokens,
      costo_usd: totalCostUsd,
      costo_cop: totalCostCop,
    };

    console.log(
      `[Gemini MCP] Tokens: ${totalTokens} (In: ${inputTokens} | Out: ${outputTokens} | Think: ${thoughtTokens}) -> $${totalCostUsd} USD (~$${totalCostCop} COP)`
    );

    // 6. Guardar bitácora en Supabase sin bloquear el chat si falla
    const supabaseAudit = getAuditSupabaseClient();
    if (supabaseAudit) {
      const { error: logError } = await supabaseAudit.from("ai_usage_logs").insert([
        {
          fecha_colombia: fechaISO,
          model: MODEL_NAME,
          user_query: message,
          input_tokens: inputTokens,
          output_tokens: outputTokens,
          thought_tokens: thoughtTokens,
          total_tokens: totalTokens,
          cost_usd: totalCostUsd,
          cost_cop: totalCostCop,
        },
      ]);

      if (logError) {
        console.warn("No se pudo guardar el log de uso de IA en Supabase:", logError.message);
      }
    }

    const aiTextOutput =
      response.text || "No fue posible generar una respuesta analítica.";

    return NextResponse.json({
      output: aiTextOutput,
      tokens: tokensInfo,
      fechaISO,
    });
  } catch (error: any) {
    console.error("Error en API Route de IA con MCP:", error);
    return NextResponse.json(
      { error: "Error procesando la solicitud con Gemini y MCP: " + error.message },
      { status: 500 }
    );
  } finally {
    if (mcpClient) {
      await mcpClient.close().catch(() => {});
    }
  }
}