import { useMemo, type CSSProperties } from "react";
import { Activity, AlertTriangle, CheckCircle2, MapPin, Sun } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { Props } from "../../types";
import { allowedLocation, number } from "../../utils";

const chartColors = ["#8d7df2", "#43cdb0", "#f5b75c", "#5aa9eb", "#ec7e98"];

export default function Dashboard({ locations, devices, energy, alerts, selectedLocation }: Props) {
  const scopedLocations = useMemo(() => locations.filter((location) => allowedLocation(selectedLocation, location.id)), [locations, selectedLocation]);
  const scopedEnergy = useMemo(() => energy.filter((row) => allowedLocation(selectedLocation, row.location_id)), [energy, selectedLocation]);

  const totals = useMemo(() => scopedEnergy.reduce((sum, row) => ({
    production: sum.production + Number(row.production_kwh ?? 0),
    consumption: sum.consumption + Number(row.consumption_kwh ?? 0),
  }), { production: 0, consumption: 0 }), [scopedEnergy]);

  const dailyData = useMemo(() => {
    const byDay = new Map<string, { day: string; production: number; consumption: number }>();
    scopedEnergy.forEach((row) => {
      const item = byDay.get(row.day) ?? { day: row.day, production: 0, consumption: 0 };
      item.production += Number(row.production_kwh ?? 0);
      item.consumption += Number(row.consumption_kwh ?? 0);
      byDay.set(row.day, item);
    });
    return [...byDay.values()].sort((first, second) => first.day.localeCompare(second.day)).slice(-7);
  }, [scopedEnergy]);

  const locationData = useMemo(() => scopedLocations.map((location, index) => {
    const rows = scopedEnergy.filter((row) => row.location_id === location.id);
    return {
      id: location.id,
      name: location.name,
      devices: devices.filter((device) => device.location_id === location.id).length,
      production: rows.reduce((sum, row) => sum + Number(row.production_kwh ?? 0), 0),
      consumption: rows.reduce((sum, row) => sum + Number(row.consumption_kwh ?? 0), 0),
      color: chartColors[index % chartColors.length],
    };
  }).sort((first, second) => second.production - first.production), [devices, scopedEnergy, scopedLocations]);

  const activeAlerts = useMemo(() => alerts
    .filter((alert) => alert.status === "active" && alert.consumption_thresholds && allowedLocation(selectedLocation, alert.consumption_thresholds.location_id))
    .sort((first, second) => second.alert_at.localeCompare(first.alert_at))
    .slice(0, 3), [alerts, selectedLocation]);

  const autonomy = totals.consumption ? Math.min(100, Math.round((totals.production / totals.consumption) * 100)) : 0;
  const pieData = locationData.filter((location) => location.production > 0);

  return <div className="energy-overview">
    <section className="overview-intro">
      <div><span>OVERVIEW ENERGETIC</span><h2>Performanță energetică</h2><p>O imagine de ansamblu a producției, consumului și alertelor pentru locațiile selectate.</p></div>
      <div className="overview-period"><Activity size={16} /> Ultimele 7 zile</div>
    </section>

    <section className="overview-top-grid">
      <article className="overview-card locations-overview-card">
        <div className="overview-card-head"><div><h3>Energie pe locații</h3><span>{locationData.length} locații monitorizate</span></div><MapPin size={19} /></div>
        <div className="overview-location-list">
          {locationData.map((location) => <div className="overview-location-row" key={location.id}>
            <span className="overview-location-dot" style={{ background: location.color }} />
            <div><strong>{location.name}</strong><small>{location.devices} dispozitive conectate</small></div>
            <span>{number(location.production)} kWh</span>
          </div>)}
          {!locationData.length && <p className="overview-empty">Nu există locații pentru selecția curentă.</p>}
        </div>
      </article>

      <article className="overview-card energy-chart-card">
        <div className="overview-card-head"><div><h3>Producție și consum</h3><span>Comparație zilnică în kWh</span></div><strong className="overview-total">{number(totals.production)} <small>kWh produși</small></strong></div>
        <div className="overview-chart-legend"><span><i className="production" /> Producție</span><span><i className="consumption" /> Consum</span></div>
        <div className="overview-main-chart">
          {dailyData.length ? <ResponsiveContainer width="100%" height="100%"><BarChart data={dailyData} barGap={5}><CartesianGrid stroke="var(--chart-grid)" vertical={false} strokeDasharray="3 5" /><XAxis dataKey="day" tickFormatter={(value: string) => value.slice(5)} stroke="var(--chart-axis)" fontSize={11} tickLine={false} axisLine={false} /><YAxis stroke="var(--chart-axis)" fontSize={10} tickLine={false} axisLine={false} /><Tooltip contentStyle={{ background: "var(--tooltip-bg)", border: "1px solid var(--tooltip-border)", borderRadius: 10, color: "var(--tooltip-text)" }} /><Bar dataKey="production" name="Producție" fill="#8d7df2" radius={[5, 5, 0, 0]} maxBarSize={26} /><Bar dataKey="consumption" name="Consum" fill="#43cdb0" radius={[5, 5, 0, 0]} maxBarSize={26} /></BarChart></ResponsiveContainer> : <div className="overview-empty">Nu există date energetice.</div>}
        </div>
      </article>

      <article className="overview-card production-split-card">
        <div className="overview-card-head"><div><h3>Producție pe locații</h3><span>Distribuția energiei generate</span></div></div>
        <div className="overview-donut-wrap">
          <ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={pieData.length ? pieData : [{ name: "Fără date", production: 1 }]} dataKey="production" nameKey="name" innerRadius={52} outerRadius={76} paddingAngle={3} stroke="none">{(pieData.length ? pieData : [{ color: "#47506d" }]).map((entry, index) => <Cell key={index} fill={entry.color} />)}</Pie></PieChart></ResponsiveContainer>
          <div className="overview-donut-center"><strong>{number(totals.production)}</strong><span>kWh</span></div>
        </div>
        <div className="overview-split-list">{locationData.slice(0, 4).map((location) => <div key={location.id}><span><i style={{ background: location.color }} />{location.name}</span><strong>{totals.production ? Math.round((location.production / totals.production) * 100) : 0}%</strong></div>)}</div>
      </article>
    </section>

    <section className="overview-bottom-grid">
      <article className="overview-card autonomy-card">
        <div className="overview-card-head"><div><h3>Autosuficiență energetică</h3><span>Producție raportată la consum</span></div></div>
        <div className="autonomy-content"><div className="autonomy-ring" style={{ "--value": `${autonomy * 3.6}deg` } as CSSProperties}><div><strong>{autonomy}%</strong><span>acoperire</span></div></div><div className="autonomy-copy"><strong>{autonomy >= 100 ? "Consum acoperit" : "Mai este loc de optimizare"}</strong><p>{number(totals.production)} kWh produși față de {number(totals.consumption)} kWh consumați.</p><span><Sun size={15} /> Energie regenerabilă monitorizată</span></div></div>
      </article>

      <article className="overview-card location-performance-card">
        <div className="overview-card-head"><div><h3>Performanța locațiilor</h3><span>Sold energetic curent</span></div></div>
        <div className="performance-list">{locationData.map((location) => <div key={location.id}><div><span className="overview-location-dot" style={{ background: location.color }} /> <strong>{location.name}</strong></div><span className={(location.production - location.consumption) >= 0 ? "positive" : "negative"}>{(location.production - location.consumption) >= 0 ? "+" : ""}{number(location.production - location.consumption)} kWh</span></div>)}</div>
      </article>

      <article className="overview-card overview-notifications-card">
        <div className="overview-card-head"><div><h3>Notificări</h3><span>Alerte care necesită atenție</span></div><AlertTriangle size={19} /></div>
        <div className="overview-alert-list">{activeAlerts.map((alert) => <div key={alert.id} className="overview-alert"><span><AlertTriangle size={15} /></span><div><strong>{locations.find((location) => location.id === alert.consumption_thresholds?.location_id)?.name ?? "Locație"}</strong><small>Prag {number(Number(alert.consumption_thresholds?.limit_kwh ?? 0))} kWh depășit</small></div></div>)}{!activeAlerts.length && <div className="overview-no-alerts"><CheckCircle2 size={18} /> Nu există alerte active.</div>}</div>
      </article>
    </section>
  </div>;
}
