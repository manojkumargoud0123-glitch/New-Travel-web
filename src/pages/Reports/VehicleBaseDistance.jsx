import { useState, useRef, useEffect, useMemo, useCallback } from "react";
import { motion } from "framer-motion";
import { gsap } from "gsap";
import {
  MapPin,
  ChevronUp,
  ChevronDown,
  ChevronsLeft,
  ChevronLeft,
  ChevronRight,
  ChevronsRight,
  Inbox,
  Loader2,
  FileText,
  FileSpreadsheet,
  FileDown,
  Printer,
  AlertTriangle,
  CalendarDays,
  Calendar,
  Search,
  Layers,
  Car,
  X,
} from "lucide-react";
import PageNumbers from "../../components/PageNumbers";
import SearchSelect from "../../components/SearchSelect";
import { exportCSV, exportExcel, exportPDF, exportPrint } from "../../utils/exportUtils";
import { useAuth } from "../../config/AuthContext";
import { listOf, apiError, naturalSort, useVehicleTypes, useVehicles } from "../Trips/tripApi";

/* =========================================================================
   ENDPOINT (through apiFetch: token + username / role_id / role_name)
   GET /VehicleWiseTripReport/?from_date=<YYYY-MM-DD>&to_date=<YYYY-MM-DD>
        &vehicle_type=<type id>&vehicle_number=<unit name>
       → { from_date, to_date, summary, count, results: [ … ] }
   The filters use the same keys as POST /TripList/ on Trip Details. Both
   dates are required; vehicle type and number are optional. One row per
   vehicle; the columns are whatever keys the rows carry, minus HIDDEN, so
   new fields show up without code changes.
   ========================================================================= */
const EP = "/VehicleWiseTripReport/";

/* =========================================================================
   THEME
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

const labelCls = "px-0.5 text-[12px] font-semibold text-slate-600 dark:text-slate-300";

/* --------------------------------- config --------------------------------- */
const PAGE_SIZE = 10;
const EXPORT_NAME = "vehicle-wise-report";
const EXPORT_TITLE = "Vehicle Wise Report";

const exportBtns = [
  { label: "CSV", icon: FileText },
  { label: "Excel", icon: FileSpreadsheet },
  { label: "PDF", icon: FileDown },
  { label: "Print", icon: Printer },
];

// Keys the API sends that the table leaves out
const HIDDEN = new Set(["unit_id", "registration_number", "vehicle_type_id"]);
// Headings for keys whose name doesn't read well on its own
const LABELS = { unit_name: "Vehicle Number", vehicle_type_name: "Vehicle Type" };

/* --------------------------------- helpers -------------------------------- */
// yyyy-mm-dd in local time
const ymd = (d) =>
  new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);

// Default: today only
const defaultFilters = () => {
  const today = ymd(new Date());
  return { typeName: "", vehicle: "", from: today, to: today };
};

const fmtDay = (value) => {
  const [y, m, d] = String(value).split("-").map(Number);
  const date = new Date(y, m - 1, d);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString("en-IN", { dateStyle: "medium" });
};

// "vehicle_type_name" → "Vehicle Type Name", unless LABELS has a better one
const heading = (key) =>
  LABELS[key] || String(key).replace(/[_-]+/g, " ").trim().replace(/\b\w/g, (c) => c.toUpperCase());

const ISO_DATETIME = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/;

const isEmpty = (v) => v === null || v === undefined || v === "";

// Any API value as text: date-times readable, lists joined, objects as "Key: value"
function display(v) {
  if (isEmpty(v)) return "";
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (typeof v === "number") return String(v);
  if (typeof v === "string") {
    if (ISO_DATETIME.test(v)) {
      const d = new Date(v);
      if (!Number.isNaN(d.getTime())) return d.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
    }
    return v;
  }
  if (Array.isArray(v)) return v.map(display).filter(Boolean).join(", ");
  return Object.entries(v)
    .map(([k, x]) => `${heading(k)}: ${display(x) || "—"}`)
    .join(", ");
}

// Numbers as numbers, everything else as text; empty values always last
function compareValues(a, b, dir) {
  if (isEmpty(a) || isEmpty(b)) return isEmpty(a) === isEmpty(b) ? 0 : isEmpty(a) ? dir : -dir;
  if (typeof a === "number" && typeof b === "number") return a - b;
  const text = (v) => (typeof v === "string" ? v : display(v));
  return naturalSort(text(a), text(b));
}

