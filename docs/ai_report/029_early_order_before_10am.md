# Laporan Tugas: Analisa Aplikasi di VPS & Fitur Early Order Sebelum Pukul 10 WIB

## Nama Tugas
Analisa aplikasi Titip Makan yang berjalan di VPS Hostinger dan mengimplementasikan permintaan fitur: user bisa titip makan **sebelum pukul 10:00 WIB di hari yang sama** (*early order*), misalnya karena ada rapat 10:00–siang.

- **Tanggal:** 30 Desember 2026
- **Target Host:** VPS Hostinger `srv1245657` (`172.23.127.184` ZeroTier / `31.97.223.48` Public IP)
- **Path di VPS:** `/root/project/titip-makan`
- **Domain Publik:** `https://titip-irzi.masmuf.cloud`
- **Dokumen Terkait:** `docs/srs/SRS-EARLY-ORDER-001.md`, `docs/adr/ADR-EARLY-ORDER-0001.md`

---

## 1. Analisa Kondisi Aplikasi di VPS (Sebelum Perubahan)

| Aspek | Temuan Nyata |
|---|---|
| Runtime | Container `titip_makan_app` (FastAPI + Uvicorn, SQLite WAL di `/root/project/titip-makan/data/titip_makan.db`), port host `127.0.0.1:8085 -> 8080`, `ENVIRONMENT=production` |
| Jadwal Sesi | `SchedulerService` di `src/titip_makan/services/scheduler_service.py` membuat sesi otomatis **hanya pada jendela 10:00–10:29 WIB** Senin–Jumat, `cutoff_at` tetap **10:30 WIB**. Bukti DB: sesi #73–#84 semuanya `created_at` ≈ `03:00 UTC` (10:00 WIB), `cutoff_at` `03:30 UTC` (10:30 WIB). |
| Order Gate | `OrderService.create_order()` menolak pesanan bila `session.status != "OPEN"` atau `now > cutoff_at`; UI (`static/js/app.js`) memuat `/api/v1/sessions/latest` dan menonaktifkan tombol tambah pesanan saat `CLOSED`. |
| Auto Order & Rekap | `AutoOrderService.place_orders_for_active_session()` berjalan tiap 30 detik dengan guard `last_session_id` (idempoten per sesi); rekap WhatsApp dibangun dari satu baris `pool_sessions` di `OrderService.get_session_summary()`. |
| Notifikasi | `SessionService.create_session()` membroadcast pengumuman WA via WAHA ke grup MTN CORE saat sesi dibuat. |
| **Masalah Infrastruktur Ditemukan** | Sejak 07:36 WIB, `caddy` systemd mengambil port 80/443 sementara container `traefik` berhenti (`Exited (128)`). Caddy 2.x panic saat ACME (`interface conversion: interface {} is nil, not acme.Authorization`), sehingga **semua HTTPS di VPS gagal** (`tlsv1 alert internal error`) — termasuk `titip-irzi.masmuf.cloud`, `waha.masmuf.cloud`, dan `mufphoneuse.masmuf.cloud`. Pengumuman WA sesi #85 pertama kali gagal karena ini. |

**Kesimpulan analisa:** tidak ada mekanisme *early order* sama sekali; satu-satunya penyebab user sebelum jam 10 tidak bisa memesan adalah sesi belum dibuat hingga jam 10:00 WIB. Solusi paling aman bukan membuat sesi/antrean terpisah, melainkan **membuka sesi harian yang sama lebih awal** dengan cutoff yang tidak berubah.

---

## 2. Keputusan Desain (ADR-EARLY-ORDER-0001)

Memilih **membuka sesi harian existing pada pukul 08:00 WIB** (dapat diubah lewat `EARLY_ORDER_OPEN_HOUR`) dengan cutoff tetap 10:30 WIB, daripada:
1. Sesi early order terpisah + merge ke sesi 10:00 (butuh migrasi/rekonsiliasi, risiko dobel order & rekap terpisah), atau
2. Pembuatan sesi on-demand saat user pertama membuka halaman (race condition, tidak ada notifikasi grup yang andal).

Dampak: early order masuk ke `pool_sessions` dan rekap yang sama dengan order normal; auto order, edit/batal, perpanjangan cutoff, dan reopen koordinator tetap bekerja tanpa perubahan kontrak API.

