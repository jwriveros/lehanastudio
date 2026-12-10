import { NextRequest, NextResponse } from "next/server";
import { GoogleGenAI, mcpToTool } from "@google/genai";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { SSEClientTransport } from "@modelcontextprotocol/sdk/client/sse.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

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
    const { message } = body;

    if (!message) {
      return NextResponse.json(
        { error: "El mensaje es obligatorio." },
        { status: 400 }
      );
    }

    // 1. Conectar con el servidor MCP de n8n
    mcpClient = new Client({
      name: "lehanastudio-reportes",
      version: "1.0.0",
    });

    const url = new URL(mcpUrl);
    try {
      // n8n MCP Trigger v2 usa Streamable HTTP por defecto
      await mcpClient.connect(new StreamableHTTPClientTransport(url));
    } catch {
      // Fallback a SSE si tu versión de n8n expone endpoint /sse
      await mcpClient.connect(new SSEClientTransport(url));
    }

    // 2. Inicializar Gemini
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
Eres la Inteligencia Artificial analista de negocios de Lehana Studio CRM.
FECHA ACTUAL: ${diaSemana}, ${fechaISO}.

REGLAS CRÍTICAS:
1. NUNCA le preguntes al usuario qué día es hoy ni le pidas confirmaciones de fecha; usa SIEMPRE ${fechaISO} como "hoy".
2. HORA EXACTA DE SUPABASE (SIN CONVERSIÓN DE ZONA HORARIA): Las horas en la base de datos ('appointment_at') ya están guardadas en la hora local real del estudio (aunque tengan sufijo +00/UTC). NUNCA uses 'AT TIME ZONE' ni restes/sumes horas.
   - Para filtrar por fecha usa: WHERE appointment_at::date = '${fechaISO}'
   - Para mostrar la hora de la cita, extrae la hora tal cual aparece en el timestamp (ej. si en la BD dice '14:00:00+00', respóndelo exactamente como 2:00 PM / 14:00, nunca 9:00 AM).
3. Usa siempre la herramienta SQL del MCP para consultar los datos reales antes de responder. Nunca inventes cifras ni nombres.
4. Cuando cuentes clientes únicos, usa COUNT(DISTINCT celular) o agrupa por cliente para no contar dos veces a la misma persona si tiene varios servicios el mismo día.
5. Si te piden ingresos o ventas, recuerda que 'price_final' en 'appointments' es de tipo text (haz cast: NULLIF(price_final, '')::numeric) y revisa también 'price', 'descuento' y la tabla 'payments' o 'expenses' según corresponda.
6. Si te piden identificar clientes inactivos o que no han vuelto a agendar, cruza 'appointments' con 'clients' y muestra sus nombres y teléfonos ('full_phone' o 'celular').
7. Responde siempre de forma amable, ejecutiva y organizada con listas o tablas en Markdown.
    `;

    // 3. Ejecutar Gemini con acceso automático a las herramientas del MCP
    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: message,
      config: {
        systemInstruction,
        temperature: 0.2,
        tools: [mcpToTool(mcpClient)],
      },
    });

    // 4. Extraer conteo de tokens
    const usage = response.usageMetadata;
    const tokensInfo = {
      entrada: usage?.promptTokenCount ?? 0,
      salida: usage?.candidatesTokenCount ?? 0,
      pensamiento: usage?.thoughtsTokenCount ?? 0,
      total: usage?.totalTokenCount ?? 0,
    };

    console.log(
      `[Gemini MCP Tokens] Entrada: ${tokensInfo.entrada} | Salida: ${tokensInfo.salida} | Pensamiento: ${tokensInfo.pensamiento} | Total: ${tokensInfo.total}`
    );

    const aiTextOutput = response.text || "No fue posible generar una respuesta analítica.";

    return NextResponse.json({
      output: aiTextOutput,
      tokens: tokensInfo,
    });
  } catch (error: any) {
    console.error("Error en API Route de IA con MCP:", error);
    return NextResponse.json(
      { error: "Error procesando la solicitud con Gemini y MCP: " + error.message },
      { status: 500 }
    );
  } finally {
    // 5. Cerrar siempre la conexión MCP al terminar la petición
    if (mcpClient) {
      await mcpClient.close().catch(() => {});
    }
  }
}