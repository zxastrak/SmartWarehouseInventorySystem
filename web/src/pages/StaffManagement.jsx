import React, { useEffect, useRef, useState, useMemo, useCallback } from "react";
import ManagementShell from "../components/ManagementShell.jsx";
import PasswordInput from "../components/PasswordInput.jsx";
import { staffRoles, initialRoleDefinitions } from "../data/staff.js";
import {
  staffStatus,
  initials,
  managementDate,
  validateStaff,
  generateTemporaryPassword,
} from "../utils/staffSettings.js";
import { shiftsApi, attendanceApi, staffConfigsApi } from "../utils/api.js";
import { useI18n } from "../i18n/I18nContext.jsx";

function StaffDialog({ title, onClose, children, wide = false }) {
  const ref = useRef(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className={"ss-dialog" + (wide ? " ss-dialog-wide" : "")}
      aria-label={title}
      onCancel={onClose}
    >
      <div className="ss-dialog-scroll">
        <button
          type="button"
          className="inventory-close"
          aria-label="Close staff dialog"
          onClick={onClose}
        >
          ×
        </button>
        {children}
      </div>
    </dialog>
  );
}

const AVAILABLE_MODULES = [
  "Inbound Dock",
  "Outbound Fulfillment",
  "Inventory Management",
  "Putaway & Racking",
  "Barcode & QR Scanner",
  "Cycle Count & Opname",
  "Issue Resolution",
  "Stock Alerts",
  "Audit Log View",
];

const MAX_SHIFT_PACKAGES = 10;
const MAX_PACKAGE_NAME_LEN = 25;
const MAX_SHORT_NAME_LEN = 10;

const PRESET_HEX_SWATCHES = [
  "#449e8a", // Olive Susuno
  "#0891b2", // Cyan Inbound
  "#d97706", // Amber Outbound
  "#9333ea", // Purple Office
  "#dc2626", // Rose Alert
  "#2563eb", // Blue
  "#449e8a", // Emerald
  "#475569", // Slate Charcoal
];

const DEFAULT_SHIFT_PACKAGES = [];

const CALENDAR_WEEKDAYS = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"];
const PACKAGE_NUMBERS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10"];

function calculateDuration(start, end) {
  if (!start || !end) return "";
  const [sh, sm] = String(start).split(":").map(Number);
  const [eh, em] = String(end).split(":").map(Number);
  if (isNaN(sh) || isNaN(sm) || isNaN(eh) || isNaN(em)) return "";
  let startMin = sh * 60 + sm;
  let endMin = eh * 60 + em;
  if (endMin < startMin) {
    endMin += 24 * 60; // Shift malam melewati tengah malam
  }
  const diff = endMin - startMin;
  const h = Math.floor(diff / 60);
  const m = diff % 60;
  if (h > 0 && m > 0) return `${h} jam ${m} mnt`;
  if (h > 0) return `${h} jam kerja`;
  return `${m} menit`;
}

function findMatchingPackage(sh, packages) {
  const sStart = sh.start_time ? String(sh.start_time).slice(0, 5) : "";
  const sEnd = sh.end_time ? String(sh.end_time).slice(0, 5) : "";
  if (sh.package_id) {
    const byId = packages.find((p) => p.id === sh.package_id);
    if (byId) return byId;
  }
  const byTime = packages.find((p) => p.startTime === sStart && p.endTime === sEnd);
  if (byTime) return byTime;
  return {
    id: "custom",
    name: "Kustom",
    shortName: "Kustom",
    icon: "#",
    color: "#2e5b32",
    startTime: sStart,
    endTime: sEnd,
  };
}

const emptyForm = () => ({
  fullName: "",
  role: "Staf",
  contact: "",
  warehouse: "",
  username: "",
  password: "",
});

