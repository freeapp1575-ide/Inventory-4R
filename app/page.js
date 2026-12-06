"use client";

import { useState, useEffect, useMemo } from "react";
import fallbackItems from "../data/fallback_data.json";

const DEFAULT_LINES = ["PUA LINE", "MOTOR LINE", "PP LINE", "MCVT LINE", "FLEXY LINE", "DPS LINE", "TRF LINE"];

const ROLE_DEFINITIONS = [
  {
    name: "Super Admin",
    badge: "bg-indigo-100 text-indigo-700",
    desc: "Akses penuh seluruh modul: kelola akun pengguna, reset password, hak akses, master sparepart, transaksi masuk/keluar, dan cetak laporan.",
    perms: ["Dashboard", "Data Sparepart (CRUD)", "Barang Masuk & Keluar", "Laporan & Print PDF/CSV", "Manajemen Akun & Role"]
  },
  {
    name: "Admin Gudang",
    badge: "bg-emerald-100 text-emerald-700",
    desc: "Mengelola master sparepart, mencatat transaksi barang masuk & keluar, serta mencetak laporan (Print PDF / Export CSV).",
    perms: ["Dashboard", "Data Sparepart (CRUD)", "Barang Masuk & Keluar", "Laporan & Print PDF/CSV"]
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

export default function InventoryApp() {
  const [page, setPage] = useState("dashboard");
  const [items, setItems] = useState(fallbackItems);
  const [trxIn, setTrxIn] = useState([]);
  const [trxOut, setTrxOut] = useState([]);
  const [users, setUsers] = useState(DEFAULT_USERS);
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

  const isSuperAdmin = authUser?.role === "Super Admin";
  const isAdminGudang = authUser?.role === "Admin Gudang";
  const canManageWarehouse = isSuperAdmin || isAdminGudang;

  function notify(msg, type = "success") {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3500);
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
    setPage("dashboard");
    try { sessionStorage.setItem("INV_AUTH_USER_V2", JSON.stringify(u)); } catch {}
    notify(`Selamat datang, ${u.name} (${u.role})`);
  }

  function handleLogout() {
    setAuthUser(null);
    setLoginPass("");
    setPage("dashboard");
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

  const mfgList = useMemo(() => [...new Set(items.map((i) => i.mfg).filter(Boolean))].sort(), [items]);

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

  function exportCsv() {
    const headers = ["SELF ID","PART NAME","TYPE","MFG","MESIN","SIMPAN","STOCK AKHIR","SAFETY STOCK","BALANCE","JUDGE","NO. PART REG"];
    const rows = [headers.join(",")];
    filteredParts.forEach((it) => {
      const { balance, judge } = calcItem(it);
      rows.push([it.selfId, it.partName, it.type, it.mfg, it.mesin, it.simpan, it.stockAkhir, it.safetyStock, balance, judge, it.noPartReg]
        .map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(","));
    });
    const blob = new Blob(["\uFEFF" + rows.join("\r\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `inventory_v2_${todayISO()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function JudgeBadge({ judge }) {
    if (judge === "■") return <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-red-100 text-red-700">■ KURANG</span>;
    if (judge === "∆") return <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-700">∆ MIN</span>;
    return <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-700">O AMAN</span>;
  }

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
              <div>&bull; <strong>superadmin</strong> &mdash; Super Admin (Kelola Akun, Role &amp; Penuh)</div>
              <div>&bull; <strong>admingudang</strong> &mdash; Admin Gudang (Masuk/Keluar, Transaksi &amp; Print Out)</div>
              <div>&bull; <strong>teknisi</strong> &mdash; Teknisi (Hanya Lihat &amp; Cari Barang)</div>
            </div>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex">
      <aside className="w-60 bg-white shadow-sm border-r border-slate-100 fixed inset-y-0 left-0 z-30 no-print hidden md:flex flex-col">
        <div className="h-16 flex items-center justify-center font-extrabold tracking-widest text-sm text-[#191d21] border-b border-slate-100 px-3 text-center">
          INVENTORY SPAREPART 4R
    </div>
        <nav className="p-3 space-y-1 flex-1 overflow-y-auto text-sm">
          <button onClick={() => setPage("dashboard")} className={`w-full text-left px-3 py-2.5 rounded-md font-medium ${page==="dashboard"?"bg-[#f0f2ff] text-[#6777ef] font-semibold":"text-slate-600 hover:bg-slate-50"}`}>Dashboard</button>

          <div className="pt-3 pb-1 px-3 text-[10px] font-bold uppercase tracking-wider text-slate-400">Data Master</div>
          <button onClick={() => setPage("master-part")} className={`w-full text-left px-3 py-2.5 rounded-md font-medium ${page==="master-part"?"bg-[#f0f2ff] text-[#6777ef] font-semibold":"text-slate-600 hover:bg-slate-50"}`}>
            {canManageWarehouse ? `Data Sparepart (${items.length})` : `Cari Sparepart (${items.length})`}
          </button>

          {canManageWarehouse && (
            <>
              <div className="pt-3 pb-1 px-3 text-[10px] font-bold uppercase tracking-wider text-slate-400">Transaksi</div>
              <button onClick={() => setPage("barang-masuk")} className={`w-full text-left px-3 py-2.5 rounded-md font-medium ${page==="barang-masuk"?"bg-[#f0f2ff] text-[#6777ef] font-semibold":"text-slate-600 hover:bg-slate-50"}`}>Barang Masuk</button>
              <button onClick={() => setPage("barang-keluar")} className={`w-full text-left px-3 py-2.5 rounded-md font-medium ${page==="barang-keluar"?"bg-[#f0f2ff] text-[#6777ef] font-semibold":"text-slate-600 hover:bg-slate-50"}`}>Barang Keluar</button>

              <div className="pt-3 pb-1 px-3 text-[10px] font-bold uppercase tracking-wider text-slate-400">Laporan &amp; Print Out</div>
              <button onClick={() => setPage("laporan-stok")} className={`w-full text-left px-3 py-2.5 rounded-md font-medium ${page==="laporan-stok"?"bg-[#f0f2ff] text-[#6777ef] font-semibold":"text-slate-600 hover:bg-slate-50"}`}>Laporan Stok</button>
              <button onClick={() => setPage("laporan-masuk")} className={`w-full text-left px-3 py-2.5 rounded-md font-medium ${page==="laporan-masuk"?"bg-[#f0f2ff] text-[#6777ef] font-semibold":"text-slate-600 hover:bg-slate-50"}`}>Laporan Masuk</button>
              <button onClick={() => setPage("laporan-keluar")} className={`w-full text-left px-3 py-2.5 rounded-md font-medium ${page==="laporan-keluar"?"bg-[#f0f2ff] text-[#6777ef] font-semibold":"text-slate-600 hover:bg-slate-50"}`}>Laporan Keluar</button>
            </>
          )}

          {isSuperAdmin && (
            <>
              <div className="pt-3 pb-1 px-3 text-[10px] font-bold uppercase tracking-wider text-slate-400">Manajemen User</div>
              <button onClick={() => setPage("users")} className={`w-full text-left px-3 py-2.5 rounded-md font-medium ${page==="users"?"bg-[#f0f2ff] text-[#6777ef] font-semibold":"text-slate-600 hover:bg-slate-50"}`}>Data Pengguna ({users.length})</button>
              <button onClick={() => setPage("roles")} className={`w-full text-left px-3 py-2.5 rounded-md font-medium ${page==="roles"?"bg-[#f0f2ff] text-[#6777ef] font-semibold":"text-slate-600 hover:bg-slate-50"}`}>Hak Akses / Role</button>
            </>
          )}
        </nav>
      </aside>

      <div className="flex-1 md:ml-60 flex flex-col min-h-screen w-full">
        <header className="h-16 bg-[#6777ef] text-white px-5 flex items-center justify-between sticky top-0 z-20 shadow-sm no-print">
          <div className="flex items-center gap-3">
            <input
              type="text"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setCurPage(1); if (page === "dashboard") setPage("master-part"); }}
              placeholder="Cari Self ID, Part Name, Type..."
              className="bg-white text-slate-800 rounded px-3 py-1.5 text-sm w-48 md:w-72 outline-none"
            />
            <span className={`hidden sm:inline-block text-xs px-2.5 py-1 rounded-full font-semibold ${syncStatus==="connected"?"bg-emerald-500/90":syncStatus==="fallback"?"bg-amber-500/90":"bg-white/20"}`}>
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
                  <button onClick={() => { setStatusFilter("■"); setPage("master-part"); }} className="text-xs text-[#6777ef] font-semibold hover:underline">Lihat di Master &rarr;</button>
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

          {(page === "master-part" || (page === "laporan-stok" && canManageWarehouse)) && (
            <div className="bg-white rounded-md shadow-sm p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h1 className="text-lg font-bold">{page === "laporan-stok" ? "Laporan Stok Sparepart" : canManageWarehouse ? "Data Master Sparepart" : "Pencarian & Lihat Stok Sparepart (Read-Only)"}</h1>
                {canManageWarehouse && (
                  <div className="flex flex-wrap gap-2 no-print">
                    {page === "master-part" && <button onClick={() => setPartModal({ mode: "add", data: {} })} className="bg-[#6777ef] text-white px-3 py-1.5 rounded text-xs font-semibold">+ Tambah Part</button>}
                    <button onClick={exportCsv} className="bg-[#47c363] text-white px-3 py-1.5 rounded text-xs font-semibold">Export CSV</button>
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
                        <th className="p-2.5">{isIn ? "Supplier" : "Mesin / Line"}</th>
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
        </main>
      </div>

      {partModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <form onSubmit={handleSavePart} className="bg-white rounded-lg shadow-xl w-full max-w-xl max-h-[90vh] overflow-y-auto p-5 space-y-3 text-xs">
            <h3 className="text-base font-bold border-b pb-2">{partModal.mode === "edit" ? "Edit Sparepart" : "Tambah Sparepart"}</h3>
            <div className="grid grid-cols-2 gap-3">
              <div><label className="font-semibold">Rak / Lemari</label><input name="rak" defaultValue={partModal.data?.rak || ""} className="w-full border rounded p-2 mt-1" /></div>
              <div><label className="font-semibold">Self ID</label><input name="selfId" defaultValue={partModal.data?.selfId || ""} className="w-full border rounded p-2 mt-1" /></div>
              <div className="col-span-2"><label className="font-semibold">Part Name *</label><input name="partName" required defaultValue={partModal.data?.partName || ""} className="w-full border rounded p-2 mt-1" /></div>
              <div><label className="font-semibold">Type</label><input name="type" defaultValue={partModal.data?.type || ""} className="w-full border rounded p-2 mt-1" /></div>
              <div><label className="font-semibold">MFG</label><input name="mfg" defaultValue={partModal.data?.mfg || ""} className="w-full border rounded p-2 mt-1" /></div>
              <div><label className="font-semibold">Mesin / Line</label><input name="mesin" defaultValue={partModal.data?.mesin || ""} className="w-full border rounded p-2 mt-1" /></div>
              <div><label className="font-semibold">Simpan</label><input name="simpan" defaultValue={partModal.data?.simpan || "WAREHOUSE"} className="w-full border rounded p-2 mt-1" /></div>
              <div><label className="font-semibold">Stock Akhir *</label><input type="number" name="stockAkhir" required min="0" defaultValue={partModal.data?.stockAkhir ?? 0} className="w-full border rounded p-2 mt-1" /></div>
              <div><label className="font-semibold">Safety Stock *</label><input type="number" name="safetyStock" required min="0" defaultValue={partModal.data?.safetyStock ?? 1} className="w-full border rounded p-2 mt-1" /></div>
              <div><label className="font-semibold">No. Part Reg</label><input name="noPartReg" defaultValue={partModal.data?.noPartReg || ""} className="w-full border rounded p-2 mt-1" /></div>
              <div><label className="font-semibold">Fasilitas</label><select name="fasilitas" defaultValue={partModal.data?.fasilitas || "FACILITY"} className="w-full border rounded p-2 mt-1"><option value="FACILITY">FACILITY</option><option value="NON-FACILITY">NON-FACILITY</option></select></div>
              <div><label className="font-semibold">Price</label><input type="number" name="price" defaultValue={partModal.data?.price ?? 0} className="w-full border rounded p-2 mt-1" /></div>
              <div><label className="font-semibold">Supplier</label><input name="supplier" defaultValue={partModal.data?.supplier || ""} className="w-full border rounded p-2 mt-1" /></div>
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
              <input name="partner" list="dl-lines" required className="w-full border rounded p-2 mt-1" />
              <datalist id="dl-lines">{DEFAULT_LINES.map((l) => <option key={l} value={l} />)}</datalist>
            </div>
            <div><label className="font-semibold">Catatan</label><input name="catatan" className="w-full border rounded p-2 mt-1" /></div>
            <div className="flex justify-end gap-2 pt-3 border-t">
              <button type="button" onClick={() => setTrxModal(null)} className="px-4 py-2 bg-slate-200 rounded font-semibold">Batal</button>
              <button disabled={busy} type="submit" className="px-4 py-2 bg-[#6777ef] text-white rounded font-semibold">{busy ? "Menyimpan..." : "Simpan Transaksi"}</button>
            </div>
          </form>
        </div>
      )}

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
