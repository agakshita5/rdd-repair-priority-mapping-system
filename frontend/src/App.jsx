import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  MapContainer, TileLayer, Marker, Popup, useMapEvents, useMap
} from "react-leaflet";
import L from "leaflet";
import {
  Activity, AlertTriangle, ArrowDownRight, ArrowUpRight, Bell, Check,
  ChevronDown, CircleHelp, Clock3, Crosshair, Filter, Gauge, ImagePlus,
  Layers3, LocateFixed, MapPin, Menu, MoreHorizontal, Navigation, Plus,
  RefreshCw, Search, ShieldCheck, SlidersHorizontal, UploadCloud, X,
  Wrench, Zap
} from "lucide-react";

const API_BASE = import.meta.env.VITE_API_BASE_URL || "http://localhost:8000";
const MOCK_MODE = (import.meta.env.VITE_USE_MOCK_DATA ?? "true") === "true";

const initialReports = [
  { id: 101, title:"Large pothole", type:"Pothole", severity:"High", score:94, confidence:.96, area:2.8, status:"Reported", lat:28.6139, lng:77.2090, address:"Connaught Place, New Delhi", date:"Today, 10:42 AM", note:"Deep surface failure near the crossing." },
  { id: 102, title:"Alligator cracking", type:"Alligator Crack", severity:"High", score:88, confidence:.91, area:3.1, status:"Scheduled", lat:28.6280, lng:77.2197, address:"Mandi House, New Delhi", date:"Today, 09:18 AM", note:"Dense interconnected cracks across the lane." },
  { id: 103, title:"Longitudinal crack", type:"Longitudinal Crack", severity:"Medium", score:67, confidence:.89, area:1.4, status:"Reported", lat:28.6008, lng:77.2270, address:"India Gate, New Delhi", date:"Yesterday, 04:35 PM", note:"Crack running along the road direction." },
  { id: 104, title:"Transverse crack", type:"Transverse Crack", severity:"Medium", score:54, confidence:.86, area:1.1, status:"Repaired", lat:28.6358, lng:77.2245, address:"Kashmere Gate, New Delhi", date:"Yesterday, 01:12 PM", note:"Cross-road surface crack." },
  { id: 105, title:"Surface pothole", type:"Pothole", severity:"Low", score:31, confidence:.82, area:.6, status:"Reported", lat:28.5921, lng:77.2290, address:"Lodhi Road, New Delhi", date:"Nov 20, 11:06 AM", note:"Small pothole near road edge." },
  { id: 106, title:"Road cracking", type:"Longitudinal Crack", severity:"Low", score:24, confidence:.79, area:.5, status:"Scheduled", lat:28.6210, lng:77.2000, address:"Patel Chowk, New Delhi", date:"Nov 20, 09:20 AM", note:"Minor linear crack." }
];

const severityColor = { High:"#ef4444", Medium:"#f59e0b", Low:"#eab308" };
const statusColor = { Reported:"reported", Scheduled:"scheduled", Repaired:"repaired" };

function markerIcon(severity, status) {
  const color = status === "Repaired" ? "#16a36a" : severityColor[severity] || "#f59e0b";
  return L.divIcon({
    className:"damage-marker-wrap",
    html:`<div class="damage-marker ${status === "Repaired" ? "is-repaired" : ""}" style="--marker:${color}"><span></span></div>`,
    iconSize:[28,28], iconAnchor:[14,14], popupAnchor:[0,-13]
  });
}

function MapClickHandler({ onPick }) {
  useMapEvents({ click(e) { onPick({ lat:e.latlng.lat, lng:e.latlng.lng }); } });
  return null;
}
function MapFlyTo({ selected }) {
  const map = useMap();
  useEffect(() => { if (selected) map.flyTo([selected.lat, selected.lng], 15, { duration:.8 }); }, [selected, map]);
  return null;
}