function StaffManagement({
  manager,
  warehouse,
  staff,
  warehouses,
  regional,
  onNavigate,
  onSignOut,
  onCreate,
  onEdit,
  onReset,
  onSuspend,
  initialStaffId = null,
}) {
  const warehouseList =
    warehouses && warehouses.length > 0
      ? warehouses
      : [warehouse?.warehouseName || "Main Warehouse"];

  // Top-level Navigation Tab State
  const [activeTab, setActiveTab] = useState(() => {
    try {
      const init = sessionStorage.getItem("susuno_staff_initial_tab");
      if (init) return init;
    } catch { /* ignore */ }
    return "operational";
  }); // 'operational' | 'accounts' | 'shifts' | 'roles'

  useEffect(() => {
    try {
      sessionStorage.removeItem("susuno_staff_initial_tab");
      sessionStorage.removeItem("susuno_staff_initial_shift_view");
    } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    if (activeTab === "operational") {
      loadAttendances();
    }
  }, [activeTab]);
  const [tabPill, setTabPill] = useState({ left: 0, width: 0, ready: false });
  const tabRefs = useRef({});

  useEffect(() => {
    const updatePill = () => {
      const el = tabRefs.current[activeTab];
      if (el) {
        setTabPill({
          left: el.offsetLeft,
          width: el.offsetWidth,
          ready: true,
        });
      }
    };
    updatePill();
    const timer = setTimeout(updatePill, 60);
    window.addEventListener("resize", updatePill);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("resize", updatePill);
    };
  }, [activeTab]);

  // Accounts Tab State
  const [view, setView] = useState(initialStaffId ? "detail" : "list");
  const [selected, setSelected] = useState(initialStaffId);
  const [query, setQuery] = useState("");
  const [role, setRole] = useState("All Roles");
  const [status, setStatus] = useState("All Status");
  const [page, setPage] = useState(1);
  const [form, setForm] = useState(emptyForm);
  const [errors, setErrors] = useState({});
  const [modal, setModal] = useState(null);
  const [secret, setSecret] = useState(null);
  const [edit, setEdit] = useState({ role: "Staf", warehouse: "" });
  const [toasts, setToasts] = useState([]);
  function dismissToast(id) {
    setToasts((cur) => cur.map((t) => (t.id === id ? { ...t, exiting: true } : t)));
    setTimeout(() => {
      setToasts((cur) => cur.filter((t) => t.id !== id));
    }, 280);
  }
  function setNotice(msg) {
    if (!msg) return;
    const id = Date.now() + Math.random();
    setToasts((cur) => {
      const active = cur.filter((t) => !t.exiting);
      if (active.length >= 3) {
        const oldestId = active[0].id;
        setTimeout(() => dismissToast(oldestId), 0);
      }
      return [...cur, { id, message: msg, exiting: false }];
    });
    setTimeout(() => dismissToast(id), 1700);
  }
  const lock = useRef(false);

  // Roles Tab State (Semua role bisa dihapus, tanpa pembeda sistem/kustom)
  const [rolesList, setRolesList] = useState([]);
  const [roleModal, setRoleModal] = useState(false);
  const [editingRole, setEditingRole] = useState(null);
  const [roleToDelete, setRoleToDelete] = useState(null);
  const [roleForm, setRoleForm] = useState({
    name: "",
    description: "",
    modules: ["Inventory Management", "Stock Alerts"],
  });
  const [teamsList, setTeamsList] = useState([]);
  const [teamModal, setTeamModal] = useState(false);
  const [editingTeam, setEditingTeam] = useState(null);
  const [teamToDelete, setTeamToDelete] = useState(null);
  const [teamForm, setTeamForm] = useState({ name: "", description: "", memberIds: [] });
  const [teamErrors, setTeamErrors] = useState({});
  const [roleErrors, setRoleErrors] = useState({});

  // Master Shift Packages State (Maksimal 10 Paket, Bisa Pilih Warna Sendiri, Bisa Dihapus)
  const [shiftPackages, setShiftPackages] = useState([]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [rolesData, teamsData, packagesData] = await Promise.all([
          staffConfigsApi.getRoles(),
          staffConfigsApi.getTeams(),
          staffConfigsApi.getShiftPackages(),
        ]);
        if (cancelled) return;
        setRolesList(rolesData);
        setTeamsList(teamsData);
        setShiftPackages(
          packagesData.map((pkg, idx) => ({
            ...pkg,
            icon: /^\d+$/.test(String(pkg.icon)) ? String(pkg.icon) : String(idx + 1),
          }))
        );
      } catch {
        // ignore
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);
  const [packageModal, setPackageModal] = useState(null); // 'create' | 'edit' | 'delete'
  const [packageToDelete, setPackageToDelete] = useState(null);
  const [packageForm, setPackageForm] = useState({
    id: "",
    name: "",
    shortName: "",
    icon: "1",
    startTime: "07:00",
    endTime: "15:00",
    color: "#2e5b32",
    description: "",
  });
  const [packageErrors, setPackageErrors] = useState({});

  // Shifts Tab State
  const [shifts, setShifts] = useState([]);
  const [shiftsLoading, setShiftsLoading] = useState(false);
  const [shiftView, setShiftView] = useState(() => {
    try {
      const init = sessionStorage.getItem("susuno_staff_initial_shift_view");
      if (init === "calendar" || init === "table" || init === "attendance") return init;
    } catch { /* ignore */ }
    return "calendar";
  }); // 'calendar' | 'table' | 'attendance'
  const [calDate, setCalDate] = useState(() => new Date());
  const [shiftFilterDate, setShiftFilterDate] = useState("");
  const [shiftFilterStaff, setShiftFilterStaff] = useState("all");
  const [shiftFilterTeam, setShiftFilterTeam] = useState("all");
  const [shiftFilterPackage, setShiftFilterPackage] = useState("all");
  const [shiftTablePage, setShiftTablePage] = useState(1);
  const [shiftModal, setShiftModal] = useState(null); // 'create' | 'edit' | 'delete'
  const [shiftTarget, setShiftTarget] = useState(null);
  const [calendarDetailGroup, setCalendarDetailGroup] = useState(null);
  const [expandedTeam, setExpandedTeam] = useState(null);

  // Attendances Tab State (Riwayat Shift)
  const [attendances, setAttendances] = useState([]);
  const [attendancesLoading, setAttendancesLoading] = useState(false);
  const [attendanceQuery, setAttendanceQuery] = useState("");
  const [attendanceFilterStaff, setAttendanceFilterStaff] = useState("all");
  const [attendanceFilterDate, setAttendanceFilterDate] = useState(() => {
    try {
      return new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Jakarta",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(new Date());
    } catch {
      return new Date().toISOString().slice(0, 10);
    }
  });
  const [expandedShifts, setExpandedShifts] = useState({ 0: false, 1: false, 2: false });
  const [shiftForm, setShiftForm] = useState({
    id: null,
    userId: "",
    userIds: [],
    selectMode: "name", // 'name' | 'role'
    packageId: "pkg-morning",
    shiftDate: new Date().toISOString().split("T")[0],
    startTime: "07:00",
    endTime: "15:00",
  });
  const [shiftErrors, setShiftErrors] = useState({});
  const [nowTick, setNowTick] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNowTick(Date.now()), 30000);
    return () => clearInterval(id);
  }, []);

  const formatLocalDate = (d) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

  const [scheduleMode, setScheduleMode] = useState("manual"); // 'manual' | 'auto'
  const ROSTER_PRESETS = [
    {
      id: "weekly-rolling",
      title: "Rolling Mingguan",
      desc: "Shift bergilir tiap minggu · Ikut hari kerja terpilih",
      workDays: 5,
      offDays: 2,
      cycleMode: "weekly",
      rollTeam: true,
      defaultRest: 11,
    },
    {
      id: "daily-rolling",
      title: "Rolling Harian",
      desc: "Shift bergilir tiap hari kerja · Otomatis jaga jam istirahat",
      workDays: 5,
      offDays: 2,
      cycleMode: "daily",
      rollTeam: true,
      defaultRest: 11,
    },
    {
      id: "4-2",
      title: "Siklus 4-2 (24/7)",
      desc: "4 kerja, 2 libur bergilir antar tim · Rolling tiap siklus",
      workDays: 4,
      offDays: 2,
      cycleMode: "cycle",
      rollTeam: true,
      defaultRest: 11,
    },
    {
      id: "fixed-team",
      title: "Tetap (Tanpa Rolling)",
      desc: "Tiap tim/staf tetap di shift awalnya · Ikut hari kerja terpilih",
      workDays: 5,
      offDays: 2,
      cycleMode: "weekly",
      rollTeam: false,
      defaultRest: 11,
    },
  ];

  const addDaysStr = (dateStr, days) => {
    const d = new Date(`${dateStr}T00:00:00`);
    d.setDate(d.getDate() + days);
    return formatLocalDate(d);
  };

  const [autoForm, setAutoForm] = useState(() => {
    const start = new Date();
    start.setDate(start.getDate() + 1);
    const end = new Date(start);
    end.setDate(end.getDate() + 13);
    return {
      startDate: formatLocalDate(start),
      endDate: formatLocalDate(end),
      presetId: "weekly-rolling",
      activeDays: [1, 2, 3, 4, 5],
      minRestHours: 11,
    };
  });

  function getStaffTeams(staffId) {
    const matched = teamsList
      .filter((t) => (t.memberIds || []).some((id) => Number(id) === Number(staffId)))
      .map((t) => t.name);
    return matched.length > 0 ? matched.join(", ") : "-";
  }

  // Available teams for team-based selection
  const availableTeams = useMemo(() => {
    if (teamsList.length > 0) {
      return teamsList.map((t) => ({
        name: t.name,
        members: staff.filter((s) => (t.memberIds || []).some((id) => Number(id) === Number(s.id))),
      }));
    }
    const map = new Map();
    staff.forEach((s) => {
      const teamName = s.team || s.department || s.workType || "Tim Operasional";
      if (!map.has(teamName)) map.set(teamName, []);
      map.get(teamName).push(s);
    });
    return Array.from(map.entries()).map(([name, members]) => ({ name, members }));
  }, [staff, teamsList]);

  // Preview & kalkulasi jadwal otomatis (Periode + Saran Preset + Rolling Tim + Jam Istirahat)
  const autoPreview = useMemo(() => {
    const empty = {
      entries: [],
      totalCount: 0,
      conflictCount: 0,
      restSkipCount: 0,
      weeklySkipCount: 0,
      activeCount: 0,
    };
    if (scheduleMode !== "auto" || !autoForm.startDate || !autoForm.endDate) return empty;
    const start = new Date(`${autoForm.startDate}T00:00:00`);
    const end = new Date(`${autoForm.endDate}T00:00:00`);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) return empty;
    if (shiftPackages.length === 0 || shiftForm.userIds.length === 0) return empty;

    const preset = ROSTER_PRESETS.find((p) => p.id === autoForm.presetId) || ROSTER_PRESETS[0];

    const toMinutes = (t) => {
      const [hh, mm] = String(t || "00:00").split(":").map((n) => Number(n) || 0);
      return hh * 60 + mm;
    };
    const toInterval = (dateStr, startStr, endStr) => {
      const sMin = toMinutes(String(startStr).slice(0, 5));
      let eMin = toMinutes(String(endStr).slice(0, 5));
      if (eMin <= sMin) eMin += 24 * 60;
      const baseMs = new Date(`${dateStr}T00:00:00`).getTime();
      return [baseMs + sMin * 60000, baseMs + eMin * 60000];
    };

    const restMs = Math.max(0, Number(autoForm.minRestHours) || 0) * 3600000;

    // Seed interval & lookup O(1) dari jadwal yang sudah tersimpan di database
    const userIntervals = new Map();
    const existingShiftKeys = new Set();
    for (const sh of shifts) {
      const uid = Number(sh.user_id);
      const sDate = sh.shift_date ? String(sh.shift_date).slice(0, 10) : "";
      if (!sDate) continue;
      existingShiftKeys.add(`${uid}|${sDate}`);
      if (!userIntervals.has(uid)) userIntervals.set(uid, []);
      userIntervals.get(uid).push(toInterval(sDate, sh.start_time || "00:00", sh.end_time || "00:00"));
    }

    const staffMap = new Map(staff.map((s) => [Number(s.id), s]));
    const userTeamIdxMap = new Map();
    const selectedTeamSet = new Set();
    const selectedUserIds = shiftForm.userIds.map((rawUid) => Number(rawUid));
    for (const uid of selectedUserIds) {
      const foundTeamIdx = availableTeams.findIndex((t) =>
        t.members.some((m) => Number(m.id) === uid)
      );
      const tIdx = foundTeamIdx >= 0 ? foundTeamIdx : 0;
      userTeamIdxMap.set(uid, tIdx);
      selectedTeamSet.add(tIdx);
    }
    const distributeByUser = selectedTeamSet.size <= 1 && selectedUserIds.length > 1;
    const workDayCountByUser = new Map();

    const checkRestViolation = (uid, startMs, endMs) => {
      if (restMs <= 0) return false;
      const existingIntervals = userIntervals.get(uid) || [];
      return existingIntervals.some(([sMs, eMs]) => {
        const overlap = startMs < eMs && endMs > sMs;
        const gapBefore = startMs >= eMs && startMs - eMs < restMs;
        const gapAfter = sMs >= endMs && sMs - endMs < restMs;
        return overlap || gapBefore || gapAfter;
      });
    };

    const mondayOf = (d) => {
      const copy = new Date(d.getFullYear(), d.getMonth(), d.getDate());
      const diffToMon = (copy.getDay() + 6) % 7;
      copy.setDate(copy.getDate() - diffToMon);
      return copy;
    };
    const startMonday = mondayOf(start);

    const entries = [];
    const cursor = new Date(start);
    let dayOffset = 0;
    let guard = 0;
    while (cursor <= end && guard < 62) {
      guard += 1;
      const dateStr = formatLocalDate(cursor);
      const isDaySelected = !Array.isArray(autoForm.activeDays) || autoForm.activeDays.includes(cursor.getDay());

      for (let uIdx = 0; uIdx < selectedUserIds.length; uIdx += 1) {
        const uid = selectedUserIds[uIdx];
        const st = staffMap.get(uid);
        const teamIdx = userTeamIdxMap.get(uid) ?? 0;
        const slotOffset = distributeByUser ? uIdx : teamIdx;

        let isWorkDay = true;
        let cycleNum = 0;
        if (preset.cycleMode === "daily") {
          isWorkDay = isDaySelected;
          cycleNum = workDayCountByUser.get(uid) || 0;
        } else if (preset.cycleMode === "weekly") {
          isWorkDay = isDaySelected;
          cycleNum = Math.max(0, Math.round((mondayOf(cursor) - startMonday) / 604800000));
        } else {
          const cycleLen = preset.workDays + preset.offDays;
          const shifted = dayOffset + slotOffset * preset.offDays;
          isWorkDay = isDaySelected && (shifted % cycleLen) < preset.workDays;
          cycleNum = Math.floor(shifted / cycleLen);
        }

        if (!isWorkDay) continue;
        workDayCountByUser.set(uid, (workDayCountByUser.get(uid) || 0) + 1);

        const basePkgIdx = preset.rollTeam
          ? (slotOffset + cycleNum) % shiftPackages.length
          : slotOffset % shiftPackages.length;

        let pkg = shiftPackages[basePkgIdx];
        let [newStart, newEnd] = toInterval(dateStr, pkg.startTime, pkg.endTime);
        let violatesRest = checkRestViolation(uid, newStart, newEnd);

        // Pada rolling harian, bila shift kandidat melanggar jam istirahat (mis. Malam -> Pagi),
        // otomatis cari shift lain di hari itu yang memenuhi minRestHours agar jadwal tidak bolong.
        if (preset.cycleMode === "daily" && violatesRest && shiftPackages.length > 1) {
          for (let step = 1; step < shiftPackages.length; step += 1) {
            const altPkg = shiftPackages[(basePkgIdx + step) % shiftPackages.length];
            const [altStart, altEnd] = toInterval(dateStr, altPkg.startTime, altPkg.endTime);
            if (!checkRestViolation(uid, altStart, altEnd)) {
              pkg = altPkg;
              newStart = altStart;
              newEnd = altEnd;
              violatesRest = false;
              break;
            }
          }
        }

        const hasConflict = existingShiftKeys.has(`${uid}|${dateStr}`);
        const willSkip = hasConflict || violatesRest;
        if (!willSkip) {
          if (!userIntervals.has(uid)) userIntervals.set(uid, []);
          userIntervals.get(uid).push([newStart, newEnd]);
          existingShiftKeys.add(`${uid}|${dateStr}`);
        }

        entries.push({
          date: dateStr,
          pkg,
          userId: uid,
          staffName: st?.fullName || `Staf #${uid}`,
          hasConflict,
          violatesRest,
          willSkip,
        });
      }

      dayOffset += 1;
      cursor.setDate(cursor.getDate() + 1);
    }

    const conflictCount = entries.filter((e) => e.hasConflict).length;
    const restSkipCount = entries.filter((e) => !e.hasConflict && e.violatesRest).length;
    const activeCount = entries.filter((e) => !e.willSkip).length;

    return {
      entries,
      totalCount: entries.length,
      conflictCount,
      restSkipCount,
      weeklySkipCount: 0,
      activeCount,
    };
  }, [scheduleMode, autoForm, shiftForm.userIds, shiftPackages, availableTeams, staff, shifts]);

  // Available roles for dropdowns (dinamis mengikuti rolesList, selalu sertakan "Staf")
  const availableRoles = useMemo(() => {
    const list = ["Staf", ...rolesList.map((r) => r.name)];
    return Array.from(new Set(list));
  }, [rolesList]);

  // Notifikasi staf yang sudah terjadwal di hari yang sama
  const conflictingStaffNames = useMemo(() => {
    if (!shiftForm.shiftDate) return [];
    if (shiftModal === "edit") {
      if (!shiftForm.userId) return [];
      const conflict = shifts.some((s) => {
        if (s.id === shiftForm.id) return false;
        const sDate = s.shift_date ? String(s.shift_date).slice(0, 10) : "";
        return Number(s.user_id) === Number(shiftForm.userId) && sDate === shiftForm.shiftDate;
      });
      if (!conflict) return [];
      const st = staff.find((x) => Number(x.id) === Number(shiftForm.userId));
      return [st?.fullName || `Staf ID ${shiftForm.userId}`];
    }

    if (!shiftForm.userIds || shiftForm.userIds.length === 0) return [];
    return shiftForm.userIds
      .filter((uid) =>
        shifts.some((s) => {
          const sDate = s.shift_date ? String(s.shift_date).slice(0, 10) : "";
          return Number(s.user_id) === Number(uid) && sDate === shiftForm.shiftDate;
        })
      )
      .map((uid) => {
        const st = staff.find((x) => Number(x.id) === Number(uid));
        return st?.fullName || `Staf ID ${uid}`;
      });
  }, [shiftForm.shiftDate, shiftForm.userId, shiftForm.userIds, shifts, staff, shiftModal, shiftForm.id]);

  // Load shifts from live backend database (No dummy data!)
  const loadShifts = useCallback(async () => {
    setShiftsLoading(true);
    try {
      localStorage.removeItem("susuno_shifts_cache");
      const data = await shiftsApi.getAll();
      if (Array.isArray(data)) {
        setShifts(data);
      } else {
        setShifts([]);
      }
    } catch (err) {
      console.error("[Susuno Shifts] Failed to load shifts:", err);
      setShifts([]);
    } finally {
      setShiftsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadShifts();
  }, [loadShifts]);

  // Load attendances from live backend MySQL database
  const loadAttendances = useCallback(async () => {
    setAttendancesLoading(true);
    try {
      const data = await attendanceApi.getAll();
      if (Array.isArray(data)) {
        setAttendances(data);
      } else {
        setAttendances([]);
      }
    } catch (err) {
      console.error("[Susuno Attendances] Failed to load attendances:", err);
      setAttendances([]);
    } finally {
      setAttendancesLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAttendances();
  }, [loadAttendances]);

  const formatClockTime = (dateInput) => {
    if (!dateInput) return "--:--";
    const d = new Date(dateInput);
    if (isNaN(d.getTime())) return "--:--";
    return (
      d
        .toLocaleTimeString("id-ID", {
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
          timeZone: "Asia/Jakarta",
        })
        .replace(".", ":") + " WIB"
    );
  };

  const formatSessionDuration = (startIso, endIso) => {
    if (!startIso) return "-";
    const s = new Date(startIso).getTime();
    const e = endIso ? new Date(endIso).getTime() : Date.now();
    if (isNaN(s) || isNaN(e) || e < s) return "-";
    const totalMinutes = Math.floor((e - s) / 60000);
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    if (hours === 0) return `${minutes} mnt`;
    return `${hours} jam ${minutes} mnt`;
  };

  const sessionDate = (dateInput) => {
    if (!dateInput) return "-";
    const d = new Date(dateInput);
    if (isNaN(d.getTime())) return "-";
    return new Intl.DateTimeFormat("id-ID", {
      weekday: "short",
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "Asia/Jakarta",
    }).format(d);
  };

  // Group and pair raw attendance logs (check_in & check_out) per staff member
  const pairedSessions = useMemo(() => {
    if (!Array.isArray(attendances) || attendances.length === 0) return [];

    const byUser = {};
    for (const log of attendances) {
      const uid = String(log.user_id);
      if (!byUser[uid]) byUser[uid] = [];
      byUser[uid].push(log);
    }

    const sessions = [];
    const now = Date.now();

    for (const uid in byUser) {
      const userLogs = byUser[uid].slice().sort((a, b) => new Date(a.scan_time) - new Date(b.scan_time));
      let openSession = null;

      for (const log of userLogs) {
        if (log.type === "check_in") {
          if (openSession) {
            sessions.push(openSession);
          }
          openSession = {
            id: `sess-${log.id}`,
            userId: log.user_id,
            userName: log.user_name || "",
            userEmail: log.user_email || "",
            userRole: log.user_role_title || log.user_role || "Staf Gudang",
            checkIn: log,
            checkOut: null,
          };
        } else if (log.type === "check_out") {
          if (openSession) {
            openSession.checkOut = log;
            sessions.push(openSession);
            openSession = null;
          } else {
            sessions.push({
              id: `sess-out-${log.id}`,
              userId: log.user_id,
              userName: log.user_name || "",
              userEmail: log.user_email || "",
              userRole: log.user_role_title || log.user_role || "Staf Gudang",
              checkIn: null,
              checkOut: log,
            });
          }
        }
      }

      if (openSession) {
        sessions.push(openSession);
      }
    }

    return sessions
      .map((sess) => {
        const stf = staff.find((s) => String(s.id) === String(sess.userId));
        const sName = sess.userName || stf?.fullName || `Staf #${sess.userId}`;
        const sEmail = sess.userEmail || stf?.contact || "";
        const sRole = stf?.role || sess.userRole || "Staf Gudang";

        let statusLabel = "Selesai Shift";
        let statusCls = "ss-shift-status past";
        let isWorkingNow = false;

        if (sess.checkIn && sess.checkOut) {
          statusLabel = "Selesai Shift";
          statusCls = "ss-shift-status past";
        } else if (sess.checkIn && !sess.checkOut) {
          const checkInTime = new Date(sess.checkIn.scan_time).getTime();
          const diffHours = (now - checkInTime) / (1000 * 60 * 60);
          if (diffHours <= 18) {
            statusLabel = "Sedang Bekerja";
            statusCls = "ss-shift-status current";
            isWorkingNow = true;
          } else {
            statusLabel = "Belum Check-Out";
            statusCls = "ss-shift-status upcoming";
          }
        } else if (!sess.checkIn && sess.checkOut) {
          statusLabel = "Check-Out Saja";
          statusCls = "ss-shift-status upcoming";
        }

        return {
          ...sess,
          userName: sName,
          userEmail: sEmail,
          userRole: sRole,
          statusLabel,
          statusCls,
          isWorkingNow,
          dateSort: new Date(sess.checkIn?.scan_time || sess.checkOut?.scan_time || 0).getTime(),
        };
      })
      .sort((a, b) => b.dateSort - a.dateSort);
  }, [attendances, staff]);

  // Filtered attendance sessions for tab view
  const filteredSessions = useMemo(() => {
    return pairedSessions.filter((sess) => {
      if (attendanceFilterStaff !== "all" && String(sess.userId) !== String(attendanceFilterStaff)) {
        return false;
      }
      if (attendanceFilterDate) {
        const sDate = new Date(sess.dateSort).toISOString().slice(0, 10);
        if (sDate !== attendanceFilterDate) return false;
      }
      if (attendanceQuery.trim()) {
        const q = attendanceQuery.trim().toLowerCase();
        const matchName = sess.userName.toLowerCase().includes(q);
        const matchEmail = sess.userEmail.toLowerCase().includes(q);
        const matchRole = sess.userRole.toLowerCase().includes(q);
        if (!matchName && !matchEmail && !matchRole) return false;
      }
      return true;
    });
  }, [pairedSessions, attendanceFilterStaff, attendanceFilterDate, attendanceQuery]);

  const shiftIsoDate = (dateStr, days) => {
    const base = dateStr || new Date().toISOString().slice(0, 10);
    const parts = String(base).split("-").map(Number);
    if (parts.length !== 3 || parts.some(isNaN)) {
      return new Date().toISOString().slice(0, 10);
    }
    const [y, m, d] = parts;
    const utcDate = new Date(Date.UTC(y, m - 1, d));
    utcDate.setUTCDate(utcDate.getUTCDate() + days);
    return utcDate.toISOString().slice(0, 10);
  };

  const handlePrevDate = () => {
    const base = attendanceFilterDate || new Date().toISOString().slice(0, 10);
    const d = new Date(base + "T00:00:00");
    d.setDate(d.getDate() - 1);
    setAttendanceFilterDate(d.toISOString().slice(0, 10));
    setAttendanceFilterDate((cur) => shiftIsoDate(cur, -1));
  };

  const handleNextDate = () => {
    const base = attendanceFilterDate || new Date().toISOString().slice(0, 10);
    const d = new Date(base + "T00:00:00");
    d.setDate(d.getDate() + 1);
    setAttendanceFilterDate(d.toISOString().slice(0, 10));
    setAttendanceFilterDate((cur) => shiftIsoDate(cur, 1));
  };

  const handleTodayDate = () => {
    try {
      setAttendanceFilterDate(
        new Intl.DateTimeFormat("en-CA", {
          timeZone: "Asia/Jakarta",
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        }).format(new Date())
      );
    } catch {
      setAttendanceFilterDate(new Date().toISOString().slice(0, 10));
    }
  };

  const formatHeaderDate = (dateStr) => {
    if (!dateStr) return "";
    try {
      const d = new Date(dateStr + "T00:00:00");
      return new Intl.DateTimeFormat("id-ID", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
      }).format(d);
      const parts = String(dateStr).split("-").map(Number);
      if (parts.length === 3 && !parts.some(isNaN)) {
        const [y, m, d] = parts;
        const utcDate = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
        return new Intl.DateTimeFormat("id-ID", {
          weekday: "long",
          day: "numeric",
          month: "long",
          year: "numeric",
          timeZone: "UTC",
        }).format(utcDate);
      }
      return dateStr;
    } catch {
      return dateStr;
    }
  };

  const toggleShiftAccordion = (idx) => {
    setExpandedShifts((prev) => ({
      ...prev,
      [idx]: !prev[idx],
    }));
  };

  const toggleAllShiftAccordions = (expand) => {
    setExpandedShifts({ 0: expand, 1: expand, 2: expand });
  };

  // Grouping 3 baris shift kerja dengan siapa saja yang masuk, jam check-in, check-out, & total jam kerja
  const threeShiftGroups = useMemo(() => {
    const todayDefault = (() => {
      try {
        return new Intl.DateTimeFormat("en-CA", {
          timeZone: "Asia/Jakarta",
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        }).format(new Date());
      } catch {
        return new Date().toISOString().slice(0, 10);
      }
    })();
    const targetDate = attendanceFilterDate || todayDefault;

    // Paket Shift Operasional diambil langsung dari pengaturan shiftPackages
    const shiftDefs = Array.isArray(shiftPackages)
      ? shiftPackages.map((p, idx) => ({
          id: p.id || `shift-${idx + 1}`,
          name: p.name || `Shift ${idx + 1}`,
          shortName: p.shortName || p.name || `Shift ${idx + 1}`,
          icon: p.icon || String(idx + 1),
          startTime: String(p.startTime || p.start_time || "00:00").slice(0, 5),
          endTime: String(p.endTime || p.end_time || "00:00").slice(0, 5),
          color: p.color || ["#2e5b32", "#0891b2", "#d97706"][idx % 3],
        }))
      : [];

    // Filter sesi kehadiran pada tanggal yang dipilih
    const dateSessions = pairedSessions.filter((sess) => {
      const rawTime = sess.checkIn?.scan_time || sess.checkOut?.scan_time;
      if (!rawTime) return false;
      try {
        const d = new Date(rawTime);
        const sDate = new Intl.DateTimeFormat("en-CA", {
          timeZone: "Asia/Jakarta",
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        }).format(d);
        return sDate === targetDate;
      } catch {
        return String(rawTime).slice(0, 10) === targetDate;
      }
    });

    // Jadwal shift resmi yang terdaftar pada tanggal yang dipilih
    const targetShifts = shifts.filter((sh) => {
      const sDate = sh.shift_date ? String(sh.shift_date).slice(0, 10) : "";
      return sDate === targetDate;
    });

    return shiftDefs.map((def, idx) => {
      // 1. Staf yang hadir / check-in pada shift ini
      const attendedStaff = dateSessions.filter((sess) => {
        const assigned = targetShifts.find(
          (sh) => String(sh.user_id) === String(sess.userId)
        );
        if (assigned) {
          const sStart = assigned.start_time ? String(assigned.start_time).slice(0, 5) : "";
          if (assigned.package_id === def.id || sStart === def.startTime) {
            return true;
          }
        }

        const rawTime = sess.checkIn?.scan_time || sess.checkOut?.scan_time;
        if (rawTime) {
          const d = new Date(rawTime);
          const hourStr = new Intl.DateTimeFormat("en-GB", {
            hour: "2-digit",
            hour12: false,
            timeZone: "Asia/Jakarta",
          }).format(d);
          const hour = parseInt(hourStr, 10);
          if (idx === 0) return hour >= 5 && hour < 13;
          if (idx === 1) return hour >= 13 && hour < 21;
          if (idx === 2) return hour >= 21 || hour < 5;
        }
        return idx === 0;
      }).map((sess) => {
        const stf = staff.find((s) => String(s.id) === String(sess.userId));
        const assigned = targetShifts.find(
          (sh) => String(sh.user_id) === String(sess.userId)
        );
        return {
          ...sess,
          staffCode: `STF-${String(sess.userId).padStart(3, "0")}`,
          teamName: getStaffTeams(sess.userId),
          shiftRecord: assigned || null,
        };
      });

      // 2. Staf yang terjadwal namun belum check-in
      const attendedUserIds = new Set(attendedStaff.map((s) => String(s.userId)));
      const notCheckedInScheduled = targetShifts
        .filter((sh) => {
          const sStart = sh.start_time ? String(sh.start_time).slice(0, 5) : "";
          const isThisShift = sh.package_id === def.id || sStart === def.startTime;
          return isThisShift && !attendedUserIds.has(String(sh.user_id));
        })
        .map((sh) => {
          const stf = staff.find((s) => String(s.id) === String(sh.user_id));
          return {
            id: `sched-${sh.id}`,
            userId: sh.user_id,
            staffCode: `STF-${String(sh.user_id).padStart(3, "0")}`,
            userName: sh.user_name || stf?.fullName || `Staf #${sh.user_id}`,
            userEmail: stf?.contact || "",
            userRole: stf?.role || sh.user_system_role || "Staf Gudang",
            teamName: getStaffTeams(sh.user_id),
            shiftRecord: sh,
            checkIn: null,
            checkOut: null,
            isScheduledOnly: true,
            statusLabel: "Belum Check-In",
            statusCls: "ss-shift-status upcoming",
          };
        });

      const staffList = [...attendedStaff, ...notCheckedInScheduled];
      const workingNowCount = attendedStaff.filter((s) => s.isWorkingNow).length;
      const finishedCount = attendedStaff.filter((s) => s.checkOut).length;
      const teamNames = Array.from(
        new Set(
          staffList
            .map((s) => s.teamName)
            .filter((t) => t && t !== "-" && t !== "–" && t !== "—")
        )
      );
      // Tentukan status shift berdasarkan jam aktual WIB sekarang (bukan hanya status check-in)
      const nowDateObj = new Date(nowTick);
      const nowWibDate = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Jakarta",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(nowDateObj);
      const nowWibParts = new Intl.DateTimeFormat("en-GB", {
        timeZone: "Asia/Jakarta",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      }).formatToParts(nowDateObj);
      const nowH = Number(nowWibParts.find((p) => p.type === "hour")?.value || 0);
      const nowM = Number(nowWibParts.find((p) => p.type === "minute")?.value || 0);
      const nowMinutes = nowH * 60 + nowM;

      const parseHm = (str) => {
        const [hh, mm] = String(str || "00:00").split(":").map((n) => Number(n) || 0);
        return hh * 60 + mm;
      };
      const startMin = parseHm(def.startTime);
      const endMin = parseHm(def.endTime);
      const isOvernight = endMin <= startMin;

      let isInTimeWindow = false;
      let isPastWindow = false;
      if (targetDate < nowWibDate) {
        isPastWindow = true;
      } else if (targetDate === nowWibDate) {
        if (!isOvernight) {
          isInTimeWindow = nowMinutes >= startMin && nowMinutes < endMin;
          isPastWindow = nowMinutes >= endMin;
        } else {
          isInTimeWindow = nowMinutes >= startMin || nowMinutes < endMin;
        }
      }

      const shiftStatus = isInTimeWindow
        ? "Sedang Berjalan"
        : isPastWindow
        ? "Selesai"
        : staffList.length > 0
        ? "Terjadwal"
        : "Kosong";

      return {
        ...def,
        attendedCount: attendedStaff.length,
        workingNowCount,
        finishedCount,
        teamNames,
        isInTimeWindow,
        isPastWindow,
        shiftStatus,
        staffList,
      };
    });
  }, [pairedSessions, shifts, staff, teamsList, shiftPackages, attendanceFilterDate, nowTick]);

  // Sync selected staffId with browser URL query params
  useEffect(() => {
    if (typeof window !== "undefined") {
      const currentUrl = new URL(window.location.href);
      if (selected && activeTab === "accounts") {
        currentUrl.searchParams.set("staffId", selected);
      } else {
        currentUrl.searchParams.delete("staffId");
      }
      if (currentUrl.pathname === "/staff-management") {
        window.history.replaceState(null, "", currentUrl.pathname + currentUrl.search);
      }
    }
  }, [selected, activeTab]);

  useEffect(() => setPage(1), [query, role, status]);

  // Filtered accounts
  const person = staff.find((row) => row.id === selected);
  const filteredStaff = staff.filter(
    (row) =>
      `${row.fullName} ${row.contact} ${row.username} ${row.role}`
        .toLowerCase()
        .includes(query.toLowerCase()) &&
      (role === "All Roles" || row.role === role) &&
      (status === "All Status" || staffStatus(row) === status)
  );
  const pages = Math.max(1, Math.ceil(filteredStaff.length / 10));
  const active = Math.min(page, pages);
  const visibleStaff = filteredStaff.slice((active - 1) * 10, active * 10);

  const today = new Date();
  const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;

  // Filtered shifts for table view
  const filteredShifts = shifts.filter((s) => {
    const sDate = s.shift_date ? String(s.shift_date).slice(0, 10) : "";
    const matchesDate = !shiftFilterDate || sDate === shiftFilterDate;
    const matchesStaff =
      shiftFilterStaff === "all" ||
      String(s.user_id) === String(shiftFilterStaff);
    return matchesDate && matchesStaff;
  });
  const groupedShiftRows = useMemo(() => {
    const groups = [];
    const map = new Map();
    for (const sh of filteredShifts) {
      const sDate = sh.shift_date ? String(sh.shift_date).slice(0, 10) : "";
      const pkg = findMatchingPackage(sh, shiftPackages);
      const teamLabel = getStaffTeams(sh.user_id);
      const hasTeam = teamLabel && teamLabel !== "-" && teamLabel !== "—";
      const stf = staff.find((s) => String(s.id) === String(sh.user_id));
      const staffName = sh.user_name || stf?.fullName || `Staf #${sh.user_id}`;

      if (shiftFilterTeam !== "all") {
        if (!hasTeam || !teamLabel.split(", ").includes(shiftFilterTeam)) continue;
      }
      if (shiftFilterPackage !== "all" && String(pkg.id) !== String(shiftFilterPackage)) {
        continue;
      }

      const key = hasTeam
        ? `${sDate}::${pkg.id || formatTime(sh.start_time)}::team::${teamLabel}`
        : `${sDate}::${pkg.id || formatTime(sh.start_time)}::single::${sh.id}`;
      if (!map.has(key)) {
        const entry = {
          key,
          dateStr: sDate,
          firstShift: sh,
          pkg,
          label: hasTeam ? teamLabel : staffName,
          hasTeam,
          shifts: [sh],
        };
        map.set(key, entry);
        groups.push(entry);
      } else {
        map.get(key).shifts.push(sh);
      }
    }
    return groups;
  }, [filteredShifts, shiftPackages, staff, teamsList, shiftFilterTeam, shiftFilterPackage]);

  const shiftTablePages = Math.max(1, Math.ceil(groupedShiftRows.length / 10));
  const activeShiftTablePage = Math.min(shiftTablePage, shiftTablePages);
  const visibleShiftRows = groupedShiftRows.slice(
    (activeShiftTablePage - 1) * 10,
    activeShiftTablePage * 10
  );

  const shiftsTodayCount = shifts.filter(
    (s) => s.shift_date && String(s.shift_date).slice(0, 10) === todayStr
  ).length;

  const assignedStaffIds = new Set(shifts.map((s) => s.user_id));

  // Live real-time clock state (Berdetak setiap detik)
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  const nowTimeFormatted = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}:${String(now.getSeconds()).padStart(2, "0")} WIB`;

  // Helper mengecek apakah shift sedang aktif / bekerja saat ini
  const isShiftActiveNow = useCallback((startTime, endTime) => {
    if (!startTime || !endTime) return false;
    const [sh, sm] = String(startTime).split(":").map(Number);
    const [eh, em] = String(endTime).split(":").map(Number);
    if (isNaN(sh) || isNaN(sm) || isNaN(eh) || isNaN(em)) return false;
    const curH = now.getHours();
    const curM = now.getMinutes();
    const curTotal = curH * 60 + curM;
    const startTotal = sh * 60 + sm;
    let endTotal = eh * 60 + em;
    if (endTotal < startTotal) {
      // Shift malam melewati tengah malam (misal 23:00 - 07:00)
      return curTotal >= startTotal || curTotal < endTotal;
    }
    return curTotal >= startTotal && curTotal < endTotal;
  }, [now]);

  // Paket shift yang sedang aktif saat ini
  const activeNowPackage = useMemo(() => {
    return shiftPackages.find((pkg) => isShiftActiveNow(pkg.startTime, pkg.endTime));
  }, [shiftPackages, isShiftActiveNow]);

  // Staf yang sedang aktif bekerja di lapangan saat ini (mendukung shift lintas tengah malam dari kemarin)
  const yesterdayStr = useMemo(() => {
    const y = new Date(now.getTime() - 86400000);
    return `${y.getFullYear()}-${String(y.getMonth() + 1).padStart(2, "0")}-${String(y.getDate()).padStart(2, "0")}`;
  }, [now]);

  const staffWorkingNow = useMemo(() => {
    const curTotal = now.getHours() * 60 + now.getMinutes();
    return shifts.filter((s) => {
      const sDate = s.shift_date ? String(s.shift_date).slice(0, 10) : "";
      const sStart = s.start_time ? String(s.start_time).slice(0, 5) : "";
      const sEnd = s.end_time ? String(s.end_time).slice(0, 5) : "";
      if (!sStart || !sEnd) return false;
      const [sh, sm] = sStart.split(":").map(Number);
      const [eh, em] = sEnd.split(":").map(Number);
      if (isNaN(sh) || isNaN(sm) || isNaN(eh) || isNaN(em)) return false;
      const startTotal = sh * 60 + sm;
      const endTotal = eh * 60 + em;
      if (endTotal < startTotal) {
        if (sDate === todayStr) return curTotal >= startTotal;
        if (sDate === yesterdayStr) return curTotal < endTotal;
        return false;
      }
      return sDate === todayStr && curTotal >= startTotal && curTotal < endTotal;
    });
  }, [shifts, todayStr, yesterdayStr, now]);

  const [showPackages, setShowPackages] = useState(true);

  // Calendar calculations (Month Matrix)
  const calYear = calDate.getFullYear();
  const calMonth = calDate.getMonth();

  const calMonthTitle = new Intl.DateTimeFormat("id-ID", {
    month: "long",
    year: "numeric",
  }).format(calDate);

  const calendarDays = useMemo(() => {
    const firstDayOfMonth = new Date(calYear, calMonth, 1);
    const daysInCurrentMonth = new Date(calYear, calMonth + 1, 0).getDate();
    const daysInPrevMonth = new Date(calYear, calMonth, 0).getDate();
    const startDayOffset = (firstDayOfMonth.getDay() + 6) % 7;
    const days = [];

    // Prev month padding
    for (let i = startDayOffset - 1; i >= 0; i--) {
      const dayNum = daysInPrevMonth - i;
      const prevDate = new Date(calYear, calMonth - 1, dayNum);
      const dateStr = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, "0")}-${String(dayNum).padStart(2, "0")}`;
      days.push({
        dayNum,
        dateStr,
        isCurrentMonth: false,
        isToday: dateStr === todayStr,
      });
    }

    // Current month days
    for (let dayNum = 1; dayNum <= daysInCurrentMonth; dayNum++) {
      const dateStr = `${calYear}-${String(calMonth + 1).padStart(2, "0")}-${String(dayNum).padStart(2, "0")}`;
      days.push({
        dayNum,
        dateStr,
        isCurrentMonth: true,
        isToday: dateStr === todayStr,
      });
    }

    // Next month padding
    const remaining = (7 - (days.length % 7)) % 7;
    for (let dayNum = 1; dayNum <= remaining; dayNum++) {
      const nextDate = new Date(calYear, calMonth + 1, dayNum);
      const dateStr = `${nextDate.getFullYear()}-${String(nextDate.getMonth() + 1).padStart(2, "0")}-${String(dayNum).padStart(2, "0")}`;
      days.push({
        dayNum,
        dateStr,
        isCurrentMonth: false,
        isToday: dateStr === todayStr,
      });
    }

    return days;
  }, [calYear, calMonth, todayStr]);

  // Calendar navigation
  function calPrevMonth() {
    setCalDate((cur) => new Date(cur.getFullYear(), cur.getMonth() - 1, 1));
  }
  function calNextMonth() {
    setCalDate((cur) => new Date(cur.getFullYear(), cur.getMonth() + 1, 1));
  }
  function calGoToToday() {
    setCalDate(new Date());
  }

  // Handlers for Accounts
  function field(key, value) {
    setForm((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: void 0 }));
  }

  function back() {
    setView("list");
    setSelected(null);
    setForm(emptyForm());
    setErrors({});
    setNotice("");
  }

  function close() {
    setModal(null);
    setSecret(null);
    setNotice("");
  }

  function add() {
    setForm(emptyForm());
    setErrors({});
    setView("add");
    setNotice("");
  }

  async function create(e) {
    e.preventDefault();
    const roleFinal = form.role && form.role.trim() !== "" ? form.role.trim() : "Staf";
    const selectedTeamObj = form.teamId
      ? teamsList.find((t) => String(t.id) === String(form.teamId))
      : null;
    const payload = {
      ...form,
      role: roleFinal,
      team: selectedTeamObj ? selectedTeamObj.name : null,
      team_description: selectedTeamObj?.description || "",
    };
    const next = validateStaff(payload, staff, warehouses);
    setErrors(next);
    if (Object.keys(next).length || lock.current) return;
    lock.current = true;
    const result = await onCreate(payload);
    lock.current = false;
    if (result.error) {
      setErrors({ submit: result.error });
      return;
    }
    if (selectedTeamObj && result.staff?.id) {
      const staffIdNum = Number(result.staff.id);
      const currentIds = (selectedTeamObj.memberIds || []).map(Number);
      if (!currentIds.includes(staffIdNum)) {
        const nextMemberIds = [...currentIds, staffIdNum];
        setTeamsList((cur) =>
          cur.map((t) => (t.id === selectedTeamObj.id ? { ...t, memberIds: nextMemberIds } : t))
        );
        try {
          await staffConfigsApi.updateTeam(selectedTeamObj.id, {
            name: selectedTeamObj.name,
            description: selectedTeamObj.description || "",
            memberIds: nextMemberIds,
          });
        } catch (err) {
          console.error("Failed to sync team membership:", err);
        }
      }
    }
    setSelected(result.staff.id);
    setSecret({
      fullName: result.staff.fullName,
      role: result.staff.role,
      username: result.staff.username,
      password: form.password,
    });
    setForm((current) => ({ ...current, password: "" }));
    setModal("ready");
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(`SUSUNO Staff Account
Nama: ${secret.fullName}
Role: ${secret.role}
Email / Username: ${secret.username}
Password Sementara: ${secret.password}
Akun terhubung ke database SUSUNO.`);
      setNotice("Credentials copied.");
    } catch {
      setNotice("Copy is unavailable. Select the username and password shown above manually.");
    }
  }

  function action(kind) {
    setNotice("");
    setModal(kind);
    if (kind === "edit") {
      const memberTeamIds = teamsList
        .filter((t) => (t.memberIds || []).some((id) => Number(id) === Number(person.id)))
        .map((t) => t.id);
      setEdit({
        username: (person.username || "").slice(0, 7),
        role: person.role || "Staf",
        warehouse: person.warehouse,
        teamIds: memberTeamIds,
      });
    }
  }

  async function saveEdit(e) {
    e.preventDefault();
    const usernameFinal = (edit.username || "").trim();
    if (!usernameFinal) {
      setNotice("Username wajib diisi.");
      return;
    }
    if (usernameFinal.length > 7) {
      setNotice("Username maksimal 7 karakter.");
      return;
    }
    const roleFinal = edit.role && edit.role.trim() !== "" ? edit.role.trim() : "Staf";
    const matchedRole = rolesList.find((r) => r.name.toLowerCase() === roleFinal.toLowerCase());
    const roleDescriptionFinal = matchedRole?.description || "";
    const selectedTeamObj = Array.isArray(edit.teamIds) && edit.teamIds.length > 0
      ? teamsList.find((t) => t.id === edit.teamIds[0])
      : null;
    const teamFinal = selectedTeamObj ? selectedTeamObj.name : null;
    const teamDescriptionFinal = selectedTeamObj?.description || "";
    const result = await onEdit(person.id, { ...edit, username: usernameFinal, role: roleFinal, role_description: roleDescriptionFinal, team: teamFinal, team_description: teamDescriptionFinal });
    if (result.error) {
      setNotice(result.error);
      return;
    }
    if (Array.isArray(edit.teamIds)) {
      const changedTeams = [];
      const updatedTeams = teamsList.map((t) => {
        const shouldInclude = edit.teamIds.includes(t.id);
        const currentIds = (t.memberIds || []).map(Number);
        const hasStaff = currentIds.includes(Number(person.id));
        if (shouldInclude && !hasStaff) {
          const next = { ...t, memberIds: [...currentIds, Number(person.id)] };
          changedTeams.push(next);
          return next;
        }
        if (!shouldInclude && hasStaff) {
          const next = { ...t, memberIds: currentIds.filter((id) => id !== Number(person.id)) };
          changedTeams.push(next);
          return next;
        }
        return t;
      });
      setTeamsList(updatedTeams);
      await Promise.all(
        changedTeams.map((t) =>
          staffConfigsApi.updateTeam(t.id, {
            name: t.name,
            description: t.description || "",
            memberIds: t.memberIds,
          })
        )
      );
    }
    setModal(null);
    setNotice("Staff assignment updated.");
  }

  async function reset() {
    const password = generateTemporaryPassword();
    const result = await onReset(person.id, password);
    if (result.error) {
      setNotice(result.error);
      return;
    }
    setSecret({
      fullName: person.fullName,
      role: person.role,
      username: person.username,
      password,
    });
    setModal("ready");
  }

  async function suspend() {
    const result = await onSuspend(person.id, !person.suspended);
    if (result.error) {
      setNotice(result.error);
      return;
    }
    setModal(null);
    setNotice(
      person.suspended
        ? "Akses mobile staf diaktifkan kembali."
        : "Akses mobile staf dinonaktifkan."
    );
  }

  // Handlers for Master Shift Packages (Row Macam-Macam Shift)
  function openCreatePackage() {
    if (shiftPackages.length >= MAX_SHIFT_PACKAGES) {
      setNotice(`Batas maksimal ${MAX_SHIFT_PACKAGES} macam paket shift telah tercapai.`);
      return;
    }
    setPackageForm({
      id: `pkg-${Date.now()}`,
      name: "",
      shortName: "",
      icon: String(shiftPackages.length + 1),
      startTime: "08:00",
      endTime: "16:00",
      color: "#2e5b32",
      description: "",
    });
    setPackageErrors({});
    setPackageModal("create");
  }

  function openEditPackage(pkg) {
    setPackageForm({ ...pkg, icon: String(pkg.icon || "1") });
    setPackageErrors({});
    setPackageModal("edit");
  }

  async function savePackage(e) {
    e.preventDefault();
    const errs = {};
    const trimmedName = packageForm.name.trim();
    const trimmedShort = packageForm.shortName.trim();

    if (!trimmedName) {
      errs.name = "Nama paket shift wajib diisi.";
    } else if (trimmedName.length > MAX_PACKAGE_NAME_LEN) {
      errs.name = `Nama paket terlalu panjang (maksimal ${MAX_PACKAGE_NAME_LEN} karakter).`;
    }

    if (trimmedShort.length > MAX_SHORT_NAME_LEN) {
      errs.shortName = `Label singkat terlalu panjang (maksimal ${MAX_SHORT_NAME_LEN} karakter).`;
    }

    if (!packageForm.startTime) errs.startTime = "Tentukan jam mulai.";
    if (!packageForm.endTime) errs.endTime = "Tentukan jam selesai.";

    if (Object.keys(errs).length) {
      setPackageErrors(errs);
      return;
    }

    const shortNameFinal =
      trimmedShort ||
      trimmedName.slice(0, MAX_SHORT_NAME_LEN) ||
      "Shift";

    let updatedPackages;
    if (packageModal === "edit") {
      const targetPkg = shiftPackages.find((p) => p.id === packageForm.id);
      const payload = {
        ...(targetPkg || {}),
        ...packageForm,
        name: trimmedName,
        shortName: shortNameFinal,
      };
      const res = await staffConfigsApi.updateShiftPackage(packageForm.id, payload);
      if (!res.success) {
        setNotice(res.message || "Gagal memperbarui paket shift.");
        return;
      }
      updatedPackages = shiftPackages.map((p) =>
        p.id === packageForm.id ? (res.data || payload) : p
      );
      setNotice(`Paket shift "${trimmedName}" berhasil diperbarui.`);
    } else {
      const newPkg = {
        ...packageForm,
        id: packageForm.id || `pkg-${Date.now()}`,
        name: trimmedName,
        shortName: shortNameFinal,
      };
      const res = await staffConfigsApi.createShiftPackage(newPkg);
      if (!res.success) {
        setNotice(res.message || "Gagal menambahkan paket shift.");
        return;
      }
      updatedPackages = [...shiftPackages, res.data || newPkg];
      setNotice(`Paket shift baru "${newPkg.name}" berhasil ditambahkan.`);
    }

    setShiftPackages(updatedPackages);
    setPackageModal(null);
  }

  function openDeletePackageConfirm(pkg) {
    setPackageToDelete(pkg);
    setPackageModal("delete");
  }

  async function confirmDeletePackage() {
    if (!packageToDelete) return;
    const res = await staffConfigsApi.deleteShiftPackage(packageToDelete.id);
    if (!res.success) {
      setNotice(res.message || "Gagal menghapus paket shift.");
      return;
    }
    const updated = shiftPackages.filter((p) => p.id !== packageToDelete.id);
    setShiftPackages(updated);
    setNotice(`Paket shift "${packageToDelete.name}" telah dihapus.`);
    setPackageToDelete(null);
    setPackageModal(null);
  }

  // Handlers for Shifts (Granular Time & Date Control)
  function openCreateShift(prefilledDate = null, prefilledUserId = null, prefilledPackageId = null) {
    const chosenUser = prefilledUserId || (staff.length > 0 ? staff[0].id : "");
    const chosenDate = prefilledDate || todayStr;
    const defaultPkg =
      (prefilledPackageId && shiftPackages.find((p) => p.id === prefilledPackageId)) ||
      (shiftPackages.length > 0 ? shiftPackages[0] : null);

    setShiftForm({
      id: null,
      userId: prefilledUserId || chosenUser || "",
      userIds: prefilledUserId ? [prefilledUserId] : [],
      selectMode: "name", // 'name' | 'role'
      packageId: defaultPkg?.id || (shiftPackages[0]?.id || ""),
      shiftDate: chosenDate,
      startTime: defaultPkg?.startTime || "07:00",
      endTime: defaultPkg?.endTime || "15:00",
    });
    setShiftErrors({});
    setScheduleMode("manual");
    const minAutoStart = addDaysStr(todayStr, 1);
    const autoStart = chosenDate >= minAutoStart ? chosenDate : minAutoStart;
    setAutoForm({
      startDate: autoStart,
      endDate: addDaysStr(autoStart, 13),
      presetId: "weekly-rolling",
      activeDays: [1, 2, 3, 4, 5],
      minRestHours: 11,
    });
    setShiftModal("create");
  }

  function openEditShift(sh, e) {
    if (e) e.stopPropagation();
    setShiftTarget(sh);
    const startTimeFormatted = sh.start_time ? String(sh.start_time).slice(0, 5) : "07:00";
    const endTimeFormatted = sh.end_time ? String(sh.end_time).slice(0, 5) : "15:00";
    const sDate = sh.shift_date ? String(sh.shift_date).slice(0, 10) : todayStr;
    const matchingPkg = findMatchingPackage(sh, shiftPackages);

    setShiftForm({
      id: sh.id,
      userId: sh.user_id,
      userIds: [sh.user_id],
      selectMode: "name",
      packageId: matchingPkg?.id || (shiftPackages[0]?.id || ""),
      shiftDate: sDate,
      startTime: matchingPkg?.startTime || startTimeFormatted,
      endTime: matchingPkg?.endTime || endTimeFormatted,
    });
    setShiftErrors({});
    setShiftModal("edit");
  }

  function selectShiftPackageInForm(pkg) {
    setShiftForm((cur) => ({
      ...cur,
      packageId: pkg.id,
      startTime: pkg.startTime,
      endTime: pkg.endTime,
    }));
    setShiftErrors((cur) => ({ ...cur, package: undefined }));
  }

  function toggleStaffSelection(userId) {
    setShiftForm((cur) => {
      const exists = cur.userIds.some((id) => Number(id) === Number(userId));
      const nextUserIds = exists
        ? cur.userIds.filter((id) => Number(id) !== Number(userId))
        : [...cur.userIds, userId];
      return { ...cur, userIds: nextUserIds };
    });
    setShiftErrors((cur) => ({ ...cur, userId: undefined, submit: undefined }));
  }

  function toggleTeamSelection(teamName) {
    const team = availableTeams.find((t) => t.name === teamName);
    const idsInTeam = team ? team.members.map((s) => s.id) : [];
    setShiftForm((cur) => {
      const allSelected = idsInTeam.length > 0 && idsInTeam.every((id) => cur.userIds.some((uId) => Number(uId) === Number(id)));
      const nextUserIds = allSelected
        ? cur.userIds.filter((id) => !idsInTeam.some((tId) => Number(tId) === Number(id)))
        : Array.from(new Set([...cur.userIds.map(Number), ...idsInTeam.map(Number)]));
      return { ...cur, userIds: nextUserIds };
    });
    setShiftErrors((cur) => ({ ...cur, userId: undefined, submit: undefined }));
  }

  function isTeamFullySelected(teamName) {
    const team = availableTeams.find((t) => t.name === teamName);
    if (!team || team.members.length === 0) return false;
    return team.members.every((s) => shiftForm.userIds.some((id) => Number(id) === Number(s.id)));
  }

  function selectAllStaff() {
    setShiftForm((cur) => ({
      ...cur,
      userIds: staff.map((s) => s.id),
    }));
    setShiftErrors((cur) => ({ ...cur, userId: undefined, submit: undefined }));
  }

  function clearStaffSelection() {
    setShiftForm((cur) => ({
      ...cur,
      userIds: [],
    }));
    setShiftErrors((cur) => ({ ...cur, userId: undefined, submit: undefined }));
  }

  function toggleRoleSelection(roleName) {
    const staffWithRole = staff.filter((s) => (s.role || "Staf").toLowerCase() === roleName.toLowerCase());
    const idsWithRole = staffWithRole.map((s) => s.id);
    setShiftForm((cur) => {
      const allSelected = idsWithRole.length > 0 && idsWithRole.every((id) => cur.userIds.some((uId) => Number(uId) === Number(id)));
      let nextUserIds;
      if (allSelected) {
        nextUserIds = cur.userIds.filter((id) => !idsWithRole.some((rId) => Number(rId) === Number(id)));
      } else {
        const set = new Set([...cur.userIds.map(Number), ...idsWithRole.map(Number)]);
        nextUserIds = Array.from(set);
      }
      return { ...cur, userIds: nextUserIds };
    });
    setShiftErrors((cur) => ({ ...cur, userId: undefined, submit: undefined }));
  }

  function toggleTeamSelection(teamName) {
    const team = availableTeams.find((t) => t.name === teamName);
    const idsInTeam = team ? team.members.map((s) => s.id) : [];
    setShiftForm((cur) => {
      const allSelected = idsInTeam.length > 0 && idsInTeam.every((id) => cur.userIds.some((uId) => Number(uId) === Number(id)));
      const nextUserIds = allSelected
        ? cur.userIds.filter((id) => !idsInTeam.some((tId) => Number(tId) === Number(id)))
        : Array.from(new Set([...cur.userIds.map(Number), ...idsInTeam.map(Number)]));
      return { ...cur, userIds: nextUserIds };
    });
    setShiftErrors((cur) => ({ ...cur, userId: undefined, submit: undefined }));
  }

  function isTeamFullySelected(teamName) {
    const team = availableTeams.find((t) => t.name === teamName);
    if (!team || team.members.length === 0) return false;
    return team.members.every((s) => shiftForm.userIds.some((id) => Number(id) === Number(s.id)));
  }

  function isRoleFullySelected(roleName) {
    const staffWithRole = staff.filter((s) => (s.role || "Staf").toLowerCase() === roleName.toLowerCase());
    if (staffWithRole.length === 0) return false;
    return staffWithRole.every((s) => shiftForm.userIds.some((uId) => Number(uId) === Number(s.id)));
  }

  async function saveShift(e) {
    e.preventDefault();
    const errs = {};
    if (!shiftForm.shiftDate) errs.shiftDate = "Tentukan tanggal shift.";

    const selectedPkg = shiftPackages.find((p) => p.id === shiftForm.packageId) || shiftPackages[0];
    if (!selectedPkg) errs.package = "Pilih salah satu paket shift.";

    const sStart = selectedPkg ? selectedPkg.startTime : shiftForm.startTime;
    const sEnd = selectedPkg ? selectedPkg.endTime : shiftForm.endTime;
    const startTimeSec = sStart.length === 5 ? `${sStart}:00` : sStart;
    const endTimeSec = sEnd.length === 5 ? `${sEnd}:00` : sEnd;

    if (shiftModal === "edit" && shiftForm.id) {
      if (!shiftForm.userId) errs.userId = "Pilih akun staf yang bertugas.";
      if (Object.keys(errs).length) {
        setShiftErrors(errs);
        return;
      }

      // Check conflict on the same date for notification
      const conflict = shifts.find((s) => {
        if (s.id === shiftForm.id) return false;
        const sDate = s.shift_date ? String(s.shift_date).slice(0, 10) : "";
        return Number(s.user_id) === Number(shiftForm.userId) && sDate === shiftForm.shiftDate;
      });

      const assignedStaff = staff.find((s) => Number(s.id) === Number(shiftForm.userId));
      try {
        const res = await shiftsApi.update(shiftForm.id, {
          user_id: Number(shiftForm.userId),
          shift_date: shiftForm.shiftDate,
          start_time: startTimeSec,
          end_time: endTimeSec,
        });

        if (!res.success && res.status >= 400) {
          throw new Error(res.message || res.data?.message || "Gagal memperbarui shift di server");
        }

        setShifts((cur) =>
          cur.map((s) =>
            s.id === shiftForm.id
              ? {
                  ...s,
                  user_id: Number(shiftForm.userId),
                  package_id: selectedPkg?.id || s.package_id,
                  user_name: assignedStaff?.fullName || s.user_name,
                  user_email: assignedStaff?.contact || s.user_email,
                  user_system_role: assignedStaff?.role || s.user_system_role,
                  shift_date: shiftForm.shiftDate,
                  start_time: startTimeSec,
                  end_time: endTimeSec,
                }
              : s
          )
        );
        setShiftModal(null);
        const conflictNotice = conflict ? ` (Peringatan: ${assignedStaff?.fullName || "staf"} memiliki jadwal shift lain di hari yang sama)` : "";
        setNotice(`Shift untuk ${assignedStaff?.fullName || "staf"} berhasil diperbarui.${conflictNotice}`);
      } catch (err) {
        setShiftErrors({ submit: "Gagal memperbarui shift di server: " + err.message });
      }
    } else if (scheduleMode === "auto") {
      // AUTO-GENERATE ROSTER MODE
      if (!autoForm.startDate || !autoForm.endDate) {
        errs.shiftDate = "Tentukan tanggal mulai dan selesai periode roster.";
      } else if (autoForm.startDate > autoForm.endDate) {
        errs.shiftDate = "Tanggal mulai tidak boleh lebih besar dari tanggal selesai.";
      }
      if (!shiftForm.userIds || shiftForm.userIds.length === 0) {
        errs.userId = "Pilih minimal satu tim, role, atau staf.";
      }
      const entriesToCreate = autoPreview.entries.filter((item) => !item.willSkip);
      if (!errs.shiftDate && !errs.userId && entriesToCreate.length === 0) {
        errs.submit = "Tidak ada jadwal baru yang dapat dibuat (bentrok atau kurang jam istirahat).";
      }
      if (Object.keys(errs).length) {
        setShiftErrors(errs);
        return;
      }

      try {
        const payload = entriesToCreate.map((item) => {
          const sStart = item.pkg.startTime;
          const sEnd = item.pkg.endTime;
          return {
            user_id: Number(item.userId),
            shift_date: item.date,
            start_time: sStart.length === 5 ? `${sStart}:00` : sStart,
            end_time: sEnd.length === 5 ? `${sEnd}:00` : sEnd,
          };
        });
        const res = await shiftsApi.bulkCreate(payload);
        if (!res.success && res.status >= 400) {
          throw new Error(res.message || res.data?.message || "Gagal membuat jadwal di database");
        }
        const insertedIds = res.data?.insertedIds || [];
        const newItems = entriesToCreate.map((item, idx) => {
          const assignedStaff = staff.find((s) => Number(s.id) === Number(item.userId));
          return {
            id: insertedIds[idx] || Date.now() + idx + Math.random(),
            user_id: Number(item.userId),
            package_id: item.pkg.id,
            user_name: assignedStaff?.fullName || item.staffName,
            user_email: assignedStaff?.contact || "",
            user_system_role: assignedStaff?.role || "staf",
            shift_date: item.date,
            start_time: payload[idx].start_time,
            end_time: payload[idx].end_time,
          };
        });
        setShifts((cur) => [...newItems, ...cur]);
        setShiftModal(null);
        const skipParts = [];
        if (autoPreview.conflictCount > 0) skipParts.push(`${autoPreview.conflictCount} bentrok`);
        if (autoPreview.restSkipCount > 0) skipParts.push(`${autoPreview.restSkipCount} kurang istirahat`);
        if (autoPreview.weeklySkipCount > 0) skipParts.push(`${autoPreview.weeklySkipCount} batas mingguan`);
        const skippedMsg = skipParts.length > 0 ? ` (${skipParts.join(", ")} dilewati)` : "";
        setNotice(`Berhasil auto-generate ${newItems.length} jadwal shift.${skippedMsg}`);
      } catch (err) {
        setShiftErrors({ submit: "Gagal menyimpan roster ke database: " + err.message });
      }
    } else {
      // CREATE MODE: Multi-staff support
      const targetUserIds = shiftForm.userIds;
      if (!targetUserIds || targetUserIds.length === 0) {
        errs.userId = "Pilih minimal satu staf yang bertugas.";
      }
      if (Object.keys(errs).length) {
        setShiftErrors(errs);
        return;
      }

      // Check duplicate / conflict for all chosen staff on the same date
      const conflicts = [];
      for (const uid of targetUserIds) {
        const conflict = shifts.find((s) => {
          const sDate = s.shift_date ? String(s.shift_date).slice(0, 10) : "";
          return Number(s.user_id) === Number(uid) && sDate === shiftForm.shiftDate;
        });
        if (conflict) {
          const st = staff.find((x) => Number(x.id) === Number(uid));
          conflicts.push(`${st?.fullName || `ID ${uid}`}`);
        }
      }

      try {
        const newItems = [];
        for (const uid of targetUserIds) {
          const assignedStaff = staff.find((s) => Number(s.id) === Number(uid));
          const res = await shiftsApi.create({
            user_id: Number(uid),
            shift_date: shiftForm.shiftDate,
            start_time: startTimeSec,
            end_time: endTimeSec,
          });

          if (!res.success && res.status >= 400) {
            throw new Error(res.message || res.data?.message || "Gagal membuat jadwal di database");
          }

          const newId = res.data?.shiftId || res.shiftId || Date.now() + Math.random();
          newItems.push({
            id: newId,
            user_id: Number(uid),
            package_id: selectedPkg?.id || shiftForm.packageId,
            user_name: assignedStaff?.fullName || "Staff",
            user_email: assignedStaff?.contact || "",
            user_system_role: assignedStaff?.role || "staf",
            shift_date: shiftForm.shiftDate,
            start_time: startTimeSec,
            end_time: endTimeSec,
          });
        }

        setShifts((cur) => [...newItems, ...cur]);
        setShiftModal(null);
        const noticeSuffix = conflicts.length > 0 ? ` (Peringatan: ${conflicts.join(", ")} terjadwal ganda pada hari yang sama)` : "";
        setNotice(`Berhasil menjadwalkan ${newItems.length} staf untuk ${selectedPkg?.name || "shift"}.${noticeSuffix}`);
      } catch (err) {
        setShiftErrors({ submit: "Gagal menyimpan shift ke database: " + err.message });
      }
    }
  }

  async function confirmDeleteShift() {
    if (!shiftTarget) return;
    try {
      await shiftsApi.delete(shiftTarget.id);
    } catch (err) {
      console.warn("Delete API error, updating state locally:", err);
    }
    setShifts((cur) => cur.filter((s) => s.id !== shiftTarget.id));
    setShiftModal(null);
    setShiftTarget(null);
    setNotice("Shift kerja berhasil dihapus dari jadwal.");
  }

  // Handlers for Roles (Semua role bisa diedit dan dihapus)
  function openCreateRole() {
    setEditingRole(null);
    setRoleForm({
      name: "",
      description: "",
      modules: ["Inventory Management", "Stock Alerts"],
      memberIds: [],
    });
    setRoleErrors({});
    setRoleModal(true);
  }

  function openEditRole(r) {
    setEditingRole(r);
    setRoleForm({
      name: r.name,
      description: r.description || "",
      modules: r.modules ? [...r.modules] : [],
      memberIds: staff.filter((s) => s.role?.toLowerCase() === r.name.toLowerCase()).map((s) => s.id),
    });
    setRoleErrors({});
    setRoleModal(true);
  }

  function toggleRoleModule(mod) {
    setRoleForm((cur) => {
      const exists = cur.modules.includes(mod);
      const nextModules = exists
        ? cur.modules.filter((m) => m !== mod)
        : [...cur.modules, mod];
      return { ...cur, modules: nextModules };
    });
    setRoleErrors((cur) => ({ ...cur, modules: void 0 }));
  }

  async function saveRole(e) {
    e.preventDefault();
    const errs = {};
    const trimmedName = roleForm.name.trim();
    if (!trimmedName) errs.name = "Nama role wajib diisi.";
    else if (trimmedName.length > 20) errs.name = "Nama role maksimal 20 karakter.";
    else if (trimmedName.length < 3)
      errs.name = "Nama role minimal 3 karakter.";
    else if (
      rolesList.some(
        (r) =>
          r.name.toLowerCase() === trimmedName.toLowerCase() &&
          (!editingRole || r.id !== editingRole.id)
      )
    )
      errs.name = "Nama role sudah ada.";

    if (!roleForm.description.trim())
      errs.description = "Deskripsi tugas wajib diisi.";

    if (Object.keys(errs).length) {
      setRoleErrors(errs);
      return;
    }

    if (editingRole) {
      const oldName = editingRole.name;
      const updatedRole = {
        ...editingRole,
        name: trimmedName,
        description: roleForm.description.trim(),
        modules: roleForm.modules,
      };

      const res = await staffConfigsApi.updateRole(editingRole.id, updatedRole);
      if (!res.success) {
        setRoleErrors({ name: res.message || "Gagal memperbarui role." });
        return;
      }

      const savedRole = res.data || updatedRole;
      const updated = rolesList.map((r) =>
        r.id === editingRole.id ? savedRole : r
      );
      setRolesList(updated);

      const selectedMemberIds = new Set((roleForm.memberIds || []).map(Number));
      for (const s of staff) {
        const isSelected = selectedMemberIds.has(Number(s.id));
        const hadRole = Boolean(s.role && s.role.toLowerCase() === oldName.toLowerCase());
        if (isSelected && (!hadRole || oldName.toLowerCase() !== trimmedName.toLowerCase())) {
          await onEdit(s.id, {
            role: trimmedName,
            role_description: savedRole.description,
            warehouse: s.warehouse,
          });
        } else if (!isSelected && hadRole) {
          await onEdit(s.id, {
            role: "Staf",
            role_description: "",
            warehouse: s.warehouse,
          });
        }
      }

      setRoleModal(false);
      setEditingRole(null);
      setNotice(`Role "${savedRole.name}" berhasil diperbarui.`);
    } else {
      const newRole = {
        id: `role-${Date.now()}`,
        name: trimmedName,
        description: roleForm.description.trim(),
        modules: roleForm.modules,
      };

      const res = await staffConfigsApi.createRole(newRole);
      if (!res.success) {
        setRoleErrors({ name: res.message || "Gagal membuat role." });
        return;
      }

      const savedRole = res.data || newRole;
      const updated = [...rolesList, savedRole];
      setRolesList(updated);

      const selectedMemberIds = new Set((roleForm.memberIds || []).map(Number));
      for (const s of staff) {
        if (selectedMemberIds.has(Number(s.id))) {
          await onEdit(s.id, {
            role: trimmedName,
            role_description: savedRole.description,
            warehouse: s.warehouse,
          });
        }
      }

      setRoleModal(false);
      setNotice(`Role baru "${savedRole.name}" berhasil dibuat dan tersedia di form staf.`);
    }
  }

  function openDeleteRoleConfirm(r) {
    setRoleToDelete(r);
  }

  function openCreateTeam() {
    setEditingTeam(null);
    setTeamForm({ name: "", description: "", memberIds: [] });
    setTeamErrors({});
    setTeamModal(true);
  }

  function openEditTeam(t) {
    setEditingTeam(t);
    setTeamForm({
      name: t.name,
      description: t.description || "",
      memberIds: Array.isArray(t.memberIds) ? t.memberIds : [],
    });
    setTeamErrors({});
    setTeamModal(true);
  }

  function toggleTeamMember(uid) {
    setTeamForm((cur) => {
      const exists = cur.memberIds.some((id) => Number(id) === Number(uid));
      const nextIds = exists
        ? cur.memberIds.filter((id) => Number(id) !== Number(uid))
        : [...cur.memberIds, Number(uid)];
      return { ...cur, memberIds: nextIds };
    });
  }

  async function saveTeam(e) {
    e.preventDefault();
    const trimmed = teamForm.name.trim();
    if (!trimmed) {
      setTeamErrors({ name: "Nama tim wajib diisi." });
      return;
    }
    if (trimmed.length > 8) {
      setTeamErrors({ name: "Nama tim maksimal 8 karakter." });
      return;
    }
    const dup = teamsList.some(
      (t) => t.name.toLowerCase() === trimmed.toLowerCase() && (!editingTeam || t.id !== editingTeam.id)
    );
    if (dup) {
      setTeamErrors({ name: "Nama tim sudah digunakan." });
      return;
    }
    let updated;
    if (editingTeam) {
      const payload = {
        name: trimmed,
        description: teamForm.description.trim(),
        memberIds: teamForm.memberIds,
      };
      const res = await staffConfigsApi.updateTeam(editingTeam.id, payload);
      if (!res.success) {
        setTeamErrors({ name: res.message || "Gagal memperbarui tim." });
        return;
      }
      const savedTeam = res.data || { ...editingTeam, ...payload };
      updated = teamsList.map((t) => (t.id === editingTeam.id ? savedTeam : t));
      setNotice(`Tim "${trimmed}" berhasil diperbarui.`);
    } else {
      const newTeam = {
        id: `team-${Date.now()}`,
        name: trimmed,
        description: teamForm.description.trim(),
        memberIds: teamForm.memberIds,
      };
      const res = await staffConfigsApi.createTeam(newTeam);
      if (!res.success) {
        setTeamErrors({ name: res.message || "Gagal membuat tim." });
        return;
      }
      updated = [...teamsList, res.data || newTeam];
      setNotice(`Tim "${trimmed}" berhasil dibuat.`);
    }
    setTeamsList(updated);
    setTeamModal(false);
  }

  async function confirmDeleteTeam() {
    if (!teamToDelete) return;
    const res = await staffConfigsApi.deleteTeam(teamToDelete.id);
    if (!res.success) {
      setNotice(res.message || "Gagal menghapus tim.");
      return;
    }
    const updated = teamsList.filter((t) => t.id !== teamToDelete.id);
    setTeamsList(updated);
    setNotice(`Tim "${teamToDelete.name}" berhasil dihapus.`);
    setTeamToDelete(null);
  }

  async function confirmDeleteRole() {
    if (!roleToDelete) return;
    const deletedName = roleToDelete.name;
    const res = await staffConfigsApi.deleteRole(roleToDelete.id);
    if (!res.success) {
      setNotice(res.message || "Gagal menghapus role.");
      return;
    }
    const updated = rolesList.filter((r) => r.id !== roleToDelete.id);
    setRolesList(updated);
    // Update any staff member with this role to "Staf"
    staff.forEach((s) => {
      if (s.role && s.role.toLowerCase() === deletedName.toLowerCase()) {
        onEdit(s.id, { role: "Staf", warehouse: s.warehouse });
      }
    });
    setNotice(`Role "${deletedName}" berhasil dihapus. Staf terkait otomatis dialihkan ke peran "Staf".`);
    setRoleToDelete(null);
  }

  // Helpers
  const statusTag = (row) => (
    <span className={"ss-status ss-" + staffStatus(row).toLowerCase()}>
      {staffStatus(row)}
    </span>
  );

  const getShiftTimingStatus = (shiftDate) => {
    const sDate = shiftDate ? String(shiftDate).slice(0, 10) : "";
    if (sDate === todayStr) return { label: "Hari Ini", cls: "ss-shift-today" };
    if (sDate > todayStr) return { label: "Mendatang", cls: "ss-shift-upcoming" };
    return { label: "Selesai", cls: "ss-shift-past" };
  };

  const formatTime = (t) => (t ? String(t).slice(0, 5) : "--:--");
  const formatShiftDate = (d) => {
    if (!d) return "—";
    const s = String(d).slice(0, 10);
    const parsed = new Date(`${s}T00:00:00`);
    if (Number.isNaN(parsed.getTime())) return s;
    return new Intl.DateTimeFormat("id-ID", { day: "2-digit", month: "short", year: "numeric" }).format(parsed);
  };

  const profile = (
    <span className="ss-avatar">{initials(person?.fullName || "Staff")}</span>
  );

  const personShifts = person
    ? shifts.filter((s) => String(s.user_id) === String(person.id))
    : [];

  const personSessions = person
    ? pairedSessions.filter((sess) => String(sess.userId) === String(person.id))
    : [];

  return (
    <ManagementShell
      page="Staff Management"
      title={
        activeTab === "shifts"
          ? "Shift Management"
          : activeTab === "operational"
          ? "Shift Operasional"
          : activeTab === "roles"
          ? "Role & Team Management"
          : view === "add"
          ? "Add Staff Account"
          : view === "detail"
          ? "Staff Account Detail"
          : "Staff Management"
      }
      eyebrow={
        activeTab === "shifts"
          ? "STAFF MANAGEMENT / WORK SCHEDULES"
          : activeTab === "operational"
          ? "STAFF MANAGEMENT / OPERATIONAL SHIFTS"
          : activeTab === "roles"
          ? "STAFF MANAGEMENT / ACCESS CONTROL"
          : view === "add"
          ? "STAFF MANAGEMENT / ADD ACCOUNT"
          : "TEAM AND ACCESS"
      }
      description={
        activeTab === "shifts"
          ? "Pantau shift aktif secara real-time, kelola macam-macam paket shift (maks 10 paket), dan jadwalkan staf gudang visual ala Google Calendar."
          : activeTab === "operational"
          ? "Pantau 3 shift operasional harian (#1 Pagi, #2 Siang, #3 Malam), status check-in/check-out, tim bertugas, dan durasi kerja staf."
          : activeTab === "roles"
          ? "Kelola peran operasional staf gudang, tentukan modul hak akses, dan tetapkan struktur wewenang tim."
          : view === "add"
          ? "Create login credentials and assign mobile access for a warehouse staff member."
          : view === "detail"
          ? "Review staff information, access status, and security actions."
          : "Create and manage staff accounts for the SUSUNO mobile application."
      }
      manager={manager}
      warehouse={warehouse}
      regional={regional}
      query={query}
      onSearch={setQuery}
      onNavigate={onNavigate}
      onSignOut={onSignOut}
    >
      <div className={calendarDetailGroup ? "ss-with-right-panel" : ""} style={{ paddingRight: calendarDetailGroup ? "380px" : 0, transition: "padding-right 0.2s ease" }}>
      {/* Stacked Floating Toast Notifications (Top-Right) */}
      {toasts.length > 0 && (
        <>
          <style>{`
            @keyframes ssToastSlideIn { from { opacity: 0; transform: translateX(32px); } to { opacity: 1; transform: translateX(0); } }
            @keyframes ssToastSlideOut { from { opacity: 1; transform: translateX(0); } to { opacity: 0; transform: translateX(32px); } }
          `}</style>
          {toasts.map((t, idx) => {
            const depth = toasts.length - 1 - idx;
            return (
              <div
                key={t.id}
                style={{
                  position: "fixed",
                  top: "126px",
                  right: 0,
                  zIndex: 800 - depth,
                  animation: t.exiting
                    ? "ssToastSlideOut 0.28s cubic-bezier(0.4, 0, 1, 1) forwards"
                    : "ssToastSlideIn 0.3s cubic-bezier(0.16, 1, 0.3, 1) forwards",
                }}
              >
                <div
                  role="status"
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "10px",
                    padding: "10px 16px",
                    borderRadius: "10px 0 0 10px",
                    background: "#f0fdf4",
                    border: "1px solid #86efac",
                    borderRight: "none",
                    color: "#166534",
                    fontSize: "13px",
                    fontWeight: 600,
                    boxShadow: "0 8px 24px rgba(15, 23, 42, 0.12)",
                    maxWidth: "420px",
                    transform: `translateY(${-depth * 8}px) scale(${1 - depth * 0.04})`,
                    transformOrigin: "right top",
                    opacity: Math.max(0.55, 1 - depth * 0.2),
                    transition: "transform 0.3s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.3s ease",
                  }}
                >
                  <span>{t.message}</span>
                  <button
                    type="button"
                    onClick={() => dismissToast(t.id)}
                    aria-label="Tutup notifikasi"
                    style={{
                      background: "transparent",
                      border: "none",
                      color: "#166534",
                      cursor: "pointer",
                      fontSize: "15px",
                      lineHeight: 1,
                      padding: "0 2px",
                    }}
                  >
                    ×
                  </button>
                </div>
              </div>
            );
          })}
        </>
      )}

      {/* Tab Navigation Sejajar: Staff Accounts, Shift Management, Role & Team Management */}
      <nav
        className="dashboard-card ss-tabs"
        aria-label="Staff Management Sections"
        style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))" }}
      >
        <div
          className="ss-tab-sliding-pill"
          style={{
            transform: `translateX(${tabPill.left}px)`,
            width: `${tabPill.width}px`,
            opacity: tabPill.ready ? 1 : 0,
            transition: tabPill.ready
              ? "transform 0.28s cubic-bezier(0.22, 1, 0.36, 1), width 0.28s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.2s ease"
              : "none",
          }}
          aria-hidden="true"
        />
        <button
          ref={(node) => { if (node) tabRefs.current.operational = node; }}
          type="button"
          className={activeTab === "operational" ? "selected" : ""}
          onClick={() => {
            setActiveTab("operational");
            loadAttendances();
          }}
        >
          Shift Operasional
        </button>
        <button
          ref={(node) => { if (node) tabRefs.current.accounts = node; }}
          type="button"
          className={activeTab === "accounts" ? "selected" : ""}
          onClick={() => {
            setActiveTab("accounts");
            setView("list");
          }}
        >
          Staff Accounts
        </button>
        <button
          ref={(node) => { if (node) tabRefs.current.shifts = node; }}
          type="button"
          className={activeTab === "shifts" ? "selected" : ""}
          onClick={() => {
            setActiveTab("shifts");
          }}
        >
          Shift Management
        </button>
        <button
          ref={(node) => { if (node) tabRefs.current.roles = node; }}
          type="button"
          className={activeTab === "roles" ? "selected" : ""}
          onClick={() => {
            setActiveTab("roles");
          }}
        >
          Role & Team Management
        </button>
      </nav>

      {/* ========================================================================= */}
      {/* TAB 1: STAFF ACCOUNTS                                                     */}
      {/* ========================================================================= */}
      {activeTab === "accounts" && (
        <div key="accounts" className="ss-tab-content-animate">
          {view === "list" && (
            <>
              <section className="ss-metrics">
                {[
                  ["Total Staff", staff.length, "Registered staff accounts", "green"],
                  [
                    "Active",
                    staff.filter((row) => staffStatus(row) === "Active").length,
                    "Active staff accounts",
                    "green",
                  ],
                  [
                    "First Login Pending",
                    staff.filter((row) => staffStatus(row) === "Pending").length,
                    "Password change required",
                    "rose",
                  ],
                ].map(([label, value, caption, tone]) => (
                  <article className={"ss-metric metric-" + tone} key={label}>
                    <h2>{label}</h2>
                    <strong>{value}</strong>
                    <small>{caption}</small>
                  </article>
                ))}
              </section>

              <section className="dashboard-card ss-card">
                <h2>Staff Accounts</h2>
                <p className="ss-muted">
                  Manage staff identities and access assignments for the mobile app.
                </p>

                <div className="ss-list-filters">
                  <input
                    aria-label="Search staff accounts"
                    placeholder="Search staff name, role, or username..."
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                  <select
                    aria-label="Filter staff role"
                    value={role}
                    onChange={(e) => setRole(e.target.value)}
                  >
                    <option>All Roles</option>
                    {availableRoles.map((value) => (
                      <option key={value}>{value}</option>
                    ))}
                  </select>
                  <select
                    aria-label="Filter staff status"
                    value={status}
                    onChange={(e) => setStatus(e.target.value)}
                  >
                    {["All Status", "Active", "Pending", "Suspended"].map(
                      (value) => (
                        <option key={value}>{value}</option>
                      )
                    )}
                  </select>
                  <button className="inbound-primary" onClick={add}>
                    + Add Staff Account
                  </button>
                </div>

                <div className="inventory-table-wrap">
                  <table className="ss-staff-table">
                    <thead>
                      <tr>
                        {[
                          "Staff",
                          "Role",
                          "Team",
                          "Username",
                          "Last login",
                          "Status",
                          "Action",
                        ].map((label) => (
                          <th key={label}>{label}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {visibleStaff.map((row) => (
                        <tr key={row.id}>
                          <td>
                            <div className="ss-person">
                              <span className="ss-avatar small">
                                {initials(row.fullName)}
                              </span>
                              <div>
                                <strong>{row.fullName}</strong>
                                <small>{row.contact}</small>
                              </div>
                            </div>
                          </td>
                          <td>{row.role}</td>
                          <td>{getStaffTeams(row.id)}</td>
                          <td>{row.username}</td>
                          <td>
                            {row.lastLogin
                              ? managementDate(row.lastLogin, regional, true)
                              : "Not signed in"}
                          </td>
                          <td>{statusTag(row)}</td>
                          <td>
                            <button
                              className="dashboard-link"
                              aria-label={`View staff ${row.fullName}`}
                              onClick={() => {
                                setSelected(row.id);
                                setView("detail");
                                setNotice("");
                              }}
                            >
                              View ›
                            </button>
                          </td>
                        </tr>
                      ))}
                      {!visibleStaff.length && (
                        <tr>
                          <td colSpan="7">
                            No staff accounts match these filters.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>

                <div className="inventory-pagination">
                  <span>
                    Showing{" "}
                    {filteredStaff.length ? (active - 1) * 10 + 1 : 0}–
                    {Math.min(active * 10, filteredStaff.length)} of{" "}
                    {filteredStaff.length} staff accounts
                  </span>
                  <div>
                    {Array.from({ length: pages }, (_, i) => (
                      <button
                        key={i}
                        className={active === i + 1 ? "active-page" : ""}
                        aria-label={`Staff page ${i + 1}`}
                        onClick={() => setPage(i + 1)}
                      >
                        {i + 1}
                      </button>
                    ))}
                  </div>
                </div>
              </section>
            </>
          )}

          {view === "add" && (
            <form
              className="dashboard-card ss-card ss-staff-form"
              onSubmit={create}
              noValidate
            >
              <button type="button" className="ss-back" onClick={back}>
                ‹ Cancel and return to Staff Management
              </button>
              <h2>Staff Information</h2>
              <div className="ss-fields">
                <label>
                  Full name *
                  <input
                    aria-label="Full name *"
                    value={form.fullName}
                    onChange={(e) => field("fullName", e.target.value)}
                    maxLength={100}
                    placeholder="Enter staff full name"
                    aria-invalid={!!errors.fullName}
                  />
                  {errors.fullName && (
                    <span className="field-error">{errors.fullName}</span>
                  )}
                </label>
                <label>
                  Staff role
                  <select
                    aria-label="Staff role"
                    value={form.role || "Staf"}
                    onChange={(e) => field("role", e.target.value)}
                  >
                    <option value="Staf">Staf (Umum / Tidak Ditempatkan)</option>
                    {availableRoles.filter((v) => v !== "Staf").map((value) => (
                      <option key={value} value={value}>{value}</option>
                    ))}
                  </select>
                  {errors.role && (
                    <span className="field-error">{errors.role}</span>
                  )}
                </label>
                <label>
                  Email or phone *
                  <input
                    aria-label="Email or phone *"
                    value={form.contact}
                    onChange={(e) => field("contact", e.target.value)}
                    placeholder="Enter work email or phone"
                    maxLength={254}
                  />
                  {errors.contact && (
                    <span className="field-error">{errors.contact}</span>
                  )}
                </label>
                <label>
                  Assigned warehouse *
                  <select
                    aria-label="Assigned warehouse *"
                    value={form.warehouse}
                    onChange={(e) => field("warehouse", e.target.value)}
                  >
                    <option value="">Select assigned warehouse</option>
                    {warehouseList.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                  {errors.warehouse && (
                    <span className="field-error">{errors.warehouse}</span>
                  )}
                </label>
                <label>
                  Team / Tim (Opsional)
                  <select
                    aria-label="Team"
                    value={form.teamId || ""}
                    onChange={(e) => field("teamId", e.target.value)}
                  >
                    <option value="">-- Tidak ada tim --</option>
                    {teamsList.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <hr />
              <h2>Login Credentials</h2>
              <p className="ss-muted">
                These credentials are prepared for the SUSUNO mobile
                application.
              </p>
              <div className="ss-fields">
                <label>
                  Username *
                  <input
                    aria-label="Username *"
                    value={form.username}
                    onChange={(e) => {
                      const raw = e.target.value;
                      if (raw.length > 7) {
                        field("username", raw.slice(0, 7));
                        setErrors((cur) => ({ ...cur, username: "Username maksimal 7 karakter." }));
                        setNotice("Username maksimal 7 karakter.");
                      } else {
                        field("username", raw);
                      }
                    }}
                    placeholder="Enter a unique username (max 7)"
                    autoComplete="off"
                  />
                  {errors.username && (
                    <span className="field-error">{errors.username}</span>
                  )}
                </label>
                <div>
                  <PasswordInput
                    id="staff-password"
                    label="Password *"
                    placeholder="Generate or enter password"
                    value={form.password}
                    onChange={(e) => field("password", e.target.value)}
                    error={errors.password}
                    autoComplete="new-password"
                    maxLength={128}
                  />
                  <button
                    type="button"
                    className="dashboard-link ss-generate"
                    onClick={() =>
                      field("password", generateTemporaryPassword())
                    }
                  >
                    Generate
                  </button>
                </div>
              </div>
              <section className="ss-callout rose">
                <strong>First-login security</strong>
                <p>
                  Require a new password after the first successful mobile
                  login.
                </p>
                <small>
                  The password is shown once after creation. Do not use a real
                  personal password in this demo.
                </small>
              </section>
              {errors.submit && (
                <p role="alert" className="field-error">
                  {errors.submit}
                </p>
              )}
              <div className="ss-actions">
                <button
                  type="button"
                  className="inbound-secondary"
                  onClick={back}
                >
                  Cancel
                </button>
                <button className="inbound-primary">
                  Create Staff Account
                </button>
              </div>
            </form>
          )}

          {view === "detail" && person && (
            <section className="dashboard-card ss-card">
              <button className="ss-back" onClick={back}>
                ‹ Back to Staff Management
              </button>
              <div className="ss-staff-heading">
                {profile}
                <div>
                  <h2>{person.fullName}</h2>
                  <p className="ss-muted">
                    {person.role}
                  </p>
                </div>
                {statusTag(person)}
              </div>
              <div className="ss-detail-grid">
                <section className="ss-inset">
                  <h2>Account Information</h2>
                  <dl className="ss-information">
                    {[
                      ["Staff ID", `#${person.id}`],
                      ["Full name", person.fullName],
                      ["Role", person.role],
                      ["Team", getStaffTeams(person.id)],
                      ["Username", person.username],
                      [
                        person.contact?.includes("@") ? "Email" : "Phone",
                        person.contact,
                      ],
                      [
                        "Created",
                        managementDate(person.createdAt, regional) +
                          " · " +
                          (person.createdBy || "Manager"),
                      ],
                      [
                        "Last login",
                        person.lastLogin
                          ? managementDate(person.lastLogin, regional, true)
                          : "Not signed in",
                      ],
                    ].map(([lbl, val]) => (
                      <div key={lbl}>
                        <dt>{lbl}</dt>
                        <dd>{val}</dd>
                      </div>
                    ))}
                  </dl>
                </section>
                <section className="ss-access">
                  <h2>Mobile Access</h2>
                  <div
                    className={
                      "ss-callout" +
                      (staffStatus(person) === "Active" ? "" : " rose")
                    }
                  >
                    <strong>
                      {person.suspended
                        ? "Mobile access suspended"
                        : person.requirePasswordChange
                        ? person.lastLogin
                          ? "Password change pending"
                          : "Waiting for first login"
                        : "Mobile access active"}
                    </strong>
                    <p>
                      {person.suspended
                        ? "Reactivate this demo account to restore its previous access state."
                        : person.requirePasswordChange
                        ? "A temporary credential has been issued. Mobile first login is not connected."
                        : `Password changed on ${managementDate(
                            person.passwordChangedAt,
                            regional
                          )} · Sample record`}
                    </p>
                  </div>
                  <h3>Security actions</h3>
                  <button
                    className="inbound-secondary"
                    disabled={person.suspended}
                    onClick={() => action("reset")}
                  >
                    Reset Temporary Password
                  </button>
                  <button
                    className="inbound-secondary"
                    onClick={() => action("edit")}
                  >
                    Edit Profile
                  </button>
                  <button
                    className={person.suspended ? "inbound-secondary" : "ss-danger"}
                    onClick={() => action("suspend")}
                  >
                    {person.suspended
                      ? "Reactivate Mobile Access"
                      : "Suspend Mobile Access"}
                  </button>
                </section>
              </div>

              {/* Seksi Relasi Jadwal Shift Staf Terkait */}
              <section className="ss-card" style={{ marginTop: "24px", border: "1px solid var(--ss-border, #dfe4d9)", borderRadius: "12px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px", flexWrap: "wrap", gap: "10px" }}>
                  <div>
                    <h3 style={{ margin: 0 }}>Jadwal Shift Kerja Staf Ini</h3>
                    <p className="ss-muted" style={{ margin: "4px 0 0" }}>
                      Penugasan jam kerja aktif untuk {person.fullName}.
                    </p>
                  </div>
                  <button
                    type="button"
                    className="inbound-primary"
                    onClick={() => {
                      setActiveTab("shifts");
                      openCreateShift(null, person.id);
                    }}
                  >
                    + Jadwalkan Shift Staf Ini
                  </button>
                </div>

                {personShifts.length > 0 ? (
                  <div className="inventory-table-wrap">
                    <table className="ss-staff-table">
                      <thead>
                        <tr>
                          <th>Paket Shift</th>
                          <th>Tanggal</th>
                          <th>Jam Kerja</th>
                          <th>Durasi</th>
                          <th>Status</th>
                          <th>Aksi</th>
                        </tr>
                      </thead>
                      <tbody>
                        {personShifts.map((ps) => {
                          const timing = getShiftTimingStatus(ps.shift_date);
                          const pkg = findMatchingPackage(ps, shiftPackages);
                          const hex = pkg.color || "#449e8a";
                          return (
                            <tr key={ps.id}>
                              <td>
                                <span
                                  className="ss-cal-event"
                                  style={{
                                    display: "inline-flex",
                                    borderLeft: `4px solid ${hex}`,
                                    backgroundColor: `${hex}18`,
                                    color: hex,
                                    fontWeight: 700,
                                  }}
                                >
                                  #{pkg.icon || "1"} {pkg.name}
                                </span>
                              </td>
                              <td>
                                <strong>{managementDate(ps.shift_date, regional)}</strong>
                              </td>
                              <td>
                                <span className="ss-time-badge">
                                  {formatTime(ps.start_time)} – {formatTime(ps.end_time)}
                                </span>
                              </td>
                              <td>
                                <span className="ss-duration-badge">
                                  {calculateDuration(ps.start_time, ps.end_time)}
                                </span>
                              </td>
                              <td>
                                <span className={`ss-shift-status ${timing.cls}`}>
                                  {timing.label}
                                </span>
                              </td>
                              <td>
                                <button
                                  type="button"
                                  className="dashboard-link"
                                  onClick={(e) => openEditShift(ps, e)}
                                >
                                  Edit ›
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="ss-muted" style={{ margin: "10px 0" }}>
                    Belum ada jadwal shift yang dibuat untuk {person.fullName}. Klik tombol di atas untuk menjadwalkan shift.
                  </p>
                )}
              </section>

              {/* Riwayat Absensi Staf Ini */}
              <section className="ss-card" style={{ marginTop: "24px", border: "1px solid var(--ss-border, #dfe4d9)", borderRadius: "12px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px", flexWrap: "wrap", gap: "10px" }}>
                  <div>
                    <h3 style={{ margin: 0 }}>Riwayat Absensi Staf Ini</h3>
                    <p className="ss-muted" style={{ margin: "4px 0 0" }}>
                      Waktu check-in dan check-out aktual {person.fullName} dari aplikasi mobile.
                    </p>
                  </div>
                  <button
                    type="button"
                    className="dashboard-link"
                    onClick={loadAttendances}
                    title="Muat ulang data absensi"
                  >
                    Refresh
                  </button>
                </div>

                {personSessions.length > 0 ? (
                  <div className="inventory-table-wrap">
                    <table className="ss-staff-table">
                      <thead>
                        <tr>
                          <th>Tanggal</th>
                          <th>Jam Check-In</th>
                          <th>Jam Check-Out</th>
                          <th>Durasi Kerja</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {personSessions.map((sess) => (
                          <tr key={sess.id}>
                            <td>
                              <strong>{sessionDate(sess.checkIn?.scan_time || sess.checkOut?.scan_time)}</strong>
                            </td>
                            <td>
                              {sess.checkIn ? (
                                <span className="ss-time-badge check-in">
                                  {formatClockTime(sess.checkIn.scan_time)}
                                </span>
                              ) : (
                                <span className="ss-muted">–</span>
                              )}
                            </td>
                            <td>
                              {sess.checkOut ? (
                                <span className="ss-time-badge check-out">
                                  {formatClockTime(sess.checkOut.scan_time)}
                                </span>
                              ) : sess.checkIn ? (
                                <span className="ss-shift-status current">
                                  ⏳ Sedang Bekerja
                                </span>
                              ) : (
                                <span className="ss-muted">–</span>
                              )}
                            </td>
                            <td>
                              <span className="ss-duration-badge">
                                {formatSessionDuration(sess.checkIn?.scan_time, sess.checkOut?.scan_time)}
                              </span>
                            </td>
                            <td>
                              <span className={sess.statusCls}>
                                {sess.statusLabel}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="ss-muted" style={{ margin: "10px 0" }}>
                    Belum ada riwayat check-in / check-out untuk {person.fullName}.
                  </p>
                )}
              </section>
            </section>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 2: SHIFT MANAGEMENT                                                   */}
      {/* ========================================================================= */}
      {activeTab === "shifts" && (
        <div
          key="shifts"
          className="ss-tab-content-animate"
        >
          {/* Metrik Shift */}
          <section className="ss-metrics" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))" }}>
            <article className="ss-metric metric-green">
              <h2>Total Shifts</h2>
              <strong>{shifts.length}</strong>
              <small>Jadwal shift aktif di database</small>
            </article>
            <article className="ss-metric metric-green">
              <h2>Shift Aktif Saat Ini</h2>
              <strong style={{ color: activeNowPackage ? "#047857" : "#737b6c" }}>
                {activeNowPackage ? `#${activeNowPackage.icon} ${activeNowPackage.name}` : "Tidak Ada Shift Aktif"}
              </strong>
              <small>
                {activeNowPackage
                  ? `${activeNowPackage.startTime} – ${activeNowPackage.endTime} · ${staffWorkingNow.length} staf bertugas`
                  : "Di luar jadwal operasional shift"}
              </small>
            </article>
            <article className="ss-metric metric-green">
              <h2>Staf Terjadwal</h2>
              <strong>
                {assignedStaffIds.size} / {staff.length}
              </strong>
              <small>Staf memiliki alokasi shift</small>
            </article>
          </section>

          {/* ===================================================================== */}
          {/* ROW KHUSUS: PENGATURAN MACAM-MACAM SHIFT (DAPAT DI-COLLAPSE)          */}
          {/* ===================================================================== */}
          <section className="dashboard-card ss-packages-section">
            <div className="ss-packages-header">
              <div>
                <h3 style={{ margin: 0, fontSize: "16px", fontWeight: 700 }}>
                  Pengaturan Macam-Macam Shift
                </h3>
                <p className="ss-muted" style={{ margin: "4px 0 0" }}>
                  Kelola paket shift kerja, jam operasional, warna penanda, dan pantau staf yang sedang bekerja di lapangan.
                </p>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="dashboard-link"
                  onClick={() => setShowPackages((cur) => !cur)}
                  style={{ fontSize: "13px", fontWeight: 600 }}
                >
                  {showPackages ? "▲ Sembunyikan Panel" : "▼ Tampilkan Macam Shift"}
                </button>
                <button
                  type="button"
                  className="inbound-primary"
                  onClick={openCreatePackage}
                  disabled={shiftPackages.length >= MAX_SHIFT_PACKAGES}
                  title={
                    shiftPackages.length >= MAX_SHIFT_PACKAGES
                      ? "Batas maksimal 10 macam shift tercapai"
                      : "Kelola macam shift"
                  }
                >
                  Kelola Shift {shiftPackages.length >= MAX_SHIFT_PACKAGES ? "(Penuh)" : ""}
                </button>
              </div>
            </div>

            {showPackages && (
              <div className="ss-packages-grid">
                {shiftPackages.length === 0 ? (
                  <div style={{ padding: "2.5rem 1.5rem", textAlign: "center", color: "#737b6c", gridColumn: "1 / -1", background: "#f8f9f5", borderRadius: "14px", border: "1px dashed #d1d5db" }}>
                    <p style={{ margin: 0, fontWeight: 700, fontSize: "14px", color: "#191d17" }}>Belum ada paket shift yang dibuat.</p>
                    <p style={{ margin: "6px 0 0", fontSize: "12px" }}>Klik tombol <strong>+ Buat Paket Shift Baru</strong> di atas untuk menambahkan jadwal kerja.</p>
                  </div>
                ) : (
                  shiftPackages.map((pkg) => {
                  const isActive = isShiftActiveNow(pkg.startTime, pkg.endTime);
                  const hex = pkg.color || "#449e8a";

                  // Cari staf yang bertugas di shift ini HARI INI
                  const todayStaffInShift = shifts.filter((s) => {
                    const sDate = s.shift_date ? String(s.shift_date).slice(0, 10) : "";
                    if (sDate !== todayStr) return false;
                    const m = findMatchingPackage(s, shiftPackages);
                    return m.id === pkg.id;
                  });

                  // Total alokasi keseluruhan shift ini
                  const totalAssignedCount = shifts.filter((s) => {
                    const m = findMatchingPackage(s, shiftPackages);
                    return m.id === pkg.id;
                  }).length;

                  return (
                    <div
                      key={pkg.id}
                      className={`ss-pkg-card ${isActive ? "ss-pkg-card-active" : ""}`}
                      style={{ borderTopColor: hex, cursor: "pointer" }}
                      onClick={() => openEditPackage(pkg)}
                      title={`Klik untuk edit paket shift ${pkg.name}`}
                    >
                      <div className="ss-pkg-top">
                        <span
                          className="ss-pkg-num-badge"
                          style={{
                            backgroundColor: `${hex}18`,
                            color: hex,
                            borderColor: hex,
                          }}
                        >
                          #{pkg.icon || "1"}
                        </span>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "6px" }}>
                            <strong style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                              {pkg.name}
                            </strong>
                            <span
                              style={{
                                fontSize: "10.5px",
                                fontWeight: 700,
                                padding: "2px 6px",
                                borderRadius: "4px",
                                backgroundColor: `${hex}20`,
                                color: hex,
                                whiteSpace: "nowrap",
                              }}
                            >
                              {pkg.shortName}
                            </span>
                          </div>
                          <small className="ss-pkg-desc">{pkg.description || "Standar operasional gudang"}</small>
                        </div>
                      </div>

                      <div className="ss-pkg-body">
                        <span className="ss-pkg-time">
                          {pkg.startTime} – {pkg.endTime}
                        </span>
                        <span className="ss-duration-badge">
                          {calculateDuration(pkg.startTime, pkg.endTime)}
                        </span>
                      </div>

                      {/* Status Live: Apakah sedang bekerja saat ini? */}
                      <div style={{ margin: "2px 0" }}>
                        {isActive ? (
                          <div className="ss-on-duty-banner">
                            <span className="ss-pulse-dot" />
                            <span>Sedang Bekerja Sekarang</span>
                          </div>
                        ) : (
                          <div className="ss-off-duty-banner">
                            <span>Menunggu Jadwal Kerja</span>
                          </div>
                        )}
                      </div>

                      <div
                        className="ss-pkg-footer"
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                        }}
                      >
                        <small>{totalAssignedCount} total alokasi</small>
                        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                          <button
                            type="button"
                            className="dashboard-link"
                            style={{ fontSize: "12px", fontWeight: 600, padding: 0 }}
                            onClick={(e) => {
                              e.stopPropagation();
                              const teamNames = Array.from(
                                new Set(
                                  todayStaffInShift
                                    .map((s) => getStaffTeams(s.user_id))
                                    .filter((t) => t && t !== "-" && t !== "—")
                                )
                              );
                              setCalendarDetailGroup({
                                dateStr: todayStr,
                                pkg,
                                label:
                                  teamNames.length > 0
                                    ? `${teamNames.join(", ")} · Hari Ini`
                                    : "Bertugas Hari Ini",
                                shifts: todayStaffInShift,
                              });
                              window.dispatchEvent(
                                new CustomEvent("susuno:sidebar-set", { detail: { collapsed: true } })
                              );
                            }}
                          >
                            Detail
                          </button>
                          <button
                            type="button"
                            className="dashboard-link"
                            style={{ fontSize: "12px", fontWeight: 600, padding: 0 }}
                            onClick={(e) => {
                              e.stopPropagation();
                              openEditPackage(pkg);
                            }}
                          >
                            Edit Shift
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
            )}
          </section>

          {/* ===================================================================== */}
          {/* KALENDER SHIFT (ALA GOOGLE CALENDAR) & TABEL JADWAL                   */}
          {/* ===================================================================== */}
          <section className="dashboard-card ss-card">
            {/* Top Bar: Navigasi Kalender + Jam Digital Real-Time + Toggle View + Tombol Buat Shift */}
            <div className="ss-cal-topbar">
              <div className="ss-cal-nav-group">
                <button
                  type="button"
                  className="ss-cal-nav-btn ss-cal-nav-arrow"
                  onClick={calPrevMonth}
                  title="Bulan sebelumnya"
                >
                  ‹
                </button>
                <button
                  type="button"
                  className="ss-cal-nav-btn"
                  onClick={calGoToToday}
                >
                  Hari Ini
                </button>
                <button
                  type="button"
                  className="ss-cal-nav-btn ss-cal-nav-arrow"
                  onClick={calNextMonth}
                  title="Bulan berikutnya"
                >
                  ›
                </button>
                <h2 className="ss-cal-month-title">{calMonthTitle}</h2>
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap" }}>
                {/* Switcher Tampilan: Kalender vs Tabel vs Riwayat Absensi */}
                <div className="ss-view-toggle" role="group" aria-label="Pilih tampilan jadwal">
                  <button
                    type="button"
                    className={shiftView === "calendar" ? "active" : ""}
                    onClick={() => setShiftView("calendar")}
                  >
                    Kalender
                  </button>
                  <button
                    type="button"
                    className={shiftView === "table" ? "active" : ""}
                    onClick={() => setShiftView("table")}
                  >
                    Jadwal Shift
                  </button>
                </div>

                <button
                  type="button"
                  className="inbound-primary"
                  onClick={() => openCreateShift()}
                >
                  + Jadwalkan Staf
                </button>
              </div>
            </div>



            {/* VIEW 1: GOOGLE CALENDAR MONTH GRID */}
            {shiftView === "calendar" && (
              <div className="ss-cal-wrapper">
                <div className="ss-cal-grid-container">
                  {/* Nama-Nama Hari */}
                  <div className="ss-cal-weekdays">
                    {CALENDAR_WEEKDAYS.map((wd) => (
                      <div key={wd} className="ss-cal-weekday">
                        {wd}
                      </div>
                    ))}
                  </div>

                  {/* Grid Sel Hari */}
                  <div className="ss-cal-grid">
                    {calendarDays.map((cell) => {
                      const dayShifts = shifts.filter((s) => {
                        const sDate = s.shift_date
                          ? String(s.shift_date).slice(0, 10)
                          : "";
                        return sDate === cell.dateStr;
                      });

                      return (
                        <div
                          key={cell.dateStr}
                          className={`ss-cal-day ${
                            !cell.isCurrentMonth ? "ss-cal-day-other-month" : ""
                          } ${cell.isToday ? "ss-cal-day-today" : ""}`}
                          onClick={() => openCreateShift(cell.dateStr)}
                          title={`Klik untuk menjadwalkan shift pada tanggal ${cell.dateStr}`}
                        >
                          <div className="ss-cal-day-header">
                            <span className="ss-cal-day-number">
                              {cell.dayNum}
                            </span>
                            {cell.isToday && (
                              <span
                                style={{
                                  fontSize: "10px",
                                  fontWeight: 700,
                                  color: "#2e5b32",
                                  textTransform: "uppercase",
                                }}
                              >
                                Hari Ini
                              </span>
                            )}
                          </div>

                          {/* Event Chips ala Google Calendar: dikelompokkan per Shift + Tim */}
                          <div className="ss-cal-events-list">
                            {(() => {
                              const grouped = [];
                              const groupMap = new Map();
                              for (const sh of dayShifts) {
                                const stf = staff.find((s) => String(s.id) === String(sh.user_id));
                                const staffName = sh.user_name || stf?.fullName || `Staf #${sh.user_id}`;
                                const pkg = findMatchingPackage(sh, shiftPackages);
                                const teamLabel = getStaffTeams(sh.user_id);
                                const hasTeam = teamLabel && teamLabel !== "-" && teamLabel !== "—";
                                const key = hasTeam
                                  ? `${pkg.id || formatTime(sh.start_time)}::team::${teamLabel}`
                                  : `single::${sh.id}`;
                                if (!groupMap.has(key)) {
                                  const entry = {
                                    key,
                                    firstShift: sh,
                                    pkg,
                                    label: hasTeam ? teamLabel : staffName,
                                    members: [staffName],
                                    shifts: [sh],
                                  };
                                  groupMap.set(key, entry);
                                  grouped.push(entry);
                                } else {
                                  groupMap.get(key).members.push(staffName);
                                  groupMap.get(key).shifts.push(sh);
                                }
                              }
                              grouped.sort((a, b) => {
                                const ia = shiftPackages.findIndex(
                                  (p) => p.id === a.pkg?.id || (p.shortName && p.shortName === a.pkg?.shortName)
                                );
                                const ib = shiftPackages.findIndex(
                                  (p) => p.id === b.pkg?.id || (p.shortName && p.shortName === b.pkg?.shortName)
                                );
                                if (ia !== -1 && ib !== -1 && ia !== ib) return ia - ib;
                                return String(a.firstShift?.start_time || "").localeCompare(
                                  String(b.firstShift?.start_time || "")
                                );
                              });
                              return grouped.map((g) => {
                                const hex = g.pkg.color || "#449e8a";
                                const isSelected =
                                  calendarDetailGroup?.dateStr === cell.dateStr &&
                                  calendarDetailGroup?.pkg?.id === g.pkg?.id &&
                                  calendarDetailGroup?.label === g.label;
                                return (
                                  <div
                                    key={g.key}
                                    className={`ss-cal-event${isSelected ? " is-selected" : ""}`}
                                    style={{
                                      borderLeft: `4px solid ${hex}`,
                                      backgroundColor: isSelected ? `${hex}35` : `${hex}18`,
                                      color: hex,
                                      boxShadow: isSelected ? `0 0 0 2px ${hex}` : undefined,
                                    }}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setCalendarDetailGroup({
                                        dateStr: cell.dateStr,
                                        pkg: g.pkg,
                                        label: g.label,
                                        shifts: g.shifts,
                                      });
                                      window.dispatchEvent(
                                        new CustomEvent("susuno:sidebar-set", { detail: { collapsed: true } })
                                      );
                                    }}
                                    title={`[${g.pkg.name}] ${g.label} (${g.members.join(", ")}): ${formatTime(
                                      g.firstShift.start_time
                                    )} - ${formatTime(g.firstShift.end_time)} · Klik untuk detail`}
                                  >
                                    <span className="ss-cal-event-time">
                                      #{g.pkg.icon || "1"} {g.pkg.shortName}
                                    </span>
                                    <span className="ss-cal-event-name" style={{ color: "var(--ss-text, #191d17)" }}>
                                      {g.label}
                                    </span>
                                  </div>
                                );
                              });
                            })()}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* VIEW 2: TABLE VIEW */}
            {shiftView === "table" && (
              <>
                <div
                  className="ss-list-filters"
                  style={{
                    marginTop: "10px",
                    gridTemplateColumns: "1fr 200px 160px auto",
                  }}
                >
                  <select
                    aria-label="Filter tim"
                    value={shiftFilterTeam}
                    onChange={(e) => {
                      setShiftFilterTeam(e.target.value);
                      setShiftTablePage(1);
                    }}
                  >
                    <option value="all">Semua Tim</option>
                    {availableTeams.map((t) => (
                      <option key={t.name} value={t.name}>
                        {t.name} ({t.members.length} staf)
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="Filter paket shift"
                    value={shiftFilterPackage}
                    onChange={(e) => {
                      setShiftFilterPackage(e.target.value);
                      setShiftTablePage(1);
                    }}
                  >
                    <option value="all">Semua Paket Shift</option>
                    {shiftPackages.map((pkg) => (
                      <option key={pkg.id} value={pkg.id}>
                        #{pkg.icon || "1"} {pkg.name} ({pkg.startTime}–{pkg.endTime})
                      </option>
                    ))}
                  </select>

                  <input
                    type="date"
                    aria-label="Filter tanggal shift"
                    value={shiftFilterDate}
                    onChange={(e) => {
                      setShiftFilterDate(e.target.value);
                      setShiftTablePage(1);
                    }}
                    title="Pilih tanggal shift"
                  />

                  {(shiftFilterDate || shiftFilterTeam !== "all" || shiftFilterPackage !== "all") && (
                    <button
                      type="button"
                      className="inbound-secondary"
                      onClick={() => {
                        setShiftFilterDate("");
                        setShiftFilterTeam("all");
                        setShiftFilterPackage("all");
                        setShiftTablePage(1);
                      }}
                    >
                      Reset Filter
                    </button>
                  )}
                </div>

                <div className="inventory-table-wrap">
                  <table className="ss-staff-table">
                    <thead>
                      <tr>
                        <th>Paket Shift</th>
                        <th>Tim / Staf Bertugas</th>
                        <th>Tanggal Shift</th>
                        <th>Jam Kerja</th>
                        <th>Durasi</th>
                        <th>Status</th>
                        <th>Aksi</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleShiftRows.map((row) => {
                        const sh = row?.firstShift;
                        if (!sh) return null;
                        const timing = getShiftTimingStatus(sh.shift_date);
                        const duration = calculateDuration(sh.start_time, sh.end_time);
                        const pkg = row.pkg || {};
                        const hex = pkg.color || "#449e8a";

                        return (
                          <tr key={row.key}>
                            <td>
                              <span
                                className="ss-shift-pkg-pill"
                                style={{
                                  backgroundColor: `${hex}18`,
                                  color: hex,
                                  borderColor: `${hex}45`,
                                }}
                              >
                                #{pkg.icon || "1"} {pkg.shortName || pkg.name}
                              </span>
                            </td>
                            <td>
                              <strong>{row.label}</strong>
                              {row.hasTeam && (
                                <span style={{ marginLeft: "6px", fontSize: "12px", color: "#64748b" }}>
                                  ({row.shifts.length} staf)
                                </span>
                              )}
                            </td>
                            <td>
                              <strong>{formatShiftDate(sh.shift_date)}</strong>
                            </td>
                            <td>
                              <span className="ss-time-pill">
                                {formatTime(sh.start_time)} – {formatTime(sh.end_time)}
                              </span>
                            </td>
                            <td>
                              <span className="ss-duration-badge">
                                {duration}
                              </span>
                            </td>
                            <td>
                              <span className={`ss-shift-status ${timing.cls}`}>
                                {timing.label}
                              </span>
                            </td>
                            <td>
                              <button
                                type="button"
                                className="dashboard-link"
                                onClick={() => {
                                  setCalendarDetailGroup({
                                    dateStr: row.dateStr,
                                    pkg,
                                    label: row.label,
                                    shifts: row.shifts,
                                  });
                                  window.dispatchEvent(
                                    new CustomEvent("susuno:sidebar-set", { detail: { collapsed: true } })
                                  );
                                }}
                              >
                                Detail ›
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                      {!visibleShiftRows.length && (
                        <tr>
                          <td colSpan="7" style={{ textAlign: "center", padding: "36px" }}>
                            {shiftsLoading ? (
                              "Memuat data shift dari server..."
                            ) : (
                              <div>
                                <p style={{ fontWeight: 600, margin: "0 0 6px" }}>
                                  Belum ada jadwal shift kerja staf.
                                </p>
                                <small className="ss-muted">
                                  Klik "+ Jadwalkan Staf" untuk membuat jadwal shift baru.
                                </small>
                              </div>
                            )}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>

                {groupedShiftRows.length > 0 && (
                  <div className="inventory-pagination">
                    <span>
                      Showing {(activeShiftTablePage - 1) * 10 + 1}–
                      {Math.min(activeShiftTablePage * 10, groupedShiftRows.length)} of{" "}
                      {groupedShiftRows.length} jadwal
                    </span>
                    <div>
                      {Array.from({ length: shiftTablePages }, (_, i) => (
                        <button
                          key={i}
                          type="button"
                          className={activeShiftTablePage === i + 1 ? "active" : ""}
                          onClick={() => setShiftTablePage(i + 1)}
                        >
                          {i + 1}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}

          </section>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 2B: SHIFT OPERASIONAL (3 ROW DENGAN DROPDOWN ACCORDION)               */}
      {/* ========================================================================= */}
      {activeTab === "operational" && (
        <div key="operational" className="ss-tab-content-animate">
          {(() => {
            const totalScheduled = threeShiftGroups.reduce((acc, g) => acc + g.staffList.length, 0);
            const totalWorking = threeShiftGroups.reduce((acc, g) => acc + g.workingNowCount, 0);
            const activeShiftsNow = threeShiftGroups.filter((g) => g.isInTimeWindow);
            const activeShift =
              activeShiftsNow[0] ||
              threeShiftGroups.find((g) => g.workingNowCount > 0) ||
              threeShiftGroups.find((g) => g.staffList.length > 0) ||
              threeShiftGroups[0];
            const shiftCheckedIn = activeShift ? activeShift.attendedCount : 0;
            const shiftTotal = activeShift ? activeShift.staffList.length : 0;
            const shiftPending = Math.max(0, shiftTotal - shiftCheckedIn);
            return (
              <section className="ss-metrics" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: "12px", marginBottom: "16px" }}>
                <article
                  className="ss-metric metric-green"
                  style={{ border: "1px solid #86efac", borderRadius: "14px", background: "#dcfce7" }}
                >
                  <h2>Shift Aktif Saat Ini</h2>
                  <strong>{activeShiftsNow.length} Shift</strong>
                  <small>
                    {activeShiftsNow.length > 0
                      ? activeShiftsNow.map((g) => g.name).join(" · ")
                      : "Belum ada shift yang sedang berjalan"}
                  </small>
                </article>
                <article
                  className="ss-metric"
                  style={{ border: "1px solid #67e8f9", borderRadius: "14px", background: "#cffafe" }}
                >
                  <h2>Shift Berjalan Saat Ini</h2>
                  <strong>
                    {activeShift ? `${activeShift.name} (${shiftCheckedIn}/${shiftTotal})` : "–"}
                  </strong>
                  <small>
                    {!activeShift || shiftTotal === 0
                      ? "Belum ada staf terjadwal"
                      : shiftPending === 0
                      ? `${activeShift.startTime} – ${activeShift.endTime} WIB · Hadir lengkap`
                      : `${activeShift.startTime} – ${activeShift.endTime} WIB · ${shiftPending} belum check-in`}
                  </small>
                </article>
              </section>
            );
          })()}

          <section className="ss-card ss-shift-panel">
            <div className="ss-panel-head" style={{ flexWrap: "wrap", gap: "12px" }}>
              <div>
                <h2>Shift Operasional Harian</h2>
                <p className="ss-muted" style={{ margin: "4px 0 0" }}>
                  Pantau rincian kehadiran 3 shift operasional (#1 Pagi, #2 Siang, #3 Malam), tim bertugas, status check-in/check-out, serta durasi kerja staf.
                </p>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                <input
                  type="date"
                  value={attendanceFilterDate}
                  onChange={(e) => setAttendanceFilterDate(e.target.value)}
                  aria-label="Filter tanggal shift operasional"
                  style={{
                    padding: "7px 10px",
                    borderRadius: "8px",
                    border: "1px solid var(--ss-border)",
                    fontSize: "13px",
                    background: "#fff",
                  }}
                />
                <button
                  type="button"
                  className="inbound-secondary"
                  onClick={() => {
                    try {
                      setAttendanceFilterDate(
                        new Intl.DateTimeFormat("en-CA", {
                          timeZone: "Asia/Jakarta",
                          year: "numeric",
                          month: "2-digit",
                          day: "2-digit",
                        }).format(new Date())
                      );
                    } catch {
                      setAttendanceFilterDate(new Date().toISOString().slice(0, 10));
                    }
                  }}
                >
                  Hari Ini
                </button>
              </div>
            </div>
            <div className="ss-history-shift-list">
                  {threeShiftGroups.map((group, idx) => {
                    const isExpanded = !!expandedShifts[idx];
                    return (
                      <div key={group.id} className="ss-history-shift-card">
                        {/* HEADER ROW / DROPDOWN TRIGGER */}
                        <div
                          className="ss-history-shift-header"
                          onClick={() => toggleShiftAccordion(idx)}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              toggleShiftAccordion(idx);
                            }
                          }}
                        >
                          <div className="ss-history-shift-left">
                            <span
                              className="ss-history-shift-badge"
                              style={{
                                backgroundColor: `${group.color}20`,
                                color: group.color,
                                borderColor: `${group.color}40`,
                              }}
                            >
                              #{group.icon}
                            </span>
                            <div>
                              <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                                <h3 className="ss-history-shift-title">{group.name}</h3>
                                <span className="ss-history-shift-time">
                                  ⏱{group.startTime} – {group.endTime} WIB
                                </span>
                                <span className={`ss-shift-status ${group.isInTimeWindow ? "current" : group.isPastWindow ? "completed" : "upcoming"}`}>
                                  {group.shiftStatus}
                                </span>
                              </div>
                              <div className="ss-history-shift-meta">
                                <span className="ss-badge-attended">
                                  <strong>{group.attendedCount}/{group.staffList.length}</strong>{" "}
                                  {group.staffList.length === 0
                                    ? "Staf"
                                    : group.attendedCount === group.staffList.length
                                    ? "Hadir Lengkap"
                                    : `Hadir (${group.staffList.length - group.attendedCount} belum check-in)`}
                                </span>
                                {group.teamNames?.length > 0 && (
                                  <span className="ss-badge-working">
                                    Tim: {group.teamNames.join(", ")}
                                  </span>
                                )}
                                {group.workingNowCount > 0 && (
                                  <span
                                    className="ss-badge-working"
                                    style={
                                      group.isPastWindow
                                        ? { background: "#fef3c7", color: "#92400e", borderColor: "#fde68a" }
                                        : undefined
                                    }
                                  >
                                    {group.isPastWindow
                                      ? `${group.workingNowCount} Belum Check-Out`
                                      : `${group.workingNowCount} Sedang Bekerja`}
                                  </span>
                                )}
                                {group.finishedCount > 0 && (
                                  <span className="ss-badge-finished">
                                    {group.finishedCount} Selesai Shift
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="ss-history-shift-right">
                            <button
                              type="button"
                              className="ss-accordion-btn"
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleShiftAccordion(idx);
                              }}
                            >
                              <span>{isExpanded ? "▲ Sembunyikan Staf" : "▼ Tampilkan Staf"}</span>
                              <span className="ss-accordion-count">({group.staffList.length})</span>
                            </button>
                          </div>
                        </div>

                        {/* DROPDOWN EXPANDED CONTENT: DAFTAR SIAPA SAJA YANG MASUK */}
                        {isExpanded && (
                          <div className="ss-history-shift-body">
                            {group.staffList.length > 0 ? (
                              <div className="inventory-table-wrap">
                                <table className="ss-staff-table">
                                  <thead>
                                    <tr>
                                      <th>Staf</th>
                                      <th>Role</th>
                                      <th>Tim</th>
                                      <th>Jam Check-In</th>
                                      <th>Jam Check-Out</th>
                                      <th>Durasi</th>
                                      <th>Status</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {group.staffList.map((item) => (
                                      <tr key={item.id}>
                                        <td>
                                          <div className="ss-person">
                                            <span className="ss-avatar small">
                                              {initials(item.userName)}
                                            </span>
                                            <div>
                                              <strong>{item.userName}</strong>
                                              <small>{item.staffCode || `STF-${String(item.userId).padStart(3, "0")}`}</small>
                                            </div>
                                          </div>
                                        </td>
                                        <td>{item.userRole}</td>
                                        <td>{item.teamName || "–"}</td>
                                        <td>
                                          {item.checkIn ? (
                                            <span className="ss-time-badge check-in">
                                              {formatClockTime(item.checkIn.scan_time)}
                                            </span>
                                          ) : (
                                            <span className="ss-muted">–</span>
                                          )}
                                        </td>
                                        <td>
                                          {item.checkOut ? (
                                            <span className="ss-time-badge check-out">
                                              {formatClockTime(item.checkOut.scan_time)}
                                            </span>
                                          ) : (
                                            <span className="ss-muted">–</span>
                                          )}
                                        </td>
                                        <td>
                                          {item.checkIn ? (
                                            <span className="ss-duration-badge">
                                              {formatSessionDuration(
                                                item.checkIn?.scan_time,
                                                item.checkOut?.scan_time
                                              )}
                                            </span>
                                          ) : (
                                            <span className="ss-muted">–</span>
                                          )}
                                        </td>
                                        <td>
                                          <span className={item.statusCls || "ss-shift-status upcoming"}>
                                            {item.statusLabel || "–"}
                                          </span>
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            ) : (
                              <div className="ss-history-empty-row">
                                <p>Belum ada staf yang masuk pada shift ini.</p>
                                <small className="ss-muted">
                                  Data absensi otomatis masuk saat staf melakukan check-in melalui aplikasi mobile.
                                </small>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
          </section>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 3: ROLE MANAGEMENT (TANPA KARTU SISTEM/KUSTOM, SEMUA BISA DIHAPUS)   */}
      {/* ========================================================================= */}
      {activeTab === "roles" && (
        <div key="roles" className="ss-tab-content-animate">
          {/* Metrik Role Bersih (Tanpa Card Standar Sistem / Role Kustom) */}
          <section className="ss-metrics" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))" }}>
            <article className="ss-metric metric-green">
              <h2>Total Roles Terdaftar</h2>
              <strong>{rolesList.length}</strong>
              <small>Posisi & peran operasional gudang</small>
            </article>
            <article className="ss-metric metric-green">
              <h2>Total Tim Terdaftar</h2>
              <strong>{teamsList.length}</strong>
              <small>Kelompok kerja operasional gudang</small>
            </article>
            <article className="ss-metric metric-green">
              <h2>Total Staf Terdaftar</h2>
              <strong>{staff.length}</strong>
              <small>Personil tim di seluruh gudang</small>
            </article>
          </section>

          <section className="dashboard-card ss-card">
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                flexWrap: "wrap",
                gap: "12px",
              }}
            >
              <div>
                <h2>Daftar Peran Staf</h2>
                <p className="ss-muted" style={{ margin: "4px 0 0" }}>
                  Kelola seluruh peran staf gudang. Semua role dapat diedit atau dihapus.
                </p>
              </div>
              <button className="inbound-primary" onClick={openCreateRole}>
                + Buat Role Baru
              </button>
            </div>

            <div className="ss-roles-grid">
              {rolesList.length === 0 ? (
                <div style={{ padding: "2.5rem 1.5rem", textAlign: "center", color: "#737b6c", gridColumn: "1 / -1", background: "#f8f9f5", borderRadius: "14px", border: "1px dashed #d1d5db" }}>
                  <p style={{ margin: 0, fontWeight: 700, fontSize: "14px", color: "#191d17" }}>Belum ada role / jabatan staf yang dibuat.</p>
                  <p style={{ margin: "6px 0 0", fontSize: "12px" }}>Klik tombol <strong>+ Buat Role Baru</strong> di atas untuk menambahkan peran staf baru.</p>
                </div>
              ) : (
                rolesList.map((r) => {
                const memberCount = staff.filter(
                  (s) => s.role?.toLowerCase() === r.name.toLowerCase()
                ).length;

                return (
                  <article key={r.id} className="ss-role-card">
                    <div>
                      <div className="ss-role-card-header">
                        <h3>{r.name}</h3>
                        <span className="ss-role-count">
                          {memberCount} Staf
                        </span>
                      </div>
                      <p className="ss-role-desc">{r.description}</p>
                    </div>

                    <div
                      className="ss-role-footer"
                      style={{
                        display: "flex",
                        justifyContent: "flex-end",
                        alignItems: "center",
                        gap: "12px",
                      }}
                    >
                      <button
                        type="button"
                        className="dashboard-link"
                        onClick={() => openEditRole(r)}
                        aria-label={`Edit role ${r.name}`}
                      >
                        Edit Role
                      </button>
                      <button
                        type="button"
                        className="dashboard-link ss-red"
                        onClick={() => openDeleteRoleConfirm(r)}
                        aria-label={`Hapus role ${r.name}`}
                      >
                        Hapus Role
                      </button>
                    </div>
                  </article>
                );
              })
            )}
          </div>
          </section>

          {/* SECTION: TEAM MANAGEMENT */}
          <section className="dashboard-card ss-card" style={{ marginTop: "20px" }}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: "18px",
                gap: "12px",
                flexWrap: "wrap",
              }}
            >
              <div>
                <h2 style={{ margin: 0 }}>Team Management</h2>
                <p className="ss-muted" style={{ margin: "4px 0 0" }}>
                  Kelola tim kerja dan atur anggota staf untuk memudahkan penjadwalan shift per tim.
                </p>
              </div>
              <button
                type="button"
                className="inbound-primary"
                onClick={openCreateTeam}
              >
                + Tambah Tim
              </button>
            </div>

            <div className="ss-roles-grid">
              {teamsList.length === 0 ? (
                <div className="ss-empty" style={{ gridColumn: "1 / -1", padding: "32px 24px" }}>
                  Belum ada tim yang dibuat. Klik "+ Tambah Tim" untuk mengelompokkan staf ke dalam tim.
                </div>
              ) : (
                teamsList.map((t) => {
                  const members = staff.filter((s) =>
                    (t.memberIds || []).some((id) => Number(id) === Number(s.id))
                  );
                  return (
                    <article key={t.id} className="ss-role-card">
                      <div>
                        <div className="ss-role-card-header">
                          <h3>{t.name}</h3>
                          <span className="ss-role-count">{members.length} Anggota</span>
                        </div>
                        <p className="ss-role-desc">{t.description || "Tidak ada deskripsi tim."}</p>
                      </div>
                      <div
                        className="ss-role-footer"
                        style={{
                          display: "flex",
                          justifyContent: "flex-end",
                          alignItems: "center",
                          gap: "12px",
                        }}
                      >
                        <button
                          type="button"
                          className="dashboard-link"
                          onClick={() => openEditTeam(t)}
                          aria-label={`Edit tim ${t.name}`}
                        >
                          Edit Tim
                        </button>
                        <button
                          type="button"
                          className="dashboard-link ss-red"
                          onClick={() => setTeamToDelete(t)}
                          aria-label={`Hapus tim ${t.name}`}
                        >
                          Hapus Tim
                        </button>
                      </div>
                    </article>
                  );
                })
              )}
            </div>
          </section>
        </div>
      )}

      {/* MODAL: TAMBAH / EDIT TIM */}
      {teamModal && (
        <StaffDialog
          title={editingTeam ? "Edit Tim" : "Tambah Tim Baru"}
          onClose={() => setTeamModal(false)}
          wide={true}
        >
          <form onSubmit={saveTeam} noValidate>
            <h2>{editingTeam ? "Edit Tim" : "Tambah Tim Baru"}</h2>
            <p className="ss-muted">
              Atur nama tim dan pilih anggota staf yang tergabung di dalamnya.
            </p>
            <div style={{ marginBottom: "14px" }}>
              <label style={{ fontWeight: 600, fontSize: "13px", display: "block", marginBottom: "6px" }}>
                Nama Tim *
              </label>
              <input
                type="text"
                placeholder="Contoh: TIM A"
                value={teamForm.name}
                onChange={(e) => {
                  const raw = e.target.value.toUpperCase();
                  if (raw.length > 8) {
                    setTeamForm({ ...teamForm, name: raw.slice(0, 8) });
                    setTeamErrors({ ...teamErrors, name: "Nama tim maksimal 8 karakter." });
                  } else {
                    setTeamForm({ ...teamForm, name: raw });
                    setTeamErrors({});
                  }
                }}
              />
              {teamErrors.name && <span className="field-error">{teamErrors.name}</span>}
            </div>
            <div style={{ marginBottom: "14px" }}>
              <label style={{ fontWeight: 600, fontSize: "13px", display: "block", marginBottom: "6px" }}>
                Deskripsi
              </label>
              <input
                type="text"
                placeholder="Deskripsi singkat tugas tim (opsional)"
                value={teamForm.description}
                onChange={(e) => setTeamForm({ ...teamForm, description: e.target.value })}
              />
            </div>
            <div style={{ marginBottom: "16px" }}>
              <label style={{ fontWeight: 600, fontSize: "13px", display: "block", marginBottom: "8px" }}>
                Anggota Tim ({teamForm.memberIds.length} terpilih)
              </label>
              <div className="ss-staff-checklist" style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "8px" }}>
                {staff.map((s) => {
                  const checked = teamForm.memberIds.some((id) => Number(id) === Number(s.id));
                  return (
                    <div
                      key={s.id}
                      className={`ss-staff-check-row ${checked ? "selected" : ""}`}
                      onClick={() => toggleTeamMember(s.id)}
                    >
                      <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleTeamMember(s.id)}
                          onClick={(e) => e.stopPropagation()}
                        />
                        <span style={{ fontWeight: 600, fontSize: "13px", color: "#191d17" }}>
                          {s.fullName}
                        </span>
                        <span className="ss-role-chip">{s.role || "Staf"}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
            <div className="ss-actions">
              <button type="button" className="inbound-secondary" onClick={() => setTeamModal(false)}>
                Batal
              </button>
              <button type="submit" className="inbound-primary">
                {editingTeam ? "Simpan Perubahan" : "Buat Tim"}
              </button>
            </div>
          </form>
        </StaffDialog>
      )}

      {/* MODAL: KONFIRMASI HAPUS TIM */}
      {teamToDelete && (
        <StaffDialog title="Hapus Tim" onClose={() => setTeamToDelete(null)}>
          <h2>Hapus Tim?</h2>
          <p className="ss-muted">
            Anda yakin ingin menghapus tim <strong>{teamToDelete.name}</strong>? Akun staf tidak akan terhapus.
          </p>
          <div className="ss-actions">
            <button type="button" className="inbound-secondary" onClick={() => setTeamToDelete(null)}>
              Batal
            </button>
            <button type="button" className="inbound-primary ss-danger-btn" onClick={confirmDeleteTeam}>
              Ya, Hapus Tim
            </button>
          </div>
        </StaffDialog>
      )}


      {/* ========================================================================= */}
      {/* MODAL: ACCOUNT MODALS (Ready, Edit, Reset, Suspend)                       */}
      {/* ========================================================================= */}
      {modal && (
        <StaffDialog
          title={
            modal === "ready"
              ? "Account is ready"
              : modal === "edit"
              ? "Edit Profile"
              : modal === "reset"
              ? "Reset Temporary Password"
              : "Confirm Mobile Access"
          }
          onClose={close}
        >
          {modal === "ready" && secret ? (
            <>
              <div className="ss-success">✓</div>
              <h2>Account is ready</h2>
              <p className="ss-muted ss-center">
                Kredensial staf berhasil dibuat dan tersimpan di database SUSUNO.
              </p>
              <section className="ss-inset ss-credentials">
                <small>STAFF</small>
                <strong>
                  {secret.fullName} · {secret.role}
                </strong>
                <dl className="ss-information">
                  <div>
                    <dt>Username / Email</dt>
                    <dd>{secret.username}</dd>
                  </div>
                  <div>
                    <dt>Password</dt>
                    <dd className="ss-secret">{secret.password}</dd>
                  </div>
                </dl>
              </section>
              <section className="ss-callout">
                <strong>Next step for staff</strong>
                <p>
                  Gunakan kredensial ini untuk login di aplikasi mobile SUSUNO.
                </p>
              </section>
              <div className="ss-actions" style={{ marginTop: 18 }}>
                <button
                  className="inbound-primary ss-full"
                  onClick={() => {
                    close();
                    back();
                  }}
                >
                  Done
                </button>
              </div>
            </>
          ) : modal === "edit" ? (
            <form onSubmit={saveEdit}>
              <h2>Edit Profile</h2>
              <div className="ss-fields single">
                <label>
                  Username *
                  <input
                    aria-label="Edit username"
                    value={edit.username || ""}
                    onChange={(e) => {
                      const raw = e.target.value;
                      if (raw.length > 7) {
                        setEdit({ ...edit, username: raw.slice(0, 7) });
                        setNotice("Username maksimal 7 karakter.");
                      } else {
                        setEdit({ ...edit, username: raw });
                      }
                    }}
                    placeholder="Maksimal 7 karakter"
                  />
                </label>
                <label>
                  Staff role
                  <select
                    aria-label="Staff role"
                    value={edit.role || "Staf"}
                    onChange={(e) =>
                      setEdit({ ...edit, role: e.target.value })
                    }
                  >
                    <option value="Staf">Staf (Umum / Tidak Ditempatkan)</option>
                    {availableRoles.filter((v) => v !== "Staf").map((value) => (
                      <option key={value} value={value}>{value}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Assigned team
                  <select
                    aria-label="Assigned team"
                    value={(edit.teamIds && edit.teamIds[0]) || ""}
                    onChange={(e) =>
                      setEdit({ ...edit, teamIds: e.target.value ? [e.target.value] : [] })
                    }
                  >
                    <option value="">-- Tidak ada tim --</option>
                    {teamsList.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Assigned warehouse
                  <select
                    aria-label="Assigned warehouse"
                    value={edit.warehouse}
                    onChange={(e) =>
                      setEdit({ ...edit, warehouse: e.target.value })
                    }
                  >
                    <option value="">Select assigned warehouse</option>
                    {warehouseList.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="ss-actions">
                <button
                  type="button"
                  className="inbound-secondary"
                  onClick={close}
                >
                  Cancel
                </button>
                <button className="inbound-primary">Save Assignment</button>
              </div>
            </form>
          ) : (
            <>
              <h2>
                {modal === "reset"
                  ? "Reset Temporary Password"
                  : person?.suspended
                  ? "Reactivate Mobile Access"
                  : "Suspend Mobile Access"}
              </h2>
              <p className="ss-muted">
                {modal === "reset"
                  ? "Prepare a new temporary credential and mark this account as pending password change."
                  : person?.suspended
                  ? "Restore the previous demo access state for this staff account?"
                  : "Suspend this staff account in the demo. Its history is retained."}
              </p>
              <p>
                <strong>{person?.fullName}</strong>
              </p>
              <div className="ss-actions">
                <button className="inbound-secondary" onClick={close}>
                  Cancel
                </button>
                <button
                  className="inbound-primary"
                  onClick={modal === "reset" ? reset : suspend}
                >
                  {modal === "reset" ? "Reset Password" : "Confirm"}
                </button>
              </div>
            </>
          )}
        </StaffDialog>
      )}

      {/* ========================================================================= */}
      {/* MODAL: EDIT / TAMBAH PAKET SHIFT (PILIH WARNA SENDIRI & VALIDASI MAX 10)  */}
      {/* ========================================================================= */}
      {(packageModal === "create" || packageModal === "edit") && (
        <StaffDialog
          title={packageModal === "edit" ? "Edit Paket Shift" : "Tambah Macam Shift Baru"}
          onClose={() => setPackageModal(null)}
          wide={true}
        >
          <form onSubmit={savePackage} noValidate>
            <h2>{packageModal === "edit" ? "Edit Paket Shift" : "Tambah Macam Shift Baru"}</h2>
            <p className="ss-muted">
              Atur jam kerja, nama, dan pilih warna penanda sendiri untuk 1 paket shift ini (Maksimal 10 macam shift).
            </p>

            <div className="ss-fields">
              <div>
                <label>
                  Nama Paket Shift *
                  <input
                    aria-label="Nama paket shift"
                    placeholder="Contoh: Shift Pagi, Shift Lembur"
                    value={packageForm.name}
                    onChange={(e) => {
                      const val = e.target.value;
                      setPackageForm({ ...packageForm, name: val });
                      if (val.trim().length > MAX_PACKAGE_NAME_LEN) {
                        setPackageErrors({
                          ...packageErrors,
                          name: `Nama paket terlalu panjang (maksimal ${MAX_PACKAGE_NAME_LEN} karakter).`,
                        });
                      } else {
                        setPackageErrors({ ...packageErrors, name: void 0 });
                      }
                    }}
                    maxLength={MAX_PACKAGE_NAME_LEN + 10}
                  />
                </label>
                <span
                  className={`ss-char-counter ${
                    packageForm.name.length > MAX_PACKAGE_NAME_LEN
                      ? "error"
                      : packageForm.name.length >= MAX_PACKAGE_NAME_LEN - 3
                      ? "warning"
                      : ""
                  }`}
                >
                  {packageForm.name.length}/{MAX_PACKAGE_NAME_LEN} karakter
                </span>
                {packageErrors.name && (
                  <span className="field-error" style={{ display: "block", marginTop: "2px" }}>
                    {packageErrors.name}
                  </span>
                )}
              </div>

              <div>
                <label>
                  Label Singkat Kalender (Maks 10 huruf) *
                  <input
                    aria-label="Label singkat kalender"
                    placeholder="Contoh: Pagi, Siang, Lembur"
                    value={packageForm.shortName}
                    onChange={(e) => {
                      const val = e.target.value;
                      setPackageForm({ ...packageForm, shortName: val });
                      if (val.trim().length > MAX_SHORT_NAME_LEN) {
                        setPackageErrors({
                          ...packageErrors,
                          shortName: `Label singkat terlalu panjang (maksimal ${MAX_SHORT_NAME_LEN} karakter).`,
                        });
                      } else {
                        setPackageErrors({ ...packageErrors, shortName: void 0 });
                      }
                    }}
                    maxLength={MAX_SHORT_NAME_LEN + 5}
                  />
                </label>
                <span
                  className={`ss-char-counter ${
                    packageForm.shortName.length > MAX_SHORT_NAME_LEN
                      ? "error"
                      : packageForm.shortName.length >= MAX_SHORT_NAME_LEN - 2
                      ? "warning"
                      : ""
                  }`}
                >
                  {packageForm.shortName.length}/{MAX_SHORT_NAME_LEN} karakter
                </span>
                {packageErrors.shortName && (
                  <span className="field-error" style={{ display: "block", marginTop: "2px" }}>
                    {packageErrors.shortName}
                  </span>
                )}
              </div>
            </div>

            <div className="ss-fields" style={{ marginTop: "10px" }}>
              <label>
                Jam Mulai *
                <input
                  type="time"
                  aria-label="Jam mulai paket"
                  value={packageForm.startTime}
                  onChange={(e) => {
                    setPackageForm({ ...packageForm, startTime: e.target.value });
                    setPackageErrors({ ...packageErrors, startTime: void 0 });
                  }}
                />
                {packageErrors.startTime && (
                  <span className="field-error">{packageErrors.startTime}</span>
                )}
              </label>

              <label>
                Jam Selesai *
                <input
                  type="time"
                  aria-label="Jam selesai paket"
                  value={packageForm.endTime}
                  onChange={(e) => {
                    setPackageForm({ ...packageForm, endTime: e.target.value });
                    setPackageErrors({ ...packageErrors, endTime: void 0 });
                  }}
                />
                {packageErrors.endTime && (
                  <span className="field-error">{packageErrors.endTime}</span>
                )}
              </label>
            </div>

            {/* Pilihan Warna Penanda Sendiri (Custom Color Picker + Swatches) */}
            <div style={{ marginTop: "14px" }}>
              <label style={{ fontWeight: 600, fontSize: "13px", display: "block", marginBottom: "4px" }}>
                Pilih Warna Penanda Sendiri:
              </label>
              <div className="ss-color-picker-group">
                <div className="ss-color-input-wrapper">
                  <input
                    type="color"
                    className="ss-color-native-input"
                    value={packageForm.color.startsWith("#") ? packageForm.color : "#2e5b32"}
                    onChange={(e) => setPackageForm({ ...packageForm, color: e.target.value })}
                    title="Klik untuk memilih warna kustom bebas"
                  />
                  <span style={{ fontFamily: "monospace", fontSize: "12px", fontWeight: 700 }}>
                    {packageForm.color}
                  </span>
                </div>

                <div className="ss-swatch-list">
                  {PRESET_HEX_SWATCHES.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      className={`ss-swatch-btn ${packageForm.color.toLowerCase() === hex.toLowerCase() ? "active" : ""}`}
                      style={{ backgroundColor: hex }}
                      onClick={() => setPackageForm({ ...packageForm, color: hex })}
                      title={`Pilih warna ${hex}`}
                    />
                  ))}
                </div>

                {/* Preview Chip Kalender */}
                <div style={{ marginLeft: "auto" }}>
                  <span
                    className="ss-cal-event"
                    style={{
                      borderLeft: `4px solid ${packageForm.color}`,
                      backgroundColor: `${packageForm.color}20`,
                      color: packageForm.color,
                      fontWeight: 700,
                      padding: "4px 10px",
                    }}
                  >
                    #{packageForm.icon || "1"} {packageForm.shortName || "Preview"} {packageForm.startTime}
                  </span>
                </div>
              </div>
            </div>

            <div style={{ marginTop: "14px" }}>
              <label style={{ fontWeight: 600, fontSize: "13px", display: "block", marginBottom: "6px" }}>
                Pilih Nomor Penanda Shift (1 – 10):
              </label>
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                {PACKAGE_NUMBERS.map((num) => (
                  <button
                    key={num}
                    type="button"
                    className={`ss-preset-btn ${String(packageForm.icon) === num ? "active" : ""}`}
                    onClick={() => setPackageForm({ ...packageForm, icon: num })}
                    style={{ fontSize: "13.5px", fontWeight: 700, padding: "6px 14px", minWidth: "44px" }}
                  >
                    #{num}
                  </button>
                ))}
              </div>
            </div>

            <div className="ss-fields single" style={{ marginTop: "14px" }}>
              <label>
                Deskripsi Operasional
                <input
                  aria-label="Deskripsi operasional"
                  placeholder="Keterangan singkat fungsi shift ini..."
                  value={packageForm.description}
                  onChange={(e) =>
                    setPackageForm({ ...packageForm, description: e.target.value })
                  }
                  maxLength={120}
                />
              </label>
            </div>

            <div
              style={{
                marginTop: "14px",
                padding: "10px 14px",
                background: "#f8fafc",
                borderRadius: "8px",
                fontSize: "13px",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
              }}
            >
              <span>Total Jam Kerja Paket Ini:</span>
              <strong style={{ color: "#2e5b32" }}>
                {calculateDuration(packageForm.startTime, packageForm.endTime)}
              </strong>
            </div>

            <div className="ss-actions" style={{ marginTop: "24px" }}>
              {packageModal === "edit" && (
                <button
                  type="button"
                  className="dashboard-link ss-red"
                  style={{ marginRight: "auto", fontSize: "14px", fontWeight: 600, padding: "8px 0" }}
                  onClick={() => openDeletePackageConfirm(packageForm)}
                >
                  Hapus Paket Shift Ini
                </button>
              )}
              <button
                type="button"
                className="inbound-secondary"
                onClick={() => setPackageModal(null)}
              >
                Batal
              </button>
              <button className="inbound-primary">Simpan Paket</button>
            </div>
          </form>
        </StaffDialog>
      )}

      {/* MODAL KONFIRMASI HAPUS PAKET SHIFT */}
      {packageModal === "delete" && packageToDelete && (
        <StaffDialog
          title="Hapus Paket Shift"
          onClose={() => setPackageModal(null)}
        >
          <h2>Konfirmasi Hapus Paket Shift</h2>
          <p className="ss-muted">
            Apakah Anda yakin ingin menghapus paket shift ini dari daftar macam-macam shift?
          </p>
          <div
            className="ss-inset"
            style={{ padding: "16px", marginBottom: "18px" }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
              <span
                className="ss-pkg-num-badge"
                style={{
                  backgroundColor: `${packageToDelete.color || "#449e8a"}18`,
                  color: packageToDelete.color || "#449e8a",
                  borderColor: packageToDelete.color || "#449e8a",
                }}
              >
                #{packageToDelete.icon}
              </span>
              <div>
                <strong>{packageToDelete.name} ({packageToDelete.shortName})</strong>
                <p style={{ margin: "2px 0 0", fontSize: "13px", color: "var(--ss-muted)" }}>
                  Jam Kerja: {packageToDelete.startTime} – {packageToDelete.endTime}
                </p>
              </div>
            </div>
          </div>
          <p style={{ fontSize: "12px", color: "var(--ss-muted)", marginBottom: "16px" }}>
            Catatan: Jadwal shift staf yang sudah pernah dibuat di kalender sebelumnya tetap tersimpan di database.
          </p>
          <div className="ss-actions">
            <button
              type="button"
              className="inbound-secondary"
              onClick={() => setPackageModal("edit")}
            >
              Batal
            </button>
            <button
              type="button"
              className="ss-danger"
              onClick={confirmDeletePackage}
            >
              Hapus Paket
            </button>
          </div>
        </StaffDialog>
      )}

      {/* Right Sidebar: Detail Shift & Tim Kalender */}
      {calendarDetailGroup && (
        <aside
          aria-label="Detail Shift & Tim"
          style={{
            position: "fixed",
            top: 0,
            right: 0,
            width: "380px",
            maxWidth: "92vw",
            height: "100vh",
            background: "var(--susuno-bg-surface, #ffffff)",
            borderLeft: "1px solid var(--susuno-border, #dfe4d9)",
            boxShadow: "-8px 0 30px rgba(15, 23, 42, 0.12)",
            zIndex: 500,
            display: "flex",
            flexDirection: "column",
            padding: "20px",
            overflowY: "auto",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "12px", marginBottom: "16px", paddingBottom: "14px", borderBottom: "1px solid #e2e8f0" }}>
            <div>
              <span
                style={{
                  display: "inline-block",
                  padding: "3px 10px",
                  borderRadius: "999px",
                  fontSize: "11.5px",
                  fontWeight: 700,
                  background: `${calendarDetailGroup.pkg.color || "#5c732b"}18`,
                  color: calendarDetailGroup.pkg.color || "#5c732b",
                  marginBottom: "6px",
                }}
              >
                #{calendarDetailGroup.pkg.icon || "1"} {calendarDetailGroup.pkg.name}
              </span>
              <h3 style={{ margin: 0, fontSize: "18px", color: "#191d17" }}>
                {calendarDetailGroup.label}
              </h3>
              <p style={{ margin: "4px 0 0", fontSize: "12.5px", color: "#64748b" }}>
                {calendarDetailGroup.dateStr} · {calendarDetailGroup.pkg.startTime} – {calendarDetailGroup.pkg.endTime} WIB
              </p>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <button
                type="button"
                className="ss-danger"
                style={{ padding: "6px 10px", fontSize: "12px", borderRadius: "8px" }}
                onClick={async () => {
                  const targets = calendarDetailGroup.shifts || [];
                  if (!targets.length) return;
                  try {
                    await Promise.all(targets.map((sh) => shiftsApi.delete(sh.id)));
                    const deletedIds = new Set(targets.map((sh) => sh.id));
                    setShifts((prev) => prev.filter((s) => !deletedIds.has(s.id)));
                    setCalendarDetailGroup(null);
                    setNotice("Shift berhasil dihapus.");
                  } catch (err) {
                    setNotice(err?.message || "Gagal menghapus shift.");
                  }
                }}
              >
                Hapus Shift
              </button>
              <button
                type="button"
                onClick={() => setCalendarDetailGroup(null)}
                aria-label="Tutup detail"
                style={{
                  background: "#f8f9f5",
                  border: "1px solid #dfe4d9",
                  borderRadius: "8px",
                  width: "32px",
                  height: "32px",
                  cursor: "pointer",
                  fontSize: "16px",
                  color: "#191d17",
                }}
              >
                ×
              </button>
            </div>
          </div>

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px" }}>
            <div style={{ fontSize: "12.5px", fontWeight: 700, color: "#475569" }}>
              Anggota Bertugas ({calendarDetailGroup.shifts.length} Staf)
            </div>
            <button
              type="button"
              className="inbound-primary"
              style={{ padding: "5px 12px", fontSize: "12px" }}
              onClick={() => {
                const dateStr = calendarDetailGroup.dateStr;
                setCalendarDetailGroup(null);
                openCreateShift(dateStr);
              }}
            >
              Tambahkan
            </button>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            {calendarDetailGroup.shifts.map((sh) => {
              const stf = staff.find((s) => String(s.id) === String(sh.user_id));
              const staffName = sh.user_name || stf?.fullName || `Staf #${sh.user_id}`;
              const staffRole = stf?.role || sh.user_system_role || "Staf";
              const staffCode = `STF-${String(sh.user_id).padStart(3, "0")}`;
              const att = attendances.find((a) => {
                const aDate = a.check_in ? String(a.check_in).slice(0, 10) : a.date ? String(a.date).slice(0, 10) : "";
                return Number(a.user_id) === Number(sh.user_id) && aDate === calendarDetailGroup.dateStr;
              });
              const checkInText = att?.check_in
                ? `Check-in: ${new Date(att.check_in).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })} WIB`
                : "Belum check-in";
              return (
                <div
                  key={sh.id}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    padding: "10px 12px",
                    borderRadius: "10px",
                    background: "#f8f9f5",
                    border: "1px solid #dfe4d9",
                    gap: "10px",
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 700, fontSize: "13px", color: "#191d17" }}>
                      {staffName} <span style={{ fontWeight: 500, fontSize: "11.5px", color: "#64748b" }}>({staffCode})</span>
                    </div>
                    <div style={{ fontSize: "11.5px", color: "#64748b", marginTop: "2px" }}>
                      {staffRole}
                    </div>
                    <div style={{ fontSize: "11.5px", fontWeight: 600, color: att?.check_in ? "#166534" : "#92400e", marginTop: "2px" }}>
                      {checkInText}
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: "8px" }}>
                    <button
                      type="button"
                      className="dashboard-link"
                      style={{ fontSize: "12px" }}
                      onClick={(e) => {
                        setCalendarDetailGroup(null);
                        openEditShift(sh, e);
                      }}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className="dashboard-link ss-red"
                      style={{ fontSize: "12px" }}
                      onClick={() => {
                        setCalendarDetailGroup(null);
                        setShiftTarget(sh);
                        setShiftModal("delete");
                      }}
                    >
                      Hapus
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </aside>
      )}

      {/* ========================================================================= */}
      {/* MODAL: JADWALKAN STAF ATAU EDIT PENUGASAN SHIFT                          */}
      {/* ========================================================================= */}
      {(shiftModal === "create" || shiftModal === "edit") && (
        <StaffDialog
          title={shiftModal === "edit" ? "Edit Penugasan Shift" : "Jadwalkan Staf"}
          onClose={() => setShiftModal(null)}
          wide={true}
        >
          <form onSubmit={saveShift} noValidate>
            <h2>{shiftModal === "edit" ? "Edit Penugasan Shift" : "Jadwalkan Staf"}</h2>
            <p className="ss-muted">
              {shiftModal === "edit"
                ? "Sesuaikan paket shift, tanggal, atau staf yang bertugas."
                : scheduleMode === "auto"
                ? "Generate jadwal shift multi-hari otomatis dengan kustomisasi roster, role, tim, atau nama staf."
                : "Pilih tanggal, macam paket shift, dan staf yang bertugas."}
            </p>

            {/* Mode Switcher: Manual vs Auto-Generate Roster (hanya saat Create) */}
            {shiftModal === "create" && (
              <div className="ss-staff-select-mode-toggle" style={{ marginBottom: "16px" }}>
                <button
                  type="button"
                  className={`ss-toggle-btn ${scheduleMode === "manual" ? "active" : ""}`}
                  onClick={() => {
                    setScheduleMode("manual");
                    setShiftErrors({});
                  }}
                >
                  Manual (1 Hari)
                </button>
                <button
                  type="button"
                  className={`ss-toggle-btn ${scheduleMode === "auto" ? "active" : ""}`}
                  onClick={() => {
                    setScheduleMode("auto");
                    setShiftErrors({});
                    if (shiftForm.userIds.length === 0) {
                      setShiftForm((cur) => ({ ...cur, selectMode: "team" }));
                    }
                  }}
                >
                  Auto-Generate Roster
                </button>
              </div>
            )}

            {/* Tanggal Shift (Manual/Edit) vs Konfigurasi Ringkas Auto-Generate */}
            {shiftModal === "create" && scheduleMode === "auto" ? (
              <div style={{ marginBottom: "16px", padding: "12px 14px", borderRadius: "10px", background: "#f8f9f5", border: "1px solid #dfe4d9" }}>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: "10px", marginBottom: "12px" }}>
                  <div>
                    <label style={{ fontWeight: 600, fontSize: "12.5px", display: "block", marginBottom: "6px" }}>
                      Tanggal Mulai *
                    </label>
                    <input
                      type="date"
                      aria-label="Tanggal mulai roster"
                      min={addDaysStr(todayStr, 1)}
                      value={autoForm.startDate}
                      onChange={(e) => {
                        const nextStart = e.target.value;
                        const minEnd = nextStart ? addDaysStr(nextStart, 1) : addDaysStr(todayStr, 2);
                        const nextEnd = !autoForm.endDate || autoForm.endDate < minEnd ? minEnd : autoForm.endDate;
                        setAutoForm({ ...autoForm, startDate: nextStart, endDate: nextEnd });
                        setShiftErrors({ ...shiftErrors, shiftDate: void 0, submit: void 0 });
                      }}
                    />
                  </div>
                  <div>
                    <label style={{ fontWeight: 600, fontSize: "12.5px", display: "block", marginBottom: "6px" }}>
                      Tanggal Selesai *
                    </label>
                    <input
                      type="date"
                      aria-label="Tanggal selesai roster"
                      min={
                        autoForm.startDate && autoForm.startDate >= addDaysStr(todayStr, 1)
                          ? addDaysStr(autoForm.startDate, 1)
                          : addDaysStr(todayStr, 2)
                      }
                      value={autoForm.endDate}
                      onChange={(e) => {
                        setAutoForm({ ...autoForm, endDate: e.target.value });
                        setShiftErrors({ ...shiftErrors, shiftDate: void 0, submit: void 0 });
                      }}
                    />
                  </div>
                </div>
                {shiftErrors.shiftDate && (
                  <span className="field-error" style={{ display: "block", marginBottom: "8px" }}>{shiftErrors.shiftDate}</span>
                )}

                <div>
                  <label style={{ fontWeight: 600, fontSize: "12.5px", display: "block", marginBottom: "8px" }}>
                    Saran Pola & Istirahat Roster (Tim Rolling Otomatis):
                  </label>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                    {ROSTER_PRESETS.map((preset) => {
                      const active = autoForm.presetId === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => {
                            const nextActiveDays =
                              preset.id === "4-2"
                                ? [1, 2, 3, 4, 5, 6, 0]
                                : Array.isArray(autoForm.activeDays) && autoForm.activeDays.length > 0
                                ? autoForm.activeDays
                                : [1, 2, 3, 4, 5];
                            setAutoForm({
                              ...autoForm,
                              presetId: preset.id,
                              activeDays: nextActiveDays,
                              minRestHours: preset.defaultRest,
                            });
                          }}
                          style={{
                            textAlign: "left",
                            padding: "10px 12px",
                            borderRadius: "8px",
                            border: active ? "1.5px solid #5c732b" : "1px solid #dfe4d9",
                            background: active ? "#edf4e4" : "#ffffff",
                            cursor: "pointer",
                          }}
                        >
                          <div style={{ fontWeight: 700, fontSize: "12.5px", color: "#191d17" }}>
                            {preset.title}
                          </div>
                          <div style={{ fontSize: "11.5px", color: "#64748b", marginTop: "2px", lineHeight: 1.35 }}>
                            {preset.desc}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div style={{ marginTop: "12px" }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", marginBottom: "8px", flexWrap: "wrap" }}>
                    <label style={{ fontWeight: 600, fontSize: "13px", margin: 0 }}>
                      Pilih Hari Kerja
                    </label>
                  </div>
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                    {[
                      [1, "Senin"],
                      [2, "Selasa"],
                      [3, "Rabu"],
                      [4, "Kamis"],
                      [5, "Jumat"],
                      [6, "Sabtu"],
                      [0, "Minggu"],
                    ].map(([dayNum, dayLabel]) => {
                      const selectedDays = Array.isArray(autoForm.activeDays) ? autoForm.activeDays : [1, 2, 3, 4, 5];
                      const isActive = selectedDays.includes(dayNum);
                      return (
                        <button
                          key={dayNum}
                          type="button"
                          aria-pressed={isActive}
                          onClick={() => {
                            const nextDays = isActive
                              ? selectedDays.length > 1
                                ? selectedDays.filter((d) => d !== dayNum)
                                : selectedDays
                              : [...selectedDays, dayNum];
                            setAutoForm({ ...autoForm, activeDays: nextDays });
                          }}
                          style={{
                            padding: "6px 12px",
                            borderRadius: "999px",
                            fontSize: "12px",
                            fontWeight: 600,
                            border: isActive ? "1.5px solid #5c732b" : "1px solid #dfe4d9",
                            background: isActive ? "#edf4e4" : "#ffffff",
                            color: isActive ? "#3e5510" : "#64748b",
                            cursor: "pointer",
                          }}
                        >
                          {dayLabel}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            ) : (
              <div style={{ marginBottom: "16px" }}>
                <label style={{ fontWeight: 600, fontSize: "13px", display: "block", marginBottom: "8px" }}>
                  Tanggal Shift *
                </label>
                <input
                  type="date"
                  aria-label="Tanggal shift"
                  min={todayStr}
                  value={shiftForm.shiftDate}
                  onChange={(e) => {
                    setShiftForm({ ...shiftForm, shiftDate: e.target.value });
                    setShiftErrors({ ...shiftErrors, shiftDate: void 0, submit: void 0 });
                  }}
                  style={{ maxWidth: "260px" }}
                />
                {shiftErrors.shiftDate && (
                  <span className="field-error">{shiftErrors.shiftDate}</span>
                )}
              </div>
            )}

            {/* Pilihan Paket Shift (hanya untuk mode Manual / Edit) */}
            {!(shiftModal === "create" && scheduleMode === "auto") && (
              <div style={{ marginBottom: "18px" }}>
                <label style={{ fontWeight: 600, fontSize: "13px", display: "block", marginBottom: "8px" }}>
                  Pilih Macam Paket Shift *:
                </label>
                <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                  {shiftPackages.map((pkg) => {
                    const alreadyScheduled = shiftModal === "create" && Boolean(shiftForm.shiftDate) && shifts.some((sh) => {
                      const sDate = sh.shift_date ? String(sh.shift_date).slice(0, 10) : "";
                      const sStart = String(sh.start_time || "").slice(0, 5);
                      const sEnd = String(sh.end_time || "").slice(0, 5);
                      return sDate === shiftForm.shiftDate && sStart === pkg.startTime && sEnd === pkg.endTime;
                    });
                    return (
                      <button
                        key={pkg.id}
                        type="button"
                        disabled={alreadyScheduled}
                        className={`ss-preset-btn ${
                          shiftForm.packageId === pkg.id && !alreadyScheduled ? "active" : ""
                        }`}
                        style={alreadyScheduled ? { opacity: 0.5, cursor: "not-allowed" } : undefined}
                        title={alreadyScheduled ? "Paket shift ini sudah dijadwalkan pada tanggal tersebut" : undefined}
                        onClick={() => {
                          if (!alreadyScheduled) selectShiftPackageInForm(pkg);
                        }}
                      >
                        #{pkg.icon || "1"} {pkg.name} ({pkg.startTime} – {pkg.endTime})
                      </button>
                    );
                  })}
                </div>
                {(() => {
                  const selectedPkg = shiftPackages.find((p) => p.id === shiftForm.packageId) || shiftPackages[0];
                  if (!selectedPkg) return null;
                  return (
                    <div className="ss-selected-pkg-info">
                      Jam Kerja Terpilih: <strong>#{selectedPkg.icon || "1"} {selectedPkg.name} ({selectedPkg.startTime} – {selectedPkg.endTime})</strong> · Durasi {calculateDuration(selectedPkg.startTime, selectedPkg.endTime)}
                    </div>
                  );
                })()}
                {shiftErrors.package && (
                  <span className="field-error">{shiftErrors.package}</span>
                )}
              </div>
            )}

            {/* PEMILIHAN STAF BERTUGAS */}
            {shiftModal === "edit" ? (
              <div style={{ marginTop: "16px" }}>
                <label style={{ fontWeight: 600, fontSize: "13px", display: "block", marginBottom: "8px" }}>
                  Staf Bertugas *
                </label>
                <select
                  aria-label="Pilih staf bertugas"
                  value={shiftForm.userId}
                  onChange={(e) => {
                    setShiftForm({ ...shiftForm, userId: e.target.value });
                    setShiftErrors({ ...shiftErrors, userId: void 0, submit: void 0 });
                  }}
                >
                  <option value="">-- Pilih Staf --</option>
                  {staff.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.fullName} ({s.role || "Staf"})
                    </option>
                  ))}
                </select>
                {shiftErrors.userId && (
                  <span className="field-error">{shiftErrors.userId}</span>
                )}
              </div>
            ) : (
              <div style={{ marginTop: "16px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px", flexWrap: "wrap", gap: "8px" }}>
                  <label style={{ fontWeight: 600, fontSize: "13px", margin: 0 }}>
                    Staf Bertugas * <span style={{ fontWeight: 400, color: "#737b6c" }}>({shiftForm.userIds.length} staf terpilih)</span>
                  </label>
                  {shiftForm.selectMode === "name" && (
                    <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                      <button
                        type="button"
                        className="dashboard-link"
                        style={{ fontSize: "12px", fontWeight: 600 }}
                        onClick={selectAllStaff}
                      >
                        Pilih Semua
                      </button>
                      <span style={{ color: "#cbd5e1" }}>·</span>
                      <button
                        type="button"
                        className="dashboard-link"
                        style={{ fontSize: "12px", fontWeight: 600, color: "#64748b" }}
                        onClick={clearStaffSelection}
                      >
                        Batal Pilih
                      </button>
                    </div>
                  )}
                </div>

                {/* 3 Opsi Mode Pemilihan: Berdasarkan Nama vs Role vs Tim */}
                <div className="ss-staff-select-mode-toggle">
                  <button
                    type="button"
                    className={`ss-toggle-btn ${shiftForm.selectMode === "name" ? "active" : ""}`}
                    onClick={() => setShiftForm({ ...shiftForm, selectMode: "name" })}
                  >
                    Nama Staf
                  </button>
                  <button
                    type="button"
                    className={`ss-toggle-btn ${shiftForm.selectMode === "team" ? "active" : ""}`}
                    onClick={() => setShiftForm({ ...shiftForm, selectMode: "team" })}
                  >
                    Tim
                  </button>
                </div>

                {/* Opsi 1: Berdasarkan Nama Staf */}
                {shiftForm.selectMode === "name" && (
                  <div className="ss-staff-checklist" style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "8px" }}>
                    {staff.map((s) => {
                      const isSelected = shiftForm.userIds.some((id) => Number(id) === Number(s.id));
                      const existingShift = shifts.find((sh) => {
                        const sDate = sh.shift_date ? String(sh.shift_date).slice(0, 10) : "";
                        return Number(sh.user_id) === Number(s.id) && sDate === shiftForm.shiftDate;
                      });

                      return (
                        <div
                          key={s.id}
                          className={`ss-staff-check-row ${isSelected ? "selected" : ""}`}
                          style={{ flexDirection: "column", alignItems: "flex-start", gap: "6px" }}
                          onClick={() => toggleStaffSelection(s.id)}
                        >
                          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => toggleStaffSelection(s.id)}
                              onClick={(e) => e.stopPropagation()}
                            />
                            <span style={{ fontWeight: 600, fontSize: "13px", color: "#191d17" }}>
                              {s.fullName}
                            </span>
                            <span className="ss-role-chip">
                              {s.role || "Staf"}
                            </span>
                          </div>
                          {existingShift && (
                            <span
                              className="ss-conflict-warning"
                              style={{ whiteSpace: "nowrap", fontSize: "11px", padding: "2px 8px" }}
                              title={`Sudah terjadwal di hari yang sama: ${String(existingShift.start_time).slice(0, 5)}–${String(existingShift.end_time).slice(0, 5)}`}
                            >
                              Terjadwal ({String(existingShift.start_time).slice(0, 5)}–{String(existingShift.end_time).slice(0, 5)})
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Opsi 2: Berdasarkan Role Staf */}
                {shiftForm.selectMode === "role" && (
                  <div className="ss-staff-checklist" style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "8px" }}>
                    {availableRoles.map((roleName) => {
                      const staffInRole = staff.filter((s) => (s.role || "Staf").toLowerCase() === roleName.toLowerCase());
                      const isSelected = isRoleFullySelected(roleName);
                      const hasAnySelected = staffInRole.some((s) => shiftForm.userIds.some((id) => Number(id) === Number(s.id)));
                      const conflictingInRole = staffInRole.filter((s) =>
                        shifts.some((sh) => {
                          const sDate = sh.shift_date ? String(sh.shift_date).slice(0, 10) : "";
                          return Number(sh.user_id) === Number(s.id) && sDate === shiftForm.shiftDate;
                        })
                      );

                      return (
                        <div
                          key={roleName}
                          className={`ss-staff-check-row ${isSelected ? "selected" : ""}`}
                          onClick={() => toggleRoleSelection(roleName)}
                        >
                          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                            <input
                              type="checkbox"
                              checked={isSelected}
                              ref={(el) => {
                                if (el) el.indeterminate = !isSelected && hasAnySelected;
                              }}
                              onChange={() => toggleRoleSelection(roleName)}
                              onClick={(e) => e.stopPropagation()}
                            />
                            <span style={{ fontWeight: 600, fontSize: "13px", color: "#191d17" }}>
                              {roleName}
                            </span>
                            <span style={{ fontSize: "12px", color: "#64748b" }}>
                              ({staffInRole.length} staf)
                            </span>
                          </div>
                          {conflictingInRole.length > 0 && (
                            <span className="ss-conflict-warning">
                              {conflictingInRole.length} staf sudah terjadwal
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Opsi 3: Berdasarkan Tim */}
                {shiftForm.selectMode === "team" && (
                  <div className="ss-staff-checklist" style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "8px", alignItems: "start" }}>
                    {availableTeams.map((team) => {
                      const isEmpty = team.members.length === 0;
                      const isSelected = isTeamFullySelected(team.name);
                      const hasAnySelected = team.members.some((s) =>
                        shiftForm.userIds.some((id) => Number(id) === Number(s.id))
                      );
                      const isExpanded = expandedTeam === team.name;
                      return (
                        <div
                          key={team.name}
                          className={`ss-staff-check-row ${isSelected ? "selected" : ""}`}
                          style={{
                            flexDirection: "column",
                            alignItems: "stretch",
                            gap: "8px",
                            ...(isEmpty ? { opacity: 0.6, cursor: "not-allowed" } : {}),
                          }}
                          onClick={() => {
                            if (!isEmpty) toggleTeamSelection(team.name);
                          }}
                        >
                          <div style={{ display: "flex", alignItems: "center", gap: "8px", width: "100%" }}>
                            <input
                              type="checkbox"
                              checked={isSelected}
                              disabled={isEmpty}
                              ref={(el) => {
                                if (el) el.indeterminate = !isSelected && hasAnySelected;
                              }}
                              onChange={() => {
                                if (!isEmpty) toggleTeamSelection(team.name);
                              }}
                              onClick={(e) => e.stopPropagation()}
                            />
                            <span style={{ fontWeight: 600, fontSize: "13px", color: "#191d17" }}>
                              {team.name}
                            </span>
                            <span style={{ fontSize: "12px", color: "#64748b" }}>
                              ({team.members.length})
                            </span>
                            <button
                              type="button"
                              aria-label={`Lihat anggota ${team.name}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                setExpandedTeam(isExpanded ? null : team.name);
                              }}
                              style={{
                                marginLeft: "auto",
                                border: "none",
                                background: "transparent",
                                color: "#475569",
                                cursor: "pointer",
                                fontSize: "13px",
                                fontWeight: 700,
                                padding: "2px 6px",
                                borderRadius: "6px",
                                transform: isExpanded ? "rotate(90deg)" : "none",
                                transition: "transform 0.15s ease",
                              }}
                            >
                              ›
                            </button>
                          </div>
                          {isExpanded && (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              style={{
                                borderTop: "1px solid #e2e8f0",
                                paddingTop: "6px",
                                display: "flex",
                                flexDirection: "column",
                                gap: "4px",
                              }}
                            >
                              {team.members.length > 0 ? team.members.map((m) => (
                                <div key={m.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: "12px", color: "#191d17" }}>
                                  <span>{m.fullName}</span>
                                  <span className="ss-role-chip">{m.role || "Staf"}</span>
                                </div>
                              )) : (
                                <span style={{ fontSize: "11.5px", color: "#64748b" }}>Belum ada anggota.</span>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {shiftErrors.userId && (
                  <span className="field-error" style={{ display: "block", marginTop: "6px" }}>
                    {shiftErrors.userId}
                  </span>
                )}
              </div>
            )}

            {conflictingStaffNames.length > 0 && scheduleMode === "manual" && (
              <div
                role="status"
                className="ss-conflict-banner"
                style={{
                  marginTop: "14px",
                  padding: "10px 14px",
                  borderRadius: "8px",
                  background: "#fef3c7",
                  border: "1px solid #fde68a",
                  color: "#92400e",
                  fontSize: "12.5px",
                  display: "flex",
                  alignItems: "center",
                  gap: "10px",
                }}
              >
                <span style={{ fontSize: "18px" }}></span>
                <div>
                  <strong>Notifikasi Jadwal Bersamaan:</strong> Staf berikut sudah memiliki jadwal shift pada tanggal {shiftForm.shiftDate}: <strong>{conflictingStaffNames.join(", ")}</strong>.
                </div>
              </div>
            )}

            {shiftModal === "create" && scheduleMode === "auto" && autoPreview.totalCount > 0 && (
              <p style={{ marginTop: "12px", marginBottom: 0, fontSize: "12.5px", color: "#475569" }}>
                Ringkasan: <strong>{autoPreview.activeCount} jadwal</strong> siap dibuat
                {(autoPreview.conflictCount > 0 || autoPreview.restSkipCount > 0 || autoPreview.weeklySkipCount > 0) && (
                  <>
                    {" "}· Dilewati:{" "}
                    {[
                      autoPreview.conflictCount > 0 ? `${autoPreview.conflictCount} bentrok` : null,
                      autoPreview.restSkipCount > 0 ? `${autoPreview.restSkipCount} kurang istirahat (<${autoForm.minRestHours}j)` : null,
                      autoPreview.weeklySkipCount > 0 ? `${autoPreview.weeklySkipCount} batas mingguan` : null,
                    ]
                      .filter(Boolean)
                      .join(", ")}
                  </>
                )}
              </p>
            )}

            {shiftErrors.submit && (
              <p role="alert" className="field-error" style={{ marginTop: "14px", padding: "8px 12px", background: "#fef2f2", borderRadius: "6px" }}>
                {shiftErrors.submit}
              </p>
            )}

            <div className="ss-actions" style={{ marginTop: "24px" }}>
              {shiftModal === "edit" && (
                <button
                  type="button"
                  className="dashboard-link ss-red"
                  style={{ marginRight: "auto", fontSize: "14px", fontWeight: 600, padding: "8px 0" }}
                  onClick={() => {
                    const target = shifts.find((s) => s.id === shiftForm.id) || shiftTarget;
                    if (target) {
                      setShiftTarget(target);
                      setShiftModal("delete");
                    }
                  }}
                >
                  Hapus Shift Ini
                </button>
              )}
              <button
                type="button"
                className="inbound-secondary"
                onClick={() => setShiftModal(null)}
              >
                Batal
              </button>
              <button className="inbound-primary">
                {shiftModal === "edit"
                  ? "Simpan Perubahan"
                  : scheduleMode === "auto"
                  ? `Generate Roster (${autoPreview.activeCount} Jadwal)`
                  : `Simpan Shift ${shiftForm.userIds.length > 0 ? `(${shiftForm.userIds.length} Staf)` : ""}`}
              </button>
            </div>
          </form>
        </StaffDialog>
      )}

      {/* MODAL KONFIRMASI HAPUS SHIFT */}
      {shiftModal === "delete" && shiftTarget && (
        <StaffDialog
          title="Hapus Shift Kerja"
          onClose={() => setShiftModal(null)}
        >
          <h2>Konfirmasi Hapus Shift</h2>
          <p className="ss-muted">
            Apakah Anda yakin ingin menghapus jadwal shift kerja ini dari database?
          </p>
          <div
            className="ss-inset"
            style={{ padding: "16px", marginBottom: "18px" }}
          >
            <strong>
              {shiftTarget.user_name || `Staf #${shiftTarget.user_id}`}
            </strong>
            <p style={{ margin: "4px 0 0", fontSize: "13px" }}>
              Tanggal: {managementDate(shiftTarget.shift_date, regional)} (
              {formatTime(shiftTarget.start_time)} –{" "}
              {formatTime(shiftTarget.end_time)})
            </p>
          </div>
          <div className="ss-actions">
            <button
              type="button"
              className="inbound-secondary"
              onClick={() => {
                setShiftModal("edit");
              }}
            >
              Batal
            </button>
            <button
              type="button"
              className="ss-danger"
              onClick={confirmDeleteShift}
            >
              Hapus Shift
            </button>
          </div>
        </StaffDialog>
      )}

      {/* ========================================================================= */}
      {/* MODAL: BUAT / EDIT ROLE                                                   */}
      {/* ========================================================================= */}
      {roleModal && (
        <StaffDialog
          title={editingRole ? "Edit Role Staf" : "Buat Role Staf Baru"}
          onClose={() => {
            setRoleModal(false);
            setEditingRole(null);
          }}
          wide={true}
        >
          <form onSubmit={saveRole} noValidate>
            <h2>{editingRole ? "Edit Role Staf" : "Buat Role Staf Baru"}</h2>
            <p className="ss-muted">
              {editingRole
                ? "Perbarui nama peran dan deskripsi tugas."
                : "Definisikan posisi operasional baru."}
            </p>

            <div className="ss-fields single">
              <label>
                Nama Role *
                <input
                  aria-label="Nama role"
                  placeholder="Contoh: Dok Supervisor, QC Inspector"
                  value={roleForm.name}
                  onChange={(e) => {
                    const raw = e.target.value;
                    if (raw.length > 20) {
                      setRoleForm({ ...roleForm, name: raw.slice(0, 20) });
                      setRoleErrors({ ...roleErrors, name: "Nama role maksimal 20 karakter." });
                    } else {
                      setRoleForm({ ...roleForm, name: raw });
                      setRoleErrors({ ...roleErrors, name: void 0 });
                    }
                  }}
                />
                {roleErrors.name && (
                  <span className="field-error">{roleErrors.name}</span>
                )}
              </label>

              <label>
                Deskripsi Tanggung Jawab *
                <textarea
                  aria-label="Deskripsi tanggung jawab role"
                  placeholder="Jelaskan ruang lingkup kerja dan tanggung jawab harian peran ini di gudang..."
                  rows={3}
                  value={roleForm.description}
                  onChange={(e) => {
                    setRoleForm({ ...roleForm, description: e.target.value });
                    setRoleErrors({ ...roleErrors, description: void 0 });
                  }}
                  maxLength={250}
                />
                {roleErrors.description && (
                  <span className="field-error">{roleErrors.description}</span>
                )}
              </label>

              <div>
                <label style={{ fontWeight: 600, fontSize: "13px", display: "block", marginBottom: "8px" }}>
                  Anggota Role ({(roleForm.memberIds || []).length} terpilih)
                </label>
                <div className="ss-staff-checklist" style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "8px" }}>
                  {staff.map((s) => {
                    const checked = (roleForm.memberIds || []).some((id) => Number(id) === Number(s.id));
                    const toggleMember = () => {
                      const cur = roleForm.memberIds || [];
                      setRoleForm({
                        ...roleForm,
                        memberIds: checked
                          ? cur.filter((id) => Number(id) !== Number(s.id))
                          : [...cur, s.id],
                      });
                    };
                    return (
                      <div
                        key={s.id}
                        className={`ss-staff-check-row ${checked ? "selected" : ""}`}
                        onClick={toggleMember}
                      >
                        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={toggleMember}
                            onClick={(e) => e.stopPropagation()}
                          />
                          <span style={{ fontWeight: 600, fontSize: "13px", color: "#191d17" }}>
                            {s.fullName}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="ss-actions" style={{ marginTop: "24px" }}>
              <button
                type="button"
                className="inbound-secondary"
                onClick={() => {
                  setRoleModal(false);
                  setEditingRole(null);
                }}
              >
                Batal
              </button>
              <button className="inbound-primary">
                {editingRole ? "Simpan Perubahan Role" : "Simpan Role Baru"}
              </button>
            </div>
          </form>
        </StaffDialog>
      )}

      {/* MODAL KONFIRMASI HAPUS ROLE */}
      {roleToDelete && (
        <StaffDialog
          title="Hapus Role Staf"
          onClose={() => setRoleToDelete(null)}
        >
          <h2>Konfirmasi Hapus Role</h2>
          <p className="ss-muted">
            Apakah Anda yakin ingin menghapus role ini dari sistem?
          </p>
          <div
            className="ss-inset"
            style={{ padding: "16px", marginBottom: "18px" }}
          >
            <strong>{roleToDelete.name}</strong>
            <p style={{ margin: "4px 0 0", fontSize: "13px", color: "var(--ss-muted)" }}>
              {roleToDelete.description}
            </p>
          </div>
          <p style={{ fontSize: "12px", color: "#dc2626", marginBottom: "16px", fontWeight: 600 }}>
            Peringatan: Staf yang saat ini terdaftar dengan role ini akan tetap memiliki akun, namun role tersebut tidak akan lagi tersedia di dropdown.
          </p>
          <div className="ss-actions">
            <button
              type="button"
              className="inbound-secondary"
              onClick={() => setRoleToDelete(null)}
            >
              Batal
            </button>
            <button
              type="button"
              className="ss-danger"
              onClick={confirmDeleteRole}
            >
              Hapus Role
            </button>
          </div>
        </StaffDialog>
      )}
      </div>
    </ManagementShell>
  );
}

export { StaffManagement as default };
