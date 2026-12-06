/**
 * BACKEND GOOGLE APPS SCRIPT — INVENTORY 4R V2 (RBAC + Login)
 * Database: Google Sheets (4 Sheet: MASTER_PART, BARANG_MASUK, BARANG_KELUAR, USERS)
 */

const SHEETS = {
  PART: "MASTER_PART",
  IN: "BARANG_MASUK",
  OUT: "BARANG_KELUAR",
  USERS: "USERS"
};

const HEADERS = {
  PART: ["id","rak","selfId","partName","type","mfg","mesin","simpan","fasilitas","stockAkhir","safetyStock","remainder","price","noPartReg","supplier","keterangan","created_at"],
  IN: ["id","kode","tanggal","partId","selfId","partName","qty","supplier","user","catatan","created_at"],
  OUT: ["id","kode","tanggal","partId","selfId","partName","qty","tujuan","user","catatan","created_at"],
  USERS: ["id","name","username","password","role","dept","created_at"]
};

function setupSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(SHEETS).forEach(function(k) {
    const name = SHEETS[k];
    let sh = ss.getSheetByName(name);
    if (!sh) sh = ss.insertSheet(name);
    if (sh.getLastRow() === 0) {
      sh.appendRow(HEADERS[k]);
      sh.getRange(1, 1, 1, HEADERS[k].length).setFontWeight("bold").setBackground("#6777ef").setFontColor("#ffffff");
      sh.setFrozenRows(1);
    }
  });

  const uSheet = ss.getSheetByName(SHEETS.USERS);
  const uHeaders = uSheet.getRange(1, 1, 1, Math.max(1, uSheet.getLastColumn())).getValues()[0].map(String);
  if (uHeaders.indexOf("password") === -1) {
    uSheet.clear();
    uSheet.appendRow(HEADERS.USERS);
    uSheet.getRange(1, 1, 1, HEADERS.USERS.length).setFontWeight("bold").setBackground("#6777ef").setFontColor("#ffffff");
    uSheet.setFrozenRows(1);
  }

  if (uSheet.getLastRow() <= 1) {
    const now = new Date().toISOString().slice(0, 10);
    uSheet.appendRow(["USR-1", "Super Admin", "superadmin", "Admin2026", "Super Admin", "Maintenance Management", now]);
    uSheet.appendRow(["USR-2", "Admin Gudang", "admingudang", "Admin2026", "Admin Gudang", "Warehouse", now]);
    uSheet.appendRow(["USR-3", "Teknisi Maintenance", "teknisi", "Admin2026", "Teknisi Maintenance", "Maintenance Team", now]);
  }
}

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function readSheetObjects(ss, sheetName) {
  const sh = ss.getSheetByName(sheetName);
  if (!sh || sh.getLastRow() < 2) return [];
  const data = sh.getDataRange().getValues();
  const headers = data[0].map(String);
  const rows = [];
  for (let i = 1; i < data.length; i++) {
    const row = data[i];
    if (row.every(function(c) { return c === "" || c === null; })) continue;
    const obj = {};
    headers.forEach(function(h, idx) { obj[h] = row[idx]; });
    rows.push(obj);
  }
  return rows;
}

function doGet(e) {
  try {
    const params = (e && e.parameter) ? e.parameter : {};
    if (params.test === "1") {
      return jsonResponse({ status: "ok", message: "GAS API INVENTORY 4R V2 Aktif", timestamp: new Date().toISOString() });
    }
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    if (!ss.getSheetByName(SHEETS.PART)) setupSheet();

    const items = readSheetObjects(ss, SHEETS.PART).map(function(it) {
      it.stockAkhir = Number(it.stockAkhir) || 0;
      it.safetyStock = Number(it.safetyStock) || 0;
      it.price = Number(it.price) || 0;
      return it;
    });
    const trxIn = readSheetObjects(ss, SHEETS.IN).map(function(t) { t.qty = Number(t.qty) || 0; return t; }).reverse();
    const trxOut = readSheetObjects(ss, SHEETS.OUT).map(function(t) { t.qty = Number(t.qty) || 0; return t; }).reverse();
    const users = readSheetObjects(ss, SHEETS.USERS).map(function(u) {
      if (!u.password) u.password = "Admin2026";
      return u;
    });

    return jsonResponse({ status: "ok", version: "2.1", data: { items: items, trxIn: trxIn, trxOut: trxOut, users: users } });
  } catch (err) {
    return jsonResponse({ status: "error", message: err.toString() });
  }
}

