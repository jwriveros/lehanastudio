export interface SpecialistCommissionRow {
  name: string;
  comision_base?: number | string | null;
  excepciones_comision?: string | Record<string, number | string> | null;
}

function normalizeKey(str: string): string {
  return String(str || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
}

export function parseCommissionExceptions(
  raw: SpecialistCommissionRow["excepciones_comision"]
): Record<string, number> {
  if (!raw) return {};
  let parsed: unknown = raw;

  if (typeof raw === "string") {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return {};
    }
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return {};
  }

  const result: Record<string, number> = {};
  for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
    const num = Number(v);
    if (!Number.isNaN(num)) {
      result[normalizeKey(k)] = num;
    }
  }
  return result;
}

/**
 * Devuelve el % de comisión de la especialista para un servicio dado
 * y cuánto le corresponde a Lehana Studio (ingreso neto del estudio).
 */
export function calculateStudioShare(params: {
  amount: number;
  specialistName?: string | null;
  serviceName?: string | null;
  specialistRow?: SpecialistCommissionRow | null;
}): {
  specialistPct: number;
  studioShare: number;
  specialistCommission: number;
} {
  const amount = Number(params.amount) || 0;
  const specNameNorm = normalizeKey(params.specialistName || "");
  const serviceNorm = normalizeKey(params.serviceName || "");

  const basePct =
    params.specialistRow?.comision_base !== undefined &&
    params.specialistRow?.comision_base !== null
      ? Number(params.specialistRow.comision_base)
      : specNameNorm === "leslie gutierrez"
      ? 100
      : 50;

  const exceptions = parseCommissionExceptions(
    params.specialistRow?.excepciones_comision
  );

  let matchedPct = Number.isNaN(basePct) ? 50 : basePct;

  for (const [excKey, excPct] of Object.entries(exceptions)) {
    if (excKey && serviceNorm.includes(excKey)) {
      matchedPct = excPct;
      break;
    }
  }

  const specialistCommission = amount * (matchedPct / 100);
  const studioShare =
    matchedPct >= 100 ? amount : Math.max(0, amount - specialistCommission);

  return {
    specialistPct: matchedPct,
    studioShare,
    specialistCommission,
  };
}