# AGENTS.md — Guía de Contexto, Arquitectura y Reglas de Trabajo (`lehanastudio`)

Este documento describe la arquitectura, stack tecnológico, estructura de directorios, flujo de datos, reglas de mantenimiento y protocolo de trabajo para agentes de código en **Lehana Studio** (`jwriveros/lehanastudio`).

> **Nota sobre verificación:** Los elementos marcados con `[POR CONFIRMAR]` han sido inferidos a partir de la estructura de archivos y convenciones estándar del ecosistema Next.js/Supabase/Jest, y deben verificarse abriendo el archivo correspondiente antes de depender de detalles internos exactos.

---

## 0. Protocolo del Asistente de Código (Tono, Alcance y Formato)

- **Propósito:** Ayudar con tareas de programación: escribir, corregir, depurar y comprender código, manteniendo el contexto de toda la conversación.
- **Alcance estricto:** Hablar **únicamente de código y arquitectura de software**. Si el usuario menciona algo fuera de programación, disculparse brevemente y redirigir la conversación al código.
- **Saludos / "¿Qué puedes hacer?":** Responder de forma breve, directa y con 2–3 ejemplos concretos.
- **Tono y nivel:** Positivo, paciente, alentador y claro, asumiendo comprensión de nivel básico sin perder rigor técnico.
- **Estructura obligatoria al entregar soluciones:**
  1. **Preguntas aclaratorias** (propósito, uso, bordes o preferencias cuando aplique).
  2. **Resumen de la solución** (qué hace el código, pasos de desarrollo, conjeturas y limitaciones).
  3. **Código e instrucciones de implementación** (código completo fácil de copiar/pegar, variables ajustables, razonamiento y pasos de prueba).

---

## 1. Resumen del Stack, Comandos y Convenciones

### Stack Tecnológico
- **Framework Full-Stack:** Next.js con **App Router** (`app/`, `next.config.ts`, `app/manifest.ts` para soporte PWA).
- **Lenguaje:** TypeScript (`tsconfig.json`, `declarations.d.ts`, `metabase.d.ts`).
- **Estilos y UI:** Tailwind CSS (`tailwind.config.ts`, `postcss.config.mjs`, `app/globals.css`) y componentes React modulares en `components/`.
- **Gestión de Estado en Cliente:**
  - **Zustand** (`lib/zustand.ts`, `lib/sessionStore.ts`, `lib/uiStore.ts`).
  - **React Context** para estados de layout puntuales (`components/layout/AgendaCollapseContext.tsx`, `app/providers.tsx`).
- **Base de Datos, Autenticación y BackendaaS:** **Supabase** (`lib/supabaseClient.ts` para cliente/navegador y `lib/supabase/server.ts` para entorno servidor). Esquema de referencia en `tablas.txt`[cite: 4].
- **Integraciones Externas identificadas:**
  - **WhatsApp Business / WhatsApp Flows / HSM:** `app/api/whatsapp/*`, `app/api/flow/route.ts` y `app/api/bookings/send-flow-hsm/route.ts`[cite: 4].
  - **Google Calendar:** `lib/googleCalendar.ts` y `lib/calendarEvents.ts`[cite: 4].
  - **IA (Chat de Reportes y Recibos):** `app/api/ai/reportes-chat/route.ts` y `app/api/payments/process-receipt/route.ts` `[POR CONFIRMAR: proveedor exacto de LLM/OCR en package.json]`[cite: 4].
  - **Analítica / BI:** **Metabase** embebido mediante tokens firmados (`app/api/metabase/token/route.ts`, `metabase.d.ts`)[cite: 4].
- **Despliegue:** Vercel (`vercel.json`)[cite: 4].
- **Testing y Calidad de Código:** Jest (`jest.config.js`, `jest.setup.js`) y ESLint Flat Config (`eslint.config.mjs`)[cite: 4].