function findRowById(sh, id) {
  const vals = sh.getDataRange().getValues();
  for (let i = 1; i < vals.length; i++) {
    if (String(vals[i][0]) === String(id)) return i + 1;
  }
  return -1;
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000);
    const body = JSON.parse(e.postData.contents || "{}");
    const action = body.action;
    const payload = body.payload || {};
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    if (!ss.getSheetByName(SHEETS.PART)) setupSheet();

    const pSheet = ss.getSheetByName(SHEETS.PART);
    const inSheet = ss.getSheetByName(SHEETS.IN);
    const outSheet = ss.getSheetByName(SHEETS.OUT);
    const uSheet = ss.getSheetByName(SHEETS.USERS);
    const now = new Date().toISOString().slice(0, 10);

    if (action === "create_part") {
      const id = "P2-" + Utilities.getUuid().slice(0, 8).toUpperCase();
      pSheet.appendRow([
        id, payload.rak || "", payload.selfId || "", payload.partName || "", payload.type || "",
        payload.mfg || "", payload.mesin || "", payload.simpan || "WAREHOUSE", payload.fasilitas || "FACILITY",
        Number(payload.stockAkhir) || 0, Number(payload.safetyStock) || 0, payload.remainder || "OK",
        Number(payload.price) || 0, payload.noPartReg || "", payload.supplier || "", payload.keterangan || "", now
      ]);
      return jsonResponse({ status: "ok", id: id });
    }

    if (action === "update_part") {
      const rowIdx = findRowById(pSheet, payload.id);
      if (rowIdx === -1) return jsonResponse({ status: "error", message: "Sparepart tidak ditemukan" });
      const vals = [
        payload.id, payload.rak || "", payload.selfId || "", payload.partName || "", payload.type || "",
        payload.mfg || "", payload.mesin || "", payload.simpan || "WAREHOUSE", payload.fasilitas || "FACILITY",
        Number(payload.stockAkhir) || 0, Number(payload.safetyStock) || 0, payload.remainder || "OK",
        Number(payload.price) || 0, payload.noPartReg || "", payload.supplier || "", payload.keterangan || "",
        payload.created_at || now
      ];
      pSheet.getRange(rowIdx, 1, 1, vals.length).setValues([vals]);
      return jsonResponse({ status: "ok" });
    }

    if (action === "delete_part") {
      const rowIdx = findRowById(pSheet, payload.id);
      if (rowIdx === -1) return jsonResponse({ status: "error", message: "Sparepart tidak ditemukan" });
      pSheet.deleteRow(rowIdx);
      return jsonResponse({ status: "ok" });
    }

    if (action === "trx_in" || action === "trx_out") {
      const isIn = action === "trx_in";
      const rowIdx = findRowById(pSheet, payload.partId);
      if (rowIdx === -1) return jsonResponse({ status: "error", message: "Sparepart tidak ditemukan di MASTER_PART" });
      const qty = Number(payload.qty) || 0;
      const curStock = Number(pSheet.getRange(rowIdx, 10).getValue()) || 0;
      if (!isIn && curStock < qty) {
        return jsonResponse({ status: "error", message: "Stok tidak mencukupi (Stok saat ini: " + curStock + ")" });
      }
      const newStock = isIn ? (curStock + qty) : (curStock - qty);
      pSheet.getRange(rowIdx, 10).setValue(newStock);

      const trxId = (isIn ? "IN-" : "OUT-") + Date.now();
      const targetSheet = isIn ? inSheet : outSheet;
      targetSheet.appendRow([
        trxId, payload.kode || trxId, payload.tanggal || now, payload.partId,
        payload.selfId || "", payload.partName || "", qty,
        isIn ? (payload.supplier || "") : (payload.tujuan || ""),
        payload.user || "Super Admin", payload.catatan || "", now
      ]);
      return jsonResponse({ status: "ok", id: trxId, newStock: newStock });
    }

    if (action === "delete_trx_in" || action === "delete_trx_out") {
      const isIn = action === "delete_trx_in";
      const targetSheet = isIn ? inSheet : outSheet;
      const tRow = findRowById(targetSheet, payload.id);
      if (tRow === -1) return jsonResponse({ status: "error", message: "Transaksi tidak ditemukan" });
      const partId = targetSheet.getRange(tRow, 4).getValue();
      const qty = Number(targetSheet.getRange(tRow, 7).getValue()) || 0;
      const pRow = findRowById(pSheet, partId);
      if (pRow !== -1) {
        const curStock = Number(pSheet.getRange(pRow, 10).getValue()) || 0;
        const rollback = isIn ? Math.max(0, curStock - qty) : (curStock + qty);
        pSheet.getRange(pRow, 10).setValue(rollback);
      }
      targetSheet.deleteRow(tRow);
      return jsonResponse({ status: "ok" });
    }

    if (action === "create_user") {
      const id = "USR-" + Date.now();
      uSheet.appendRow([
        id, payload.name || "", payload.username || "", payload.password || "Admin2026",
        payload.role || "Teknisi Maintenance", payload.dept || "", now
      ]);
      return jsonResponse({ status: "ok", id: id });
    }

    if (action === "update_user") {
      const uRow = findRowById(uSheet, payload.id);
      if (uRow === -1) return jsonResponse({ status: "error", message: "User tidak ditemukan" });
      const vals = [
        payload.id, payload.name || "", payload.username || "", payload.password || "Admin2026",
        payload.role || "Teknisi Maintenance", payload.dept || "", payload.created_at || now
      ];
      uSheet.getRange(uRow, 1, 1, vals.length).setValues([vals]);
      return jsonResponse({ status: "ok" });
    }

    if (action === "delete_user") {
      const uRow = findRowById(uSheet, payload.id);
      if (uRow !== -1) uSheet.deleteRow(uRow);
      return jsonResponse({ status: "ok" });
    }

    return jsonResponse({ status: "error", message: "Action tidak dikenal: " + action });
  } catch (err) {
    return jsonResponse({ status: "error", message: err.toString() });
  } finally {
    lock.releaseLock();
  }
}