const asRow = (r) => (r && typeof r === "object" && !Array.isArray(r) ? r : { value: r });

function SortArrows({ dir }) {
  return (
    <span className="flex shrink-0 flex-col -space-y-1" aria-hidden="true">
      <ChevronUp size={10} className={dir === "asc" ? "text-white" : "text-white/35"} />
      <ChevronDown size={10} className={dir === "desc" ? "text-white" : "text-white/35"} />
    </span>
  );
}

/* --------------------------------- Page ----------------------------------- */
export default function VehicleBaseDistance() {
  const rootRef = useRef(null);
  const { apiFetch } = useAuth();

  /* ---- filters (sent to the API) ---- */
  const [form, setForm] = useState(defaultFilters);
  const [formError, setFormError] = useState("");
  const { types, error: typesError } = useVehicleTypes();
  const typeId = useMemo(() => types.find((t) => t.name === form.typeName)?.id ?? null, [types, form.typeName]);
  const { vehicles: vehicleList, loading: vehiclesLoading, error: vehiclesError } = useVehicles(typeId);
  const vehicles = useMemo(() => vehicleList.map((v) => v.name), [vehicleList]);

  /* ---- data ---- */
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState("");
  const [applied, setApplied] = useState(() => ({ ...defaultFilters(), typeId: null }));
  const requestRef = useRef(0);

  /* ---- table (search, sort and paging happen in the browser) ---- */
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState({ key: null, dir: "asc" }); // API order until a heading is clicked
  const [page, setPage] = useState(1);

  const setField = (key, value) => setForm((f) => ({ ...f, [key]: value }));

  // a vehicle picked under another type no longer applies
  useEffect(() => {
    if (vehiclesLoading || vehiclesError) return;
    setForm((f) => (f.vehicle && !vehicles.includes(f.vehicle) ? { ...f, vehicle: "" } : f));
  }, [vehicles, vehiclesLoading, vehiclesError]);

  const load = useCallback(
    async (f) => {
      const id = ++requestRef.current;
      setApplied(f);
      setLoading(true);
      setFetchError("");
      try {
        const qs = new URLSearchParams({ from_date: f.from, to_date: f.to });
        if (f.typeId != null) qs.set("vehicle_type", String(f.typeId));
        if (f.vehicle) qs.set("vehicle_number", f.vehicle);
        const res = await apiFetch(`${EP}?${qs}`);
        const data = await res.json().catch(() => ({}));
        if (id !== requestRef.current) return; // a newer request took over
        if (!res.ok || data?.status === "error") throw new Error(apiError(res, data));
        setRows(listOf(data, "results").map(asRow));
      } catch (e) {
        if (id !== requestRef.current) return;
        setRows([]);
        setFetchError(
          e instanceof TypeError
            ? "Couldn't reach the server. Check your connection and try again."
            : e.message || "Couldn't load the report.",
        );
      } finally {
        if (id === requestRef.current) {
          setLoading(false);
          setPage(1);
        }
      }
    },
    [apiFetch],
  );

  useEffect(() => {
    load({ ...defaultFilters(), typeId: null });
  }, [load]);

  const onSubmit = (e) => {
    e.preventDefault();
    if (!form.from || !form.to) {
      setFormError("Choose both a From Date and a To Date.");
      return;
    }
    if (form.from > form.to) {
      setFormError("From Date must be on or before To Date.");
      return;
    }
    setFormError("");
    load({ ...form, typeId });
  };

  const onReset = () => {
    const f = defaultFilters();
    setForm(f);
    setFormError("");
    load({ ...f, typeId: null });
  };

  const isDefault = (() => {
    const d = defaultFilters();
    return !form.typeName && !form.vehicle && form.from === d.from && form.to === d.to;
  })();

  useEffect(() => {
    const ctx = gsap.context(() => {
      gsap.from(".rt-head", { y: 20, opacity: 0, duration: 0.6, ease: "power3.out" });
      gsap.from(".rt-bar", { y: 22, opacity: 0, duration: 0.6, ease: "power3.out", delay: 0.08, stagger: 0.08 });
    }, rootRef);
    return () => ctx.revert();
  }, []);

  /* ---- columns: every key the rows have (minus HIDDEN), in first-seen order ---- */
  const columns = useMemo(() => {
    const keys = [];
    const seen = new Set();
    rows.forEach((r) =>
      Object.keys(r).forEach((k) => {
        if (!HIDDEN.has(k) && !seen.has(k)) {
          seen.add(k);
          keys.push(k);
        }
      }),
    );
    return keys;
  }, [rows]);

  // a sort column that's gone after a reload falls back to the API order
  useEffect(() => {
    if (sort.key && !columns.includes(sort.key)) setSort({ key: null, dir: "asc" });
  }, [columns, sort.key]);

  // what each row shows, lower-cased, for the search box
  const searchIndex = useMemo(
    () => new Map(rows.map((r) => [r, columns.map((k) => display(r[k])).join(" ").toLowerCase()])),
    [rows, columns],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const data = q ? rows.filter((r) => searchIndex.get(r).includes(q)) : rows;
    if (!sort.key) return data;
    const dir = sort.dir === "asc" ? 1 : -1;
    return [...data].sort((a, b) => dir * compareValues(a[sort.key], b[sort.key], dir));
  }, [rows, searchIndex, query, sort]);

  const totalItems = filtered.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageRows = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const startIdx = totalItems === 0 ? 0 : (safePage - 1) * PAGE_SIZE + 1;
  const endIdx = Math.min(safePage * PAGE_SIZE, totalItems);
  const searching = query.trim() !== "";

  // a new sort starts back at page 1
  const toggleSort = (key) => {
    setSort((s) => ({ key, dir: s.key === key && s.dir === "asc" ? "desc" : "asc" }));
    setPage(1);
  };

  const rangeLabel = applied.from === applied.to ? fmtDay(applied.from) : `${fmtDay(applied.from)} – ${fmtDay(applied.to)}`;

  const runExport = (label) => {
    const cols = [{ key: "sno", label: "S.No" }, ...columns.map((k) => ({ key: k, label: heading(k) }))];
    const out = filtered.map((r) => Object.fromEntries(columns.map((k) => [k, display(r[k])])));
    const title = `${EXPORT_TITLE} (${rangeLabel})`;
    if (label === "CSV") exportCSV(out, cols, EXPORT_NAME);
    if (label === "Excel") exportExcel(out, cols, EXPORT_NAME);
    if (label === "PDF") exportPDF(out, cols, title, EXPORT_NAME);
    if (label === "Print") exportPrint(out, cols, title);
  };

  return (
    <div ref={rootRef} className="relative mx-auto max-w-[1500px] 2xl:max-w-none px-4 py-8 sm:px-6 lg:px-10">
      <div className="pointer-events-none absolute -left-32 top-0 h-72 w-72 rounded-full bg-primary-500/10 blur-[120px]" />

      {/* header */}
      <div className="rt-head relative mb-7">
        <p className="text-[12px] font-semibold uppercase tracking-[0.18em] text-primary-500 dark:text-primary-400">Reports</p>
        <h1 className="mt-1 flex items-center gap-2.5 font-display text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white sm:text-4xl">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary-50 text-primary-600 dark:bg-primary-500/15 dark:text-primary-400">
            <MapPin size={22} />
          </span>
          Vehicle Wise Report
        </h1>
        <p className="mt-2 flex items-center gap-1.5 text-[14px] text-slate-500 dark:text-slate-400">
          <CalendarDays size={15} /> Trips per vehicle, {rangeLabel}
        </p>
      </div>

      {/* filters */}
      {/* noValidate: the dates are checked in onSubmit, with our own message */}
      <form onSubmit={onSubmit} noValidate className={`rt-bar relative z-20 mb-5 ${card}`}>
        <div className="grid grid-cols-1 items-end gap-4 p-4 sm:grid-cols-2 sm:p-5 xl:grid-cols-[repeat(4,minmax(0,1fr))_auto]">
          <div className="flex flex-col gap-1.5">
            <span className={labelCls}>Vehicle Type</span>
            <SearchSelect
              options={types.map((t) => t.name)}
              value={form.typeName}
              onChange={(v) => setField("typeName", v)}
              placeholder={typesError ? "Couldn't load types" : "All types"}
              icon={Layers}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <span className={labelCls}>Vehicle Number</span>
            <SearchSelect
              options={vehicles}
              value={form.vehicle}
              onChange={(v) => setField("vehicle", v)}
              placeholder={
                vehiclesLoading ? "Loading vehicles…" : vehiclesError ? "Couldn't load vehicles" : `All vehicles (${vehicles.length})`
              }
              icon={Car}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="rt-from" className={labelCls}>From Date</label>
            <div className="relative">
              <Calendar size={15} className="pointer-events-none absolute left-3.5 top-1/2 z-10 -translate-y-1/2 text-slate-400" />
              <input
                id="rt-from"
                type="date"
                value={form.from}
                max={form.to || undefined}
                onChange={(e) => setField("from", e.target.value)}
                className={`${inputCls} pl-10`}
              />
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="rt-to" className={labelCls}>To Date</label>
            <div className="relative">
              <Calendar size={15} className="pointer-events-none absolute left-3.5 top-1/2 z-10 -translate-y-1/2 text-slate-400" />
              <input
                id="rt-to"
                type="date"
                value={form.to}
                min={form.from || undefined}
                onChange={(e) => setField("to", e.target.value)}
                className={`${inputCls} pl-10`}
              />
            </div>
          </div>
          <div className="flex items-end gap-2 sm:col-span-2 xl:col-span-1">
            <motion.button
              type="submit"
              whileHover={{ scale: 1.03, y: -1 }}
              whileTap={{ scale: 0.97 }}
              disabled={loading}
              className="flex h-[44px] flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl bg-primary-600 px-6 text-[14px] font-semibold text-white shadow-md shadow-primary-500/15 transition-colors hover:bg-primary-700 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-primary-500 dark:hover:bg-primary-600 xl:flex-none"
            >
              {loading ? <Loader2 size={16} className="animate-spin" /> : <Search size={16} />} Submit
            </motion.button>
            {!isDefault && (
              <motion.button
                type="button"
                whileHover={{ scale: 1.03 }}
                whileTap={{ scale: 0.97 }}
                onClick={onReset}
                title="Reset filters"
                aria-label="Reset filters"
                className={`h-[44px] w-[44px] ${ghostBtn}`}
              >
                <X size={16} />
              </motion.button>
            )}
          </div>
        </div>
        {formError && (
          <p role="alert" className="-mt-1 px-5 pb-4 text-[12.5px] font-semibold text-rose-600 dark:text-rose-400">
            {formError}
          </p>
        )}
      </form>

      {/* table card */}
      <div className={`rt-bar ${card} overflow-visible`}>
        {/* toolbar: exports + search */}
        <div className="flex flex-col gap-3 border-b border-slate-100 px-4 py-4 dark:border-white/[0.06] sm:px-6 lg:flex-row lg:items-center lg:justify-between">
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
          <div className="relative w-full lg:w-80">
            <Search size={17} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Search report"
              aria-label="Search report"
              className={`${inputCls} pl-10`}
            />
          </div>
        </div>

        {/* table */}
        <div className="overflow-x-auto px-2 pb-2 sm:px-4">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-16 text-center">
              <Loader2 size={28} className="mb-3 animate-spin text-primary-500" />
              <p className="text-[14px] font-medium text-slate-500 dark:text-slate-400">Loading report…</p>
            </div>
          ) : fetchError ? (
            <div className="flex flex-col items-center justify-center py-16 text-center">
              <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-50 text-rose-500 dark:bg-rose-500/10">
                <AlertTriangle size={26} />
              </div>
              <p className="text-[15px] font-semibold text-slate-600 dark:text-slate-300">{fetchError}</p>
              <button
                type="button"
                onClick={() => load(applied)}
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
              <p className="text-[15px] font-semibold text-slate-600 dark:text-slate-300">No data found</p>
              <p className="mt-1 text-[13px] text-slate-400">
                {searching && rows.length ? "Nothing matches your search." : "No vehicles for these filters. Try a wider date range."}
              </p>
            </div>
          ) : (
            <table className="mt-3 w-full min-w-[760px] border-separate border-spacing-0 text-left">
              <thead>
                <tr>
                  <th
                    scope="col"
                    className="w-[60px] rounded-l-xl bg-slate-800 py-3.5 pl-5 pr-3 text-[11px] font-bold uppercase tracking-wide text-white dark:bg-white/[0.06]"
                  >
                    S.No
                  </th>
                  {columns.map((k, i) => {
                    const dir = sort.key === k ? sort.dir : null;
                    return (
                      <th
                        key={k}
                        scope="col"
                        aria-sort={dir === "asc" ? "ascending" : dir === "desc" ? "descending" : "none"}
                        className={`bg-slate-800 px-3 py-3.5 text-[11px] font-bold uppercase tracking-wide text-white dark:bg-white/[0.06] ${
                          i === columns.length - 1 ? "rounded-r-xl pr-5" : ""
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => toggleSort(k)}
                          className="flex cursor-pointer items-center gap-1 uppercase transition-opacity hover:opacity-80"
                        >
                          <span className="whitespace-nowrap">{heading(k)}</span>
                          <SortArrows dir={dir} />
                        </button>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {pageRows.map((r, i) => (
                  <tr key={r.unit_id ?? `${safePage}-${i}`} className="transition-colors hover:bg-slate-50 dark:hover:bg-white/[0.03]">
                    <td className="border-b border-slate-100 py-3 pl-5 pr-3 text-[13.5px] font-bold text-slate-400 dark:border-white/[0.05]">
                      {startIdx + i}
                    </td>
                    {columns.map((k, j) => {
                      const text = display(r[k]);
                      return (
                        <td
                          key={k}
                          className={`max-w-[320px] border-b border-slate-100 px-3 py-3 align-top text-[13.5px] dark:border-white/[0.05] ${
                            k === "unit_name"
                              ? "font-bold text-primary-600 dark:text-primary-400"
                              : "text-slate-700 dark:text-slate-200"
                          } ${typeof r[k] === "number" ? "tabular-nums" : ""} ${j === columns.length - 1 ? "pr-5" : ""}`}
                        >
                          {text ? (
                            <span className="line-clamp-2 break-words" title={text}>
                              {text}
                            </span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* pagination */}
        <div className="flex flex-col items-center justify-between gap-3 border-t border-slate-100 px-5 py-4 dark:border-white/[0.06] sm:flex-row sm:px-6">
          <p className="text-[13px] font-medium text-slate-500 dark:text-slate-400">
            Showing <span className="font-bold text-slate-700 dark:text-slate-200">{startIdx}</span> to{" "}
            <span className="font-bold text-slate-700 dark:text-slate-200">{endIdx}</span> of{" "}
            <span className="font-bold text-slate-700 dark:text-slate-200">{totalItems}</span> entries
            {totalItems !== rows.length && <span className="text-slate-400"> (filtered from {rows.length})</span>}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-1.5">
            {[
              { icon: ChevronsLeft, go: () => setPage(1), dis: safePage === 1, label: "First page" },
              { icon: ChevronLeft, go: () => setPage(Math.max(1, safePage - 1)), dis: safePage === 1, label: "Previous page" },
            ].map(({ icon: Icon, go, dis, label }) => (
              <motion.button key={label} type="button" aria-label={label} whileHover={!dis ? { scale: 1.1, y: -1 } : {}} whileTap={!dis ? { scale: 0.92 } : {}} onClick={go} disabled={dis} className={`h-9 w-9 ${ghostBtn}`}>
                <Icon size={16} />
              </motion.button>
            ))}
            <PageNumbers currentPage={safePage} totalPages={totalPages} onPageChange={setPage} />
            {[
              { icon: ChevronRight, go: () => setPage(Math.min(totalPages, safePage + 1)), dis: safePage === totalPages, label: "Next page" },
              { icon: ChevronsRight, go: () => setPage(totalPages), dis: safePage === totalPages, label: "Last page" },
            ].map(({ icon: Icon, go, dis, label }) => (
              <motion.button key={label} type="button" aria-label={label} whileHover={!dis ? { scale: 1.1, y: -1 } : {}} whileTap={!dis ? { scale: 0.92 } : {}} onClick={go} disabled={dis} className={`h-9 w-9 ${ghostBtn}`}>
                <Icon size={16} />
              </motion.button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
