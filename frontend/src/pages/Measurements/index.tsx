import type { Props } from "../../types";
import { number, date, allowedLocation } from "../../utils";
import { useMemo, useState } from "react";
import { Activity, CalendarDays, ChevronLeft, ChevronRight, Gauge, Search, SlidersHorizontal } from "lucide-react";

type Period = "all" | "7" | "30" | "custom";

function isoDate(value: Date) {
  const offset = value.getTimezoneOffset() * 60_000;
  return new Date(value.getTime() - offset).toISOString().slice(0, 10);
}

function daysBefore(day: string, days: number) {
  const date = new Date(`${day}T12:00:00`);
  date.setDate(date.getDate() - days);
  return isoDate(date);
}

export default function Measurements({ measurements, devices, locations, selectedLocation }: Props) {
  const [search, setSearch] = useState("");
  const [deviceFilter, setDeviceFilter] = useState("all");
  const [period, setPeriod] = useState<Period>("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const scopedDevices = useMemo(() => devices.filter((device) => allowedLocation(selectedLocation, device.location_id)), [devices, selectedLocation]);
  const deviceById = useMemo(() => new Map(devices.map((device) => [device.id, device])), [devices]);
  const locationById = useMemo(() => new Map(locations.map((location) => [location.id, location])), [locations]);
  const latestDay = useMemo(() => measurements.reduce((latest, measurement) => measurement.measured_at.slice(0, 10) > latest ? measurement.measured_at.slice(0, 10) : latest, ""), [measurements]);
  const periodRange = useMemo(() => {
    if (period === "7" && latestDay) return { from: daysBefore(latestDay, 6), to: latestDay };
    if (period === "30" && latestDay) return { from: daysBefore(latestDay, 29), to: latestDay };
    if (period === "custom") return { from: dateFrom, to: dateTo };
    return { from: "", to: "" };
  }, [period, latestDay, dateFrom, dateTo]);

  const filtered = useMemo(() => measurements
    .filter((measurement) => {
      const device = deviceById.get(measurement.device_id);
      if (!device || !allowedLocation(selectedLocation, device.location_id)) return false;
      if (deviceFilter !== "all" && measurement.device_id !== Number(deviceFilter)) return false;
      const day = measurement.measured_at.slice(0, 10);
      if (periodRange.from && day < periodRange.from) return false;
      if (periodRange.to && day > periodRange.to) return false;
      const haystack = `${device.name} ${locationById.get(device.location_id)?.name ?? ""} ${measurement.measured_at}`.toLowerCase();
      return haystack.includes(search.trim().toLowerCase());
    })
    .sort((first, second) => second.measured_at.localeCompare(first.measured_at)), [measurements, deviceById, locationById, selectedLocation, deviceFilter, periodRange, search]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const paginated = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const totalEnergy = filtered.reduce((sum, measurement) => sum + Number(measurement.energy_kwh), 0);
  const measuredDevices = new Set(filtered.map((measurement) => measurement.device_id)).size;
  const latestMeasurement = filtered[0];

  const setFilterAndReset = (action: () => void) => { action(); setPage(1); };

  return <div className="subpage measurements-page">
    <section className="measurements-intro">
      <div className="measurements-intro-icon"><Activity size={23} /></div>
      <div><span>MONITORIZARE ÎN TIMP REAL</span><h2>Măsurători energetice</h2><p>Filtrează, compară și urmărește istoricul consumului și al producției pe fiecare dispozitiv.</p></div>
    </section>

    <section className="measurements-summary-grid">
      <div className="measurement-summary-card"><span>ÎNREGISTRĂRI AFIȘATE</span><strong>{filtered.length}</strong><small>din {measurements.length} măsurători</small></div>
      <div className="measurement-summary-card energy"><span>ENERGIE ÎN INTERVAL</span><strong>{number(totalEnergy)} <small>kWh</small></strong><small>pentru filtrele selectate</small></div>
      <div className="measurement-summary-card"><span>DISPOZITIVE MĂSURATE</span><strong>{measuredDevices}</strong><small>din {scopedDevices.length} disponibile</small></div>
      <div className="measurement-summary-card latest"><span>ULTIMA CITIRE</span><strong>{latestMeasurement ? number(Number(latestMeasurement.energy_kwh)) : "—"} <small>{latestMeasurement ? "kWh" : ""}</small></strong><small>{latestMeasurement ? date(latestMeasurement.measured_at) : "Nu există date"}</small></div>
    </section>

    <section className="measurements-workspace">
      <div className="measurements-workspace-head"><div><h3>Istoric măsurători</h3><span>Rezultatele sunt sortate de la cea mai nouă citire.</span></div><span className="measurements-count"><Gauge size={16} /> {filtered.length} rezultate</span></div>
      <div className="measurements-filters">
        <label className="measurements-search"><Search size={18} /><input value={search} onChange={(event) => setFilterAndReset(() => setSearch(event.target.value))} placeholder="Caută dispozitiv sau locație..." /></label>
        <label className="measurements-select"><SlidersHorizontal size={16} /><select value={deviceFilter} onChange={(event) => setFilterAndReset(() => setDeviceFilter(event.target.value))}><option value="all">Toate dispozitivele</option>{scopedDevices.map((device) => <option key={device.id} value={device.id}>{device.name}</option>)}</select></label>
        <label className="measurements-select"><CalendarDays size={16} /><select value={period} onChange={(event) => setFilterAndReset(() => setPeriod(event.target.value as Period))}><option value="all">Toată perioada</option><option value="7">Ultimele 7 zile</option><option value="30">Ultimele 30 zile</option><option value="custom">Interval personalizat</option></select></label>
        {period === "custom" && <div className="measurements-custom-dates"><input type="date" value={dateFrom} max={dateTo || undefined} onChange={(event) => setFilterAndReset(() => setDateFrom(event.target.value))} /><span>—</span><input type="date" value={dateTo} min={dateFrom || undefined} max={latestDay || undefined} onChange={(event) => setFilterAndReset(() => setDateTo(event.target.value))} /></div>}
      </div>

      <div className="measurements-table-wrap">
        <table className="energy-table measurements-table">
          <thead><tr><th>ID</th><th>Dispozitiv</th><th>Locație</th><th>Data măsurării</th><th>Energie</th></tr></thead>
          <tbody>{paginated.map((measurement) => {
            const device = deviceById.get(measurement.device_id);
            const location = device ? locationById.get(device.location_id) : null;
            return <tr key={measurement.id}><td>#{measurement.id}</td><td><strong>{device?.name ?? `Dispozitiv ${measurement.device_id}`}</strong></td><td><span className="measurement-location"><MapPinIcon />{location?.name ?? "Necunoscută"}</span></td><td>{date(measurement.measured_at)}</td><td><strong className="measurement-energy">{number(Number(measurement.energy_kwh))} kWh</strong></td></tr>;
          })}</tbody>
        </table>
        {!paginated.length && <div className="measurements-empty"><Activity size={22} /><strong>Nu există măsurători pentru aceste filtre.</strong><span>Încearcă o altă perioadă sau resetează căutarea.</span></div>}
      </div>

      {filtered.length > 0 && <div className="measurements-pagination"><span>Arată <strong>{(currentPage - 1) * pageSize + 1}–{Math.min(currentPage * pageSize, filtered.length)}</strong> din {filtered.length}</span><div><label>Rânduri<select value={pageSize} onChange={(event) => { setPageSize(Number(event.target.value)); setPage(1); }}><option value={10}>10</option><option value={25}>25</option><option value={50}>50</option></select></label><button disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)} aria-label="Pagina anterioară"><ChevronLeft size={17} /></button><span>Pagina {currentPage} / {totalPages}</span><button disabled={currentPage === totalPages} onClick={() => setPage(currentPage + 1)} aria-label="Pagina următoare"><ChevronRight size={17} /></button></div></div>}
    </section>
  </div>;
}

function MapPinIcon() {
  return <span className="measurement-location-dot" />;
}
