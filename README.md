# Kampus Maze Pixel

Game web maze 2D pixel bertema kampus. Pemain adalah mahasiswa yang harus
mengumpulkan semua item wajib di tiap gedung, menghindari monster tugas &
deadline, lalu mencapai pintu keluar. Nyawa habis = Game Over, lalu ulangi
level.

## Fitur

- 5 level per gedung: Gerbang & Taman Kampus, Perpustakaan, Gedung Kelas,
  Kantin & Pusat Mahasiswa, Aula Wisuda
- Sistem 3 nyawa (hearts), heart pickup langka, skor + bonus waktu
- Monster tugas (kertas marah) dan deadline (alarm) yang berpatroli di maze
- Suara in-game prosedural Web Audio: musik chiptune loop + SFX
  (pickup, pintu terbuka, kena musuh, level selesai, game over, wisuda),
  tombol mute & slider volume
- Kontrol keyboard (WASD/panah, P jeda, M mute) dan D-pad sentuh di HP
- Ringan: tanpa aset gambar/audio eksternal, semua digambar prosedural
  dengan Canvas, cocok dideploy sebagai situs statis (mis. Vercel)

## Menjalankan

Buka langsung `index.html` di browser, atau serve statis:

```bash
python -m http.server 8000
# lalu buka http://localhost:8000
```

## Test

```bash
node --check game.js
node --check audio.js
node --check levels.js
node tests/validate.test.mjs   # validasi level (anti soft-lock), audio, wiring HTML
node tests/smoke-cdp.mjs       # smoke test browser Edge headless (skip jika tak ada Edge)
```

## Struktur

- `index.html` — halaman, HUD, overlay menu/pause/selesai/game over/wisuda
- `style.css` — tampilan pixel & kontrol sentuh
- `levels.js` — data 5 level & palet warna per gedung
- `audio.js` — mesin suara Web Audio (BGM chiptune + SFX)
- `game.js` — engine: input, collision, AI musuh, sprite, state game
- `tests/` — validator level & smoke test browser
