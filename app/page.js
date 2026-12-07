"use client";

import { useState, useEffect, useMemo, useRef } from "react";
import fallbackItems from "../data/fallback_data.json";

const DEFAULT_LINES = ["PUA LINE", "MOTOR LINE", "PP LINE", "MCVT LINE", "FLEXY LINE", "DPS LINE", "TRF LINE"];
const DEFAULT_SIMPAN = ["WAREHOUSE", "RAK 4R", "Lemari Sliding Office"];
const DEFAULT_SUPPLIERS = ["PT Misumi Indonesia", "PT SMC Automation Indonesia", "PT Keyence Indonesia", "PT Mitsubishi Electric", "PT Fuji Electric Indonesia"];

const ROLE_DEFINITIONS = [
  {
    name: "Super Admin",
    badge: "bg-indigo-100 text-indigo-700",
    desc: "Akses penuh seluruh modul: kelola akun pengguna, reset password, hak akses, Backup & Restore database, Data Barang, Perusahaan (Supplier & Mesin/Line), transaksi masuk/keluar, dan cetak laporan.",
    perms: ["Dashboard", "Data Barang & Perusahaan", "Barang Masuk & Keluar", "Laporan & Print PDF/Excel", "Manajemen User & Backup/Restore"]
  },
  {
    name: "Admin Gudang",
    badge: "bg-emerald-100 text-emerald-700",
    desc: "Mengelola Data Barang, Perusahaan (Supplier & Mesin/Line), mencatat transaksi barang masuk & keluar, serta mencetak laporan (Print PDF / Export Excel & CSV).",
    perms: ["Dashboard", "Data Barang & Perusahaan", "Barang Masuk & Keluar", "Laporan & Print PDF/Excel"]
  },
  {
    name: "Teknisi Maintenance",
    badge: "bg-amber-100 text-amber-700",
    desc: "Mode lihat & cari saja (Read-Only): melihat stok sparepart dan mencari lokasi rak/Self ID tanpa akses ubah data atau transaksi.",
    perms: ["Dashboard (Lihat)", "Cari & Lihat Sparepart (Read-Only)"]
  }
];

const DEFAULT_USERS = [
  { id: "USR-1", name: "Super Admin", username: "superadmin", password: "Admin2026", role: "Super Admin", dept: "Maintenance Management" },
  { id: "USR-2", name: "Admin Gudang", username: "admingudang", password: "Admin2026", role: "Admin Gudang", dept: "Warehouse" },
  { id: "USR-3", name: "Teknisi Maintenance", username: "teknisi", password: "Admin2026", role: "Teknisi Maintenance", dept: "Maintenance Team" }
];

function calcItem(it) {
  const stock = Number(it.stockAkhir) || 0;
  const safety = Number(it.safetyStock) || 0;
  const price = Number(it.price) || 0;
  const balance = stock - safety;
  const judge = balance < 0 ? '■' : (balance === 0 ? '∆' : 'O');
  return { balance, judge, totalPrice: stock * price };
}

function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

