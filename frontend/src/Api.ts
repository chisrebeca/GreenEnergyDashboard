import { supabase } from "./lib/supabase";
import type { UserRole } from "./types";

const API_URL = "http://localhost:3001";

export async function apiFetch(endpoint: string, options: RequestInit = {}) {
  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session) {
    throw new Error("Sesiunea a expirat. Conectează-te din nou.");
  }

  const headers = new Headers(options.headers);
  headers.set("Authorization", `Bearer ${session.access_token}`);

  return fetch(`${API_URL}${endpoint}`, {
    ...options,
    headers,
  });
}

async function getData(endpoint: string) {
  const response = await apiFetch(endpoint);

  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(body?.error ?? `Eroare API: ${response.status}`);
  }

  return response.json();
}

export const getLocations = () => getData("/api/locations");
export const getDevices = () => getData("/api/devices");
export const getEnergy = () => getData("/api/energy");
export const getMeasurements = () => getData("/api/measurements");
export const getAlerts = () => getData("/api/alerts");
export const getCurrentProfile = () =>
  getData("/api/me") as Promise<{ id: string; role: UserRole }>;

export async function downloadReport(format: "csv" | "pdf", options: {
  locationId: string;
  start: string;
  end: string;
}) {
  const params = new URLSearchParams({ format, ...options });
  const response = await apiFetch(`/api/reports/export?${params}`);

  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(body?.error ?? `Eroare la generarea raportului: ${response.status}`);
  }

  return {
    blob: await response.blob(),
    fileName: response.headers.get("content-disposition")?.match(/filename=([^;]+)/i)?.[1] ?? `raport-energie.${format}`,
  };
}
