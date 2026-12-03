import { useState, useRef, useEffect, useMemo, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { gsap } from "gsap";
import { MapContainer, TileLayer, LayersControl, Circle, Polygon, Polyline, ZoomControl, useMap } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { exportCSV, exportExcel, exportPDF, exportPrint } from "../../utils/exportUtils";
import {
  Hexagon,
  Search,
  FileText,
  FileSpreadsheet,
  FileDown,
  Printer,
  ChevronDown,
  ChevronUp,
  ChevronsLeft,
  ChevronLeft,
  ChevronRight,
  ChevronsRight,
  X,
  Inbox,
  Loader2,
  AlertTriangle,
  Layers,
  Map as MapIcon,
} from "lucide-react";
import PageNumbers from "../../components/PageNumbers";
import SearchSelect from "../../components/SearchSelect";
import { useAuth } from "../../config/AuthContext";
import { listOf, apiError, naturalSort } from "../Trips/tripApi";

/* =========================================================================
   ENDPOINT (through apiFetch: token + username / role_id / role_name)
   GET /GeofenceDropdownByTypeAPIView/?geofence_user_type=<1 Plant | 2 Client | 3 Routes>
       → { count, results: [{ id, geofence_id, geofence_name, geofence_type,
            geofence_user_type, geofence_description, geofence_width,
            geofence_points, group_id, group_name, created_at }] }
   The filter is optional: without it every geofence comes back. The API
   also takes geofence_type, which this page doesn't use.
   geofence_points is a Python-style list, not JSON:
     "[{'x': 78.26, 'y': 17.60, 'r': 100}, …]"   (x = longitude, y = latitude, r = metres)
   The map draws from the points, not the geofence_type label (some
   "CIRCLE" rows carry a polygon's points, some "IS POLYGON" rows one point):
   one point → circle, two → line, three or more → polygon.
   ========================================================================= */
const EP = "/GeofenceDropdownByTypeAPIView/";

/* =========================================================================
   CALM THEME — single indigo accent, flat surfaces, subtle glass
   ========================================================================= */

const card =
  "relative rounded-2xl border border-slate-200 dark:border-white/[0.08] " +
  "bg-white/80 dark:bg-slate-900/60 backdrop-blur-md " +
  "shadow-sm shadow-slate-200/60 dark:shadow-black/30";

const inputCls =
  "w-full rounded-xl border border-slate-200 dark:border-white/[0.08] " +
  "bg-white dark:bg-white/[0.03] px-4 py-2.5 text-[14px] font-medium " +
  "text-slate-700 dark:text-slate-100 outline-none transition-colors duration-200 " +
  "placeholder:text-slate-400 placeholder:font-normal " +
  "focus:border-primary-400 focus:ring-2 focus:ring-primary-500/15 " +
  "hover:border-slate-300 dark:hover:border-white/20 [color-scheme:light] dark:[color-scheme:dark]";

const ghostBtn =
  "flex items-center justify-center rounded-xl border border-slate-200 " +
  "bg-white text-slate-500 transition-colors " +
  "enabled:cursor-pointer enabled:hover:border-primary-300 enabled:hover:bg-primary-50 enabled:hover:text-primary-600 " +
  "disabled:cursor-not-allowed disabled:opacity-40 " +
  "dark:border-white/[0.08] dark:bg-white/[0.03] dark:text-slate-400 " +
  "dark:enabled:hover:bg-primary-500/10 dark:enabled:hover:text-primary-300 dark:enabled:hover:border-primary-400/40";

/* --------------------------------- config --------------------------------- */

const PAGE_SIZE = 10;

// geofence_user_type filter: label shown → id sent
const USER_TYPES = [
  { id: "1", label: "Plant" },
  { id: "2", label: "Client" },
  { id: "3", label: "Routes" },
];

const exportBtns = [
  { label: "CSV", icon: FileText },
  { label: "Excel", icon: FileSpreadsheet },
  { label: "PDF", icon: FileDown },
  { label: "Print", icon: Printer },
];
const columns = [
  { key: "sno", label: "S.NO.", sortable: false },
  { key: "name", label: "Geofence Name" },
  { key: "userType", label: "User Type" },
  { key: "description", label: "Description" },
];
const exportColumns = [
  { key: "sno", label: "S.NO." },
  { key: "name", label: "Geofence Name" },
  { key: "userType", label: "User Type" },
  { key: "description", label: "Description" },
];
const gridCols = "grid-cols-[60px_1.3fr_0.8fr_2fr_70px]";

// badge colour per user type ("Plant Geofence" → plant)
const TYPE_TONE = {
  plant: "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-400/30 dark:bg-emerald-500/10 dark:text-emerald-300",
  client: "border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-400/30 dark:bg-sky-500/10 dark:text-sky-300",
  routes: "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-400/30 dark:bg-amber-500/10 dark:text-amber-300",
};
const toneOf = (userType) =>
  TYPE_TONE[String(userType).toLowerCase().split(" ")[0]] ||
  "border-slate-200 bg-slate-50 text-slate-600 dark:border-white/[0.1] dark:bg-white/[0.04] dark:text-slate-300";

/* --------------------------------- shapes --------------------------------- */

const NUM = "-?\\d+(?:\\.\\d+)?(?:[eE][-+]?\\d+)?";
const pick = (text, key) => {
  const m = text.match(new RegExp(`['"]${key}['"]\\s*:\\s*(${NUM})`));
  return m ? Number(m[1]) : null;
};

// "[{'x': 78.26, 'y': 17.60, 'r': 100}, …]" (or a real array) → [{ lat, lng, r }]
function parsePoints(raw) {
  const items = Array.isArray(raw)
    ? raw.map((p) => JSON.stringify(p ?? {}))
    : String(raw ?? "").match(/\{[^}]*\}/g) || [];
  return items
    .map((p) => ({ lng: pick(p, "x"), lat: pick(p, "y"), r: pick(p, "r") }))
    .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng) && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180);
}

