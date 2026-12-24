"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Sparkles, Send, Bot, User, Loader2, RefreshCw } from "lucide-react";

/* =========================================================
   🔹 CONFIGURACIÓN Y TIPOS DE DATOS
========================================================= */
const MAX_HISTORY_TURNS = 8;
const WELCOME_MESSAGE_ID = "1";

interface TokensInfo {
  entrada: number;
  salida: number;
  pensamiento: number;
  total: number;
  costo_usd?: number;
  costo_cop?: number;
}

interface Message {
  id: string;
  sender: "user" | "ai";
  text: string;
  timestamp: string;
  tokens?: TokensInfo;
  isError?: boolean;
}

function getCurrentTimeLabel(): string {
  return new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export default function AIChatReportes() {
  const [messages, setMessages] = useState<Message[]>(() => [
    {
      id: WELCOME_MESSAGE_ID,
      sender: "ai",
      text: "¡Hola! Soy tu asistente de inteligencia artificial para Lehana Studio. Puedes preguntarme sobre finanzas (ingresos netos, comisiones, gastos), reservas o clientes inactivos, y hacerme preguntas de seguimiento.",
      timestamp: getCurrentTimeLabel(),
    },
  ]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);

  // Referencia para desplazar automáticamente el chat al último mensaje
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;
    container.scrollTo({
      top: container.scrollHeight,
      behavior: "smooth",
    });
  }, [messages, loading]);

  // Suma rápida de tokens y costo estimado en la sesión actual (en pantalla)
  const sessionStats = useMemo(() => {
    return messages.reduce(
      (acc, msg) => {
        if (msg.tokens) {
          acc.totalTokens += msg.tokens.total || 0;
          acc.totalCop += msg.tokens.costo_cop || 0;
        }
        return acc;
      },
      { totalTokens: 0, totalCop: 0 }
    );
  }, [messages]);

  const handleResetChat = () => {
    setMessages([
      {
        id: WELCOME_MESSAGE_ID,
        sender: "ai",
        text: "¡Hola! Soy tu asistente de inteligencia artificial para Lehana Studio. Puedes preguntarme sobre finanzas (ingresos netos, comisiones, gastos), reservas o clientes inactivos, y hacerme preguntas de seguimiento.",
        timestamp: getCurrentTimeLabel(),
      },
    ]);
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || loading) return;

    const userMessageText = input.trim();

    // 1. Preparamos el historial previo ANTES de agregar el mensaje actual,
    // excluyendo el saludo fijo inicial y cualquier mensaje de error de red.
    const historyPayload = messages
      .filter(
        (m) =>
          m.id !== WELCOME_MESSAGE_ID &&
          !m.isError &&
          typeof m.text === "string" &&
          m.text.trim().length > 0
      )
      .slice(-MAX_HISTORY_TURNS)
      .map((m) => ({
        role: m.sender === "user" ? ("user" as const) : ("assistant" as const),
        content: m.text.trim(),
      }));

    const userMsg: Message = {
      id: Date.now().toString(),
      sender: "user",
      text: userMessageText,
      timestamp: getCurrentTimeLabel(),
    };

    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setLoading(true);

    try {
      // 2. Enviamos tanto `message` como `history` al endpoint con MCP
      const res = await fetch("/api/ai/reportes-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: userMessageText,
          history: historyPayload,
        }),
      });

      const data = await res.json();
      const hasApiError = !res.ok || Boolean(data.error);

      const aiMsg: Message = {
        id: (Date.now() + 1).toString(),
        sender: "ai",
        text:
          data.output ||
          data.error ||
          "No fue posible procesar la respuesta en este momento.",
        timestamp: getCurrentTimeLabel(),
        tokens: data.tokens,
        isError: hasApiError,
      };

      setMessages((prev) => [...prev, aiMsg]);
    } catch {
      const errorMsg: Message = {
        id: (Date.now() + 1).toString(),
        sender: "ai",
        text: "Error de comunicación con la IA. Por favor, verifica la conexión.",
        timestamp: getCurrentTimeLabel(),
        isError: true,
      };
      setMessages((prev) => [...prev, errorMsg]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="bg-white dark:bg-zinc-900/90 border border-zinc-200/80 dark:border-zinc-800 rounded-3xl p-5 shadow-xs flex flex-col h-[550px] font-sans">
      {/* CABECERA */}
      <div className="flex items-center justify-between pb-4 border-b border-zinc-100 dark:border-zinc-800 shrink-0">
        <div className="flex items-center gap-2.5">
          <div className="p-2 bg-rose-500/10 text-rose-500 rounded-2xl">
            <Sparkles size={20} />
          </div>
          <div>
            <h3 className="text-sm font-black text-zinc-900 dark:text-white">
              Asistente Virtual de Finanzas y Reservas
            </h3>
            <p className="text-[10px] text-zinc-400 font-semibold">
              Integrado con n8n & Gemini AI
              {sessionStats.totalTokens > 0 && (
                <span className="ml-1.5 text-emerald-600 dark:text-emerald-400 font-bold">
                  • Sesión: ~${Math.round(sessionStats.totalCop).toLocaleString("es-CO")} COP
                </span>
              )}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleResetChat}
          className="p-2 text-zinc-400 hover:text-rose-500 dark:hover:text-rose-400 transition-colors cursor-pointer rounded-xl hover:bg-zinc-100 dark:hover:bg-zinc-800"
          title="Reiniciar conversación y limpiar memoria"
        >
          <RefreshCw size={14} />
        </button>
      </div>

      {/* ÁREA DE CONVERSACIÓN */}
      <div
        ref={scrollContainerRef}
        className="flex-1 overflow-y-auto py-4 space-y-3 pr-2"
      >
        {messages.map((msg) => {
          const hasCopCost =
            msg.tokens && typeof msg.tokens.costo_cop === "number";

          return (
            <div
              key={msg.id}
              className={`flex items-start gap-2.5 ${
                msg.sender === "user" ? "flex-row-reverse" : "flex-row"
              }`}
            >
              <div
                className={`w-7 h-7 rounded-xl flex items-center justify-center shrink-0 text-xs font-bold ${
                  msg.sender === "user"
                    ? "bg-rose-500 text-white"
                    : "bg-zinc-100 dark:bg-zinc-800 text-rose-500"
                }`}
              >
                {msg.sender === "user" ? <User size={14} /> : <Bot size={14} />}
              </div>

              <div
                className={`max-w-[80%] rounded-2xl px-4 py-3 text-xs font-medium space-y-1 ${
                  msg.sender === "user"
                    ? "bg-rose-500 text-white rounded-tr-none"
                    : "bg-zinc-100 dark:bg-zinc-800/80 text-zinc-800 dark:text-zinc-200 rounded-tl-none border border-zinc-200/50 dark:border-zinc-700/50"
                }`}
              >
                {msg.sender === "user" ? (
                  <p className="whitespace-pre-line leading-relaxed">{msg.text}</p>
                ) : (
                  <div className="leading-relaxed space-y-2">
                    <ReactMarkdown
                      remarkPlugins={[remarkGfm]}
                      components={{
                        p: ({ children }) => <p className="mb-2 last:mb-0">{children}</p>,
                        strong: ({ children }) => (
                          <strong className="font-extrabold text-zinc-950 dark:text-white">
                            {children}
                          </strong>
                        ),
                        em: ({ children }) => (
                          <em className="italic text-zinc-600 dark:text-zinc-300">
                            {children}
                          </em>
                        ),
                        ul: ({ children }) => (
                          <ul className="list-disc pl-4 space-y-1 my-1.5">{children}</ul>
                        ),
                        ol: ({ children }) => (
                          <ol className="list-decimal pl-4 space-y-1 my-1.5">{children}</ol>
                        ),
                        li: ({ children }) => <li className="leading-relaxed">{children}</li>,
                        code: ({ children }) => (
                          <code className="bg-zinc-200/70 dark:bg-zinc-700/70 px-1.5 py-0.5 rounded font-mono text-[11px]">
                            {children}
                          </code>
                        ),
                        table: ({ children }) => (
                          <div className="overflow-x-auto my-2 rounded-xl border border-zinc-200 dark:border-zinc-700">
                            <table className="w-full text-left border-collapse text-[11px]">
                              {children}
                            </table>
                          </div>
                        ),
                        th: ({ children }) => (
                          <th className="bg-zinc-200/60 dark:bg-zinc-700/60 px-2.5 py-1.5 font-bold">
                            {children}
                          </th>
                        ),
                        td: ({ children }) => (
                          <td className="border-t border-zinc-200 dark:border-zinc-700 px-2.5 py-1.5">
                            {children}
                          </td>
                        ),
                      }}
                    >
                      {msg.text}
                    </ReactMarkdown>
                  </div>
                )}

                <span
                  className={`text-[9px] block text-right font-mono ${
                    msg.sender === "user" ? "text-rose-200" : "text-zinc-400"
                  }`}
                  title={
                    msg.tokens
                      ? `Entrada: ${msg.tokens.entrada.toLocaleString()} | Salida: ${msg.tokens.salida.toLocaleString()} | Razonamiento: ${msg.tokens.pensamiento.toLocaleString()}${
                          typeof msg.tokens.costo_usd === "number"
                            ? ` | USD: $${msg.tokens.costo_usd}`
                            : ""
                        }`
                      : undefined
                  }
                >
                  {msg.tokens ? `${msg.tokens.total.toLocaleString()} tokens • ` : ""}
                  {hasCopCost
                    ? `~$${Math.round(msg.tokens!.costo_cop!).toLocaleString("es-CO")} COP • `
                    : ""}
                  {msg.timestamp}
                </span>
              </div>
            </div>
          );
        })}

        {loading && (
          <div className="flex items-center gap-2 text-xs font-bold text-zinc-400 italic">
            <Loader2 className="animate-spin text-rose-500" size={16} />
            <span>Consultando base de datos y calculando...</span>
          </div>
        )}
      </div>

      {/* CAMPO DE TEXTO */}
      <form
        onSubmit={handleSendMessage}
        className="pt-3 border-t border-zinc-100 dark:border-zinc-800 flex gap-2 shrink-0"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ej: ¿Cuál es el balance neto de este mes? (puedes hacer repreguntas)"
          className="flex-1 bg-zinc-50 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-200 text-xs font-semibold px-4 py-3 rounded-2xl outline-none focus:border-rose-500 transition-colors"
        />
        <button
          type="submit"
          disabled={loading || !input.trim()}
          className="bg-rose-500 hover:bg-rose-600 text-white px-5 py-3 rounded-2xl text-xs font-bold transition-all disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
        >
          <Send size={14} />
          <span className="hidden sm:inline">Consultar</span>
        </button>
      </form>
    </div>
  );
}