function escHtml(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function parseCsvLine(line, delim) {
  const res = [];
  let cur = "", inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') { cur += '"'; i++; }
      else inQuotes = !inQuotes;
    } else if (ch === delim && !inQuotes) {
      res.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  res.push(cur.trim());
  return res;
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function InventoryApp() {
  const [page, setPage] = useState("dashboard");
  const [openDataBarang, setOpenDataBarang] = useState(true);
  const [openPerusahaan, setOpenPerusahaan] = useState(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [items, setItems] = useState(fallbackItems);
  const [trxIn, setTrxIn] = useState([]);
  const [trxOut, setTrxOut] = useState([]);
  const [users, setUsers] = useState(DEFAULT_USERS);
  const [masterRows, setMasterRows] = useState([]);
  const [newMasterVal, setNewMasterVal] = useState("");

  const [authUser, setAuthUser] = useState(null);
  const [loginUser, setLoginUser] = useState("superadmin");
  const [loginPass, setLoginPass] = useState("");
  const [loginError, setLoginError] = useState("");
  const [syncStatus, setSyncStatus] = useState("loading");
  const [toast, setToast] = useState(null);
  const [busy, setBusy] = useState(false);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [mfgFilter, setMfgFilter] = useState("ALL");
  const [perPage, setPerPage] = useState(25);
  const [curPage, setCurPage] = useState(1);
  const [dateStart, setDateStart] = useState("");
  const [dateEnd, setDateEnd] = useState("");

  const [partModal, setPartModal] = useState(null);
  const [trxModal, setTrxModal] = useState(null);
  const [userModal, setUserModal] = useState(null);
  const [csvModalOpen, setCsvModalOpen] = useState(false);
  const [csvMode, setCsvMode] = useState("append");

  const jsonRestoreRef = useRef(null);
  const csvImportRef = useRef(null);

  const isSuperAdmin = authUser?.role === "Super Admin";
  const isAdminGudang = authUser?.role === "Admin Gudang";
  const canManageWarehouse = isSuperAdmin || isAdminGudang;

  function notify(msg, type = "success") {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 4000);
  }

  async function fetchAll() {
    setSyncStatus("loading");
    try {
      const res = await fetch("/api/gas", { cache: "no-store" });
      const json = await res.json();
      if (json.status === "ok" && json.data) {
        setItems(json.data.items.length ? json.data.items : fallbackItems);
        setTrxIn(json.data.trxIn || []);
        setTrxOut(json.data.trxOut || []);
        if (json.data.users && json.data.users.length) {
          setUsers(json.data.users);
        }
        if (Array.isArray(json.data.masterRows)) {
          setMasterRows(json.data.masterRows);
        }
        setSyncStatus("connected");
      } else if (json.status === "fallback") {
        setSyncStatus("fallback");
      } else {
        setSyncStatus("error");
        notify(json.message || "Gagal memuat data Google Sheets", "error");
      }
    } catch (err) {
      setSyncStatus("error");
      notify("Koneksi ke API gagal: " + err.message, "error");
    }
  }

  useEffect(() => {
    fetchAll();
    try {
      const saved = sessionStorage.getItem("INV_AUTH_USER_V2");
      if (saved) setAuthUser(JSON.parse(saved));
    } catch {}
  }, []);

  function goPage(target) {
    setPage(target);
    setNewMasterVal("");
    setMobileMenuOpen(false);
  }

  function handleLogin(e) {
    e.preventDefault();
    const u = users.find(
      (x) => String(x.username).toLowerCase() === loginUser.trim().toLowerCase() && String(x.password || "Admin2026") === loginPass
    );
    if (!u) {
      setLoginError("Username atau password salah. Password awal: Admin2026");
      return;
    }
    setLoginError("");
    setAuthUser(u);
    goPage("dashboard");
    try { sessionStorage.setItem("INV_AUTH_USER_V2", JSON.stringify(u)); } catch {}
    notify(`Selamat datang, ${u.name} (${u.role})`);
  }

  function handleLogout() {
    setAuthUser(null);
    setLoginPass("");
    goPage("dashboard");
    try { sessionStorage.removeItem("INV_AUTH_USER_V2"); } catch {}
  }

  async function postGas(action, payload) {
    setBusy(true);
    try {
      const res = await fetch("/api/gas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, payload })
      });
      const json = await res.json();
      if (json.status === "ok") {
        await fetchAll();
        return { ok: true, json };
      }
      if (json.status === "fallback") return { ok: true, fallback: true };
      notify(json.message || "Gagal menyimpan ke Google Sheets", "error");
      return { ok: false };
    } catch (err) {
      notify("Error: " + err.message, "error");
      return { ok: false };
    } finally {
      setBusy(false);
    }
  }

  const masterLists = useMemo(() => {
    const buildList = (cat, partField, defaults = []) => {
      const map = new Map();
      masterRows.filter((r) => r.category === cat).forEach((r) => {
        const name = String(r.name || "").trim();
        if (name && name !== "-") map.set(name.toLowerCase(), { id: r.id, name, fromSheet: true });
      });
      items.forEach((it) => {
        const name = String(it[partField] || "").trim();
        if (name && name !== "-" && !map.has(name.toLowerCase())) {
          map.set(name.toLowerCase(), { id: null, name, fromSheet: false });
        }
      });
      defaults.forEach((d) => {
        if (!map.has(d.toLowerCase())) map.set(d.toLowerCase(), { id: null, name: d, fromSheet: false });
      });
      return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
    };

    return {
      mfg: buildList("mfg", "mfg", []),
      simpan: buildList("simpan", "simpan", DEFAULT_SIMPAN),
      supplier: buildList("supplier", "supplier", DEFAULT_SUPPLIERS),
      mesin: buildList("mesin", "mesin", DEFAULT_LINES)
    };
  }, [masterRows, items]);

  const mfgList = useMemo(() => masterLists.mfg.map((x) => x.name), [masterLists]);

  const stats = useMemo(() => {
    let totalStock = 0, aman = 0, min = 0, kurang = 0;
    const alertList = [];
    items.forEach((it) => {
      const { judge } = calcItem(it);
      totalStock += Number(it.stockAkhir) || 0;
      if (judge === "O") aman++;
      else if (judge === "∆") { min++; alertList.push(it); }
      else { kurang++; alertList.push(it); }
    });
    alertList.sort((a, b) => (Number(a.stockAkhir) || 0) - (Number(b.stockAkhir) || 0));
    return { totalStock, aman, min, kurang, alertList };
  }, [items]);

  const filteredParts = useMemo(() => {
    const q = search.toLowerCase();
    return items.filter((it) => {
      const { judge } = calcItem(it);
      if (statusFilter !== "ALL" && judge !== statusFilter) return false;
      if (mfgFilter !== "ALL" && it.mfg !== mfgFilter) return false;
      if (q) {
        const hay = `${it.rak} ${it.selfId} ${it.partName} ${it.type} ${it.mfg} ${it.mesin} ${it.noPartReg}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [items, search, statusFilter, mfgFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredParts.length / perPage));
  const pagedParts = filteredParts.slice((curPage - 1) * perPage, curPage * perPage);

  async function handleSavePart(e) {
    e.preventDefault();
    if (!canManageWarehouse) return;
    const fd = new FormData(e.target);
    const payload = {
      id: partModal.data?.id || `P2-${Date.now()}`,
      rak: fd.get("rak").trim(),
      selfId: fd.get("selfId").trim(),
      partName: fd.get("partName").trim(),
      type: fd.get("type").trim(),
      mfg: fd.get("mfg").trim(),
      mesin: fd.get("mesin").trim(),
      simpan: fd.get("simpan").trim() || "WAREHOUSE",
      fasilitas: fd.get("fasilitas"),
      stockAkhir: Number(fd.get("stockAkhir")) || 0,
      safetyStock: Number(fd.get("safetyStock")) || 0,
      remainder: fd.get("remainder") || "OK",
      price: Number(fd.get("price")) || 0,
      noPartReg: fd.get("noPartReg").trim(),
      supplier: fd.get("supplier").trim(),
      keterangan: fd.get("keterangan").trim()
    };
    const action = partModal.mode === "edit" ? "update_part" : "create_part";
    const r = await postGas(action, payload);
    if (r.ok) {
      if (r.fallback) {
        if (partModal.mode === "edit") setItems((prev) => prev.map((x) => (x.id === payload.id ? payload : x)));
        else setItems((prev) => [payload, ...prev]);
      }
      notify(partModal.mode === "edit" ? "Sparepart diperbarui." : "Sparepart ditambahkan.");
      setPartModal(null);
    }
  }

  async function handleDeletePart(it) {
    if (!canManageWarehouse) return;
    if (!confirm(`Hapus sparepart "${it.partName}"?`)) return;
    const r = await postGas("delete_part", { id: it.id });
    if (r.ok) {
      if (r.fallback) setItems((prev) => prev.filter((x) => x.id !== it.id));
      notify("Sparepart dihapus.", "warn");
    }
  }

  async function handleAddMaster(e, category) {
    e.preventDefault();
    if (!canManageWarehouse) return;
    const val = newMasterVal.trim();
    if (!val) return;
    const r = await postGas("add_master", { category, name: val });
    if (r.ok) {
      if (r.fallback) {
        setMasterRows((prev) => [...prev, { id: `MST-${Date.now()}`, category, name: val }]);
      }
      setNewMasterVal("");
      notify(`"${val}" berhasil ditambahkan.`);
    }
  }

  async function handleDeleteMaster(row) {
    if (!canManageWarehouse) return;
    if (!row.id) {
      notify("Item ini berasal otomatis dari data MASTER_PART / default bawaan.", "warn");
      return;
    }
    if (!confirm(`Hapus "${row.name}"?`)) return;
    const r = await postGas("delete_master", { id: row.id });
    if (r.ok) {
      if (r.fallback) setMasterRows((prev) => prev.filter((x) => x.id !== row.id));
      notify(`"${row.name}" dihapus.`, "warn");
    }
  }

  async function handleSaveTrx(e) {
    e.preventDefault();
    if (!canManageWarehouse) return;
    const isIn = trxModal === "in";
    const fd = new FormData(e.target);
    const rawPart = fd.get("partSearch").trim();
    const qty = Number(fd.get("qty")) || 0;
    const partner = fd.get("partner").trim();

    let item = items.find((it) => `${it.selfId || it.noPartReg || it.id} | ${it.partName} (${it.type || "-"})` === rawPart);
    if (!item) {
      const low = rawPart.toLowerCase();
      item = items.find((it) => (it.selfId && it.selfId.toLowerCase() === low) || it.partName.toLowerCase().includes(low));
    }
    if (!item) return notify("Sparepart tidak ditemukan. Pilih dari daftar saran.", "error");
    if (!isIn && Number(item.stockAkhir) < qty) return notify(`Stok tidak cukup (tersisa ${item.stockAkhir})`, "error");

    const kode = `${isIn ? "TRX-IN" : "TRX-OUT"}-${todayISO()}-${Math.floor(1000 + Math.random() * 9000)}`;
    const payload = {
      kode,
      tanggal: fd.get("tanggal"),
      partId: item.id,
      selfId: item.selfId || item.noPartReg || "",
      partName: item.partName,
      qty,
      supplier: isIn ? partner : "",
      tujuan: isIn ? "" : partner,
      user: authUser.name,
      catatan: fd.get("catatan").trim()
    };

    const r = await postGas(isIn ? "trx_in" : "trx_out", payload);
    if (r.ok) {
      if (r.fallback) {
        setItems((prev) => prev.map((x) => x.id === item.id ? { ...x, stockAkhir: isIn ? x.stockAkhir + qty : x.stockAkhir - qty } : x));
        const localRec = { ...payload, id: `${isIn ? "IN" : "OUT"}-${Date.now()}` };
        if (isIn) setTrxIn((p) => [localRec, ...p]);
        else setTrxOut((p) => [localRec, ...p]);
      }
      notify(`Transaksi ${kode} tersimpan.`);
      setTrxModal(null);
    }
  }

  async function handleDeleteTrx(type, trx) {
    if (!canManageWarehouse) return;
    if (!confirm(`Hapus transaksi ${trx.kode}? Stok akan dikembalikan.`)) return;
    const isIn = type === "in";
    const r = await postGas(isIn ? "delete_trx_in" : "delete_trx_out", { id: trx.id });
    if (r.ok) {
      if (r.fallback) {
        setItems((prev) => prev.map((x) => x.id === trx.partId ? { ...x, stockAkhir: isIn ? Math.max(0, x.stockAkhir - trx.qty) : x.stockAkhir + trx.qty } : x));
        if (isIn) setTrxIn((p) => p.filter((x) => x.id !== trx.id));
        else setTrxOut((p) => p.filter((x) => x.id !== trx.id));
      }
      notify("Transaksi dihapus & stok disesuaikan.", "warn");
    }
  }

  async function handleSaveUser(e) {
    e.preventDefault();
    if (!isSuperAdmin) return;
    const fd = new FormData(e.target);
    const payload = {
      id: userModal.data?.id || `USR-${Date.now()}`,
      name: fd.get("name").trim(),
      username: fd.get("username").trim(),
      password: fd.get("password").trim() || "Admin2026",
      role: fd.get("role"),
      dept: fd.get("dept").trim()
    };
    const action = userModal.mode === "edit" ? "update_user" : "create_user";
    const r = await postGas(action, payload);
    if (r.ok) {
      if (r.fallback) {
        if (userModal.mode === "edit") setUsers((prev) => prev.map((x) => (x.id === payload.id ? payload : x)));
        else setUsers((prev) => [...prev, payload]);
      }
      notify(userModal.mode === "edit" ? "Akun pengguna diperbarui." : "Akun pengguna ditambahkan.");
      setUserModal(null);
    }
  }

  async function handleDeleteUser(u) {
    if (!isSuperAdmin) return;
    if (u.id === authUser.id) return notify("Tidak dapat menghapus akun yang sedang login.", "error");
    if (!confirm(`Hapus akun "${u.name}" (${u.username})?`)) return;
    const r = await postGas("delete_user", { id: u.id });
    if (r.ok) {
      if (r.fallback) setUsers((prev) => prev.filter((x) => x.id !== u.id));
      notify("Akun pengguna dihapus.", "warn");
    }
  }

  // BACKUP & RESTORE + BULK CSV IMPORT
  function handleDownloadBackupJson() {
    const snapshot = {
      app: "INVENTORY 4R",
      exportedAt: new Date().toISOString(),
      items,
      trxIn,
      trxOut,
      users,
      masterRows
    };
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: "application/json" });
    triggerDownload(blob, `backup_inventory_v2_${todayISO()}.json`);
    notify("File backup JSON berhasil diunduh.");
  }

  function handleRestoreJsonFile(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const parsed = JSON.parse(reader.result);
        if (!parsed || !Array.isArray(parsed.items)) {
          notify("File bukan backup JSON yang valid.", "error");
          return;
        }
        if (!confirm(`Restore database berisi ${parsed.items.length} sparepart ke Google Sheets? Data saat ini akan diganti.`)) return;

        // Kompatibel dengan backup versi Offline (mfgs/suppliers/mesinList/simpanList) maupun Online (masterRows)
        let restoredMasterRows = Array.isArray(parsed.masterRows) ? parsed.masterRows : [];
        if (restoredMasterRows.length === 0) {
          const pushCat = (arr, cat) => (arr || []).forEach((v, i) => {
            if (v && v !== "-") restoredMasterRows.push({ id: `MST-${cat.toUpperCase()}-${i + 1}`, category: cat, name: String(v) });
          });
          pushCat(parsed.mfgs, "mfg");
          pushCat(parsed.simpanList, "simpan");
          pushCat(parsed.suppliers, "supplier");
          pushCat(parsed.mesinList, "mesin");
        }

        const restoredUsers = Array.isArray(parsed.users) && parsed.users.length > 0
          ? parsed.users.map((u, idx) => ({
              id: u.id ? String(u.id) : `USR-${idx + 1}`,
              name: u.name || "User",
              username: u.username || `user${idx + 1}`,
              password: u.password || "Admin2026",
              role: u.role || "Teknisi Maintenance",
              dept: u.dept || ""
            }))
          : users;

        const payload = {
          items: parsed.items,
          trxIn: Array.isArray(parsed.trxIn) ? parsed.trxIn : [],
          trxOut: Array.isArray(parsed.trxOut) ? parsed.trxOut : [],
          users: restoredUsers,
          masterRows: restoredMasterRows
        };

        const r = await postGas("restore_backup", payload);
        if (r.ok) {
          if (r.fallback) {
            setItems(payload.items);
            setTrxIn(payload.trxIn);
            setTrxOut(payload.trxOut);
            setUsers(payload.users);
            setMasterRows(payload.masterRows);
          }
          notify(`Database berhasil direstore (${payload.items.length} sparepart)!`);
        }
      } catch (err) {
        notify("Gagal membaca file backup JSON: " + err.message, "error");
      }
    };
    reader.readAsText(file);
  }

  function handleCsvImportFile(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      const text = String(reader.result || "").replace(/^\uFEFF/, "");
      const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
      if (lines.length < 2) return notify("File CSV kosong.", "error");

      const sampleLine = lines.find((l) => l.toUpperCase().includes("PART NAME")) || lines[0];
      const delim = sampleLine.split(";").length > sampleLine.split(",").length ? ";" : ",";
      let headerIdx = lines.findIndex((l) => l.toUpperCase().includes("PART NAME"));
      if (headerIdx === -1) headerIdx = 0;

      const headers = parseCsvLine(lines[headerIdx], delim).map((h) => h.toUpperCase());
      const colIdx = (names) => headers.findIndex((h) => names.some((n) => h.includes(n)));

      const iRak = colIdx(["RAK"]);
      const iSelf = colIdx(["SELF ID"]);
      const iName = colIdx(["PART NAME", "NAMA BARANG"]);
      const iType = colIdx(["TYPE", "MODEL"]);
      const iMfg = colIdx(["MFG", "MAKER"]);
      const iMesin = colIdx(["MESIN", "LINE"]);
      const iSimpan = colIdx(["SIMPAN", "LOKASI"]);
      const iFas = colIdx(["FASILITAS"]);
      const iStock = colIdx(["STOCK AKHIR", "STOK"]);
      const iSafety = colIdx(["SAFETY"]);
      const iRem = colIdx(["REMAINDER"]);
      const iPrice = colIdx(["PRICE", "HARGA"]);
      const iReg = colIdx(["REGRISTASI", "REGISTRASI", "NO. PART"]);
      const iSup = colIdx(["SUPPLIER"]);
      const iKet = colIdx(["KETERANGAN"]);

      if (iName === -1) return notify("Kolom 'PART NAME' tidak ditemukan pada CSV.", "error");

      const imported = [];
      const ts = Date.now();
      for (let r = headerIdx + 1; r < lines.length; r++) {
        const cols = parseCsvLine(lines[r], delim);
        const partName = cols[iName] || "";
        if (!partName) continue;
        imported.push({
          id: `P2-${ts}-${imported.length + 1}`,
          rak: iRak >= 0 ? (cols[iRak] || "") : "",
          selfId: iSelf >= 0 ? (cols[iSelf] || "") : "",
          partName,
          type: iType >= 0 ? (cols[iType] || "") : "",
          mfg: iMfg >= 0 ? (cols[iMfg] || "") : "",
          mesin: iMesin >= 0 ? (cols[iMesin] || "") : "",
          simpan: (iSimpan >= 0 && cols[iSimpan]) ? cols[iSimpan] : "WAREHOUSE",
          fasilitas: (iFas >= 0 && cols[iFas]) ? cols[iFas] : "FACILITY",
          stockAkhir: iStock >= 0 ? (Number(cols[iStock]) || 0) : 0,
          safetyStock: iSafety >= 0 ? (Number(cols[iSafety]) || 0) : 1,
          remainder: (iRem >= 0 && cols[iRem]) ? cols[iRem] : "OK",
          price: iPrice >= 0 ? (Number(cols[iPrice]) || 0) : 0,
          noPartReg: iReg >= 0 ? (cols[iReg] || "") : "",
          supplier: iSup >= 0 ? (cols[iSup] || "") : "",
          keterangan: iKet >= 0 ? (cols[iKet] || "") : "",
          created_at: todayISO()
        });
      }

      if (imported.length === 0) return notify("Tidak ada baris valid untuk diimpor.", "warn");
      const res = await postGas("bulk_import_parts", { mode: csvMode, items: imported });
      if (res.ok) {
        if (res.fallback) {
          setItems((prev) => (csvMode === "replace" ? imported : [...imported, ...prev]));
        }
        notify(`Berhasil mengimpor ${imported.length} sparepart (mode: ${csvMode})!`);
      }
    };
    reader.readAsText(file);
  }

  async function handleResetInitialMaster() {
    if (!confirm(`Reset sheet MASTER_PART kembali ke master awal (${fallbackItems.length} item)? Perubahan stok saat ini akan ditimpa.`)) return;
    const r = await postGas("bulk_import_parts", { mode: "replace", items: fallbackItems });
    if (r.ok) {
      if (r.fallback) setItems(fallbackItems);
      notify(`MASTER_PART berhasil direset ke ${fallbackItems.length} item awal.`, "warn");
    }
  }

  function exportCsv(useAll = false) {
    const src = useAll ? items : filteredParts;
    const headers = ["RAK/LEMARI","SELF ID","PART NAME","TYPE","MFG","MESIN","SIMPAN","FASILITAS/NON FAS.","STOCK AKHIR","SAFETY STOCK","BALANCE","JUDGE","REMAINDER","PRICE","TOTAL PRICE","NO. PART REGRISTASI","SUPPLIER","KETERANGAN"];
    const rows = [headers.join(",")];
    src.forEach((it) => {
      const { balance, judge, totalPrice } = calcItem(it);
      rows.push([it.rak, it.selfId, it.partName, it.type, it.mfg, it.mesin, it.simpan, it.fasilitas, it.stockAkhir, it.safetyStock, balance, judge, it.remainder, it.price, totalPrice, it.noPartReg, it.supplier, it.keterangan]
        .map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(","));
    });
    const blob = new Blob(["\uFEFF" + rows.join("\r\n")], { type: "text/csv;charset=utf-8;" });
    triggerDownload(blob, `master_sparepart_v2_${todayISO()}.csv`);
    notify("File CSV berhasil diunduh.");
  }

  function exportExcel(useAll = false) {
    const src = useAll ? items : filteredParts;
    let html = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel"><head><meta charset="UTF-8"></head><body><table border="1">`;
    html += `<tr style="background:#6777ef;color:#fff;font-weight:bold;"><th>No</th><th>RAK/LEMARI</th><th>SELF ID</th><th>PART NAME</th><th>TYPE</th><th>MFG</th><th>MESIN</th><th>SIMPAN</th><th>FASILITAS/NON FAS.</th><th>STOCK AKHIR</th><th>SAFETY STOCK</th><th>BALANCE</th><th>JUDGE</th><th>REMAINDER</th><th>PRICE</th><th>TOTAL PRICE</th><th>NO. PART REGRISTASI</th><th>SUPPLIER</th><th>KETERANGAN</th></tr>`;
    src.forEach((it, idx) => {
      const { balance, judge, totalPrice } = calcItem(it);
      html += `<tr><td>${idx + 1}</td><td>${escHtml(it.rak)}</td><td>${escHtml(it.selfId)}</td><td>${escHtml(it.partName)}</td><td>${escHtml(it.type)}</td><td>${escHtml(it.mfg)}</td><td>${escHtml(it.mesin)}</td><td>${escHtml(it.simpan)}</td><td>${escHtml(it.fasilitas)}</td><td>${it.stockAkhir}</td><td>${it.safetyStock}</td><td>${balance}</td><td>${escHtml(judge)}</td><td>${escHtml(it.remainder)}</td><td>${it.price}</td><td>${totalPrice}</td><td>${escHtml(it.noPartReg)}</td><td>${escHtml(it.supplier)}</td><td>${escHtml(it.keterangan)}</td></tr>`;
    });
    html += `</table></body></html>`;
    const blob = new Blob(["\uFEFF" + html], { type: "application/vnd.ms-excel;charset=utf-8;" });
    triggerDownload(blob, `Laporan_Stok_Sparepart_v2_${todayISO()}.xls`);
    notify("File Excel (.xls) berhasil diunduh.");
  }

  function JudgeBadge({ judge }) {
    if (judge === "■") return <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-red-100 text-red-700">■ KURANG</span>;
    if (judge === "∆") return <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-700">∆ MIN</span>;
    return <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-700">O AMAN</span>;
  }

  // LOGIN SCREEN
  if (!authUser) {
    return (
      <div className="min-h-screen bg-[#f4f6f9] flex items-center justify-center p-4">
        <div className="bg-white rounded-xl shadow-lg w-full max-w-md overflow-hidden border border-slate-100">
          <div className="bg-[#6777ef] text-white p-6 text-center">
            <h1 className="text-xl font-extrabold tracking-wider">INVENTORY SPAREPART 4R</h1>
            <p className="text-xs text-indigo-100 mt-1">Database Spare Part 4R (1.279 Item) — Google Sheets + Vercel</p>
          </div>
          <form onSubmit={handleLogin} className="p-6 space-y-4">
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">Username</label>
              <input
                type="text"
                value={loginUser}
                onChange={(e) => setLoginUser(e.target.value)}
                required
                placeholder="superadmin / admingudang / teknisi"
                className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm outline-none focus:border-[#6777ef]"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">Password</label>
              <input
                type="password"
                value={loginPass}
                onChange={(e) => setLoginPass(e.target.value)}
                required
                placeholder="Masukkan password..."
                className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm outline-none focus:border-[#6777ef]"
              />
            </div>
            {loginError && <div className="text-xs text-red-600 bg-red-50 border border-red-200 rounded p-2.5 font-medium">{loginError}</div>}
            <button type="submit" className="w-full bg-[#6777ef] hover:bg-[#4e5ed6] text-white font-bold py-2.5 rounded-md text-sm transition">
              Masuk ke Aplikasi
            </button>
            <div className="bg-slate-50 border border-slate-200 rounded-md p-3 text-[11px] text-slate-600 space-y-1">
              <div className="font-bold text-slate-700">Akun Bawaan (Password Awal: <code className="text-[#6777ef]">Admin2026</code>):</div>
              <div>&bull; <strong>superadmin</strong> &mdash; Super Admin (Kelola Akun, Role, Backup &amp; Penuh)</div>
              <div>&bull; <strong>admingudang</strong> &mdash; Admin Gudang (Data Barang, Perusahaan, Transaksi &amp; Print)</div>
              <div>&bull; <strong>teknisi</strong> &mdash; Teknisi (Hanya Lihat &amp; Cari Barang)</div>
            </div>
          </form>
        </div>
      </div>
    );
  }

  const isDataBarangActive = ["master-part", "master-mfg", "master-simpan"].includes(page);
  const isPerusahaanActive = ["master-supplier", "master-mesin"].includes(page);

  const simpleMasterConfig = {
    "master-mfg": { title: "Master MFG / Maker", category: "mfg", placeholder: "Nama Maker / Merk (contoh: Keyence, SMC, Misumi)", rows: masterLists.mfg },
    "master-simpan": { title: "Master Lokasi Simpan", category: "simpan", placeholder: "Nama Lokasi (contoh: WAREHOUSE, RAK 4R, Lemari Sliding Office)", rows: masterLists.simpan },
    "master-supplier": { title: "Master Supplier", category: "supplier", placeholder: "Nama Perusahaan Supplier", rows: masterLists.supplier },
    "master-mesin": { title: "Master Mesin / Line Tujuan", category: "mesin", placeholder: "Nama Mesin / Production Line (contoh: MCVT LINE, PUA LINE)", rows: masterLists.mesin }
  }[page];

  return (
    <div className="min-h-screen flex">
      {mobileMenuOpen && <div onClick={() => setMobileMenuOpen(false)} className="fixed inset-0 bg-black/40 z-30 md:hidden no-print" />}

      {/* SIDEBAR — SAMA PERSIS DENGAN VERSI OFFLINE */}
      <aside className={`w-60 bg-white shadow-sm border-r border-slate-100 fixed inset-y-0 left-0 z-40 no-print flex flex-col transition-transform duration-200 ${mobileMenuOpen ? "translate-x-0" : "-translate-x-full md:translate-x-0"}`}>
        <div className="h-16 flex items-center justify-center font-extrabold tracking-widest text-sm text-[#191d21] border-b border-slate-100 px-3 text-center">
          INVENTORY SPAREPART 4R
        </div>
        <nav className="py-3 space-y-0.5 flex-1 overflow-y-auto text-[13.5px]">
          <button
            onClick={() => goPage("dashboard")}
            className={`w-full flex items-center gap-3 px-5 py-2.5 text-left font-medium border-l-[3px] ${page==="dashboard"?"bg-[#f0f2ff] text-[#6777ef] font-semibold border-[#6777ef]":"text-[#6c757d] border-transparent hover:bg-slate-50 hover:text-[#6777ef]"}`}
          >
            <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 2c-5 5-7 8.5-7 12a7 7 0 0 0 14 0c0-3.5-2-7-7-12z"/></svg>
            <span>Dashboard</span>
          </button>

          <div className="pt-4 pb-1.5 px-5 text-[10px] font-bold uppercase tracking-widest text-[#a1a8ae]">DATA MASTER</div>

          {/* DATA BARANG */}
          <div>
            <button
              onClick={() => { if (!canManageWarehouse) goPage("master-part"); else setOpenDataBarang(!openDataBarang); }}
              className={`w-full flex items-center gap-3 px-5 py-2.5 text-left font-medium border-l-[3px] ${isDataBarangActive?"bg-[#f0f2ff] text-[#6777ef] font-semibold border-[#6777ef]":"text-[#6c757d] border-transparent hover:bg-slate-50 hover:text-[#6777ef]"}`}
            >
              <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>
              <span>{canManageWarehouse ? "Data Barang" : "Cari Barang"}</span>
              {canManageWarehouse && <span className={`ml-auto text-[10px] transition-transform ${openDataBarang ? "rotate-90" : ""}`}>&#9656;</span>}
            </button>
            {canManageWarehouse && openDataBarang && (
              <div className="bg-[#fafbfe] py-1 space-y-0.5 text-[13px]">
                <button onClick={() => goPage("master-part")} className={`w-full flex items-center pl-11 pr-4 py-2 text-left ${page==="master-part"?"text-[#6777ef] font-semibold":"text-[#6c757d] hover:text-[#6777ef]"}`}>
                  <span className={`w-1.5 h-1.5 rounded-full mr-2.5 ${page==="master-part"?"bg-[#6777ef]":"bg-slate-300"}`} />
                  <span>Nama Barang / Sparepart</span>
                </button>
                <button onClick={() => goPage("master-mfg")} className={`w-full flex items-center pl-11 pr-4 py-2 text-left ${page==="master-mfg"?"text-[#6777ef] font-semibold":"text-[#6c757d] hover:text-[#6777ef]"}`}>
                  <span className={`w-1.5 h-1.5 rounded-full mr-2.5 ${page==="master-mfg"?"bg-[#6777ef]":"bg-slate-300"}`} />
                  <span>MFG / Maker</span>
                </button>
                <button onClick={() => goPage("master-simpan")} className={`w-full flex items-center pl-11 pr-4 py-2 text-left ${page==="master-simpan"?"text-[#6777ef] font-semibold":"text-[#6c757d] hover:text-[#6777ef]"}`}>
                  <span className={`w-1.5 h-1.5 rounded-full mr-2.5 ${page==="master-simpan"?"bg-[#6777ef]":"bg-slate-300"}`} />
                  <span>Lokasi Simpan</span>
                </button>
              </div>
            )}
          </div>

          {/* PERUSAHAAN */}
          {canManageWarehouse && (
            <div>
              <button
                onClick={() => setOpenPerusahaan(!openPerusahaan)}
                className={`w-full flex items-center gap-3 px-5 py-2.5 text-left font-medium border-l-[3px] ${isPerusahaanActive?"bg-[#f0f2ff] text-[#6777ef] font-semibold border-[#6777ef]":"text-[#6c757d] border-transparent hover:bg-slate-50 hover:text-[#6777ef]"}`}
              >
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18"/><path d="M13 8h4"/><path d="M13 12h4"/><path d="M13 16h4"/></svg>
                <span>Perusahaan</span>
                <span className={`ml-auto text-[10px] transition-transform ${openPerusahaan ? "rotate-90" : ""}`}>&#9656;</span>
              </button>
              {openPerusahaan && (
                <div className="bg-[#fafbfe] py-1 space-y-0.5 text-[13px]">
                  <button onClick={() => goPage("master-supplier")} className={`w-full flex items-center pl-11 pr-4 py-2 text-left ${page==="master-supplier"?"text-[#6777ef] font-semibold":"text-[#6c757d] hover:text-[#6777ef]"}`}>
                    <span className={`w-1.5 h-1.5 rounded-full mr-2.5 ${page==="master-supplier"?"bg-[#6777ef]":"bg-slate-300"}`} />
                    <span>Supplier</span>
                  </button>
                  <button onClick={() => goPage("master-mesin")} className={`w-full flex items-center pl-11 pr-4 py-2 text-left ${page==="master-mesin"?"text-[#6777ef] font-semibold":"text-[#6c757d] hover:text-[#6777ef]"}`}>
                    <span className={`w-1.5 h-1.5 rounded-full mr-2.5 ${page==="master-mesin"?"bg-[#6777ef]":"bg-slate-300"}`} />
                    <span>Mesin / Line Tujuan</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {canManageWarehouse && (
            <>
              <div className="pt-4 pb-1.5 px-5 text-[10px] font-bold uppercase tracking-widest text-[#a1a8ae]">TRANSAKSI</div>
              <button onClick={() => goPage("barang-masuk")} className={`w-full flex items-center gap-3 px-5 py-2.5 text-left font-medium border-l-[3px] ${page==="barang-masuk"?"bg-[#f0f2ff] text-[#6777ef] font-semibold border-[#6777ef]":"text-[#6c757d] border-transparent hover:bg-slate-50 hover:text-[#6777ef]"}`}>
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg>
                <span>Barang Masuk</span>
              </button>
              <button onClick={() => goPage("barang-keluar")} className={`w-full flex items-center gap-3 px-5 py-2.5 text-left font-medium border-l-[3px] ${page==="barang-keluar"?"bg-[#f0f2ff] text-[#6777ef] font-semibold border-[#6777ef]":"text-[#6c757d] border-transparent hover:bg-slate-50 hover:text-[#6777ef]"}`}>
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>
                <span>Barang Keluar</span>
              </button>

              <div className="pt-4 pb-1.5 px-5 text-[10px] font-bold uppercase tracking-widest text-[#a1a8ae]">LAPORAN</div>
              <button onClick={() => goPage("laporan-stok")} className={`w-full flex items-center gap-3 px-5 py-2.5 text-left font-medium border-l-[3px] ${page==="laporan-stok"?"bg-[#f0f2ff] text-[#6777ef] font-semibold border-[#6777ef]":"text-[#6c757d] border-transparent hover:bg-slate-50 hover:text-[#6777ef]"}`}>
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>
                <span>Stok</span>
              </button>
              <button onClick={() => goPage("laporan-masuk")} className={`w-full flex items-center gap-3 px-5 py-2.5 text-left font-medium border-l-[3px] ${page==="laporan-masuk"?"bg-[#f0f2ff] text-[#6777ef] font-semibold border-[#6777ef]":"text-[#6c757d] border-transparent hover:bg-slate-50 hover:text-[#6777ef]"}`}>
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><polyline points="12 18 12 12"/><polyline points="9 15 12 12 15 15"/></svg>
                <span>Barang Masuk</span>
              </button>
              <button onClick={() => goPage("laporan-keluar")} className={`w-full flex items-center gap-3 px-5 py-2.5 text-left font-medium border-l-[3px] ${page==="laporan-keluar"?"bg-[#f0f2ff] text-[#6777ef] font-semibold border-[#6777ef]":"text-[#6c757d] border-transparent hover:bg-slate-50 hover:text-[#6777ef]"}`}>
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><polyline points="12 12 12 18"/><polyline points="9 15 12 18 15 15"/></svg>
                <span>Barang Keluar</span>
              </button>
            </>
          )}

          {/* MANAJEMEN USER & DATA (SAMA PERSIS DENGAN VERSI OFFLINE) */}
          {isSuperAdmin && (
            <>
              <div className="pt-4 pb-1.5 px-5 text-[10px] font-bold uppercase tracking-widest text-[#a1a8ae]">MANAJEMEN USER &amp; DATA</div>
              <button onClick={() => goPage("users")} className={`w-full flex items-center gap-3 px-5 py-2.5 text-left font-medium border-l-[3px] ${page==="users"?"bg-[#f0f2ff] text-[#6777ef] font-semibold border-[#6777ef]":"text-[#6c757d] border-transparent hover:bg-slate-50 hover:text-[#6777ef]"}`}>
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
                <span>Data Pengguna</span>
              </button>
              <button onClick={() => goPage("roles")} className={`w-full flex items-center gap-3 px-5 py-2.5 text-left font-medium border-l-[3px] ${page==="roles"?"bg-[#f0f2ff] text-[#6777ef] font-semibold border-[#6777ef]":"text-[#6c757d] border-transparent hover:bg-slate-50 hover:text-[#6777ef]"}`}>
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
                <span>Hak Akses / Role</span>
              </button>
              <button onClick={() => goPage("backup")} className={`w-full flex items-center gap-3 px-5 py-2.5 text-left font-medium border-l-[3px] ${page==="backup"?"bg-[#f0f2ff] text-[#6777ef] font-semibold border-[#6777ef]":"text-[#6c757d] border-transparent hover:bg-slate-50 hover:text-[#6777ef]"}`}>
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                <span>Backup &amp; Restore</span>
              </button>
            </>
          )}
        </nav>
      </aside>

      {/* MAIN AREA */}
      <div className="flex-1 md:ml-60 flex flex-col min-h-screen w-full">
        <header className="h-16 bg-[#6777ef] text-white px-5 flex items-center justify-between sticky top-0 z-20 shadow-sm no-print">
          <div className="flex items-center gap-3">
            <button onClick={() => setMobileMenuOpen(!mobileMenuOpen)} className="md:hidden p-1.5 rounded hover:bg-white/15" title="Menu">
              <svg className="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></svg>
            </button>
            <input
              type="text"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setCurPage(1); if (page === "dashboard") goPage("master-part"); }}
              placeholder="Cari Self ID, Part Name, Type..."
              className="bg-white text-slate-800 rounded px-3 py-1.5 text-sm w-44 sm:w-72 outline-none"
            />
            <span className={`hidden lg:inline-block text-xs px-2.5 py-1 rounded-full font-semibold ${syncStatus==="connected"?"bg-emerald-500/90":syncStatus==="fallback"?"bg-amber-500/90":"bg-white/20"}`}>
              {syncStatus === "connected" ? "Google Sheets Aktif" : syncStatus === "fallback" ? "Mode Demo Lokal" : syncStatus === "loading" ? "Menyinkronkan..." : "Error GAS"}
            </span>
          </div>
          <div className="flex items-center gap-2.5">
            <button onClick={fetchAll} className="text-xs bg-white/15 hover:bg-white/25 px-2.5 py-1.5 rounded font-semibold">Refresh</button>
            <div className="text-right hidden sm:block leading-tight">
              <div className="text-xs font-bold">{authUser.name}</div>
              <div className="text-[10px] text-indigo-100">{authUser.role}</div>
            </div>
            <button onClick={handleLogout} className="text-xs bg-red-500 hover:bg-red-600 px-3 py-1.5 rounded font-semibold">Logout</button>
          </div>
        </header>

        <main className="p-5 flex-1 space-y-5">
          {/* DASHBOARD */}
          {page === "dashboard" && (
            <>
              <div className="bg-white rounded-md p-4 shadow-sm flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="text-xl font-bold">INVENTORY SPAREPART 4R</h1>
                  <p className="text-xs text-slate-500">Login sebagai <strong>{authUser.name}</strong> ({authUser.role})</p>
                </div>
                {canManageWarehouse && (
                  <div className="flex gap-2">
                    <button onClick={() => setTrxModal("in")} className="bg-[#6777ef] hover:bg-[#4e5ed6] text-white px-3 py-1.5 rounded text-xs font-semibold">+ Barang Masuk</button>
                    <button onClick={() => setTrxModal("out")} className="bg-[#ffa426] hover:bg-[#e68a0c] text-white px-3 py-1.5 rounded text-xs font-semibold">- Barang Keluar</button>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white p-4 rounded-md shadow-sm flex items-center gap-4">
                  <div className="w-14 h-14 rounded bg-[#6777ef] text-white flex items-center justify-center font-bold text-lg">SP</div>
                  <div>
                    <div className="text-xs text-slate-400">Semua Barang</div>
                    <div className="text-2xl font-bold">{items.length.toLocaleString("id-ID")}</div>
                    <div className="text-[11px] text-slate-500">Total fisik: {stats.totalStock.toLocaleString("id-ID")}</div>
                  </div>
                </div>
                <div className="bg-white p-4 rounded-md shadow-sm flex items-center gap-4">
                  <div className="w-14 h-14 rounded bg-[#47c363] text-white flex items-center justify-center font-bold text-lg">O</div>
                  <div>
                    <div className="text-xs text-slate-400">Status Aman (O)</div>
                    <div className="text-2xl font-bold">{stats.aman.toLocaleString("id-ID")}</div>
                    <div className="text-[11px] text-slate-500">Stok di atas safety</div>
                  </div>
                </div>
                <div className="bg-white p-4 rounded-md shadow-sm flex items-center gap-4">
                  <div className="w-14 h-14 rounded bg-[#ffa426] text-white flex items-center justify-center font-bold text-lg">∆</div>
                  <div>
                    <div className="text-xs text-slate-400">Batas Minimum (∆)</div>
                    <div className="text-2xl font-bold">{stats.min.toLocaleString("id-ID")}</div>
                    <div className="text-[11px] text-slate-500">Perlu monitoring</div>
                  </div>
                </div>
                <div className="bg-white p-4 rounded-md shadow-sm flex items-center gap-4">
                  <div className="w-14 h-14 rounded bg-[#fc544b] text-white flex items-center justify-center font-bold text-lg">■</div>
                  <div>
                    <div className="text-xs text-slate-400">■ KURANG</div>
                    <div className="text-2xl font-bold">{stats.kurang.toLocaleString("id-ID")}</div>
                    <div className="text-[11px] text-slate-500">Segera reorder</div>
                  </div>
                </div>
              </div>

              <div className="bg-white rounded-md shadow-sm overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
                  <h2 className="font-bold text-sm">Stok Mencapai Batas Minimum / Kurang ({stats.alertList.length} item)</h2>
                  <button onClick={() => { setStatusFilter("■"); goPage("master-part"); }} className="text-xs text-[#6777ef] font-semibold hover:underline">Lihat di Master &rarr;</button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-500 border-b">
                      <tr>
                        <th className="p-3">Self ID</th>
                        <th className="p-3">Part Name &amp; Type</th>
                        <th className="p-3">MFG</th>
                        <th className="p-3 text-center">Stok</th>
                        <th className="p-3 text-center">Safety</th>
                        <th className="p-3 text-center">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {stats.alertList.slice(0, 10).map((it) => {
                        const { judge } = calcItem(it);
                        return (
                          <tr key={it.id} className="hover:bg-slate-50">
                            <td className="p-3 font-bold">{it.selfId || it.noPartReg || "-"}</td>
                            <td className="p-3"><div className="font-semibold">{it.partName}</div><div className="text-slate-400">{it.type}</div></td>
                            <td className="p-3">{it.mfg || "-"}</td>
                            <td className="p-3 text-center font-bold">{it.stockAkhir}</td>
                            <td className="p-3 text-center">{it.safetyStock}</td>
                            <td className="p-3 text-center"><JudgeBadge judge={judge} /></td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}

          {/* SIMPLE MASTERS: MFG, LOKASI SIMPAN, SUPPLIER, MESIN / LINE TUJUAN */}
          {canManageWarehouse && simpleMasterConfig && (
            <div className="bg-white rounded-md shadow-sm p-5 space-y-4">
              <div>
                <h1 className="text-lg font-bold">{simpleMasterConfig.title}</h1>
                <p className="text-xs text-slate-500">Daftar ini otomatis muncul sebagai pilihan di form Sparepart &amp; Transaksi.</p>
              </div>
              <form onSubmit={(e) => handleAddMaster(e, simpleMasterConfig.category)} className="flex flex-wrap gap-3 items-end">
                <div className="flex-1 min-w-[240px]">
                  <label className="block text-xs font-semibold mb-1">Tambah Data Baru</label>
                  <input
                    type="text"
                    required
                    value={newMasterVal}
                    onChange={(e) => setNewMasterVal(e.target.value)}
                    placeholder={simpleMasterConfig.placeholder}
                    className="w-full border rounded px-3 py-2 text-xs outline-none focus:border-[#6777ef]"
                  />
                </div>
                <button disabled={busy} type="submit" className="bg-[#6777ef] hover:bg-[#4e5ed6] text-white px-4 py-2 rounded text-xs font-semibold">
                  {busy ? "Menyimpan..." : "+ Tambah"}
                </button>
              </form>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 border-b">
                    <tr>
                      <th className="p-2.5 w-14">No</th>
                      <th className="p-2.5">Nama</th>
                      <th className="p-2.5 w-36">Sumber</th>
                      <th className="p-2.5 w-28 text-center">Opsi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {simpleMasterConfig.rows.length === 0 ? (
                      <tr><td colSpan={4} className="p-4 text-center text-slate-400">Belum ada data.</td></tr>
                    ) : simpleMasterConfig.rows.map((row, idx) => (
                      <tr key={row.name + idx} className="hover:bg-slate-50">
                        <td className="p-2.5">{idx + 1}</td>
                        <td className="p-2.5 font-bold">{row.name}</td>
                        <td className="p-2.5">
                          {row.fromSheet
                            ? <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[11px] font-semibold">Master Sheet</span>
                            : <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 text-[11px]">Bawaan / Part</span>}
                        </td>
                        <td className="p-2.5 text-center">
                          {row.fromSheet ? (
                            <button onClick={() => handleDeleteMaster(row)} className="bg-[#fc544b] text-white px-2.5 py-1 rounded text-[11px]">Hapus</button>
                          ) : (
                            <span className="text-[11px] text-slate-400">-</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* MASTER SPAREPART & LAPORAN STOK */}
          {(page === "master-part" || (page === "laporan-stok" && canManageWarehouse)) && (
            <div className="bg-white rounded-md shadow-sm p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h1 className="text-lg font-bold">{page === "laporan-stok" ? "Laporan Stok Sparepart" : canManageWarehouse ? "Data Master Sparepart" : "Pencarian & Lihat Stok Sparepart (Read-Only)"}</h1>
                {canManageWarehouse && (
                  <div className="flex flex-wrap gap-2 no-print">
                    {page === "master-part" && <button onClick={() => setPartModal({ mode: "add", data: {} })} className="bg-[#6777ef] text-white px-3 py-1.5 rounded text-xs font-semibold">+ Tambah Part</button>}
                    {page === "master-part" && isSuperAdmin && <button onClick={() => setCsvModalOpen(true)} className="bg-emerald-600 text-white px-3 py-1.5 rounded text-xs font-semibold">Import CSV</button>}
                    <button onClick={() => exportExcel(false)} className="bg-[#47c363] text-white px-3 py-1.5 rounded text-xs font-semibold">Export Excel (.xls)</button>
                    <button onClick={() => exportCsv(false)} className="bg-slate-200 text-slate-700 px-3 py-1.5 rounded text-xs font-semibold">Export CSV</button>
                    <button onClick={() => window.print()} className="bg-[#fc544b] text-white px-3 py-1.5 rounded text-xs font-semibold">Print PDF</button>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap gap-3 no-print">
                <select value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setCurPage(1); }} className="border rounded px-3 py-1.5 text-xs">
                  <option value="ALL">Semua Status</option>
                  <option value="O">O — Aman</option>
                  <option value="∆">∆ — Batas Minimum</option>
                  <option value="■">■ KURANG</option>
                </select>
                <select value={mfgFilter} onChange={(e) => { setMfgFilter(e.target.value); setCurPage(1); }} className="border rounded px-3 py-1.5 text-xs max-w-[200px]">
                  <option value="ALL">Semua MFG ({mfgList.length})</option>
                  {mfgList.map((m) => <option key={m} value={m}>{m}</option>)}
                </select>
                <select value={perPage} onChange={(e) => { setPerPage(Number(e.target.value)); setCurPage(1); }} className="border rounded px-3 py-1.5 text-xs">
                  <option value={25}>25 / hal</option>
                  <option value={50}>50 / hal</option>
                  <option value={100}>100 / hal</option>
                  <option value={5000}>Semua</option>
                </select>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 border-b">
                    <tr>
                      <th className="p-2.5">Self ID / Rak</th>
                      <th className="p-2.5">Part Name &amp; Type</th>
                      <th className="p-2.5">MFG</th>
                      <th className="p-2.5">Mesin / Simpan</th>
                      <th className="p-2.5 text-center">Stok</th>
                      <th className="p-2.5 text-center">Safety</th>
                      <th className="p-2.5 text-center">Bal</th>
                      <th className="p-2.5 text-center">Judge</th>
                      {page === "master-part" && canManageWarehouse && <th className="p-2.5 text-center no-print">Opsi</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {pagedParts.map((it) => {
                      const { balance, judge } = calcItem(it);
                      return (
                        <tr key={it.id} className="hover:bg-slate-50">
                          <td className="p-2.5 font-bold">{it.selfId || it.noPartReg || "-"} <div className="text-[10px] font-normal text-slate-400">Rak: {it.rak || "-"}</div></td>
                          <td className="p-2.5"><div className="font-semibold">{it.partName}</div><div className="text-slate-400">{it.type}</div></td>
                          <td className="p-2.5">{it.mfg || "-"}</td>
                          <td className="p-2.5">{it.mesin || "-"} <span className="text-slate-400">({it.simpan || "-"})</span></td>
                          <td className="p-2.5 text-center font-bold">{it.stockAkhir}</td>
                          <td className="p-2.5 text-center">{it.safetyStock}</td>
                          <td className="p-2.5 text-center font-bold">{balance}</td>
                          <td className="p-2.5 text-center"><JudgeBadge judge={judge} /></td>
                          {page === "master-part" && canManageWarehouse && (
                            <td className="p-2.5 text-center space-x-1 no-print whitespace-nowrap">
                              <button onClick={() => setPartModal({ mode: "edit", data: it })} className="bg-[#6777ef] text-white px-2 py-1 rounded text-[11px]">Edit</button>
                              <button onClick={() => handleDeletePart(it)} className="bg-[#fc544b] text-white px-2 py-1 rounded text-[11px]">Hapus</button>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="flex items-center justify-between text-xs text-slate-500 pt-2 no-print">
                <span>Menampilkan {pagedParts.length} dari {filteredParts.length} item</span>
                <div className="flex items-center gap-2">
                  <button disabled={curPage <= 1} onClick={() => setCurPage((p) => p - 1)} className="px-2.5 py-1 border rounded disabled:opacity-40">Prev</button>
                  <span>Hal {curPage} / {totalPages}</span>
                  <button disabled={curPage >= totalPages} onClick={() => setCurPage((p) => p + 1)} className="px-2.5 py-1 border rounded disabled:opacity-40">Next</button>
                </div>
              </div>
            </div>
          )}

          {/* TRANSAKSI & LAPORAN MASUK / KELUAR */}
          {canManageWarehouse && (page === "barang-masuk" || page === "barang-keluar" || page === "laporan-masuk" || page === "laporan-keluar") && (() => {
            const isIn = page.includes("masuk");
            const isLap = page.includes("laporan");
            const list = (isIn ? trxIn : trxOut).filter((t) => {
              if (isLap && dateStart && t.tanggal < dateStart) return false;
              if (isLap && dateEnd && t.tanggal > dateEnd) return false;
              return true;
            });
            return (
              <div className="bg-white rounded-md shadow-sm p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h1 className="text-lg font-bold">{isLap ? "Laporan " : ""}{isIn ? "Barang Masuk" : "Barang Keluar"}</h1>
                  <div className="flex gap-2 no-print">
                    {!isLap && <button onClick={() => setTrxModal(isIn ? "in" : "out")} className="bg-[#6777ef] text-white px-3 py-1.5 rounded text-xs font-semibold">+ {isIn ? "Barang Masuk" : "Barang Keluar"}</button>}
                    <button onClick={() => window.print()} className="bg-[#fc544b] text-white px-3 py-1.5 rounded text-xs font-semibold">Print PDF</button>
                  </div>
                </div>
                {isLap && (
                  <div className="flex flex-wrap gap-3 items-end no-print">
                    <div><label className="block text-xs font-semibold mb-1">Tanggal Mulai</label><input type="date" value={dateStart} onChange={(e) => setDateStart(e.target.value)} className="border rounded px-2.5 py-1.5 text-xs" /></div>
                    <div><label className="block text-xs font-semibold mb-1">Tanggal Selesai</label><input type="date" value={dateEnd} onChange={(e) => setDateEnd(e.target.value)} className="border rounded px-2.5 py-1.5 text-xs" /></div>
                    <button onClick={() => { setDateStart(""); setDateEnd(""); }} className="bg-slate-200 px-3 py-1.5 rounded text-xs font-semibold">Reset</button>
                  </div>
                )}
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-500 border-b">
                      <tr>
                        <th className="p-2.5">Kode</th>
                        <th className="p-2.5">Tanggal</th>
                        <th className="p-2.5">Sparepart</th>
                        <th className="p-2.5 text-center">Qty</th>
                        <th className="p-2.5">{isIn ? "Supplier" : "Mesin / Line Tujuan"}</th>
                        <th className="p-2.5">PIC</th>
                        {!isLap && <th className="p-2.5 text-center no-print">Opsi</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {list.length === 0 ? (
                        <tr><td colSpan={7} className="p-5 text-center text-slate-400">Belum ada data transaksi.</td></tr>
                      ) : list.map((t) => (
                        <tr key={t.id} className="hover:bg-slate-50">
                          <td className="p-2.5 font-bold text-[#6777ef]">{t.kode}</td>
                          <td className="p-2.5">{t.tanggal}</td>
                          <td className="p-2.5"><div className="font-semibold">{t.partName}</div><div className="text-slate-400">{t.selfId}</div></td>
                          <td className="p-2.5 text-center font-bold">{isIn ? "+" : "-"}{t.qty}</td>
                          <td className="p-2.5">{isIn ? t.supplier : t.tujuan}</td>
                          <td className="p-2.5">{t.user}</td>
                          {!isLap && <td className="p-2.5 text-center no-print"><button onClick={() => handleDeleteTrx(isIn ? "in" : "out", t)} className="bg-[#fc544b] text-white px-2 py-1 rounded text-[11px]">Hapus</button></td>}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })()}

          {/* SUPER ADMIN: DATA PENGGUNA */}
          {isSuperAdmin && page === "users" && (
            <div className="bg-white rounded-md shadow-sm p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="text-lg font-bold">Manajemen Akun Pengguna</h1>
                  <p className="text-xs text-slate-500">Tambah, ubah role, atau reset password akun (Password awal: <code>Admin2026</code>).</p>
                </div>
                <button onClick={() => setUserModal({ mode: "add", data: { password: "Admin2026", role: "Teknisi Maintenance" } })} className="bg-[#6777ef] text-white px-3 py-1.5 rounded text-xs font-semibold">+ Tambah Pengguna</button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 border-b">
                    <tr>
                      <th className="p-2.5">No</th>
                      <th className="p-2.5">Nama Lengkap</th>
                      <th className="p-2.5">Username</th>
                      <th className="p-2.5">Role / Hak Akses</th>
                      <th className="p-2.5">Departemen</th>
                      <th className="p-2.5 text-center">Opsi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {users.map((u, idx) => (
                      <tr key={u.id} className="hover:bg-slate-50">
                        <td className="p-2.5">{idx + 1}</td>
                        <td className="p-2.5 font-bold">{u.name} {u.id === authUser.id && <span className="ml-1 px-1.5 py-0.5 text-[10px] rounded bg-emerald-100 text-emerald-700">Aktif</span>}</td>
                        <td className="p-2.5 font-mono">{u.username}</td>
                        <td className="p-2.5"><span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-indigo-100 text-indigo-700">{u.role}</span></td>
                        <td className="p-2.5">{u.dept || "-"}</td>
                        <td className="p-2.5 text-center space-x-1 whitespace-nowrap">
                          <button onClick={() => setUserModal({ mode: "edit", data: u })} className="bg-[#6777ef] text-white px-2.5 py-1 rounded text-[11px]">Edit / Password</button>
                          {u.id !== authUser.id && <button onClick={() => handleDeleteUser(u)} className="bg-[#fc544b] text-white px-2.5 py-1 rounded text-[11px]">Hapus</button>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* SUPER ADMIN: HAK AKSES / ROLE */}
          {isSuperAdmin && page === "roles" && (
            <div className="bg-white rounded-md shadow-sm p-5 space-y-4">
              <div>
                <h1 className="text-lg font-bold">Hak Akses / Role</h1>
                <p className="text-xs text-slate-500">Matriks kewenangan untuk setiap peran pengguna di aplikasi.</p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 border-b">
                    <tr>
                      <th className="p-3">Role</th>
                      <th className="p-3">Deskripsi Kewenangan</th>
                      <th className="p-3">Modul Diizinkan</th>
                      <th className="p-3 text-center">Jumlah Akun</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {ROLE_DEFINITIONS.map((r) => (
                      <tr key={r.name} className="hover:bg-slate-50">
                        <td className="p-3"><span className={`px-2.5 py-1 rounded-full font-bold text-[11px] ${r.badge}`}>{r.name}</span></td>
                        <td className="p-3 text-slate-600">{r.desc}</td>
                        <td className="p-3">
                          <div className="flex flex-wrap gap-1">
                            {r.perms.map((p) => <span key={p} className="px-2 py-0.5 bg-slate-100 text-slate-700 rounded text-[11px] font-medium">{p}</span>)}
                          </div>
                        </td>
                        <td className="p-3 text-center font-bold">{users.filter((u) => u.role === r.name).length}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* SUPER ADMIN: BACKUP & RESTORE (SINKRON DENGAN OFFLINE & GOOGLE SHEETS) */}
          {isSuperAdmin && page === "backup" && (
            <div className="space-y-5">
              <div className="bg-white rounded-md p-4 shadow-sm">
                <h1 className="text-lg font-bold">Backup &amp; Restore Database</h1>
                <p className="text-xs text-slate-500 mt-0.5">Cadangkan seluruh database Google Sheets ke file <code>.json</code> atau pulihkan file backup dari versi Offline maupun Online.</p>
              </div>

              <div className="bg-sky-50 border border-sky-200 text-sky-900 rounded-md p-3.5 text-xs">
                <strong>Sinkronisasi Offline &harr; Online:</strong> File backup <code>.json</code> dari aplikasi versi <strong>Offline</strong> dapat langsung direstore di sini untuk memperbarui Google Sheets (dan sebaliknya).
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div className="bg-white rounded-md shadow-sm p-5 space-y-3">
                  <h2 className="font-bold text-sm border-b pb-2">1. Backup Database (.json)</h2>
                  <p className="text-xs text-slate-500">
                    Unduh seluruh data sparepart (<strong>{items.length.toLocaleString("id-ID")}</strong> item), transaksi masuk (<strong>{trxIn.length}</strong>), transaksi keluar (<strong>{trxOut.length}</strong>), data perusahaan/master pendukung, dan akun pengguna ke satu file <code>.json</code>.
                  </p>
                  <button onClick={handleDownloadBackupJson} className="bg-[#6777ef] hover:bg-[#4e5ed6] text-white px-4 py-2 rounded text-xs font-semibold">
                    Download Backup Database (.json)
                  </button>
                </div>

                <div className="bg-white rounded-md shadow-sm p-5 space-y-3">
                  <h2 className="font-bold text-sm border-b pb-2">2. Restore dari File Backup (.json)</h2>
                  <p className="text-xs text-slate-500">
                    Pulihkan seluruh database Google Sheets dari file <code>.json</code> hasil backup sebelumnya (mendukung format backup Online maupun Offline).
                  </p>
                  <button disabled={busy} onClick={() => jsonRestoreRef.current?.click()} className="bg-[#47c363] hover:bg-[#35a84f] text-white px-4 py-2 rounded text-xs font-semibold">
                    {busy ? "Memproses Restore..." : "Pilih File Backup (.json)"}
                  </button>
                </div>
              </div>

              <div className="bg-white rounded-md shadow-sm p-5 space-y-3">
                <h2 className="font-bold text-sm border-b pb-2">3. Import CSV Massal, Export Excel &amp; Reset Master Awal</h2>
                <div className="flex flex-wrap gap-2.5 pt-1">
                  <button disabled={busy} onClick={() => setCsvModalOpen(true)} className="bg-[#47c363] hover:bg-[#35a84f] text-white px-4 py-2 rounded text-xs font-semibold">
                    Import Sparepart dari File CSV
                  </button>
                  <button onClick={() => exportExcel(true)} className="bg-slate-200 hover:bg-slate-300 text-slate-800 px-4 py-2 rounded text-xs font-semibold">
                    Export Semua Master ke Excel (.xls)
                  </button>
                  <button onClick={() => exportCsv(true)} className="bg-slate-200 hover:bg-slate-300 text-slate-800 px-4 py-2 rounded text-xs font-semibold">
                    Export Semua Master ke CSV
                  </button>
                  <button disabled={busy} onClick={handleResetInitialMaster} className="bg-[#fc544b] hover:bg-[#e03e36] text-white px-4 py-2 rounded text-xs font-semibold">
                    Reset ke Master Part Awal ({fallbackItems.length.toLocaleString("id-ID")} Item)
                  </button>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* HIDDEN FILE INPUTS */}
      <input ref={jsonRestoreRef} type="file" accept=".json" className="hidden" onChange={handleRestoreJsonFile} />
      <input ref={csvImportRef} type="file" accept=".csv,.txt" className="hidden" onChange={handleCsvImportFile} />

      {/* MODAL CSV IMPORT */}
      {csvModalOpen && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-lg shadow-xl w-full max-w-md p-5 space-y-3 text-xs">
            <h3 className="text-base font-bold border-b pb-2">Import Data Sparepart (CSV)</h3>
            <div className="bg-sky-50 border border-sky-200 text-sky-900 rounded p-3">
              Gunakan file <code>data/master_part_v2_4r_import.csv</code> atau file Excel yang sudah di-<strong>Save As &rarr; CSV UTF-8 (.csv)</strong>.
            </div>
            <div>
              <label className="font-semibold block mb-1">Mode Import ke Google Sheets:</label>
              <select value={csvMode} onChange={(e) => setCsvMode(e.target.value)} className="w-full border rounded p-2">
                <option value="append">Tambahkan ke data yang sudah ada (Append)</option>
                <option value="replace">Timpa seluruh MASTER_PART saat ini (Replace)</option>
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t">
              <button type="button" onClick={() => setCsvModalOpen(false)} className="px-4 py-2 bg-slate-200 rounded font-semibold">Batal</button>
              <button type="button" onClick={() => { setCsvModalOpen(false); csvImportRef.current?.click(); }} className="px-4 py-2 bg-[#47c363] text-white rounded font-semibold">Pilih File CSV</button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL PART */}
      {partModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <form onSubmit={handleSavePart} className="bg-white rounded-lg shadow-xl w-full max-w-xl max-h-[90vh] overflow-y-auto p-5 space-y-3 text-xs">
            <h3 className="text-base font-bold border-b pb-2">{partModal.mode === "edit" ? "Edit Sparepart" : "Tambah Sparepart"}</h3>
            <div className="grid grid-cols-2 gap-3">
              <div><label className="font-semibold">Rak / Lemari</label><input name="rak" defaultValue={partModal.data?.rak || ""} className="w-full border rounded p-2 mt-1" /></div>
              <div><label className="font-semibold">Self ID</label><input name="selfId" defaultValue={partModal.data?.selfId || ""} className="w-full border rounded p-2 mt-1" /></div>
              <div className="col-span-2"><label className="font-semibold">Part Name *</label><input name="partName" required defaultValue={partModal.data?.partName || ""} className="w-full border rounded p-2 mt-1" /></div>
              <div><label className="font-semibold">Type</label><input name="type" defaultValue={partModal.data?.type || ""} className="w-full border rounded p-2 mt-1" /></div>
              <div>
                <label className="font-semibold">MFG / Maker</label>
                <input name="mfg" list="dl-mfg" defaultValue={partModal.data?.mfg || ""} className="w-full border rounded p-2 mt-1" />
                <datalist id="dl-mfg">{masterLists.mfg.map((m) => <option key={m.name} value={m.name} />)}</datalist>
              </div>
              <div>
                <label className="font-semibold">Mesin / Line</label>
                <input name="mesin" list="dl-mesin" defaultValue={partModal.data?.mesin || ""} className="w-full border rounded p-2 mt-1" />
                <datalist id="dl-mesin">{masterLists.mesin.map((m) => <option key={m.name} value={m.name} />)}</datalist>
              </div>
              <div>
                <label className="font-semibold">Lokasi Simpan</label>
                <input name="simpan" list="dl-simpan" defaultValue={partModal.data?.simpan || "WAREHOUSE"} className="w-full border rounded p-2 mt-1" />
                <datalist id="dl-simpan">{masterLists.simpan.map((s) => <option key={s.name} value={s.name} />)}</datalist>
              </div>
              <div><label className="font-semibold">Stock Akhir *</label><input type="number" name="stockAkhir" required min="0" defaultValue={partModal.data?.stockAkhir ?? 0} className="w-full border rounded p-2 mt-1" /></div>
              <div><label className="font-semibold">Safety Stock *</label><input type="number" name="safetyStock" required min="0" defaultValue={partModal.data?.safetyStock ?? 1} className="w-full border rounded p-2 mt-1" /></div>
              <div><label className="font-semibold">No. Part Reg</label><input name="noPartReg" defaultValue={partModal.data?.noPartReg || ""} className="w-full border rounded p-2 mt-1" /></div>
              <div><label className="font-semibold">Fasilitas</label><select name="fasilitas" defaultValue={partModal.data?.fasilitas || "FACILITY"} className="w-full border rounded p-2 mt-1"><option value="FACILITY">FACILITY</option><option value="NON-FACILITY">NON-FACILITY</option></select></div>
              <div><label className="font-semibold">Price</label><input type="number" name="price" defaultValue={partModal.data?.price ?? 0} className="w-full border rounded p-2 mt-1" /></div>
              <div>
                <label className="font-semibold">Supplier</label>
                <input name="supplier" list="dl-sup" defaultValue={partModal.data?.supplier || ""} className="w-full border rounded p-2 mt-1" />
                <datalist id="dl-sup">{masterLists.supplier.map((s) => <option key={s.name} value={s.name} />)}</datalist>
              </div>
              <input type="hidden" name="remainder" value={partModal.data?.remainder || "OK"} />
              <div className="col-span-2"><label className="font-semibold">Keterangan</label><input name="keterangan" defaultValue={partModal.data?.keterangan || ""} className="w-full border rounded p-2 mt-1" /></div>
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t">
              <button type="button" onClick={() => setPartModal(null)} className="px-4 py-2 bg-slate-200 rounded font-semibold">Batal</button>
              <button disabled={busy} type="submit" className="px-4 py-2 bg-[#6777ef] text-white rounded font-semibold">{busy ? "Menyimpan..." : "Simpan"}</button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL TRANSAKSI */}
      {trxModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <form onSubmit={handleSaveTrx} className="bg-white rounded-lg shadow-xl w-full max-w-md p-5 space-y-3 text-xs">
            <h3 className="text-base font-bold border-b pb-2">Input {trxModal === "in" ? "Barang Masuk" : "Barang Keluar"}</h3>
            <div><label className="font-semibold">Tanggal *</label><input type="date" name="tanggal" required defaultValue={todayISO()} className="w-full border rounded p-2 mt-1" /></div>
            <div>
              <label className="font-semibold">Pilih Sparepart (Ketik Self ID / Nama) *</label>
              <input name="partSearch" list="dl-parts" required placeholder="Ketik untuk mencari..." className="w-full border rounded p-2 mt-1" />
              <datalist id="dl-parts">
                {items.map((it) => <option key={it.id} value={`${it.selfId || it.noPartReg || it.id} | ${it.partName} (${it.type || "-"})`} />)}
              </datalist>
            </div>
            <div><label className="font-semibold">Jumlah *</label><input type="number" name="qty" required min="1" defaultValue={1} className="w-full border rounded p-2 mt-1" /></div>
            <div>
              <label className="font-semibold">{trxModal === "in" ? "Supplier *" : "Mesin / Line Tujuan *"}</label>
              <input name="partner" list="dl-partner" required placeholder={trxModal === "in" ? "Pilih / ketik Supplier" : "Pilih / ketik Mesin / Line"} className="w-full border rounded p-2 mt-1" />
              <datalist id="dl-partner">
                {(trxModal === "in" ? masterLists.supplier : masterLists.mesin).map((x) => <option key={x.name} value={x.name} />)}
              </datalist>
            </div>
            <div><label className="font-semibold">Catatan</label><input name="catatan" className="w-full border rounded p-2 mt-1" /></div>
            <div className="flex justify-end gap-2 pt-3 border-t">
              <button type="button" onClick={() => setTrxModal(null)} className="px-4 py-2 bg-slate-200 rounded font-semibold">Batal</button>
              <button disabled={busy} type="submit" className="px-4 py-2 bg-[#6777ef] text-white rounded font-semibold">{busy ? "Menyimpan..." : "Simpan Transaksi"}</button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL USER */}
      {userModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <form onSubmit={handleSaveUser} className="bg-white rounded-lg shadow-xl w-full max-w-md p-5 space-y-3 text-xs">
            <h3 className="text-base font-bold border-b pb-2">{userModal.mode === "edit" ? "Edit Akun Pengguna" : "Tambah Akun Pengguna"}</h3>
            <div><label className="font-semibold">Nama Lengkap *</label><input name="name" required defaultValue={userModal.data?.name || ""} className="w-full border rounded p-2 mt-1" /></div>
            <div><label className="font-semibold">Username *</label><input name="username" required defaultValue={userModal.data?.username || ""} className="w-full border rounded p-2 mt-1" /></div>
            <div><label className="font-semibold">Password *</label><input name="password" required defaultValue={userModal.data?.password || "Admin2026"} className="w-full border rounded p-2 mt-1" /></div>
            <div>
              <label className="font-semibold">Role / Hak Akses *</label>
              <select name="role" defaultValue={userModal.data?.role || "Teknisi Maintenance"} className="w-full border rounded p-2 mt-1">
                <option value="Super Admin">Super Admin</option>
                <option value="Admin Gudang">Admin Gudang</option>
                <option value="Teknisi Maintenance">Teknisi Maintenance</option>
              </select>
            </div>
            <div><label className="font-semibold">Departemen</label><input name="dept" defaultValue={userModal.data?.dept || ""} placeholder="Contoh: Maintenance Team" className="w-full border rounded p-2 mt-1" /></div>
            <div className="flex justify-end gap-2 pt-3 border-t">
              <button type="button" onClick={() => setUserModal(null)} className="px-4 py-2 bg-slate-200 rounded font-semibold">Batal</button>
              <button disabled={busy} type="submit" className="px-4 py-2 bg-[#6777ef] text-white rounded font-semibold">{busy ? "Menyimpan..." : "Simpan Akun"}</button>
            </div>
          </form>
        </div>
      )}

      {toast && (
        <div className={`fixed bottom-5 right-5 z-50 px-4 py-3 rounded shadow-lg text-white text-xs font-semibold ${toast.type==="error"?"bg-red-600":toast.type==="warn"?"bg-amber-600":"bg-slate-900"}`}>
          {toast.msg}
        </div>
      )}
    </div>
  );
}
