import { useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Clock3, RotateCcw, Search, ShieldAlert } from "lucide-react";
import type { Alert, Props } from "../../types";
import { allowedLocation, number } from "../../utils";
import { apiFetch } from "../../Api";

type Filter = "all" | "active" | "resolved";

function alertDate(alert: Alert) {
  return alert.consumption_date || alert.alert_at.slice(0, 10);
}

function formatDay(day: string) {
  return new Intl.DateTimeFormat("ro-RO", { day: "2-digit", month: "long", year: "numeric" }).format(new Date(`${day}T12:00:00`));
}

function consumptionFromMessage(message: string) {
  const values = message.match(/([\d.]+)\s*kWh\s*>\s*([\d.]+)\s*kWh/i);
  return values ? { actual: Number(values[1]), limit: Number(values[2]) } : null;
}

export default function Alerts({ alerts, locations, selectedLocation, onRefresh, role }: Props) {
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const [updatingId, setUpdatingId] = useState<number | null>(null);
  const [actionError, setActionError] = useState("");
  const isAdmin = role === "admin";

  const locationName = (id: number) => locations.find((location) => location.id === id)?.name ?? `Locația ${id}`;
  const scopedAlerts = useMemo(() => alerts
    .filter((alert) => alert.consumption_thresholds && allowedLocation(selectedLocation, alert.consumption_thresholds.location_id))
    .sort((first, second) => `${alertDate(second)}${second.alert_at}`.localeCompare(`${alertDate(first)}${first.alert_at}`)), [alerts, selectedLocation]);

  const activeCount = scopedAlerts.filter((alert) => alert.status === "active").length;
  const resolvedCount = scopedAlerts.filter((alert) => alert.status === "resolved").length;
  const visibleAlerts = scopedAlerts.filter((alert) => {
    const isSelected = filter === "all" || alert.status === filter;
    const query = `${locationName(alert.consumption_thresholds!.location_id)} ${alert.message}`.toLowerCase();
    return isSelected && query.includes(search.trim().toLowerCase());
  });

  const groupedAlerts = useMemo(() => {
    const groups = new Map<string, Alert[]>();
    visibleAlerts.forEach((alert) => {
      const day = alertDate(alert);
      groups.set(day, [...(groups.get(day) ?? []), alert]);
    });
    return [...groups.entries()];
  }, [visibleAlerts]);

  const updateStatus = async (alert: Alert) => {
    if (!isAdmin) return;
    setUpdatingId(alert.id);
    setActionError("");
    try {
      const status = alert.status === "active" ? "resolved" : "active";
      const response = await apiFetch(`/api/alerts/${alert.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      if (!response.ok) {
        const result = await response.json().catch(() => null);
        throw new Error(
          result?.error ?? "Statusul nu a putut fi actualizat. Repornește serverul backend pentru a încărca noul endpoint de alerte."
        );
      }
      await onRefresh();
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Eroare la actualizarea alertei.");
    } finally { setUpdatingId(null); }
  };

  return (
    <div className="subpage alerts-center">
      <section className="alerts-hero">
        <div className="alerts-hero-icon"><ShieldAlert size={25} /></div>
        <div className="alerts-hero-copy"><span>CENTRU DE NOTIFICĂRI</span><h2>Alerte de depășire</h2><p>Urmărește depășirile de consum pentru fiecare locație, cu o singură alertă înregistrată pe zi și prag.</p></div>
        <div className="alerts-live-indicator"><span /> Monitorizare activă</div>
      </section>

      <section className="alert-summary-grid" aria-label="Sumar alerte">
        <div className="alert-summary-card active"><span>ALERTE ACTIVE</span><strong>{activeCount}</strong><small>Necesită verificare</small></div>
        <div className="alert-summary-card resolved"><span>REZOLVATE</span><strong>{resolvedCount}</strong><small>Înregistrate în istoric</small></div>
        <div className="alert-summary-card total"><span>TOTAL ÎN SELECȚIE</span><strong>{scopedAlerts.length}</strong><small>O alertă / prag / zi</small></div>
      </section>

      <section className="alerts-workspace">
        <div className="alerts-workspace-head">
          <div><h3>Notificări</h3><span>Depășiri detectate în locațiile selectate</span></div>
          <div className="alerts-filter-group" role="group" aria-label="Filtre alerte">
            {(["all", "active", "resolved"] as Filter[]).map((item) => <button key={item} className={filter === item ? "selected" : ""} onClick={() => setFilter(item)}>{item === "all" ? "Toate" : item === "active" ? "Active" : "Rezolvate"}<span>{item === "all" ? scopedAlerts.length : item === "active" ? activeCount : resolvedCount}</span></button>)}
          </div>
        </div>

        <div className="alerts-toolbar"><label className="alerts-search"><Search size={18} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Caută după locație sau mesaj..." /></label><span className="alerts-dedup-note"><CheckCircle2 size={16} /> Fără alerte duplicate în aceeași zi</span></div>
        {actionError && <p className="alerts-action-error">{actionError}</p>}

        <div className="alerts-timeline">
          {groupedAlerts.map(([day, dayAlerts]) => <section className="alert-day-group" key={day}>
            <div className="alert-day-title"><span>{formatDay(day)}</span><small>{dayAlerts.length} {dayAlerts.length === 1 ? "depășire" : "depășiri"}</small></div>
            <div className="alert-day-list">
              {dayAlerts.map((alert) => {
                const threshold = alert.consumption_thresholds!;
                const values = consumptionFromMessage(alert.message);
                const active = alert.status === "active";
                return <article className={`alert-violation-card ${active ? "is-active" : "is-resolved"}`} key={alert.id}>
                  <div className="alert-violation-icon">{active ? <AlertTriangle size={22} /> : <CheckCircle2 size={22} />}</div>
                  <div className="alert-violation-main"><div className="alert-violation-head"><div><strong>{active ? "Prag de consum depășit" : "Depășire rezolvată"}</strong><span>{locationName(threshold.location_id)}</span></div><span className={`alert-status ${active ? "active" : "resolved"}`}>{active ? "Activă" : "Rezolvată"}</span></div><p>{alert.message}</p><div className="alert-metadata"><span><Clock3 size={14} /> Zi monitorizată: {formatDay(alertDate(alert))}</span><span>Prag: {number(Number(threshold.limit_kwh))} kWh</span>{values && <span>Consum: {number(values.actual)} kWh</span>}</div></div>
                  {isAdmin && <button className="alert-status-action" disabled={updatingId === alert.id} onClick={() => updateStatus(alert)}>{active ? <><CheckCircle2 size={16} /> Marchează rezolvată</> : <><RotateCcw size={16} /> Reactivează</>}</button>}
                </article>;
              })}
            </div>
          </section>)}
          {!groupedAlerts.length && <div className="alerts-empty"><ShieldAlert size={24} /><strong>Nu există alerte pentru filtrele alese.</strong><span>Orice depășire nouă va apărea aici o singură dată pentru ziua respectivă.</span></div>}
        </div>
      </section>
    </div>
  );
}
