# Laporan Tugas: Multi-Menu Order dalam Satu Kali Pesan + Optimasi UX

## Nama Tugas
Memungkinkan user menambahkan lebih dari satu menu dalam satu kali kirim pesanan (*multi-menu order*) dengan UX keranjang sederhana di modal pesanan, tanpa mengubah rekap/agregasi/pembayaran koordinator.

- **Tanggal:** 30 Desember 2026
- **Branch:** `task/multi-menu-order`
- **Dokumen Terkait:** `docs/srs/SRS-MULTI-MENU-ORDER-001.md`, `docs/adr/ADR-MULTI-MENU-ORDER-0001.md`
- **Deploy VPS:** `/root/project/titip-makan` (`https://titip-irzi.masmuf.cloud`)

---

## 1. Masalah Sebelumnya
- Form `#order-form` di `templates/index.html` hanya mengirim satu item per `POST /api/v1/sessions/{id}/orders`.
- User yang ingin 2 menu (mis. makanan + minuman) harus membuka ulang modal, mengisi ulang nama/tenant, lalu submit berkali-kali.
- Rekap dan tabel koordinator sudah mendukung banyak baris per user, jadi batasannya murni di input UI + endpoint.

## 2. Solusi & Keputusan (ADR-MULTI-MENU-ORDER-0001)
**Draft cart di modal + endpoint batch atomik:**
- Tombol **➕ Tambah Menu Lain** memindahkan baris menu yang sedang diisi ke daftar draft (`draftOrderItems`) tanpa request ke server, lalu mengosongkan field item dan mempertahankan nama user.
- Daftar draft menampilkan jumlah, total harga, catatan per item, dan tombol hapus (✕).
- Label tombol simpan berubah dinamis: `Simpan 2 Menu • Rp 27.000` (termasuk baris yang masih diisi di form).
- Submit:
  - 1 item → tetap memakai endpoint lama `POST /orders` (backward-compatible, e2e lama tetap hijau).
  - >1 item (draft + baris form yang terisi) → `POST /api/v1/sessions/{session_id}/orders/batch` yang menyimpan semua baris dalam **satu commit atomik** via `OrderRepository.create_many()`.
- Validasi: maksimal 20 item, minimal 1 item, nama user/vendor/menu tidak boleh kosong (whitespace ditolak), sesi harus OPEN dan belum cutoff — jika gagal, **nol baris tersimpan**.
- Harga katalog tetap diisi otomatis per item (termasuk alias vendor seperti `Kantin Mamas`/`dapur bumbu`).
- Step sukses menampilkan semua menu + total; pesan WhatsApp (`buildOrderNotificationText`) mencantumkan semua menu, harga, dan total.
- Mode edit tetap single-item (tombol tambah menu & draft disembunyikan).

## 3. File yang Diubah
| File | Perubahan |
|---|---|
| `src/titip_makan/schemas/order.py` | `OrderItemCreate`, `OrderBatchCreate` (1–20 item), `OrderBatchOut` |
| `src/titip_makan/repositories/order_repository.py` | `create_many()` — `add_all` + satu commit + rollback bila error |
| `src/titip_makan/services/order_service.py` | Refactor validasi sesi & normalisasi item (`_get_open_session_for_order`, `_prepare_order_fields`), tambah `create_orders()` |
| `src/titip_makan/api/v1/sessions.py` | Endpoint `POST /{session_id}/orders/batch` |
| `src/titip_makan/templates/index.html` | Section draft list, tombol `#btn-add-another-menu`, hapus atribut `required` pada tenant/menu (validasi dipindah ke JS) |
| `src/titip_makan/static/js/app.js` | State draft, render list, hapus item, label tombol dinamis, submit batch/single, success preview & teks WA multi-item, validasi baru |
| `README.md` | Fitur #9 "Pesan Beberapa Menu Sekaligus" |
| Tests | `tests/unit/test_multi_menu_order.py` (5), `tests/integration/test_multi_menu_order_api.py` (2), `tests/e2e/test_multi_menu_e2e.py` (2) |

## 4. Bukti Verifikasi
1. **Unit + integration (gate CI):** `uv run ruff check .` → `All checks passed!`; `uv run pytest tests/unit tests/integration -q` → **100 passed**; full suite (`uv run pytest -q`) → **110 passed**.
2. **E2E browser headless (Playwright `headless=True`, DB terisolasi, WAHA dimatikan):**
   - `tests/e2e/test_multi_menu_e2e.py`: 2 passed — alur 2 menu via draft + hapus item + submit, dan alur 1 draft + baris form terisi submit bersama.
   - Seluruh `tests/e2e` (termasuk alur lama `test_browser_flow.py`): **9 passed**.
3. **Deploy VPS:**
   - Backup DB `data/backup_pre_multi_menu_*.db`, checkout `task/multi-menu-order` (`c43c663`), `docker compose up -d --build` → container Up, log startup bersih.
   - `https://titip-irzi.masmuf.cloud/api/health` → `{"status":"healthy","environment":"production"}`.
   - `/openapi.json` memuat route `/api/v1/sessions/{session_id}/orders/batch` (`batch_route: True`).
   - Render `chrome-headless-shell --dump-dom`: elemen `#btn-add-another-menu`, `#order-draft-section`, `#order-draft-list` ada di halaman live; sesi #85 tetap satu-satunya sesi hari ini (tidak ada duplikat setelah restart).
   - Catatan: pengujian submit order tidak dilakukan ke data produksi agar tabel antrean grup tidak tercemar; verifikasi submit dilakukan di E2E DB terisolasi + test integrasi.

## 5. Lesson Learned
- Atribut HTML `required` pada input tenant/menu memblokir submit saat user hanya mengirim item dari draft (field sedang kosong); validasi wajib dipindah ke JS agar alur draft + baris kosong tetap bisa submit.
- Menyimpan batch sebagai baris-baris `order_items` biasa menjaga kompatibilitas penuh dengan rekap, agregasi, dan pembayaran koordinator tanpa migrasi skema.
