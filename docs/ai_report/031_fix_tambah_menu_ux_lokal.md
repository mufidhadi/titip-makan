# Laporan Perbaikan: Tombol "Tambah Menu Lain" — Uji Lokal Saja

## Konteks
Laporan user: tombol **Tambah Menu Lain** tidak bekerja dengan baik di production. Instruksi: **uji di local dulu, jangan langsung deploy ke production**.

- **Tanggal:** 30 Desember 2026
- **Lingkungan uji:** lokal (`http://127.0.0.1:8091`, DB SQLite terisolasi, WAHA dimatikan)
- **Status deploy:** **BELUM di-deploy ke VPS** — VPS tetap di commit `f9c69e2` (diverifikasi via `git log` di VPS)

## Akar Masalah yang Ditemukan & Diperbaiki

1. **Cache browser menyajikan `app.js` lama (penyebab paling mungkin tombol tidak bereaksi)**
   - `/static/js/app.js` sebelumnya dikirim tanpa header `Cache-Control`; browser bisa memakai cache lama sehingga HTML baru (ada tombol) dipasangkan dengan JS lama (tidak punya listener tombol) → klik tidak melakukan apa-apa.
   - Perbaikan:
     - Middleware di `src/titip_makan/main.py`: `/static/*` dan respons HTML diberi `Cache-Control: no-cache, must-revalidate`.
     - Helper `asset_url()` di `src/titip_makan/api/web.py` menambahkan `?v=<mtime>` pada semua `<script>`/`<link>` statis di seluruh template (`base.html`, `index.html`, `coordinator.html`, `leaderboard.html`, `history.html`).

2. **Toast menutupi & memblokir tap tombol di mobile**
   - Di viewport mobile kecil, toast (fixed bottom-right, `pointer-events-auto`) berada tepat di atas area tombol modal dan bisa menelan tap berikutnya.
   - Perbaikan: toast di `base.html` diubah menjadi `pointer-events-none` (hanya informasional, klik menembus ke tombol di bawahnya). Diuji via computed style `pointer-events === "none"` saat toast aktif.

3. **UX input tenant setelah menambah menu**
   - Sebelumnya field tenant dikosongkan setiap klik Tambah Menu Lain sehingga user harus mengetik ulang warung yang sama. Sekarang tenant dipertahankan (menu/catatan/harga dikosongkan), fokus pindah ke field menu.
   - Karena tenant kini tertinggal terisi, validasi submit diperbaiki: jika draft sudah berisi item dan field menu kosong, klik Simpan Pesanan tetap mengirim draft (tidak terblokir oleh tenant yang tertinggal).
   - Ditambah batas maksimal 20 menu di UI (selaras dengan validasi backend) dan `aria-live="polite"` pada daftar draft.

## Bukti Verifikasi Lokal
- `uv run ruff check .` → **All checks passed!**
- `uv run pytest tests/unit tests/integration -q` → **101 passed** (termasuk test baru `tests/integration/test_static_cache.py`: memastikan URL asset ber-`?v=` dan header `Cache-Control: no-cache`).
- `uv run pytest -q` → **111 passed** (seluruh unit, integration, e2e).
- `tests/e2e/test_multi_menu_e2e.py` (headless, DB terisolasi): 2 skenario lulus — draft 2 menu + hapus item + submit; dan 1 draft + baris form terisi submit bersama. Ditambah assertion tenant tetap terisi setelah tambah menu dan toast `pointer-events: none`.
- `tests/e2e` seluruhnya: **10 passed**.

## Langkah Setelah User Setuju
1. Review/approve hasil lokal.
2. Push branch & deploy ke VPS (`git pull` + `docker compose up -d --build`), lalu verifikasi live (hard refresh browser karena URL asset sudah ber-`?v=<mtime>` otomatis).
