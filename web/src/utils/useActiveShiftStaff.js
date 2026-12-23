import { useEffect, useState } from "react";
import { shiftsApi, attendanceApi } from "./api.js";

// Staf yang sedang bertugas pada shift aktif (hadir hari ini, belum check-out).
// Jika tidak ada data shift/presensi yang cocok, kembali ke seluruh staf terdaftar.
export function useActiveShiftStaff(staffAccounts = []) {
  const [active, setActive] = useState([]);
  const key = staffAccounts.map((a) => a.id ?? a.fullName ?? a.name).join("|");

  useEffect(() => {
    let cancelled = false;
    Promise.all([shiftsApi.getAll(), attendanceApi.getAll()])
      .then(([shifts, attendances]) => {
        if (cancelled) return;
        const now = new Date();
        const hhmm = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
        const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

        const activeShift = (Array.isArray(shifts) ? shifts : []).find((s) => {
          if (s.is_active === false || s.is_active === 0) return false;
          const start = String(s.start_time || "").slice(0, 5);
          const end = String(s.end_time || "").slice(0, 5);
          if (!start || !end) return false;
          return end >= start ? hhmm >= start && hhmm <= end : hhmm >= start || hhmm <= end;
        });

        const activeWorkers = (Array.isArray(attendances) ? attendances : []).filter((a) => {
          const dateVal = String(a.date || a.check_in_time || a.created_at || "").slice(0, 10);
          const isToday = !dateVal || dateVal === todayStr;
          const isWorking = !a.check_out_time && String(a.status || "").toLowerCase() !== "absent";
          const matchesShift = !activeShift || !a.shift_id || String(a.shift_id) === String(activeShift.id);
          return isToday && isWorking && matchesShift;
        });

        const activeIds = new Set(activeWorkers.map((a) => String(a.user_id || "")));
        const activeNames = new Set(
          activeWorkers.map((a) => String(a.user_name || a.full_name || a.name || "").toLowerCase()).filter(Boolean)
        );

        const filtered = staffAccounts.filter((acc) => {
          const idMatch = acc.id && activeIds.has(String(acc.id));
          const name = String(acc.fullName || acc.name || "").toLowerCase();
          return idMatch || (name && activeNames.has(name));
        });
        setActive(filtered.length > 0 ? filtered : staffAccounts);
      })
      .catch(() => {
        if (!cancelled) setActive(staffAccounts);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return active.length > 0 ? active : staffAccounts;
}