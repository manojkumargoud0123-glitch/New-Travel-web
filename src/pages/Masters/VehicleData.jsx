import { useState, useRef, useEffect, useMemo, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { gsap } from "gsap";
import { exportCSV, exportExcel, exportPDF, exportPrint } from "../../utils/exportUtils";
import {
  Truck,
  Pencil,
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
  Save,
  Inbox,
  Loader2,
  Layers,
  AlertTriangle,
  CheckCircle2,
  MapPin,
  Cpu,
} from "lucide-react";
import PageNumbers from "../../components/PageNumbers";
import SearchSelect from "../../components/SearchSelect";
import { useAuth } from "../../config/AuthContext";
import { EP, listOf, apiError, naturalSort, postJson, splitErrors, useVehicleTypes } from "../Trips/tripApi";

/* =========================================================================
   ENDPOINTS (through apiFetch: token + username / role_id / role_name)
   GET  /VehiclesDropdownByType/                      → every vehicle
   GET  /VehiclesDropdownByType/?vehicle_type_new=<id> → vehicles of one type
        → { results: [{ unit_id, unit_name }] }
        A vehicle's type isn't in the row, so the page asks once per type
        (types from /VehicleTypeNewFilter/) and matches them up.
   POST /VehicleTypeMeasuring/ { vehicle_id (unit_id), vehicle_type_new?
        (type id), measuring_point?, device_imei_no? }
        No API returns the current measuring point / IMEI, so only the fields
        the user fills in are sent. There is no add or delete.
   Failures: { status: 400, message, errors: { <field>: ["message", …] } }
   ========================================================================= */
const EDIT_EP = "/VehicleTypeMeasuring/";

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

const errorInput = "!border-rose-300 dark:!border-rose-400/40";

const ghostBtn =
  "flex items-center justify-center rounded-xl border border-slate-200 " +
  "bg-white text-slate-500 transition-colors " +
  "enabled:cursor-pointer enabled:hover:border-primary-300 enabled:hover:bg-primary-50 enabled:hover:text-primary-600 " +
  "disabled:cursor-not-allowed disabled:opacity-40 " +
  "dark:border-white/[0.08] dark:bg-white/[0.03] dark:text-slate-400 " +
  "dark:enabled:hover:bg-primary-500/10 dark:enabled:hover:text-primary-300 dark:enabled:hover:border-primary-400/40";

/* --------------------------------- field ---------------------------------- */

function Field({ label, htmlFor, required, hint, error, children }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={htmlFor} className="px-0.5 text-[12.5px] font-semibold text-slate-600 dark:text-slate-300">
        {label} {required && <span className="text-primary-500">*</span>}
      </label>
      {children}
      {error ? (
        <p className="px-0.5 text-[12px] font-semibold text-rose-600 dark:text-rose-400">{error}</p>
      ) : (
        hint && <p className="px-0.5 text-[12px] text-slate-400">{hint}</p>
      )}
    </div>
  );
}

/* --------------------------------- modal ----------------------------------
   Edit — POST /VehicleTypeMeasuring/. Calls onSaved(message) once the API
   accepts it. Escape and the backdrop close it, except while saving. */

const FORM_FIELDS = ["vehicle_type_new", "measuring_point", "device_imei_no"];