// What to draw for one geofence, or null when it has no usable points
function toShape(row) {
  const pts = parsePoints(row.geofence_points);
  if (!pts.length) return null;
  const width = Number(row.geofence_width) || 0;
  if (pts.length === 1) {
    return { kind: "circle", center: [pts[0].lat, pts[0].lng], radius: pts[0].r || width || 50 };
  }
  const path = pts.map((p) => [p.lat, p.lng]);
  return { kind: pts.length === 2 ? "line" : "polygon", path, weight: Math.max(2, Math.min(8, width / 10 || 3)) };
}

/* ------------------------------- map modal -------------------------------- */

/* ─── MAP TILE LAYERS (same set as Trip Details) ───
   maxNativeZoom is the deepest zoom each source has real tiles for; past it
   Leaflet enlarges those tiles up to MAX_ZOOM instead of asking for tiles the
   source doesn't have (Esri answers those with "Map data not yet available"). */
const MAX_ZOOM = 21;
const MAP_TILES = [
  { key: "street", label: "Street", emoji: "🗺️", url: "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", maxNativeZoom: 19 },
  { key: "google", label: "Google", emoji: "🌐", url: "https://{s}.google.com/vt/lyrs=m&x={x}&y={y}&z={z}", subdomains: ["mt0", "mt1", "mt2", "mt3"], maxNativeZoom: 20 },
  { key: "google-hybrid", label: "Google Hybrid", emoji: "🛰️", url: "https://{s}.google.com/vt/lyrs=s,h&x={x}&y={y}&z={z}", subdomains: ["mt0", "mt1", "mt2", "mt3"], maxNativeZoom: 20 },
  { key: "satellite", label: "Satellite", emoji: "🛰️", url: "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", maxNativeZoom: 17 },
  { key: "terrain", label: "Terrain", emoji: "⛰️", url: "https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png", maxNativeZoom: 17 },
];
const DEFAULT_TILE = "google-hybrid";

const SHAPE_STYLE = { color: "#6366f1", weight: 3, fillColor: "#6366f1", fillOpacity: 0.18 };

// Fits the view to the shape once the modal has its final size
function FitToShape({ shape }) {
  const map = useMap();
  useEffect(() => {
    const fit = () => {
      map.invalidateSize();
      const bounds =
        shape.kind === "circle" ? L.latLng(shape.center).toBounds(shape.radius * 2) : L.latLngBounds(shape.path);
      map.fitBounds(bounds, { padding: [40, 40], maxZoom: 18 });
    };
    fit();
    const t = setTimeout(fit, 350); // after the open animation
    return () => clearTimeout(t);
  }, [map, shape]);
  return null;
}

