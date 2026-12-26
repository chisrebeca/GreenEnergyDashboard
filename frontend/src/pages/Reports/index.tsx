import { useMemo, useState } from "react";
import { CalendarRange, Download, FileSpreadsheet, FileText, MapPin } from "lucide-react";
import type { Props } from "../../types";
import { allowedLocation, number } from "../../utils";
import { downloadReport } from "../../Api";

type Period = "all" | "month" | "last30" | "custom";

function dateString(date: Date) {
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 10);
}

function subtractDays(date: Date, days: number) {
  const result = new Date(date);
  result.setDate(result.getDate() - days);
  return dateString(result);
}

function datePart(value: string | null | undefined) {
  return value?.slice(0, 10) ?? "";
}

export default function Reports({
  locations,
  devices,
  measurements,
  energy,
  alerts,
  selectedLocation,
}: Props) {
  const today = dateString(new Date());
  const [period, setPeriod] = useState<Period>("all");
  const [startDate, setStartDate] = useState(subtractDays(new Date(), 29));
  const [endDate, setEndDate] = useState(today);

  const range = useMemo(() => {
    if (period === "all") return { start: "", end: "", label: "toate perioadele" };
    if (period === "month") {
      return { start: `${today.slice(0, 7)}-01`, end: today, label: "luna curentă" };
    }
    if (period === "last30") {
      return { start: subtractDays(new Date(), 29), end: today, label: "ultimele 30 de zile" };
    }
    return { start: startDate, end: endDate, label: `${startDate} – ${endDate}` };
  }, [period, startDate, endDate, today]);

  const isInRange = (value: string | null | undefined) => {
    if (!range.start || !range.end) return true;
    const day = datePart(value);
    return Boolean(day && day >= range.start && day <= range.end);
  };

  const reportRows = useMemo(() => {
    return locations
      .filter((location) => allowedLocation(selectedLocation, location.id))
      .map((location) => {
        const locationEnergy = energy.filter(
          (row) => row.location_id === location.id && isInRange(row.day)
        );
        const locationDevices = devices.filter((device) => device.location_id === location.id);
        const deviceIds = new Set(locationDevices.map((device) => device.id));
        const production = locationEnergy.reduce(
          (sum, row) => sum + Number(row.production_kwh ?? 0),
          0
        );
        const consumption = locationEnergy.reduce(
          (sum, row) => sum + Number(row.consumption_kwh ?? 0),
          0
        );

        return {
          location: location.name,
          devices: locationDevices.length,
          measurements: measurements.filter(
            (row) => deviceIds.has(row.device_id) && isInRange(row.measured_at)
          ).length,
          production,
          consumption,
          balance: production - consumption,
          activeAlerts: alerts.filter(
            (alert) =>
              alert.status === "active" &&
              alert.consumption_thresholds?.location_id === location.id &&
              isInRange(alert.alert_at)
          ).length,
        };
      });
  }, [alerts, devices, energy, locations, measurements, range.end, range.start, selectedLocation]);

  const scope = selectedLocation === "all" ? "Toate locațiile" : "Locația selectată";
  const totals = reportRows.reduce(
    (summary, row) => ({
      production: summary.production + row.production,
      consumption: summary.consumption + row.consumption,
      alerts: summary.alerts + row.activeAlerts,
    }),
    { production: 0, consumption: 0, alerts: 0 }
  );
  const [downloadError, setDownloadError] = useState("");
  const [downloading, setDownloading] = useState<"csv" | "pdf" | null>(null);

  const download = async (format: "csv" | "pdf") => {
    setDownloadError("");
    setDownloading(format);
    try {
      const { blob, fileName } = await downloadReport(format, {
        locationId: selectedLocation,
        start: range.start,
        end: range.end,
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (error) {
      setDownloadError(error instanceof Error ? error.message : "Raportul nu a putut fi descărcat.");
    } finally {
      setDownloading(null);
    }
  };

  const changeStartDate = (value: string) => {
    setStartDate(value);
    if (value > endDate) setEndDate(value);
  };

  const changeEndDate = (value: string) => {
    setEndDate(value);
    if (value < startDate) setStartDate(value);
  };

  return (
    <div className="subpage reports-page">
      <div className="subpage-heading">
        <div>
          <h2><FileText size={20} /> Rapoarte energetice</h2>
          <span>Exportă datele pentru {scope.toLowerCase()} din {range.label}.</span>
        </div>
        <div className="report-actions">
          <button className="report-button secondary" onClick={() => void download("csv")} disabled={!reportRows.length || downloading !== null}>
            <FileSpreadsheet size={17} /> {downloading === "csv" ? "Se generează..." : "Descarcă CSV"}
          </button>
          <button className="report-button" onClick={() => void download("pdf")} disabled={!reportRows.length || downloading !== null}>
            <Download size={17} /> {downloading === "pdf" ? "Se generează..." : "Descarcă PDF"}
          </button>
        </div>
      </div>

      <section className="report-period-panel" aria-label="Selectează perioada raportului">
        <div className="report-period-title">
          <span className="report-period-icon"><CalendarRange size={19} /></span>
          <div><strong>Perioada raportului</strong><small>Alege intervalul pentru datele afișate și exportate.</small></div>
        </div>
        <div className="report-period-controls">
          <label className="report-period-select">
            <span>Interval</span>
            <select value={period} onChange={(event) => setPeriod(event.target.value as Period)}>
              <option value="all">Toate perioadele</option>
              <option value="month">Luna curentă</option>
              <option value="last30">Ultimele 30 de zile</option>
              <option value="custom">Interval personalizat</option>
            </select>
          </label>
          {period === "custom" && <div className="report-custom-dates">
            <label>De la<input type="date" value={startDate} max={endDate} onChange={(event) => changeStartDate(event.target.value)} /></label>
            <span>—</span>
            <label>Până la<input type="date" value={endDate} min={startDate} max={today} onChange={(event) => changeEndDate(event.target.value)} /></label>
          </div>}
        </div>
      </section>

      {downloadError && <p className="form-error" role="alert">{downloadError}</p>}

      <div className="analytics-summary">
        <div className="data-panel"><small>Producție raportată</small><h3>{number(totals.production)} kWh</h3></div>
        <div className="data-panel"><small>Consum raportat</small><h3>{number(totals.consumption)} kWh</h3></div>
        <div className="data-panel"><small>Alerte active</small><h3>{totals.alerts}</h3></div>
      </div>

      <div className="data-panel table-scroll">
        <div className="report-table-heading">
          <div><MapPin size={17} /><h3>Previzualizare raport</h3></div>
          <span>{reportRows.length} locații · {range.label}</span>
        </div>
        <table className="energy-table">
          <thead>
            <tr><th>Locație</th><th>Dispozitive</th><th>Măsurători</th><th>Producție</th><th>Consum</th><th>Balanță</th><th>Alerte</th></tr>
          </thead>
          <tbody>
            {reportRows.map((row) => (
              <tr key={row.location}>
                <td><strong>{row.location}</strong></td><td>{row.devices}</td><td>{row.measurements}</td>
                <td>{number(row.production)} kWh</td><td>{number(row.consumption)} kWh</td>
                <td>{number(row.balance)} kWh</td><td>{row.activeAlerts}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!reportRows.length && <p>Nu există date pentru filtrul selectat.</p>}
      </div>
    </div>
  );
}