---

## 3. Perubahan Kode

| File | Perubahan |
|---|---|
| `src/titip_makan/core/config.py` | Menambah `early_order_open_hour=8`, `daily_cutoff_hour=10`, `daily_cutoff_minute=30` (env-configurable) |
| `src/titip_makan/services/scheduler_service.py` | Jendela pembuatan sesi `open_dt <= now < cutoff_dt` (default 08:00–10:30 WIB); cek duplikat berbasis **tanggal WIB** menggantikan `created_wib.hour == 10` |
| `src/titip_makan/services/notification_service.py` | Pengumuman WA menambah baris *Early Order* bila sesi dibuka sebelum 10:00 WIB dengan cutoff setelah 10:00 WIB |
| `src/titip_makan/templates/index.html` + `static/js/app.js` | Badge `⏰ EARLY ORDER` dan callout "Early Order Aktif" selama sesi OPEN dibuka sebelum 10:00 WIB dan waktu WIB masih < 10:00 |
| `.env.example`, `README.md`, `src/titip_makan/main.py` | Dokumentasi konfigurasi & perilaku baru |
| `tests/unit/test_session_cutoff_and_scheduler.py`, `tests/unit/test_notification_service.py`, `tests/integration/test_early_order_api.py` | 6 test baru (TDD: 3 gagal dulu → lolos setelah implementasi) |

---

## 4. Bukti Verifikasi

1. **TDD / Regresi Lokal:** `uv run pytest -q` → **101 passed** (termasuk 6 test early order baru dan seluruh test lama tetap hijau).
2. **Deploy VPS:** backup DB `data/backup_pre_early_order_*.db`, checkout branch `task/early-order-before-10am` (`1b1f120`), `docker compose up -d --build`, container `Up (healthy)`.
3. **Sesi Early Order Live (08:07:52 WIB, 30 Des 2026):**
   ```json
   {"id":85,"title":"Titip Makan Siang - Rabu, 30 Desember 2026","status":"OPEN",
    "cutoff_at":"2026-12-30T03:30:00Z","created_at":"2026-12-30T01:07:52.589955Z"}
   ```
   `03:30 UTC` = **10:30 WIB**, dibuka **08:07 WIB** → jendela early order aktif lebih dari 2 jam sebelum rapat jam 10.
4. **Pengumuman WA Grup MTN CORE:** `POST /api/v1/sessions/85/broadcast` → `status: success` ke `120363409564046383@g.us`, teks memuat:
   `• *Early Order:* Pesanan sebelum pukul 10:00 WIB sudah bisa dititip hari ini (masuk sesi yang sama, batas akhir 10:30 WIB)`
5. **Render Browser Headless (`chrome-headless-shell --dump-dom`):** badge `⏰ EARLY ORDER` dan `<div id="early-order-note">` **terlihat** (tanpa class `hidden`), status `MEMBUAT PESANAN`, countdown `139:56`, judul sesi hari ini.
6. **Pemulihan Proxy VPS:** `systemctl stop caddy && docker start traefik` (menggunakan `acme.json` existing yang sudah punya sertifikat untuk semua domain). Verifikasi: `https://titip-irzi.masmuf.cloud/api/health` → `{"status":"healthy","environment":"production"}`, `https://waha.masmuf.cloud/` → HTTP 200, `https://mufphoneuse.masmuf.cloud/` → TLS berhasil (404 dari upstream).

---

## 5. Catatan Operasional

- Mengubah jam buka cukup lewat `EARLY_ORDER_OPEN_HOUR` di `.env` lalu `docker compose up -d`; cutoff diatur lewat `DAILY_CUTOFF_HOUR` / `DAILY_CUTOFF_MINUTE` (default 10:30 WIB).
- Caddy yang panik saat ACME sengaja **di-stop, bukan di-disable/uninstall**, agar konfigurasi yang dibuat pihak lain tetap ada; bila ingin memakai Caddy kembali, perlu upgrade Caddy/certmagic dan memindahkan seluruh label Traefik lebih dulu.
- Tidak ada perubahan skema database; backup DB sebelum deploy tersedia di `/root/project/titip-makan/data/`.
