import type { Props, Location } from "../../types";
import { number, allowedLocation } from "../../utils";
import { useMemo, useState, type FormEvent } from "react";
import { CheckCircle2, ChevronRight, ExternalLink, MapPin, Navigation, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import { apiFetch } from "../../Api";

const ORADEA_QUERY = "Oradea, Bihor, România";

function mapQuery(location: Location) {
  const address = location.address?.trim();
  if (!address) return `${location.name}, ${ORADEA_QUERY}`;
  return /oradea|bihor|românia|romania/i.test(address) ? address : `${address}, ${ORADEA_QUERY}`;
}

function mapsUrl(query: string, streetView = false) {
  const params = new URLSearchParams({ api: "1", query });
  if (streetView) params.set("layer", "c");
  return `https://www.google.com/maps/search/?${params.toString()}`;
}

export default function Locations({ locations, devices, energy, selectedLocation, onRefresh, role }: Props) {
  const [search, setSearch] = useState("");
  const [selectedMapLocation, setSelectedMapLocation] = useState<Location | null>(null);
  const [editing, setEditing] = useState<Location | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [name, setName] = useState("");
  const [locationType, setLocationType] = useState("campus");
  const [address, setAddress] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const isAdmin = role === "admin";

  const allowed = (id: number) => allowedLocation(selectedLocation, id);
  const visible = useMemo(() => locations.filter(location =>
    allowed(location.id) && `${location.name} ${location.address ?? ""}`.toLowerCase().includes(search.toLowerCase())
  ), [locations, selectedLocation, search]);
  const activeLocation = visible.find(location => location.id === selectedMapLocation?.id) ?? visible[0] ?? null;
  const activeQuery = activeLocation ? mapQuery(activeLocation) : ORADEA_QUERY;

  const openForm = (location?: Location) => {
    setEditing(location ?? null);
    setName(location?.name ?? "");
    setLocationType(location?.location_type ?? "campus");
    setAddress(location?.address ?? "");
    setFormError("");
    setFormOpen(true);
  };

  const saveLocation = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!isAdmin) return;
    setSaving(true);
    setFormError("");
    try {
      const endpoint = editing ? `/api/locations/${editing.id}` : "/api/locations";
      const response = await apiFetch(endpoint, {
        method: editing ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), location_type: locationType.trim(), address: address.trim() || null }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Salvarea a eșuat.");
      await onRefresh();
      setFormOpen(false);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "Eroare necunoscută");
    } finally { setSaving(false); }
  };

  const deleteLocation = async (location: Location) => {
    if (!isAdmin || !window.confirm(`Sigur dorești să ștergi locația „${location.name}”?`)) return;
    try {
      const response = await apiFetch(`/api/locations/${location.id}`, { method: "DELETE" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Ștergerea a eșuat.");
      if (selectedMapLocation?.id === location.id) setSelectedMapLocation(null);
      await onRefresh();
    } catch (error) { window.alert(error instanceof Error ? error.message : "Eroare la ștergere"); }
  };

  const locationTotals = (location: Location) => {
    const rows = energy.filter(row => row.location_id === location.id);
    return {
      devices: devices.filter(device => device.location_id === location.id).length,
      production: rows.reduce((sum, row) => sum + Number(row.production_kwh ?? 0), 0),
    };
  };

  return (
    <div className="subpage locations-map-page">
      <div className="locations-map-toolbar">
        <div className="locations-map-search">
          <Search size={18} />
          <input aria-label="Caută o locație" placeholder="Caută locație sau adresă..." value={search} onChange={event => setSearch(event.target.value)} />
        </div>
        {isAdmin ? <button className="crud-primary" onClick={() => openForm()}><Plus size={16} /> Adaugă locație</button> : <span className="map-toolbar-note">Selectează o locație pentru detalii.</span>}
      </div>

      <div className="locations-map-layout">
        <section className="locations-directory" aria-label="Lista locațiilor">
          <div className="directory-head"><div><span>LOCAȚII ACTIVE</span><strong>{visible.length} în Oradea</strong></div><MapPin size={19} /></div>
          <div className="directory-list">
            {visible.map(location => {
              const totals = locationTotals(location);
              const isSelected = activeLocation?.id === location.id;
              return (
                <article className={`map-location-card ${isSelected ? "selected" : ""}`} key={location.id}>
                  <button className="map-location-main" onClick={() => setSelectedMapLocation(location)}>
                    <span className="location-map-marker"><MapPin size={18} /></span>
                    <span className="location-card-copy"><strong>{location.name}</strong><small>{location.address ?? "Adresă nespecificată, Oradea"}</small><span>{totals.devices} dispozitive · {number(totals.production)} kWh produși</span></span>
                    {isSelected ? <CheckCircle2 className="location-card-check" size={19} /> : <ChevronRight size={18} />}
                  </button>
                  {isAdmin && <div className="map-location-actions"><button onClick={() => openForm(location)}><Pencil size={14} /> Editează</button><button className="crud-danger" onClick={() => deleteLocation(location)}><Trash2 size={14} /> Șterge</button></div>}
                </article>
              );
            })}
            {!visible.length && <p className="locations-empty">Nu am găsit nicio locație pentru această căutare.</p>}
          </div>
        </section>

        <section className="locations-live-map" aria-label="Harta locației selectate">
          <iframe key={activeQuery} title={`Hartă Google Maps: ${activeLocation?.name ?? "Oradea"}`} src={`https://www.google.com/maps?output=embed&q=${encodeURIComponent(activeQuery)}`} loading="lazy" allowFullScreen referrerPolicy="no-referrer-when-downgrade" />
          <div className="map-location-overlay">
            <div><span>HARTĂ LIVE · ORADEA</span><strong>{activeLocation?.name ?? "Selectează o locație"}</strong><small>{activeLocation?.address ?? "Harta este centrată pe Oradea, Bihor"}</small></div>
            <div className="map-external-actions"><a href={mapsUrl(activeQuery)} target="_blank" rel="noreferrer"><ExternalLink size={16} /> Google Maps</a><a className="street-view-link" href={mapsUrl(activeQuery, true)} target="_blank" rel="noreferrer"><Navigation size={16} /> Street View</a></div>
          </div>
        </section>
      </div>

      {formOpen && <div className="crud-overlay" onClick={() => !saving && setFormOpen(false)}>
        <div className="crud-modal" role="dialog" aria-modal="true" aria-label="Formular locație" onClick={event => event.stopPropagation()}>
          <div className="crud-modal-header"><h3>{editing ? "Editează locația" : "Adaugă locație"}</h3><button type="button" onClick={() => setFormOpen(false)} disabled={saving} aria-label="Închide"><X size={20} /></button></div>
          <form onSubmit={saveLocation} className="crud-form">
            <label>Numele locației<input required maxLength={150} value={name} onChange={event => setName(event.target.value)} placeholder="Ex: Campus Universitar" /></label>
            <label>Tipul locației<select required value={locationType} onChange={event => setLocationType(event.target.value)}><option value="campus">Campus</option><option value="camin">Cămin</option><option value="industrial">Industrial</option><option value="commercial">Comercial</option></select></label>
            <label>Adresă exactă din Oradea<input value={address} onChange={event => setAddress(event.target.value)} placeholder="Ex: Strada Universității 1, Oradea" /></label>
            {formError && <p className="crud-error">{formError}</p>}
            <div className="crud-form-footer"><button type="button" onClick={() => setFormOpen(false)} disabled={saving}>Anulează</button><button className="crud-primary" type="submit" disabled={saving}>{saving ? "Se salvează..." : editing ? "Salvează modificările" : "Adaugă locația"}</button></div>
          </form>
        </div>
      </div>}
    </div>
  );
}
