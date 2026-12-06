# INVENTORY 4R V2 (Google Apps Script + Next.js Vercel)

Database Spare Part 4R (1.279 Item) — Google Sheets + Vercel
Total data awal: **1,279 item sparepart**.

## Langkah Deploy (GAS -> GitHub -> Vercel)

1. **Siapkan Google Sheets & Apps Script**
   - Buat Google Spreadsheet baru di Google Drive.
   - Buka menu **Ekstensi > Apps Script**, hapus kode bawaan, lalu tempel isi file `gas/Code.gs`.
   - Klik **Simpan**, pilih fungsi `setupSheet` di toolbar atas, lalu klik **Jalankan** dan berikan izin akses.
   - Kembali ke Google Sheets, buka tab `MASTER_PART`, klik **File > Impor > Upload**, pilih file `data/master_part_v2_4r_import.csv`, lalu pilih **Ganti sheet saat ini** agar seluruh 1,279 item langsung masuk.
2. **Deploy Web App Apps Script**
   - Di editor Apps Script, klik **Terapkan > Deployment baru > Aplikasi web**.
   - Atur *Jalankan sebagai*: **Saya** dan *Yang memiliki akses*: **Siapa saja**.
   - Klik **Terapkan**, lalu salin URL Web App yang berakhiran `/exec`.
   - Uji URL tersebut di browser dengan menambahkan `?test=1` di belakangnya—pastikan muncul JSON `{"status":"ok",...}`.
3. **Upload ke GitHub & Deploy ke Vercel**
   - Buat repositori baru di GitHub, lalu unggah seluruh isi folder ini (pastikan `package.json`, folder `app/`, dan `data/` berada di root repositori).
   - Buka dashboard **Vercel**, klik **Add New Project**, pilih repositori GitHub Anda.
   - Pada bagian **Environment Variables**, tambahkan:
     - **Key:** `GAS_API_URL`
     - **Value:** *(tempel URL `/exec` dari Langkah 2)*
   - Klik **Deploy**.
