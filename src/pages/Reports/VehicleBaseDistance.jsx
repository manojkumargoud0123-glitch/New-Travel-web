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
  RefreshCw,
  CalendarDays,
} from "lucide-react";
import PageNumbers from "../../components/PageNumbers";
import { exportCSV, exportExcel, exportPDF, exportPrint } from "../../utils/exportUtils";
import { useAuth } from "../../config/AuthContext";
import { listOf, apiError, naturalSort } from "../Trips/tripApi";

/* =========================================================================
   ENDPOINT (through apiFetch: token + username / role_id / role_name)
   GET /VehicleWiseTripReport/?from_date=<YYYY-MM-DD>&to_date=<YYYY-MM-DD>
       → { from_date, to_date, summary: { … }, count, results: [ … ] }
   Both dates are required. The page has no filters: it always asks for
   today. The columns are whatever keys the rows carry, and the summary
   boxes whatever keys `summary` carries, so new fields show up without
   code changes.
   ========================================================================= */
const EP = "/VehicleWiseTripReport/";

/* =========================================================================
   THEME
   ========================================================================= */
const card =
  "relative rounded-2xl border border-slate-200 dark:border-white/[0.08] " +
  "bg-white/80 dark:bg-slate-900/60 backdrop-blur-md " +
  "shadow-sm shadow-slate-200/60 dark:shadow-black/30";

const ghostBtn =
  "flex items-center justify-center rounded-xl border border-slate-200 " +
  "bg-white text-slate-500 transition-colors " +
  "enabled:cursor-pointer enabled:hover:border-primary-300 enabled:hover:bg-primary-50 enabled:hover:text-primary-600 " +
  "disabled:cursor-not-allowed disabled:opacity-40 " +
  "dark:border-white/[0.08] dark:bg-white/[0.03] dark:text-slate-400 " +
  "dark:enabled:hover:bg-primary-500/10 dark:enabled:hover:text-primary-300 dark:enabled:hover:border-primary-400/40";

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

/* --------------------------------- helpers -------------------------------- */
// yyyy-mm-dd for today, local time
const today = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};

const fmtDay = (ymd) => {
  const [y, m, d] = String(ymd).split("-").map(Number);
  const date = new Date(y, m - 1, d);
  return Number.isNaN(date.getTime()) ? ymd : date.toLocaleDateString("en-IN", { dateStyle: "medium" });
};