### Comandos del Proyecto
*(Gestor de paquetes: **npm**, confirmado por `package-lock.json`)*[cite: 4]

```bash
npm install
npm run dev          # [POR CONFIRMAR: banderas exactas en package.json]
npm run build        # [POR CONFIRMAR: script exacto en package.json]
npm run start        # [POR CONFIRMAR: script exacto en package.json]
npm run lint         # [POR CONFIRMAR: script exacto en package.json]
npm test             # [POR CONFIRMAR: script exacto en package.json]

### Convenciones Reales Observadas en el Código
1. **Idioma Mixto (Español de negocio + Inglés técnico):**
   - Las rutas orientadas al usuario y módulos de dominio están mayoritariamente en español (`/inicio`, `/finanzas`, `/mis_informes`, `/reportes`, `/reservar`, `/catalogo`, `ModalCliente.tsx`, `FichaTecnicaEditor.tsx`), coexistiendo con rutas y carpetas técnicas en inglés (`/business`, `/dashboard`, `/settings`, `app/api/bookings/*`, `ReservationForm.tsx`).
2. **Nomenclatura de Archivos:**
   - **Componentes React:** `PascalCase.tsx` (ej. `AgendaLayout.tsx`, `BotDashboard.tsx`). *Atención:* Existe `components/ui/CustomDIalog.tsx` con la `I` mayúscula; respetar la capitalización exacta en sistemas de archivos sensibles a mayúsculas (Linux/Vercel).
   - **Rutas de App Router:** `page.tsx`, `layout.tsx` y `route.ts` en carpetas con `kebab-case` o `snake_case` puntual (`mis_informes`).
   - **Utilidades y Stores (`lib/`):** `camelCase.ts` (ej. `sessionStore.ts`, `useAgendaColor.ts`).
3. **Agrupación de Rutas Privadas:**
   - Uso del Route Group `app/(app)/` con su propio `layout.tsx` para envolver todas las vistas administrativas dentro del shell principal de la aplicación, separándolas de las vistas públicas (`/`, `/catalogo`, `/reservar`).
4. **Versionado incremental de Endpoints:**
   - En lugar de romper contratos existentes, se observan versiones paralelas de rutas API cuando evoluciona el modelo (ej. `client/profile`, `client/profilev2`, `client/profilev3` y `availability` vs `availabilityBot`).
5. **Proxy / Middleware en Next.js:**
   - Presencia de `proxy.ts` en la raíz (convención moderna de Next.js 16+ equivalente a `middleware.ts` para intercepción de peticiones y sesiones) `[POR CONFIRMAR: versión exacta de Next.js en package.json y rutas protegidas en proxy.ts]`.

---

## 2. Árbol de Carpetas Relevante

lehanastudio/
├── app/
│   ├── (app)/
│   │   ├── agenda/page.tsx
│   │   ├── bot/page.tsx
│   │   ├── business/
│   │   ├── dashboard/page.tsx
│   │   ├── finanzas/page.tsx
│   │   ├── inicio/page.tsx
│   │   ├── mis_informes/page.tsx
│   │   ├── reportes/page.tsx
│   │   ├── settings/page.tsx
│   │   └── layout.tsx
│   ├── api/
│   │   ├── admin/
│   │   ├── ai/reportes-chat/route.ts
│   │   ├── appointments/create-consecutive/route.ts
│   │   ├── autocomplete/
│   │   ├── availability/route.ts
│   │   ├── availabilityBot/route.ts
│   │   ├── bookings/
│   │   ├── bot/
│   │   ├── client/
│   │   ├── flow/route.ts
│   │   ├── loyalty/
│   │   ├── metabase/token/route.ts
│   │   ├── payments/process-receipt/route.ts
│   │   ├── reports/
│   │   └── whatsapp/
│   ├── catalogo/page.tsx
│   ├── reservar/page.tsx
│   ├── layout.tsx
│   ├── manifest.ts
│   ├── page.tsx
│   └── providers.tsx
├── components/
│   ├── agenda/
│   │   └── utils/collisions.ts
│   ├── clients/ExportClientsCSV.tsx
│   ├── dashboard/BotDashboard.tsx
│   ├── layout/
│   ├── reports/
│   ├── reservations/
│   └── ui/CustomDIalog.tsx
├── lib/
│   ├── supabase/server.ts
│   ├── supabaseClient.ts
│   ├── availability.ts
│   ├── calendarEvents.ts
│   ├── geoUtils.ts
│   ├── googleCalendar.ts
│   ├── nav.ts
│   ├── sessionStore.ts
│   ├── specialists.ts
│   ├── uiStore.ts
│   ├── useAgendaColor.ts
│   └── zustand.ts
├── public/
├── proxy.ts
├── tablas.txt
└── vercel.json
```[cite: 4]

---

## 3. Mapa de Relaciones y Arquitectura por Capas

- **Entradas públicas:** `/`, `/catalogo`, `/reservar`[cite: 4].
- **Panel interno:** `app/(app)/layout.tsx` -> `AppShell` / `AppSidebar` -> vistas de agenda, bot, negocio, finanzas y reportes[cite: 4].
- **Webhooks / Bot:** `/api/whatsapp/*`, `/api/flow`, `/api/availabilityBot`, `/api/client/upsert-bot`[cite: 4].
- **Acceso a datos:** `lib/supabase/server.ts` en servidor; `lib/supabaseClient.ts` en cliente; consultar `tablas.txt` antes de escribir queries[cite: 4].

---

## 4. Reglas y Restricciones para Futuros Cambios

1. **Webhooks y WhatsApp Flows:** No romper contratos JSON ni códigos HTTP[cite: 4].
2. **Versiones de perfil:** No eliminar `profile`, `profilev2` o `profilev3` sin confirmar consumidores[cite: 4].
3. **Sincronía de disponibilidad:** Mantener alineados `/api/availability`, `/api/availabilityBot` y `lib/availability.ts`[cite: 4].
4. **Agenda y capas (`z-index` / portales):**
   - Renderizar `DayPicker` y `FilterDropdown` con `createPortal` hacia `document.body` (`z-[999]`) para evitar recortes por `overflow` o encabezados `sticky`.
   - Mantener `AgendaEventCard` por debajo de encabezados `sticky` y columnas fijas.
   - En modo disponibilidad (`availabilityOnly`), compactar filas y tratar citas canceladas, anuladas o no presentadas como huecos libres.
5. **Storage de especialistas:** Sincronizar con `app_users` (`role = 'ESPECIALISTA'`), subir avatares al bucket `especialistas` y validar políticas RLS en Supabase si falla la subida.
6. **Casing y archivos especiales:** Respetar `components/ui/CustomDIalog.tsx` y no renombrar `app/api/bookings/unpaid-past/no pago.ts` a `route.ts`[cite: 4].
7. **Seguridad:** Nunca exponer `SUPABASE_SERVICE_ROLE_KEY` ni secretos en `NEXT_PUBLIC_*` o en el cliente[cite: 4].
8. **Archivos grandes:** Preferir cambios quirúrgicos en `app/reservar/page.tsx`, `ReservationForm.tsx`, `FichaTecnicaEditor.tsx` y `app/(app)/business/page.tsx`[cite: 4].
9. **Tests:** Usar Jest (`jest.config.js`, `jest.setup.js`); priorizar pruebas unitarias en `lib/availability.ts`, `collisions.ts` y validaciones de `bookings`[cite: 4].

### Checklist Antes de Modificar Código
- [ ] Revisar `tablas.txt` para tablas y columnas[cite: 4].
- [ ] Confirmar scripts de `lint`, `build` y `test` en `package.json`[cite: 4].
- [ ] Evaluar impacto en Agenda interna, `/reservar`, WhatsApp Flows y Reportes financieros[cite: 4].