function EditVehicleModal({ vehicle, types, onClose, onSaved }) {
  const { apiFetch } = useAuth();
  const [typeName, setTypeName] = useState(vehicle.typeName);
  // filled in once the API sends them with the vehicle list
  const [measuringPoint, setMeasuringPoint] = useState(vehicle.measuringPoint);
  const [imei, setImei] = useState(vehicle.imei);
  const [errors, setErrors] = useState({});
  const [banner, setBanner] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && !busy && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  const type = types.find((t) => t.name === typeName) || null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    const point = measuringPoint.trim();
    const device = imei.trim();
    if (!type && !point && !device) {
      setErrors({});
      setBanner("Choose a vehicle type, or fill in the measuring point or device IMEI.");
      return;
    }
    const pointChanged = point !== vehicle.measuringPoint;
    const deviceChanged = device !== vehicle.imei;
    if (type?.id === vehicle.typeId && !pointChanged && !deviceChanged) {
      onClose(); // nothing changed
      return;
    }

    // Every filled-in value is sent, changed or not, so nothing already saved
    // is lost when only one field changes
    const body = { vehicle_id: String(vehicle.id) };
    if (type) body.vehicle_type_new = String(type.id);
    if (point) body.measuring_point = point;
    if (device) body.device_imei_no = device;

    setErrors({});
    setBanner("");
    setBusy(true);
    const r = await postJson(apiFetch, EDIT_EP, body);
    if (r.ok) {
      const changed = [
        type && type.id !== vehicle.typeId && `type set to "${type.name}"`,
        point && pointChanged && "measuring point saved",
        device && deviceChanged && "device IMEI saved",
      ].filter(Boolean);
      onSaved(`${vehicle.name} updated${changed.length ? `: ${changed.join(", ")}` : ""}.`, vehicle.id);
      return;
    }
    const { inline, banner: message } = splitErrors(r, FORM_FIELDS);
    setErrors(inline);
    setBanner(message);
    setBusy(false);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4">
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={() => !busy && onClose()}
        className="absolute inset-0 bg-slate-900/50 backdrop-blur-md"
      />
      <motion.form
        role="dialog"
        aria-modal="true"
        aria-label={`Edit ${vehicle.name}`}
        noValidate
        onSubmit={handleSubmit}
        initial={{ opacity: 0, scale: 0.95, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 20 }}
        transition={{ type: "spring", stiffness: 280, damping: 26 }}
        className="relative flex max-h-[92vh] w-full max-w-lg flex-col rounded-2xl border border-white/60 bg-white/90 shadow-2xl shadow-slate-400/30 backdrop-blur-2xl dark:border-white/[0.08] dark:bg-slate-900/85 dark:shadow-black/60"
      >
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-100 px-5 py-4 dark:border-white/[0.06] sm:px-6">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary-50 text-primary-600 dark:bg-primary-500/15 dark:text-primary-400">
              <Truck size={20} />
            </span>
            <div>
              <h2 className="font-display text-[18px] font-bold text-slate-900 dark:text-white">Edit Vehicle</h2>
              <p className="text-[12.5px] text-slate-500 dark:text-slate-400">
                <span className="font-bold text-primary-600 dark:text-primary-400">{vehicle.name}</span> · Unit ID {vehicle.id}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Close"
            className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 disabled:opacity-40 dark:hover:bg-white/10 dark:hover:text-white"
          >
            <X size={20} />
          </button>
        </div>

        {/* overflow stays visible so the type dropdown can extend past the body */}
        <div className="flex flex-col gap-4 px-5 py-5 sm:px-6">
          <Field
            label="Vehicle Type"
            error={errors.vehicle_type_new}
            hint={vehicle.typeName ? `Currently ${vehicle.typeName}` : "No type assigned yet"}
          >
            <SearchSelect
              options={types.map((t) => t.name)}
              value={typeName}
              onChange={(v) => {
                setTypeName(v);
                setErrors(({ vehicle_type_new, ...rest }) => rest);
              }}
              disabled={busy || types.length === 0}
              isClearable={!vehicle.typeName} // the API can't take a type away
              placeholder={types.length ? "Choose vehicle type" : "No vehicle types yet"}
              icon={Layers}
            />
          </Field>

          <Field label="Measuring Point" htmlFor="vd-point" error={errors.measuring_point}>
            <div className="relative">
              <MapPin size={15} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                id="vd-point"
                value={measuringPoint}
                onChange={(e) => {
                  setMeasuringPoint(e.target.value);
                  setErrors(({ measuring_point, ...rest }) => rest);
                }}
                disabled={busy}
                placeholder="Leave blank to not send it"
                className={`${inputCls} pl-10 ${errors.measuring_point ? errorInput : ""}`}
              />
            </div>
          </Field>

          <Field label="Device IMEI No" htmlFor="vd-imei" error={errors.device_imei_no}>
            <div className="relative">
              <Cpu size={15} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                id="vd-imei"
                value={imei}
                onChange={(e) => {
                  setImei(e.target.value);
                  setErrors(({ device_imei_no, ...rest }) => rest);
                }}
                disabled={busy}
                inputMode="numeric"
                maxLength={50}
                placeholder="Leave blank to not send it"
                className={`${inputCls} pl-10 font-mono ${errors.device_imei_no ? errorInput : ""}`}
              />
            </div>
          </Field>

          <p className="rounded-xl bg-slate-50 px-3.5 py-2.5 text-[12.5px] leading-relaxed text-slate-500 dark:bg-white/[0.03] dark:text-slate-400">
            Only the fields you fill in are sent; emptying a box doesn't remove a value that is already saved.
          </p>

          {banner && (
            <div role="alert" className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 dark:border-rose-500/20 dark:bg-rose-500/10">
              <AlertTriangle size={16} className="mt-0.5 shrink-0 text-rose-500" />
              <p className="flex-1 text-[13px] font-medium leading-relaxed text-rose-600 dark:text-rose-400">{banner}</p>
              <button
                type="button"
                onClick={() => setBanner("")}
                title="Dismiss"
                className="shrink-0 cursor-pointer rounded-md p-0.5 text-rose-400 transition-colors hover:bg-rose-100 hover:text-rose-600 dark:hover:bg-rose-500/20"
              >
                <X size={15} />
              </button>
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center justify-end gap-3 rounded-b-2xl border-t border-slate-100 bg-slate-50/60 px-5 py-4 dark:border-white/[0.06] dark:bg-white/[0.02] sm:px-6">
          <motion.button
            type="button"
            whileHover={{ scale: 1.03 }}
            whileTap={{ scale: 0.97 }}
            onClick={onClose}
            disabled={busy}
            className="cursor-pointer rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-[14px] font-semibold text-slate-600 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-white/[0.1] dark:bg-white/[0.04] dark:text-slate-300 dark:hover:bg-white/[0.06]"
          >
            Close
          </motion.button>
          <motion.button
            type="submit"
            whileHover={{ scale: busy ? 1 : 1.03 }}
            whileTap={{ scale: busy ? 1 : 0.97 }}
            disabled={busy}
            className="flex cursor-pointer items-center gap-2 rounded-xl bg-primary-600 px-5 py-2.5 text-[14px] font-semibold text-white shadow-sm transition-colors hover:bg-primary-700 disabled:opacity-70"
          >
            {busy ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
            Update
          </motion.button>
        </div>
      </motion.form>
    </div>
  );
}

/* --------------------------------- config --------------------------------- */

const PAGE_SIZE = 50;
const NO_TYPE = "Not assigned"; // filter option for vehicles without a type
const exportBtns = [
  { label: "CSV", icon: FileText },
  { label: "Excel", icon: FileSpreadsheet },
  { label: "PDF", icon: FileDown },
  { label: "Print", icon: Printer },
];
const columns = [
  { key: "sno", label: "S.NO.", sortable: false },
  { key: "name", label: "Vehicle Number" },
  { key: "typeName", label: "Vehicle Type" },
  { key: "measuringPoint", label: "Measuring Point" },
  { key: "imei", label: "Device IMEI No" },
];
const exportColumns = [
  { key: "sno", label: "S.NO." },
  { key: "name", label: "Vehicle Number" },
  { key: "type", label: "Vehicle Type" },
  { key: "measuringPoint", label: "Measuring Point" },
  { key: "imei", label: "Device IMEI No" },
];
const gridCols = "grid-cols-[60px_1.2fr_1.3fr_1.3fr_1.2fr_80px]";

const text = (v) => (v == null ? "" : String(v).trim());

// Empty values sort last either way
const emptyLast = (key) => (a, b, dir) =>
  !a[key] !== !b[key] ? (a[key] ? -dir : dir) : naturalSort(a[key], b[key]);

const compare = {
  name: (a, b) => naturalSort(a.name, b.name),
  typeName: emptyLast("typeName"),
  measuringPoint: emptyLast("measuringPoint"),
  imei: emptyLast("imei"),
};

/* --------------------------------- Page ----------------------------------- */

export default function VehicleData() {
  const rootRef = useRef(null);
  const { apiFetch } = useAuth();
  const { types, loading: typesLoading, error: typesError } = useVehicleTypes();

  const [rows, setRows] = useState([]); // [{ id: unit_id, name: unit_name, typeId, typeName }]
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState("");
  const requestRef = useRef(0);

  // filters / table state
  const [typeFilter, setTypeFilter] = useState("");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState({ key: "name", dir: "asc" });
  const [page, setPage] = useState(1);
  const [typeOpen, setTypeOpen] = useState(false);

  const [editing, setEditing] = useState(null);
  const [notice, setNotice] = useState(""); // success message after an edit
  const [highlight, setHighlight] = useState(null); // unit_id of the vehicle just saved

  /* ---- data ----
     Every vehicle, plus each type's vehicles to know which type a vehicle
     has. `quiet` (after an edit) keeps the table on screen while it reloads. */
  const loadVehicles = useCallback(
    async ({ quiet = false } = {}) => {
      const id = ++requestRef.current;
      if (!quiet) setLoading(true);
      setFetchError("");
      try {
        const getList = async (qs = "") => {
          const res = await apiFetch(`${EP.vehicles}${qs}`);
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(apiError(res, data));
          return listOf(data, "results");
        };
        const [all, ...byType] = await Promise.all([
          getList(),
          ...types.map((t) => getList(`?vehicle_type_new=${encodeURIComponent(t.id)}`)),
        ]);
        if (id !== requestRef.current) return;

        const typeOf = new Map();
        types.forEach((t, i) => byType[i].forEach((v) => typeOf.set(String(v.unit_id), t)));
        const seen = new Set();
        setRows(
          all
            .filter((v) => v.unit_id != null && v.unit_name && !seen.has(String(v.unit_id)) && seen.add(String(v.unit_id)))
            .map((v) => {
              const t = typeOf.get(String(v.unit_id));
              return {
                id: v.unit_id,
                name: v.unit_name,
                typeId: t?.id ?? null,
                typeName: t?.name ?? "",
                // not in the API response yet; blank until it is
                measuringPoint: text(v.measuring_point),
                imei: text(v.device_imei_no),
              };
            }),
        );
      } catch (e) {
        if (id !== requestRef.current) return;
        setRows([]);
        setFetchError(
          e instanceof TypeError
            ? "Couldn't reach the server. Check your connection and try again."
            : e.message || "Couldn't load vehicles.",
        );
      } finally {
        if (id === requestRef.current) setLoading(false);
      }
    },
    [apiFetch, types],
  );

  // once the types are in (or failed), load the vehicles
  useEffect(() => {
    if (!typesLoading) loadVehicles();
  }, [typesLoading, loadVehicles]);

  /* ---- entrance animation ---- */
  useEffect(() => {
    const ctx = gsap.context(() => {
      gsap.from(".vd-head", { y: 20, opacity: 0, duration: 0.6, ease: "power3.out" });
      gsap.from(".vd-card", { y: 24, opacity: 0, duration: 0.6, ease: "power3.out", delay: 0.1 });
    }, rootRef);
    return () => ctx.revert();
  }, []);

  useEffect(() => {
    if (!notice) return undefined;
    const t = setTimeout(() => setNotice(""), 6000);
    return () => clearTimeout(t);
  }, [notice]);

  useEffect(() => {
    if (highlight == null) return undefined;
    const t = setTimeout(() => setHighlight(null), 5000);
    return () => clearTimeout(t);
  }, [highlight]);

  // a type filter that no longer exists falls back to all
  useEffect(() => {
    if (typeFilter && typeFilter !== NO_TYPE && !typesLoading && !types.some((t) => t.name === typeFilter)) {
      setTypeFilter("");
    }
  }, [types, typesLoading, typeFilter]);

  /* ---- filter + search + sort (all in the browser) ---- */
  const assigned = useMemo(() => rows.filter((r) => r.typeId != null).length, [rows]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const data = rows.filter(
      (r) =>
        (!typeFilter || (typeFilter === NO_TYPE ? r.typeId == null : r.typeName === typeFilter)) &&
        (!q ||
          [r.name, r.typeName, r.measuringPoint, r.imei].some((v) => v.toLowerCase().includes(q))),
    );
    const dir = sort.dir === "asc" ? 1 : -1;
    return data.sort((a, b) => dir * compare[sort.key](a, b, dir));
  }, [rows, typeFilter, query, sort]);

  // new filters start back at page 1
  useEffect(() => setPage(1), [typeFilter, query]);

  const totalItems = filtered.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageRows = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const startIdx = totalItems === 0 ? 0 : (safePage - 1) * PAGE_SIZE + 1;
  const endIdx = Math.min(safePage * PAGE_SIZE, totalItems);
  const searching = query.trim() !== "" || typeFilter !== "";

  // a new sort starts back at page 1
  const toggleSort = (key) => {
    setSort((s) => ({ key, dir: s.key === key && s.dir === "asc" ? "desc" : "asc" }));
    setPage(1);
  };

  const runExport = (label) => {
    const out = filtered.map((r) => ({
      name: r.name,
      type: r.typeName || NO_TYPE,
      measuringPoint: r.measuringPoint,
      imei: r.imei,
    }));
    if (label === "CSV") exportCSV(out, exportColumns, "vehicle-master");
    if (label === "Excel") exportExcel(out, exportColumns, "vehicle-master");
    if (label === "PDF") exportPDF(out, exportColumns, "Vehicle Master", "vehicle-master");
    if (label === "Print") exportPrint(out, exportColumns, "Vehicle Master");
  };

  const onSaved = (message, unitId) => {
    setEditing(null);
    setNotice(message);
    setHighlight(unitId);
    loadVehicles({ quiet: true });
  };

  return (
    <div
      ref={rootRef}
      className="relative mx-auto max-w-[1500px] 2xl:max-w-none px-4 py-8 sm:px-6 lg:px-10"
    >
      <div className="pointer-events-none absolute -left-32 top-0 h-72 w-72 rounded-full bg-primary-500/10 blur-[120px]" />

      {/* header */}
      <div className="vd-head relative mb-7">
        <p className="text-[12px] font-semibold uppercase tracking-[0.18em] text-primary-500 dark:text-primary-400">
          Masters
        </p>
        <h1 className="mt-1 flex items-center gap-2.5 font-display text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white sm:text-4xl">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary-50 text-primary-600 dark:bg-primary-500/15 dark:text-primary-400">
            <Truck size={22} />
          </span>
          Vehicle Data
        </h1>
      </div>

      {/* result of the last edit */}
      <AnimatePresence>
        {notice && (
          <motion.div
            role="status"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            className="mb-5 flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 dark:border-emerald-400/20 dark:bg-emerald-500/10"
          >
            <CheckCircle2 size={17} className="mt-px shrink-0 text-emerald-600 dark:text-emerald-400" />
            <p className="flex-1 text-[13.5px] font-semibold text-emerald-700 dark:text-emerald-300">{notice}</p>
            <button
              type="button"
              onClick={() => setNotice("")}
              title="Dismiss"
              aria-label="Dismiss"
              className="shrink-0 cursor-pointer rounded-md p-0.5 text-emerald-500 transition-colors hover:bg-emerald-100 hover:text-emerald-700 dark:hover:bg-emerald-500/20"
            >
              <X size={15} />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* card */}
      <div className={`vd-card ${card} ${typeOpen ? "z-30" : ""} overflow-visible`}>
        {/* card header */}
        <div className="flex flex-col gap-3 border-b border-slate-100 px-5 py-5 dark:border-white/[0.06] sm:px-6 lg:flex-row lg:items-center lg:justify-between">
          <h2 className="flex items-center gap-2.5 text-[17px] font-bold text-slate-900 dark:text-white">
            All Vehicles
            {!loading && !fetchError && (
              <span className="rounded-full bg-primary-50 px-2.5 py-0.5 text-[12px] font-bold text-primary-600 dark:bg-primary-500/15 dark:text-primary-300">
                {rows.length}
              </span>
            )}
          </h2>
          {!loading && !fetchError && rows.length > 0 && !typesError && (
            <p className="text-[13px] font-medium text-slate-500 dark:text-slate-400">
              <span className="font-bold text-emerald-600 dark:text-emerald-400">{assigned}</span> with a vehicle type ·{" "}
              <span className="font-bold text-amber-600 dark:text-amber-400">{rows.length - assigned}</span> not assigned
            </p>
          )}
        </div>

        {typesError && (
          <p className="flex items-center gap-2 border-b border-slate-100 bg-amber-50/70 px-5 py-2.5 text-[12.5px] font-medium text-amber-700 dark:border-white/[0.06] dark:bg-amber-500/10 dark:text-amber-300 sm:px-6">
            <AlertTriangle size={14} className="shrink-0" />
            Couldn't load vehicle types, so the Vehicle Type column is empty and editing is unavailable.
          </p>
        )}

        {/* toolbar: type filter + exports + search */}
        <div className="flex flex-col gap-3 px-5 py-4 sm:px-6 lg:flex-row lg:items-end lg:justify-between">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex w-full flex-col gap-1.5 sm:w-64">
              <span className="px-0.5 text-[12px] font-semibold text-slate-600 dark:text-slate-300">Vehicle Type</span>
              <SearchSelect
                options={[NO_TYPE, ...types.map((t) => t.name)]}
                value={typeFilter}
                onChange={setTypeFilter}
                onOpenChange={setTypeOpen}
                disabled={typesError}
                placeholder={typesLoading ? "Loading types…" : "All Types"}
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
              placeholder="Search vehicles"
              aria-label="Search vehicles"
              className={`${inputCls} pl-10`}
            />
          </div>
        </div>

        {/* table */}
        <div className="overflow-x-auto px-2 pb-2 sm:px-4">
          <div className="min-w-[900px]">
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
              <span className="text-right text-[11px] font-bold uppercase tracking-wide">Action</span>
            </div>

            {loading || (typesLoading && rows.length === 0) ? (
              <div className="flex flex-col items-center justify-center py-16 text-center">
                <Loader2 size={28} className="mb-3 animate-spin text-primary-500" />
                <p className="text-[14px] font-medium text-slate-500 dark:text-slate-400">
                  Loading vehicles…
                </p>
              </div>
            ) : fetchError ? (
              <div className="flex flex-col items-center justify-center py-16 text-center">
                <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-50 text-rose-500 dark:bg-rose-500/10">
                  <AlertTriangle size={26} />
                </div>
                <p className="text-[15px] font-semibold text-slate-600 dark:text-slate-300">
                  {fetchError}
                </p>
                <button
                  type="button"
                  onClick={() => loadVehicles()}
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
                <p className="text-[15px] font-semibold text-slate-600 dark:text-slate-300">
                  No vehicles found
                </p>
                <p className="mt-1 text-[13px] text-slate-400">
                  {searching ? "Nothing matches your search or vehicle type." : "The server returned no vehicles."}
                </p>
              </div>
            ) : (
              pageRows.map((r, i) => (
                <div
                  key={r.id}
                  className={`grid ${gridCols} items-center gap-3 border-b border-slate-100 px-5 py-3 transition-colors dark:border-white/[0.05] ${
                    r.id === highlight
                      ? "bg-emerald-50/80 dark:bg-emerald-500/10"
                      : "hover:bg-slate-50 dark:hover:bg-white/[0.03]"
                  }`}
                >
                  <span className="text-[13.5px] font-bold text-slate-400">
                    {(safePage - 1) * PAGE_SIZE + i + 1}
                  </span>
                  <span className="truncate text-[13.5px] font-bold text-primary-600 dark:text-primary-400">
                    {r.name}
                  </span>
                  <span className="min-w-0">
                    {r.typeName ? (
                      <span className="inline-flex max-w-full truncate rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-[12px] font-semibold text-indigo-700 dark:border-indigo-400/30 dark:bg-indigo-500/10 dark:text-indigo-300">
                        {r.typeName}
                      </span>
                    ) : (
                      <span className="text-[12.5px] font-medium text-slate-400">{typesError ? "—" : NO_TYPE}</span>
                    )}
                  </span>
                  <span
                    className="truncate text-[13.5px] text-slate-600 dark:text-slate-300"
                    title={r.measuringPoint || undefined}
                  >
                    {r.measuringPoint || <span className="text-slate-400">—</span>}
                  </span>
                  <span className="truncate font-mono text-[13px] text-slate-600 dark:text-slate-300">
                    {r.imei || <span className="font-sans text-slate-400">—</span>}
                  </span>
                  <div className="flex justify-end">
                    <motion.button
                      type="button"
                      whileHover={{ scale: 1.14 }}
                      whileTap={{ scale: 0.9 }}
                      onClick={() => setEditing(r)}
                      disabled={typesError}
                      className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 transition-colors hover:bg-emerald-600 hover:text-white disabled:cursor-not-allowed disabled:opacity-40 dark:bg-emerald-500/15 dark:text-emerald-400"
                      title="Edit"
                      aria-label={`Edit ${r.name}`}
                    >
                      <Pencil size={15} />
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
            <span className="font-bold text-slate-700 dark:text-slate-200">{totalItems}</span>{" "}
            entries
            {totalItems !== rows.length && <span className="text-slate-400"> (filtered from {rows.length})</span>}
          </p>
          <div className="flex items-center gap-1.5">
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
        {editing && (
          <EditVehicleModal
            key={editing.id}
            vehicle={editing}
            types={types}
            onClose={() => setEditing(null)}
            onSaved={onSaved}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