// "vehicle_unit_name" → "Vehicle Unit Name"
const titleCase = (key) =>
  String(key).replace(/[_-]+/g, " ").trim().replace(/\b\w/g, (c) => c.toUpperCase());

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
    .map(([k, x]) => `${titleCase(k)}: ${display(x) || "—"}`)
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

  const [rows, setRows] = useState([]);
  const [summary, setSummary] = useState(null); // the response's `summary` object
  const [range, setRange] = useState({ from: today(), to: today() });
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState("");
  const requestRef = useRef(0);

  const [sort, setSort] = useState({ key: null, dir: "asc" }); // API order until a heading is clicked
  const [page, setPage] = useState(1);

  /* ---- data ---- */
  const load = useCallback(async () => {
    const id = ++requestRef.current;
    const day = today();
    setLoading(true);
    setFetchError("");
    try {
      const res = await apiFetch(`${EP}?from_date=${day}&to_date=${day}`);
      const data = await res.json().catch(() => ({}));
      if (id !== requestRef.current) return;
      if (!res.ok || data?.status === "error") throw new Error(apiError(res, data));
      setRows(listOf(data, "results").map(asRow));
      const s = data?.summary;
      setSummary(s && typeof s === "object" && !Array.isArray(s) ? s : null);
      setRange({ from: data?.from_date || day, to: data?.to_date || day });
      setPage(1);
    } catch (e) {
      if (id !== requestRef.current) return;
      setRows([]);
      setSummary(null);
      setFetchError(
        e instanceof TypeError
          ? "Couldn't reach the server. Check your connection and try again."
          : e.message || "Couldn't load the report.",
      );
    } finally {
      if (id === requestRef.current) setLoading(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    const ctx = gsap.context(() => {
      gsap.from(".rt-head", { y: 20, opacity: 0, duration: 0.6, ease: "power3.out" });
      gsap.from(".rt-card", { y: 24, opacity: 0, duration: 0.6, ease: "power3.out", delay: 0.1 });
    }, rootRef);
    return () => ctx.revert();
  }, []);

  /* ---- columns: every key the rows have, in the order they first appear ---- */
  const columns = useMemo(() => {
    const keys = [];
    const seen = new Set();
    rows.forEach((r) =>
      Object.keys(r).forEach((k) => {
        if (!seen.has(k)) {
          seen.add(k);
          keys.push(k);
        }
      }),
    );
    return keys;
  }, [rows]);

  // a sort column that's gone after a refresh falls back to the API order
  useEffect(() => {
    if (sort.key && !columns.includes(sort.key)) setSort({ key: null, dir: "asc" });
  }, [columns, sort.key]);

  const sorted = useMemo(() => {
    if (!sort.key) return rows;
    const dir = sort.dir === "asc" ? 1 : -1;
    return [...rows].sort((a, b) => dir * compareValues(a[sort.key], b[sort.key], dir));
  }, [rows, sort]);

  const totalItems = sorted.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageRows = sorted.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const startIdx = totalItems === 0 ? 0 : (safePage - 1) * PAGE_SIZE + 1;
  const endIdx = Math.min(safePage * PAGE_SIZE, totalItems);

  const toggleSort = (key) =>
    setSort((s) => ({ key, dir: s.key === key && s.dir === "asc" ? "desc" : "asc" }));

  const dayLabel = range.from === range.to ? fmtDay(range.from) : `${fmtDay(range.from)} – ${fmtDay(range.to)}`;

  const runExport = (label) => {
    const cols = [{ key: "sno", label: "S.No" }, ...columns.map((k) => ({ key: k, label: titleCase(k) }))];
    const out = sorted.map((r) => Object.fromEntries(columns.map((k) => [k, display(r[k])])));
    const title = `${EXPORT_TITLE} (${dayLabel})`;
    if (label === "CSV") exportCSV(out, cols, EXPORT_NAME);
    if (label === "Excel") exportExcel(out, cols, EXPORT_NAME);
    if (label === "PDF") exportPDF(out, cols, title, EXPORT_NAME);
    if (label === "Print") exportPrint(out, cols, title);
  };

  const summaryEntries = summary ? Object.entries(summary) : [];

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
          <CalendarDays size={15} /> Trips per vehicle for today, {dayLabel}
        </p>
      </div>

      {/* summary: one box per key of the response's `summary` */}
      {summaryEntries.length > 0 && (
        <div className="rt-card mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {summaryEntries.map(([k, v]) => (
            <div key={k} className={`${card} px-4 py-3`}>
              <p className="truncate text-[11px] font-bold uppercase tracking-wider text-slate-400" title={titleCase(k)}>
                {titleCase(k)}
              </p>
              <p className="mt-1 truncate font-display text-[22px] font-extrabold text-slate-800 dark:text-white" title={display(v)}>
                {display(v) || "—"}
              </p>
            </div>
          ))}
        </div>
      )}

      {/* table card */}
      <div className={`rt-card ${card} overflow-visible`}>
        {/* toolbar: exports + refresh */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-4 py-4 dark:border-white/[0.06] sm:px-6">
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
          <motion.button
            type="button"
            whileHover={!loading ? { scale: 1.03 } : {}}
            whileTap={!loading ? { scale: 0.97 } : {}}
            onClick={load}
            disabled={loading}
            className={`h-[42px] gap-2 px-4 text-[13px] font-semibold ${ghostBtn}`}
          >
            <RefreshCw size={15} className={loading ? "animate-spin" : ""} /> Refresh
          </motion.button>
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
                onClick={load}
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
              <p className="text-[15px] font-semibold text-slate-600 dark:text-slate-300">No trips today</p>
              <p className="mt-1 text-[13px] text-slate-400">The report for {dayLabel} has no rows yet.</p>
            </div>
          ) : (
            <table className="mt-3 w-full border-separate border-spacing-0 text-left">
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
                          <span className="whitespace-nowrap">{titleCase(k)}</span>
                          <SortArrows dir={dir} />
                        </button>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {pageRows.map((r, i) => (
                  <tr key={i} className="transition-colors hover:bg-slate-50 dark:hover:bg-white/[0.03]">
                    <td className="border-b border-slate-100 py-3 pl-5 pr-3 text-[13.5px] font-bold text-slate-400 dark:border-white/[0.05]">
                      {(safePage - 1) * PAGE_SIZE + i + 1}
                    </td>
                    {columns.map((k, j) => {
                      const text = display(r[k]);
                      return (
                        <td
                          key={k}
                          className={`max-w-[320px] border-b border-slate-100 px-3 py-3 align-top text-[13.5px] text-slate-700 dark:border-white/[0.05] dark:text-slate-200 ${
                            typeof r[k] === "number" ? "tabular-nums" : ""
                          } ${j === columns.length - 1 ? "pr-5" : ""}`}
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
          </p>
          <div className="flex items-center gap-1.5">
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
