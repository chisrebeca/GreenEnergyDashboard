import express, { type NextFunction, type Request, type Response } from "express";
import cors from "cors";
import "dotenv/config";
import { supabase } from "./supabase.js";

type Role = "admin" | "user";

type AuthenticatedRequest = Request & {
  auth?: { userId: string; role: Role };
};

type ReportRow = {
  location: string;
  devices: number;
  measurements: number;
  production: number;
  consumption: number;
  balance: number;
  activeAlerts: number;
};

const app = express();
const PORT = Number(process.env.PORT) || 3001;

app.use(cors({ origin: "http://localhost:5173" }));
app.use(express.json());

async function authenticate(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const token = req.header("authorization")?.replace(/^Bearer\s+/i, "");

  if (!token) {
    res.status(401).json({ error: "Autentificare necesară." });
    return;
  }

  const { data: { user }, error: userError } = await supabase.auth.getUser(token);

  if (userError || !user) {
    res.status(401).json({ error: "Sesiune invalidă sau expirată." });
    return;
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError) {
    res.status(500).json({ error: profileError.message });
    return;
  }

  if (!profile || (profile.role !== "admin" && profile.role !== "user")) {
    res.status(403).json({ error: "Profilul nu este configurat. Aplică migrarea pentru roluri." });
    return;
  }

  req.auth = { userId: user.id, role: profile.role };
  next();
}

function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (req.auth?.role !== "admin") {
    res.status(403).json({ error: "Doar administratorii pot modifica locațiile." });
    return;
  }

  next();
}

/** Creează cel mult o alertă pentru fiecare prag depășit într-o anumită zi. */
async function syncDailyConsumptionAlerts() {
  const [{ data: thresholds, error: thresholdsError }, { data: balances, error: balancesError }] = await Promise.all([
    supabase.from("consumption_thresholds").select("id, location_id, limit_kwh, effective_date"),
    supabase.from("daily_energy_balance").select("location_id, day, consumption_kwh"),
  ]);
  if (thresholdsError || balancesError) throw new Error(thresholdsError?.message ?? balancesError?.message);

  const thresholdIds = (thresholds ?? []).map((threshold) => threshold.id);
  if (!thresholdIds.length) return;

  const { data: recordedAlerts, error: recordedAlertsError } = await supabase
    .from("alerts")
    .select("threshold_id, consumption_date")
    .in("threshold_id", thresholdIds)
    .not("consumption_date", "is", null);
  if (recordedAlertsError) throw new Error(recordedAlertsError.message);

  const existingKeys = new Set((recordedAlerts ?? []).map((alert) => `${alert.threshold_id}:${alert.consumption_date}`));
  const alertsToCreate = (thresholds ?? []).flatMap((threshold) =>
    (balances ?? [])
      .filter((balance) => balance.location_id === threshold.location_id && balance.day >= threshold.effective_date && Number(balance.consumption_kwh ?? 0) > Number(threshold.limit_kwh))
      .filter((balance) => !existingKeys.has(`${threshold.id}:${balance.day}`))
      .map((balance) => ({
        threshold_id: threshold.id,
        consumption_date: balance.day,
        status: "active",
        message: `Consumul zilnic a depășit pragul: ${Number(balance.consumption_kwh).toFixed(2)} kWh > ${Number(threshold.limit_kwh).toFixed(2)} kWh`,
      }))
  );

  if (!alertsToCreate.length) return;
  const { error: insertError } = await supabase.from("alerts").insert(alertsToCreate);
  if (insertError) throw new Error(insertError.message);
}

const validLocation = (body: unknown) => {
  if (!body || typeof body !== "object") return null;

  const value = body as Record<string, unknown>;

  if (
    typeof value.name !== "string" ||
    !value.name.trim() ||
    value.name.trim().length > 150
  ) {
    return null;
  }

  if (
    typeof value.location_type !== "string" ||
    !["campus", "camin", "industrial", "commercial"].includes(value.location_type)
  ) {
    return null;
  }

  if (value.address != null && typeof value.address !== "string") return null;

  return {
    name: value.name.trim(),
    location_type: value.location_type,
    address: typeof value.address === "string" ? value.address.trim() || null : null,
  };
};

function csvCell(value: string | number) {
  return `"${String(value).replaceAll('"', '""')}"`;
}

function pdfSafe(value: string) {
  return value
    .replace(/[ăâ]/g, "a")
    .replace(/[ĂÂ]/g, "A")
    .replace(/[î]/g, "i")
    .replace(/[Î]/g, "I")
    .replace(/[șş]/g, "s")
    .replace(/[ȘŞ]/g, "S")
    .replace(/[țţ]/g, "t")
    .replace(/[ȚŢ]/g, "T")
    .replace(/[^\x20-\x7E]/g, "?")
    .replace(/[\\()]/g, "\\$&");
}