function GeofenceMapModal({ geofence: g, onClose }) {
  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const { shape } = g;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6">
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
        className="absolute inset-0 bg-slate-900/50 backdrop-blur-md"
      />
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-label={`${g.name} on the map`}
        initial={{ opacity: 0, scale: 0.96, y: 16 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.96, y: 16 }}
        transition={{ type: "spring", stiffness: 280, damping: 26 }}
        className="relative flex h-full max-h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-white/60 bg-white/95 shadow-2xl shadow-slate-400/30 backdrop-blur-2xl dark:border-white/[0.08] dark:bg-slate-900/90 dark:shadow-black/60"
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-100 px-5 py-4 dark:border-white/[0.06] sm:px-6">
          <div className="flex min-w-0 items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary-50 text-primary-600 dark:bg-primary-500/15 dark:text-primary-400">
              <Hexagon size={20} />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="truncate font-display text-[18px] font-bold text-slate-900 dark:text-white" title={g.name}>
                  {g.name}
                </h2>
                {g.userType && (
                  <span className={`whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${toneOf(g.userType)}`}>
                    {g.userType}
                  </span>
                )}
              </div>
              {g.description && (
                <p className="mt-0.5 line-clamp-2 text-[12.5px] text-slate-500 dark:text-slate-400" title={g.description}>
                  {g.description}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-white/10 dark:hover:text-white"
          >
            <X size={20} />
          </button>
        </div>

        <div className="geofence-map relative isolate min-h-0 flex-1">
          <MapContainer
            center={shape.kind === "circle" ? shape.center : shape.path[0]}
            zoom={15}
            zoomControl={false}
            className="h-full w-full"
            style={{ position: "absolute", inset: 0 }}
          >
            <LayersControl position="topright">
              {MAP_TILES.map((t) => (
                <LayersControl.BaseLayer key={t.key} checked={t.key === DEFAULT_TILE} name={`${t.emoji} ${t.label}`}>
                  <TileLayer
                    url={t.url}
                    maxZoom={MAX_ZOOM}
                    maxNativeZoom={t.maxNativeZoom}
                    {...(t.subdomains ? { subdomains: t.subdomains } : {})}
                  />
                </LayersControl.BaseLayer>
              ))}
            </LayersControl>
            <ZoomControl position="topleft" />
            {shape.kind === "circle" && <Circle center={shape.center} radius={shape.radius} pathOptions={SHAPE_STYLE} />}
            {shape.kind === "polygon" && <Polygon positions={shape.path} pathOptions={SHAPE_STYLE} />}
            {shape.kind === "line" && <Polyline positions={shape.path} pathOptions={{ ...SHAPE_STYLE, weight: shape.weight }} />}
            <FitToShape shape={shape} />
          </MapContainer>
        </div>
      </motion.div>
    </div>
  );
}

/* --------------------------------- Page ----------------------------------- */

export default function Geofences() {
  const rootRef = useRef(null);
  const { apiFetch } = useAuth();

  const [rows, setRows] = useState([]); // [{ id, name, userType, description, shape }]
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState("");
  const requestRef = useRef(0);

  // filters / table state
  const [userType, setUserType] = useState(""); // filter label ("Plant" …), "" = all
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState({ key: "name", dir: "asc" });
  const [page, setPage] = useState(1);
  const [typeOpen, setTypeOpen] = useState(false);

  const [mapFor, setMapFor] = useState(null); // row whose map is open

  /* ---- data: the user type filter goes to the API ---- */
  const load = useCallback(
    async (label) => {
      const id = ++requestRef.current;
      setLoading(true);
      setFetchError("");
      try {
        const typeId = USER_TYPES.find((t) => t.label === label)?.id;
        const res = await apiFetch(`${EP}${typeId ? `?geofence_user_type=${typeId}` : ""}`);
        const data = await res.json().catch(() => ({}));
        if (id !== requestRef.current) return; // a newer request took over
        if (!res.ok || data?.status === "error") throw new Error(apiError(res, data));
        setRows(
          listOf(data, "results").map((g, i) => ({
            id: g.id ?? g.geofence_id ?? `row-${i}`,
            name: String(g.geofence_name ?? "").trim(),
            userType: String(g.geofence_user_type ?? "").trim(),
            description: String(g.geofence_description ?? "").trim(),
            shape: toShape(g),
          })),
        );
      } catch (e) {
        if (id !== requestRef.current) return;
        setRows([]);
        setFetchError(
          e instanceof TypeError
            ? "Couldn't reach the server. Check your connection and try again."
            : e.message || "Couldn't load geofences.",
        );
      } finally {
        if (id === requestRef.current) setLoading(false);
      }
    },
    [apiFetch],
  );

  useEffect(() => {
    load(userType);
  }, [load, userType]);

  /* ---- entrance animation ---- */
  useEffect(() => {
    const ctx = gsap.context(() => {
      gsap.from(".gf-head", { y: 20, opacity: 0, duration: 0.6, ease: "power3.out" });
      gsap.from(".gf-card", { y: 24, opacity: 0, duration: 0.6, ease: "power3.out", delay: 0.1 });
    }, rootRef);
    return () => ctx.revert();
  }, []);

  /* ---- search + sort (in the browser) ---- */
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const data = q
      ? rows.filter((r) => [r.name, r.userType, r.description].some((v) => v.toLowerCase().includes(q)))
      : [...rows];
    const dir = sort.dir === "asc" ? 1 : -1;
    // empty values sort last either way
    return data.sort((a, b) => {
      const x = a[sort.key];
      const y = b[sort.key];
      if (!x !== !y) return x ? -1 : 1;
      return dir * naturalSort(x, y);
    });
  }, [rows, query, sort]);

  // any filter, search or sort change starts back at page 1
  useEffect(() => setPage(1), [userType, query, sort]);

  const totalItems = filtered.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageRows = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const startIdx = totalItems === 0 ? 0 : (safePage - 1) * PAGE_SIZE + 1;
  const endIdx = Math.min(safePage * PAGE_SIZE, totalItems);
  const searching = query.trim() !== "";

  const toggleSort = (key) =>
    setSort((s) => ({ key, dir: s.key === key && s.dir === "asc" ? "desc" : "asc" }));

  const runExport = (label) => {
    const title = userType ? `Geofences — ${userType}` : "Geofences";
    if (label === "CSV") exportCSV(filtered, exportColumns, "geofences");
    if (label === "Excel") exportExcel(filtered, exportColumns, "geofences");
    if (label === "PDF") exportPDF(filtered, exportColumns, title, "geofences");
    if (label === "Print") exportPrint(filtered, exportColumns, title);
  };

  return (
    <div
      ref={rootRef}
      className="relative mx-auto max-w-[1500px] 2xl:max-w-none px-4 py-8 sm:px-6 lg:px-10"
    >
      <div className="pointer-events-none absolute -left-32 top-0 h-72 w-72 rounded-full bg-primary-500/10 blur-[120px]" />

      {/* header */}
      <div className="gf-head relative mb-7">
        <p className="text-[12px] font-semibold uppercase tracking-[0.18em] text-primary-500 dark:text-primary-400">
          Masters
        </p>
        <h1 className="mt-1 flex items-center gap-2.5 font-display text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white sm:text-4xl">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary-50 text-primary-600 dark:bg-primary-500/15 dark:text-primary-400">
            <Hexagon size={22} />
          </span>
          Geofences
        </h1>
      </div>

      {/* card */}
      <div className={`gf-card ${card} ${typeOpen ? "z-30" : ""} overflow-visible`}>
        {/* card header */}
        <div className="flex items-center gap-2.5 border-b border-slate-100 px-5 py-5 dark:border-white/[0.06] sm:px-6">
          <h2 className="text-[17px] font-bold text-slate-900 dark:text-white">All Geofences</h2>
          {!loading && !fetchError && (
            <span className="rounded-full bg-primary-50 px-2.5 py-0.5 text-[12px] font-bold text-primary-600 dark:bg-primary-500/15 dark:text-primary-300">
              {rows.length.toLocaleString("en-IN")}
            </span>
          )}
        </div>

        {/* toolbar: user type filter + exports + search */}
        <div className="flex flex-col gap-3 px-5 py-4 sm:px-6 lg:flex-row lg:items-end lg:justify-between">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex w-full flex-col gap-1.5 sm:w-56">
              <span className="px-0.5 text-[12px] font-semibold text-slate-600 dark:text-slate-300">User Type</span>
              <SearchSelect
                options={USER_TYPES.map((t) => t.label)}
                value={userType}
                onChange={setUserType}
                onOpenChange={setTypeOpen}
                placeholder="All types"
                icon={Layers}
              />
            </div>
            <div className="flex flex-wrap gap-2">
              {exportBtns.map(({ label, icon: Icon }) => (
                <motion.button
                  key={label}
                  type="button"
                  whileHover={totalItems ? { scale: 1.04, y: -1 } : {}}
                  whileTap={totalItems ? { scale: 0.96 } : {}}
                  disabled={!totalItems}
                  onClick={() => runExport(label)}
                  className="flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-[13px] font-semibold text-slate-600 transition-colors hover:border-primary-300 hover:bg-primary-50 hover:text-primary-600 disabled:cursor-not-allowed disabled:opacity-40 dark:border-white/[0.08] dark:bg-white/[0.03] dark:text-slate-300 dark:hover:border-primary-400/40 dark:hover:bg-primary-500/10 dark:hover:text-primary-300"
                >
                  <Icon size={15} /> {label}
                </motion.button>
              ))}
            </div>
          </div>
          <div className="relative w-full lg:w-72">
            <Search
              size={17}
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search geofences"
              aria-label="Search geofences"
              className={`${inputCls} pl-10`}
            />
          </div>
        </div>

        {/* table */}
        <div className="overflow-x-auto px-2 pb-2 sm:px-4">
          <div className="min-w-[760px]">
            <div
              className={`grid ${gridCols} items-center gap-3 rounded-xl bg-slate-800 px-5 py-3.5 text-white dark:bg-white/[0.06]`}
            >
              {columns.map((c) =>
                c.sortable === false ? (
                  <span key={c.key} className="text-[11px] font-bold uppercase tracking-wide">
                    {c.label}
                  </span>
                ) : (
                  <button
                    key={c.key}
                    type="button"
                    onClick={() => toggleSort(c.key)}
                    aria-label={`Sort by ${c.label}`}
                    className="flex cursor-pointer items-center gap-1 text-left text-[11px] font-bold uppercase tracking-wide transition-opacity hover:opacity-80"
                  >
                    {c.label}
                    <span className="flex flex-col -space-y-1">
                      <ChevronUp
                        size={10}
                        className={sort.key === c.key && sort.dir === "asc" ? "text-white" : "text-white/35"}
                      />
                      <ChevronDown
                        size={10}
                        className={sort.key === c.key && sort.dir === "desc" ? "text-white" : "text-white/35"}
                      />
                    </span>
                  </button>
                ),
              )}
              <span className="text-right text-[11px] font-bold uppercase tracking-wide">Map</span>
            </div>

            {loading ? (
              <div className="flex flex-col items-center justify-center py-16 text-center">
                <Loader2 size={28} className="mb-3 animate-spin text-primary-500" />
                <p className="text-[14px] font-medium text-slate-500 dark:text-slate-400">Loading geofences…</p>
              </div>
            ) : fetchError ? (
              <div className="flex flex-col items-center justify-center py-16 text-center">
                <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-50 text-rose-500 dark:bg-rose-500/10">
                  <AlertTriangle size={26} />
                </div>
                <p className="text-[15px] font-semibold text-slate-600 dark:text-slate-300">{fetchError}</p>
                <button
                  type="button"
                  onClick={() => load(userType)}
                  className="mt-3 cursor-pointer rounded-xl border border-slate-200 bg-white px-4 py-2 text-[13px] font-semibold text-slate-600 hover:bg-slate-50 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-300"
                >
                  Try again
                </button>
              </div>
            ) : pageRows.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-16 text-center">
                <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-400 dark:bg-white/[0.05]">
                  <Inbox size={26} />
                </div>
                <p className="text-[15px] font-semibold text-slate-600 dark:text-slate-300">No geofences found</p>
                <p className="mt-1 text-[13px] text-slate-400">
                  {searching
                    ? "Nothing matches your search."
                    : userType
                      ? `There are no ${userType} geofences yet.`
                      : "The server returned no geofences."}
                </p>
              </div>
            ) : (
              pageRows.map((r, i) => (
                <div
                  key={r.id}
                  className={`grid ${gridCols} items-center gap-3 border-b border-slate-100 px-5 py-3 transition-colors hover:bg-slate-50 dark:border-white/[0.05] dark:hover:bg-white/[0.03]`}
                >
                  <span className="text-[13.5px] font-bold text-slate-400">{startIdx + i}</span>
                  <span className="truncate text-[13.5px] font-bold text-slate-800 dark:text-slate-100" title={r.name}>
                    {r.name || "—"}
                  </span>
                  <span className="min-w-0">
                    {r.userType ? (
                      <span className={`inline-flex max-w-full truncate rounded-full border px-2.5 py-0.5 text-[12px] font-semibold ${toneOf(r.userType)}`}>
                        {r.userType}
                      </span>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </span>
                  <span
                    className="line-clamp-2 text-[13px] text-slate-600 dark:text-slate-300"
                    title={r.description || undefined}
                  >
                    {r.description || <span className="text-slate-400">—</span>}
                  </span>
                  <div className="flex justify-end">
                    <motion.button
                      type="button"
                      whileHover={r.shape ? { scale: 1.12 } : {}}
                      whileTap={r.shape ? { scale: 0.92 } : {}}
                      onClick={() => setMapFor(r)}
                      disabled={!r.shape}
                      title={r.shape ? "View on map" : "No location for this geofence"}
                      aria-label={`View ${r.name} on the map`}
                      className={`h-8 w-8 ${ghostBtn}`}
                    >
                      <MapIcon size={15} />
                    </motion.button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* pagination */}
        <div className="flex flex-col items-center justify-between gap-3 border-t border-slate-100 px-5 py-4 dark:border-white/[0.06] sm:flex-row sm:px-6">
          <p className="text-[13px] font-medium text-slate-500 dark:text-slate-400">
            Showing{" "}
            <span className="font-bold text-slate-700 dark:text-slate-200">{startIdx}</span> to{" "}
            <span className="font-bold text-slate-700 dark:text-slate-200">{endIdx}</span> of{" "}
            <span className="font-bold text-slate-700 dark:text-slate-200">{totalItems}</span> entries
            {totalItems !== rows.length && <span className="text-slate-400"> (filtered from {rows.length})</span>}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-1.5">
            {[
              { icon: ChevronsLeft, go: () => setPage(1), dis: safePage === 1, label: "First page" },
              { icon: ChevronLeft, go: () => setPage(Math.max(1, safePage - 1)), dis: safePage === 1, label: "Previous page" },
            ].map(({ icon: Icon, go, dis, label }) => (
              <motion.button
                key={label}
                type="button"
                aria-label={label}
                whileHover={!dis ? { scale: 1.1, y: -1 } : {}}
                whileTap={!dis ? { scale: 0.92 } : {}}
                onClick={go}
                disabled={dis}
                className={`h-9 w-9 ${ghostBtn}`}
              >
                <Icon size={16} />
              </motion.button>
            ))}
            <PageNumbers currentPage={safePage} totalPages={totalPages} onPageChange={setPage} />
            {[
              { icon: ChevronRight, go: () => setPage(Math.min(totalPages, safePage + 1)), dis: safePage === totalPages, label: "Next page" },
              { icon: ChevronsRight, go: () => setPage(totalPages), dis: safePage === totalPages, label: "Last page" },
            ].map(({ icon: Icon, go, dis, label }) => (
              <motion.button
                key={label}
                type="button"
                aria-label={label}
                whileHover={!dis ? { scale: 1.1, y: -1 } : {}}
                whileTap={!dis ? { scale: 0.92 } : {}}
                onClick={go}
                disabled={dis}
                className={`h-9 w-9 ${ghostBtn}`}
              >
                <Icon size={16} />
              </motion.button>
            ))}
          </div>
        </div>
      </div>

      <AnimatePresence>
        {mapFor && <GeofenceMapModal key={mapFor.id} geofence={mapFor} onClose={() => setMapFor(null)} />}
      </AnimatePresence>
    </div>
  );
}