// Backend damage codes -> readable names
const DAMAGE_LABELS = { D00:"Longitudinal Crack", D10:"Transverse Crack", D20:"Alligator Crack", D40:"Pothole" };
// Backend total_score is small (sum of weight x area x confidence). Shown as 0-100,
// where 0.20 or more = 100. (High priority starts at 0.10 = 50/100.)
const SCORE_FULL = 0.2;
const INDIA_CENTER = [22.5, 79.0];

function normalizeReport(item, index=0) {
  const coords = item.coordinates || item.location || {};
  const lat = item.latitude ?? item.lat ?? coords.latitude ?? coords.lat;
  const lng = item.longitude ?? item.lng ?? item.lon ?? coords.longitude ?? coords.lng ?? coords.lon;
  const rawSeverity = String(item.severity || item.priority || "Medium");
  const severity = /high|critical/i.test(rawSeverity) ? "High" : /low/i.test(rawSeverity) ? "Low" : "Medium";
  const types = (item.damage_types || []).map(t => DAMAGE_LABELS[t] || t);
  const score = item.total_score !== undefined
    ? Math.round(Math.min(item.total_score / SCORE_FULL, 1) * 100)
    : Number(item.score ?? item.priority_score ?? 50);
  const when = item.updated_at || item.created_at || item.date;
  return {
    id:item.id ?? item.location_id ?? index+1,
    title:item.title || (types.length ? types.join(" + ") : null) || item.damage_type || "Road damage",
    type:types.join(", ") || item.damage_type || item.type || "Road damage",
    severity, score,
    confidence:Number(item.max_confidence ?? item.confidence ?? 0),
    area:Number(item.area ?? item.area_estimate ?? 1),
    status:["Reported","Scheduled","Repaired"].includes(item.status) ? item.status : "Reported",
    lat:Number(lat), lng:Number(lng),
    address:item.address || (item.simulated ? "Simulated location (demo data)" : `${Number(lat).toFixed(5)}, ${Number(lng).toFixed(5)}`),
    date:when && !isNaN(Date.parse(when)) ? new Date(when).toLocaleString() : (when || "Recently reported"),
    imageUrl:item.image_url ? `${API_BASE}${item.image_url}` : item.imageUrl || null,
    detections:item.n_detections,
    note:item.note || (item.n_detections !== undefined ? `${item.n_detections} detection(s) from ${item.n_images} image(s).` : "")
  };
}

async function apiRequest(path, options={}) {
  const response = await fetch(`${API_BASE}${path}`, options);
  if (!response.ok) {
    let detail = "";
    try { const err = await response.json(); detail = typeof err.detail === "string" ? err.detail : ""; } catch {}
    throw new Error(detail ? `API error (${response.status}): ${detail}` : `API request failed (${response.status})`);
  }
  return response.status === 204 ? null : response.json();
}