function pdfText(text: string, x: number, y: number, size = 10, font = "F1", color = "0.12 0.15 0.25") {
  return `BT /${font} ${size} Tf ${color} rg 1 0 0 1 ${x} ${y} Tm (${pdfSafe(text)}) Tj ET\n`;
}

function number(value: number) {
  return new Intl.NumberFormat("ro-RO", { maximumFractionDigits: 2 }).format(value);
}

function createReportPdf(rows: ReportRow[], scope: string, period: string) {
  const pageSize = 25;
  const pages = Array.from({ length: Math.max(1, Math.ceil(rows.length / pageSize)) }, (_, index) => rows.slice(index * pageSize, (index + 1) * pageSize));
  const totalProduction = rows.reduce((sum, row) => sum + row.production, 0);
  const totalConsumption = rows.reduce((sum, row) => sum + row.consumption, 0);
  const generatedAt = new Date().toLocaleString("ro-RO");
  const firstPageId = 3;
  const fontRegularId = firstPageId + pages.length * 2;
  const fontBoldId = fontRegularId + 1;
  const objects: string[] = [];

  objects[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objects[2] = `<< /Type /Pages /Kids [${pages.map((_, index) => `${firstPageId + index * 2} 0 R`).join(" ")}] /Count ${pages.length} >>`;

  pages.forEach((pageRows, pageIndex) => {
    const pageId = firstPageId + pageIndex * 2;
    const contentId = pageId + 1;
    let content = "0.97 0.98 1 rg 0 0 595 842 re f\n0.14 0.12 0.29 rg 42 752 511 48 re f\n";
    content += pdfText("GREEN ENERGY - RAPORT DE MONITORIZARE", 58, 778, 16, "F2", "1 1 1");
    content += pdfText(`Generat: ${generatedAt}`, 58, 760, 8, "F1", "0.9 0.9 1");
    content += pdfText(`Domeniu: ${scope} | Perioada: ${period}`, 48, 725, 10);
    content += pdfText(`Productie totala: ${number(totalProduction)} kWh | Consum total: ${number(totalConsumption)} kWh | Balanta: ${number(totalProduction - totalConsumption)} kWh`, 48, 705, 9, "F2");
    content += "0.17 0.19 0.31 rg 42 670 511 20 re f\n";

    const headers: Array<[number, string]> = [[48, "Locatie"], [205, "Dispoz."], [252, "Masur."], [305, "Productie"], [385, "Consum"], [455, "Balanta"], [520, "Alerte"]];
    headers.forEach(([x, label]) => {
      content += pdfText(label, x, 677, 8, "F2", "1 1 1");
    });

    pageRows.forEach((row, index) => {
      const y = 648 - index * 21;
      if (index % 2 === 0) content += `0.93 0.95 0.99 rg 42 ${y - 6} 511 20 re f\n`;
      const location = row.location.length > 27 ? `${row.location.slice(0, 24)}...` : row.location;
      const values: Array<[number, string]> = [[48, location], [205, String(row.devices)], [252, String(row.measurements)], [305, `${number(row.production)} kWh`], [385, `${number(row.consumption)} kWh`], [455, `${number(row.balance)} kWh`], [520, String(row.activeAlerts)]];
      values.forEach(([x, value]) => {
        content += pdfText(value, x, y, 7.5);
      });
    });

    content += pdfText(`Pagina ${pageIndex + 1} din ${pages.length}`, 465, 35, 8, "F1", "0.35 0.38 0.5");
    objects[pageId] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${fontRegularId} 0 R /F2 ${fontBoldId} 0 R >> >> /Contents ${contentId} 0 R >>`;
    objects[contentId] = `<< /Length ${Buffer.byteLength(content, "utf8")} >>\nstream\n${content}endstream`;
  });

  objects[fontRegularId] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>";
  objects[fontBoldId] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>";
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  for (let id = 1; id < objects.length; id += 1) {
    offsets[id] = Buffer.byteLength(pdf, "utf8");
    pdf += `${id} 0 obj\n${objects[id]}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(pdf, "utf8");
  pdf += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let id = 1; id < objects.length; id += 1) pdf += `${String(offsets[id]).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return Buffer.from(pdf, "utf8");
}

app.get("/", (_req, res) => res.json({ message: "Green Energy API funcționează!" }));

app.use("/api", authenticate);

app.get("/api/me", (req: AuthenticatedRequest, res) => {
  res.json({ id: req.auth!.userId, role: req.auth!.role });
});

app.get("/api/locations", async (_req, res) => {
  const { data, error } = await supabase.from("locations").select("*").order("id");
  if (error) { res.status(500).json({ error: error.message }); return; }
  res.json(data);
});

app.post("/api/locations", requireAdmin, async (req, res) => {
  const values = validLocation(req.body);
  if (!values) { res.status(400).json({ error: "Completează corect numele și tipul locației." }); return; }

  const { data, error } = await supabase.from("locations").insert(values).select().single();
  if (error) { res.status(500).json({ error: error.message }); return; }
  res.status(201).json(data);
});

app.put("/api/locations/:id", requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  const values = validLocation(req.body);
  if (!Number.isSafeInteger(id) || id < 1 || !values) {
    res.status(400).json({ error: "ID sau date invalide." });
    return;
  }

  const { data, error } = await supabase
    .from("locations")
    .update(values)
    .eq("id", id)
    .select()
    .maybeSingle();
  if (error) { res.status(500).json({ error: error.message }); return; }
  if (!data) { res.status(404).json({ error: "Locația nu există." }); return; }
  res.json(data);
});

app.delete("/api/locations/:id", requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) { res.status(400).json({ error: "ID invalid." }); return; }

  const { data: existing, error: existingError } = await supabase
    .from("locations")
    .select("id")
    .eq("id", id)
    .maybeSingle();
  if (existingError) { res.status(500).json({ error: existingError.message }); return; }
  if (!existing) { res.status(404).json({ error: "Locația nu există." }); return; }

  for (const table of ["devices", "consumption_thresholds"]) {
    const { count, error } = await supabase
      .from(table)
      .select("id", { count: "exact", head: true })
      .eq("location_id", id);
    if (error) { res.status(500).json({ error: error.message }); return; }
    if ((count ?? 0) > 0) {
      res.status(409).json({
        error: "Locația are date asociate și nu poate fi ștearsă. Elimină întâi dispozitivele sau pragurile asociate.",
      });
      return;
    }
  }

  const { count: userCount, error: userError } = await supabase
    .from("user_locations")
    .select("user_id", { count: "exact", head: true })
    .eq("location_id", id);
  if (userError) { res.status(500).json({ error: userError.message }); return; }
  if ((userCount ?? 0) > 0) {
    res.status(409).json({ error: "Locația este atribuită unor utilizatori și nu poate fi ștearsă." });
    return;
  }

  const { error } = await supabase.from("locations").delete().eq("id", id);
  if (error) { res.status(409).json({ error: error.message }); return; }
  res.json({ success: true });
});

app.get("/api/devices", async (_req, res) => {
  const { data, error } = await supabase.from("devices").select("*").order("id");
  if (error) { res.status(500).json({ error: error.message }); return; }
  res.json(data);
});

app.get("/api/measurements", async (_req, res) => {
  const { data, error } = await supabase
    .from("measurements")
    .select("*")
    .order("measured_at", { ascending: false });
  if (error) { res.status(500).json({ error: error.message }); return; }
  res.json(data);
});

app.get("/api/energy", async (_req, res) => {
  const { data, error } = await supabase
    .from("daily_energy_balance")
    .select("*")
    .order("day", { ascending: false });
  if (error) { res.status(500).json({ error: error.message }); return; }
  res.json(data);
});

app.get("/api/reports/export", async (req, res) => {
  const format = req.query.format;
  const start = typeof req.query.start === "string" ? req.query.start : "";
  const end = typeof req.query.end === "string" ? req.query.end : "";
  const locationIdParam = typeof req.query.locationId === "string" ? req.query.locationId : "all";
  const datePattern = /^\d{4}-\d{2}-\d{2}$/;

  if ((format !== "csv" && format !== "pdf") || (start && !datePattern.test(start)) || (end && !datePattern.test(end)) || (start && end && start > end)) {
    res.status(400).json({ error: "Parametrii exportului sunt invalizi." });
    return;
  }

  const locationId = locationIdParam === "all" ? null : Number(locationIdParam);
  if (locationId !== null && (!Number.isSafeInteger(locationId) || locationId < 1)) {
    res.status(400).json({ error: "Locația selectată este invalidă." });
    return;
  }

  try {
    await syncDailyConsumptionAlerts();

    let locationsQuery = supabase.from("locations").select("id, name").order("id");
    if (locationId !== null) locationsQuery = locationsQuery.eq("id", locationId);
    const { data: locations, error: locationsError } = await locationsQuery;
    if (locationsError) throw new Error(locationsError.message);
    if (locationId !== null && !(locations ?? []).length) {
      res.status(404).json({ error: "Locația nu există." });
      return;
    }

    const locationIds = (locations ?? []).map((location) => location.id);
    if (!locationIds.length) {
      res.status(404).json({ error: "Nu există locații pentru raport." });
      return;
    }

    let energyQuery = supabase
      .from("daily_energy_balance")
      .select("location_id, day, production_kwh, consumption_kwh")
      .in("location_id", locationIds);
    if (start) energyQuery = energyQuery.gte("day", start);
    if (end) energyQuery = energyQuery.lte("day", end);

    const [{ data: devices, error: devicesError }, { data: energy, error: energyError }, { data: alerts, error: alertsError }] = await Promise.all([
      supabase.from("devices").select("id, location_id").in("location_id", locationIds),
      energyQuery,
      supabase.from("alerts").select("status, alert_at, consumption_thresholds(location_id)").eq("status", "active"),
    ]);
    if (devicesError || energyError || alertsError) throw new Error(devicesError?.message ?? energyError?.message ?? alertsError?.message);

    const deviceIds = (devices ?? []).map((device) => device.id);
    let measurements: Array<{ device_id: number; measured_at: string }> = [];
    if (deviceIds.length) {
      let measurementsQuery = supabase.from("measurements").select("device_id, measured_at").in("device_id", deviceIds);
      if (start) measurementsQuery = measurementsQuery.gte("measured_at", `${start}T00:00:00`);
      if (end) measurementsQuery = measurementsQuery.lte("measured_at", `${end}T23:59:59.999Z`);
      const { data, error } = await measurementsQuery;
      if (error) throw new Error(error.message);
      measurements = data ?? [];
    }

    const isInRange = (value: string) => !start || !end || (value.slice(0, 10) >= start && value.slice(0, 10) <= end);
    const reportRows: ReportRow[] = (locations ?? []).map((location) => {
      const locationDevices = (devices ?? []).filter((device) => device.location_id === location.id);
      const locationDeviceIds = new Set(locationDevices.map((device) => device.id));
      const locationEnergy = (energy ?? []).filter((row) => row.location_id === location.id);
      const production = locationEnergy.reduce((sum, row) => sum + Number(row.production_kwh ?? 0), 0);
      const consumption = locationEnergy.reduce((sum, row) => sum + Number(row.consumption_kwh ?? 0), 0);
      const activeAlerts = (alerts ?? []).filter((alert) => {
        const threshold = Array.isArray(alert.consumption_thresholds)
          ? alert.consumption_thresholds[0]
          : alert.consumption_thresholds as unknown as { location_id?: number } | null;
        return threshold?.location_id === location.id && isInRange(alert.alert_at);
      }).length;

      return {
        location: location.name,
        devices: locationDevices.length,
        measurements: measurements.filter((measurement) => locationDeviceIds.has(measurement.device_id)).length,
        production,
        consumption,
        balance: production - consumption,
        activeAlerts,
      };
    });

    const scope = locationId === null ? "Toate locațiile" : reportRows[0].location;
    const period = start && end ? `${start} – ${end}` : "toate perioadele";
    const fileDate = new Date().toISOString().slice(0, 10);
    res.setHeader("Content-Disposition", `attachment; filename=raport-energie-${fileDate}.${format}`);

    if (format === "csv") {
      const lines = [
        ["Raport energie", scope],
        ["Perioadă", period],
        [],
        ["Locație", "Dispozitive", "Măsurători", "Producție (kWh)", "Consum (kWh)", "Balanță (kWh)", "Alerte active"],
        ...reportRows.map((row) => [row.location, row.devices, row.measurements, row.production.toFixed(2), row.consumption.toFixed(2), row.balance.toFixed(2), row.activeAlerts]),
      ];
      res.type("text/csv; charset=utf-8").send(`\uFEFF${lines.map((line) => line.map(csvCell).join(",")).join("\n")}`);
      return;
    }

    res.type("application/pdf").send(createReportPdf(reportRows, scope, period));
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : "Raportul nu a putut fi generat." });
  }
});

app.get("/api/alerts", async (_req, res) => {
  try {
    await syncDailyConsumptionAlerts();
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : "Nu s-au putut sincroniza alertele." });
    return;
  }

  const { data, error } = await supabase
    .from("alerts")
    .select("*, consumption_thresholds(location_id, limit_kwh)")
    .order("alert_at", { ascending: false });
  if (error) { res.status(500).json({ error: error.message }); return; }
  res.json(data);
});

app.patch("/api/alerts/:id", requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  const status = req.body?.status;
  if (!Number.isSafeInteger(id) || id < 1 || !["active", "resolved"].includes(status)) {
    res.status(400).json({ error: "ID sau status invalid." });
    return;
  }

  const { data, error } = await supabase.from("alerts").update({ status }).eq("id", id).select("id, status").maybeSingle();
  if (error) { res.status(500).json({ error: error.message }); return; }
  if (!data) { res.status(404).json({ error: "Alerta nu există." }); return; }
  res.json(data);
});

app.listen(PORT, () => console.log(`Server pornit: http://localhost:${PORT}`));