function App() {
  const [reports, setReports] = useState(MOCK_MODE ? initialReports : []);
  const [activeTab, setActiveTab] = useState("Overview");
  const [filterSeverity, setFilterSeverity] = useState("All severity");
  const [filterStatus, setFilterStatus] = useState("All status");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState("");
  const [pin, setPin] = useState(null);
  const [manualPin, setManualPin] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState("");
  const [mobileMenu, setMobileMenu] = useState(false);
  const fileRef = useRef(null);

  const notify = (message) => { setToast(message); window.clearTimeout(notify.timer); notify.timer = window.setTimeout(()=>setToast(""), 3200); };

  const loadReports = async () => {
    if (MOCK_MODE) return;
    try {
      const data = await apiRequest("/locations");
      const rows = Array.isArray(data) ? data : data?.locations || data?.items || [];
      setReports(rows.map(normalizeReport));
    } catch (err) { notify("Could not load locations. Check that FastAPI is running."); }
  };
  useEffect(() => { loadReports(); }, []);

  const visibleReports = useMemo(() => reports
    .filter(r => filterSeverity === "All severity" || r.severity === filterSeverity)
    .filter(r => filterStatus === "All status" || r.status === filterStatus)
    .filter(r => `${r.title} ${r.type} ${r.address}`.toLowerCase().includes(query.toLowerCase()))
    .sort((a,b)=>b.score-a.score), [reports,filterSeverity,filterStatus,query]);

  const stats = useMemo(() => ({
    total:reports.length, high:reports.filter(r=>r.severity==="High" && r.status!=="Repaired").length,
    scheduled:reports.filter(r=>r.status==="Scheduled").length,
    repaired:reports.filter(r=>r.status==="Repaired").length
  }), [reports]);

  const chooseFile = (f) => {
    if (!f) return;
    if (!f.type.startsWith("image/")) { notify("Please select an image file."); return; }
    setFile(f); setPreview(URL.createObjectURL(f)); setPin(null); setManualPin(false);
  };

  const getCurrentLocation = () => {
    if (!navigator.geolocation) { notify("Location is not supported by this browser."); return; }
    navigator.geolocation.getCurrentPosition(
      p => { setPin({lat:p.coords.latitude,lng:p.coords.longitude}); setManualPin(false); },
      () => notify("Location unavailable. Click the map to drop a pin."),
      { enableHighAccuracy:true, timeout:10000 }
    );
  };

  const submitDetection = async (e) => {
    e.preventDefault();
    if (!file) { notify("Choose a road image first."); return; }
    if (!pin) { notify("Please add a location using GPS or pin-drop on the map."); return; }
    setBusy(true);
    try {
      if (MOCK_MODE) {
        await new Promise(r=>setTimeout(r,1100));
        const mock = {
          id:Date.now(), title:"New road damage", type:"Pothole", severity:"High",
          score:Math.round(65+Math.random()*30), confidence:.93, area:1.8,
          status:"Reported", lat:pin.lat, lng:pin.lng, address:`Pinned location · ${pin.lat.toFixed(5)}, ${pin.lng.toFixed(5)}`,
          date:"Just now", note:"Demo detection result. Connect FastAPI for real YOLO predictions."
        };
        setReports(prev=>[mock,...prev]); setSelected(mock); notify("Demo detection added to the priority map.");
      } else {
        const body = new FormData();
        body.append("file",file);
        body.append("lat",String(pin.lat));
        body.append("lon",String(pin.lng));
        const result = await apiRequest("/detect",{method:"POST",body});
        await loadReports();
        if (result?.location) {
          setSelected(normalizeReport(result.location));
          notify(`${result.detections.length} damage(s) detected in ${Math.round(result.inference_ms)} ms.`);
        } else {
          notify("No road damage detected in this image.");
        }
      }
      setUploadOpen(false); setFile(null); setPreview(""); setPin(null);
    } catch(err) { notify(err.message || "Detection failed. Please try again."); }
    finally { setBusy(false); }
  };

  const updateStatus = async (report, status) => {
    const previous = reports;
    setReports(rows=>rows.map(r=>r.id===report.id?{...r,status}:r));
    if (!MOCK_MODE) {
      try {
        await apiRequest(`/locations/${report.id}/status`,{
          method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({status})
        });
      } catch(err) { setReports(previous); notify("Status update failed. Please check the API."); return; }
    }
    notify(`Location marked as ${status.toLowerCase()}.`);
  };

  const navItems = [
    {name:"Overview",icon:Layers3},{name:"Damage map",icon:MapPin},{name:"Reports",icon:Activity}
  ];

  return <div className="app-shell">
    <aside className={`sidebar ${mobileMenu?"mobile-open":""}`}>
      <div className="brand"><div className="brand-mark"><Navigation size={20}/></div><div><strong>Road<span>Watch</span></strong><small>REPAIR INTELLIGENCE</small></div><button className="mobile-close" onClick={()=>setMobileMenu(false)}><X size={18}/></button></div>
      <div className="workspace-label">WORKSPACE</div>
      <nav>{navItems.map(({name,icon:Icon})=><button key={name} className={`nav-item ${activeTab===name?"active":""}`} onClick={()=>{setActiveTab(name);setMobileMenu(false);}}><Icon size={18}/><span>{name}</span>{name==="Reports"&&<b>{reports.length}</b>}</button>)}</nav>
      <div className="sidebar-bottom">
        <div className="system-card"><div className="system-head"><span className="live-dot"></span> SYSTEM STATUS</div><strong>{MOCK_MODE?"Demo environment":"API connection mode"}</strong><small>{MOCK_MODE?"Using local sample data":"FastAPI · "+API_BASE}</small></div>
        <div className="profile"><div className="avatar">RW</div><div><strong>RoadWatch Admin</strong><small>Project workspace</small></div><MoreHorizontal size={18}/></div>
      </div>
    </aside>

    <main className="main-content">
      <header className="topbar">
        <div className="top-left"><button className="mobile-menu" onClick={()=>setMobileMenu(true)}><Menu/></button><div className="breadcrumb">Workspace <span>/</span> <b>{activeTab}</b></div></div>
        <div className="top-actions"><span className={`mode-pill ${MOCK_MODE?"demo":""}`}><span></span>{MOCK_MODE?"DEMO DATA":"LIVE API"}</span><button className="icon-button" title="Refresh locations" onClick={loadReports}><RefreshCw size={17}/></button><button className="icon-button notification"><Bell size={17}/><i/></button><div className="top-avatar">A</div></div>
      </header>

      <div className="page-wrap">
        <section className="page-heading">
          <div><div className="eyebrow"><span className="eyebrow-line"></span> ROAD CONDITION MONITORING</div><h1>{activeTab==="Reports"?"Damage reports":activeTab==="Damage map"?"Damage intelligence map":"Repair priority dashboard"}</h1><p>Detect road damage, identify critical locations, and prioritize repairs.</p></div>
          <button className="primary-button" onClick={()=>setUploadOpen(true)}><Plus size={18}/> New detection</button>
        </section>

        <section className="stats-grid">
          <StatCard icon={Layers3} label="Total locations" value={stats.total} foot="All recorded detections" tone="blue" trend="Live records"/>
          <StatCard icon={AlertTriangle} label="High priority" value={stats.high} foot="Require urgent inspection" tone="red" trend="Needs attention"/>
          <StatCard icon={Clock3} label="Scheduled repairs" value={stats.scheduled} foot="Work planned" tone="amber" trend="In progress"/>
          <StatCard icon={ShieldCheck} label="Repaired locations" value={stats.repaired} foot="Marked as completed" tone="green" trend="Resolved"/>
        </section>

        <section className="content-grid">
          <div className="panel map-panel">
            <div className="panel-heading"><div><div className="panel-title">Damage location map</div><div className="panel-subtitle">Geospatial view of detected road damage</div></div><button className="small-outline" onClick={()=>setActiveTab("Damage map")}><Crosshair size={14}/> Explore map</button></div>
            <div className="map-container">
              <MapContainer center={MOCK_MODE?[28.6139,77.2090]:INDIA_CENTER} zoom={MOCK_MODE?12:5} scrollWheelZoom={true} zoomControl={true}>
                <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"/>
                {reports.map(r=><Marker key={r.id} position={[r.lat,r.lng]} icon={markerIcon(r.severity,r.status)} eventHandlers={{click:()=>setSelected(r)}}><Popup><div className="map-popup"><strong>{r.title}</strong><span>{r.address}</span><b className={`severity-text ${r.severity.toLowerCase()}`}>{r.severity} priority · {r.score}/100</b></div></Popup></Marker>)}
                {selected&&<MapFlyTo selected={selected}/>}
              </MapContainer>
              <div className="map-legend"><strong>PRIORITY LEVEL</strong><span><i className="legend-dot high"/>High</span><span><i className="legend-dot medium"/>Medium</span><span><i className="legend-dot low"/>Low</span><span><i className="legend-dot repaired"/>Repaired</span></div>
              <div className="map-count"><MapPin size={13}/>{reports.length} mapped locations</div>
            </div>
          </div>

          <div className="panel priority-panel">
            <div className="panel-heading"><div><div className="panel-title">Priority queue</div><div className="panel-subtitle">Ranked by repair-priority score</div></div><span className="queue-count">{visibleReports.length} ITEMS</span></div>
            <div className="filter-row"><div className="search-box"><Search size={15}/><input placeholder="Search locations..." value={query} onChange={e=>setQuery(e.target.value)}/></div><select value={filterSeverity} onChange={e=>setFilterSeverity(e.target.value)}><option>All severity</option><option>High</option><option>Medium</option><option>Low</option></select></div>
            <div className="queue-list">
              {visibleReports.slice(0,6).map((r,i)=><button className={`queue-item ${selected?.id===r.id?"selected":""}`} key={r.id} onClick={()=>setSelected(r)}>
                <div className={`rank-number ${r.severity.toLowerCase()}`}>{String(i+1).padStart(2,"0")}</div>
                <div className="queue-info"><strong>{r.title}</strong><span><MapPin size={12}/>{r.address}</span><div className="queue-meta"><span className={`severity-tag ${r.severity.toLowerCase()}`}>{r.severity}</span><span className="queue-type">{r.type}</span></div></div>
                <div className="score-wrap"><strong>{r.score}</strong><small>SCORE</small></div>
              </button>)}
              {visibleReports.length===0&&<div className="empty-state">No locations match these filters.</div>}
            </div>
            <button className="view-all" onClick={()=>setActiveTab("Reports")}>View all reports <ArrowUpRight size={15}/></button>
          </div>
        </section>

        <section className="panel reports-panel">
          <div className="panel-heading"><div><div className="panel-title">Recent detections</div><div className="panel-subtitle">Review findings and manage repair progress</div></div><div className="table-tools"><select value={filterStatus} onChange={e=>setFilterStatus(e.target.value)}><option>All status</option><option>Reported</option><option>Scheduled</option><option>Repaired</option></select><button className="small-outline" onClick={()=>{setFilterStatus("All status");setFilterSeverity("All severity");setQuery("");}}><Filter size={14}/> Reset filters</button></div></div>
          <div className="table-scroll"><table><thead><tr><th>LOCATION / DAMAGE</th><th>PRIORITY</th><th>CONFIDENCE</th><th>REPAIR STATUS</th><th>REPORTED</th><th></th></tr></thead><tbody>
            {visibleReports.slice(0,8).map(r=><tr key={r.id}><td><div className="location-cell"><span className={`table-dot ${r.severity.toLowerCase()}`}></span><div><strong>{r.title}</strong><small>{r.address}</small></div></div></td><td><div className="priority-cell"><strong>{r.score}</strong><span className={`severity-tag ${r.severity.toLowerCase()}`}>{r.severity}</span></div></td><td><div className="confidence"><div><span style={{width:`${Math.round(r.confidence*100)}%`}}/></div><small>{Math.round(r.confidence*100)}%</small></div></td><td><select className={`status-select ${statusColor[r.status]}`} value={r.status} onChange={e=>updateStatus(r,e.target.value)}><option>Reported</option><option>Scheduled</option><option>Repaired</option></select></td><td className="date-cell">{r.date}</td><td><button className="row-more" onClick={()=>setSelected(r)}><MoreHorizontal size={18}/></button></td></tr>)}
          </tbody></table>{visibleReports.length===0&&<div className="empty-state">No reports found.</div>}</div>
        </section>

        <footer className="footer"><span>© 2026 RoadWatch · Road Damage Detection & Repair Prioritization</span><span><span className="live-dot"/> {MOCK_MODE?"Demo mode active":"Connected to backend"}</span></footer>
      </div>
    </main>

    {uploadOpen&&<div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setUploadOpen(false);}}><div className="upload-modal">
      <div className="modal-heading"><div><div className="eyebrow">NEW INSPECTION</div><h2>Upload road image</h2><p>Submit a road photo and attach its geographic location.</p></div><button className="icon-button" onClick={()=>setUploadOpen(false)}><X/></button></div>
      <form onSubmit={submitDetection}>
        <div className={`dropzone ${preview?"has-preview":""}`} onClick={()=>fileRef.current?.click()} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();chooseFile(e.dataTransfer.files[0]);}}>
          <input ref={fileRef} type="file" accept="image/*" hidden onChange={e=>chooseFile(e.target.files[0])}/>
          {preview?<><img src={preview} alt="Selected road preview"/><span className="change-image">Change image</span></>:<><div className="upload-icon"><ImagePlus size={23}/></div><strong>Drop your road image here</strong><span>or click to browse · JPG, PNG, WEBP</span></>}
        </div>
        <div className="location-input-heading"><div><strong>Detection location</strong><span>GPS metadata or select a point on the map</span></div><button type="button" className="small-outline" onClick={getCurrentLocation}><LocateFixed size={14}/> Use my location</button></div>
        <div className="pin-map"><MapContainer center={pin?[pin.lat,pin.lng]:(MOCK_MODE?[28.6139,77.2090]:INDIA_CENTER)} zoom={pin?15:(MOCK_MODE?11:5)} scrollWheelZoom><TileLayer attribution='&copy; OpenStreetMap' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"/><MapClickHandler onPick={p=>{setPin(p);setManualPin(true);}}/>{pin&&<Marker position={[pin.lat,pin.lng]} icon={markerIcon("High","Reported")}/>}</MapContainer><div className="pin-hint"><MapPin size={13}/> Click map to drop a location pin</div></div>
        {pin&&<div className="selected-coords"><Check size={14}/> {pin.lat.toFixed(6)}, {pin.lng.toFixed(6)} <span>{manualPin?"Manual pin":"GPS location"}</span></div>}
        <div className="modal-actions"><button type="button" className="cancel-button" onClick={()=>setUploadOpen(false)}>Cancel</button><button type="submit" className="primary-button" disabled={busy||!file||!pin}>{busy?<><RefreshCw className="spin" size={16}/> Processing...</>:<><Zap size={16}/> Run detection</>}</button></div>
      </form>
      {MOCK_MODE&&<div className="demo-note">Demo mode: a sample detection is generated. Set VITE_USE_MOCK_DATA=false to use your FastAPI endpoint.</div>}
    </div></div>}

    {selected&&<div className="detail-drawer"><div className="drawer-top"><div><span className="eyebrow">LOCATION DETAILS</span><h3>{selected.title}</h3></div><button className="icon-button" onClick={()=>setSelected(null)}><X/></button></div>{selected.imageUrl&&<a href={selected.imageUrl} target="_blank" rel="noreferrer"><img className="drawer-image" src={selected.imageUrl} alt="Detected road damage"/></a>}<div className="drawer-score"><div><small>REPAIR PRIORITY SCORE</small><strong>{selected.score}<span>/100</span></strong></div><span className={`severity-tag ${selected.severity.toLowerCase()}`}>{selected.severity} priority</span></div><div className="detail-row"><MapPin/><div><small>LOCATION</small><strong>{selected.address}</strong><span>{selected.lat.toFixed(5)}, {selected.lng.toFixed(5)}</span></div></div><div className="detail-row"><Activity/><div><small>DAMAGE TYPE</small><strong>{selected.type}</strong></div></div><div className="detail-row"><Gauge/><div><small>MODEL CONFIDENCE</small><strong>{(selected.confidence*100).toFixed(1)}%</strong></div></div><div className="detail-row"><Clock3/><div><small>REPORTED</small><strong>{selected.date}</strong></div></div>{selected.note&&<div className="detail-note">{selected.note}</div>}<label className="drawer-label">UPDATE REPAIR STATUS</label><select className={`drawer-status ${statusColor[selected.status]}`} value={selected.status} onChange={e=>{updateStatus(selected,e.target.value);setSelected({...selected,status:e.target.value});}}><option>Reported</option><option>Scheduled</option><option>Repaired</option></select><button className="drawer-close" onClick={()=>setSelected(null)}>Close details</button></div>}
    {toast&&<div className="toast"><Check size={16}/>{toast}</div>}
  </div>;
}

function StatCard({icon:Icon,label,value,foot,tone,trend}) {
  return <div className="stat-card"><div className="stat-top"><span className={`stat-icon ${tone}`}><Icon size={18}/></span><span className="stat-trend">{trend}</span></div><div className="stat-value">{value}</div><div className="stat-label">{label}</div><div className="stat-foot">{foot}</div></div>;
}

export default App;
