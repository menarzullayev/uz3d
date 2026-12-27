# Baza

PostgreSQL 18 + PostGIS + pgvector (`db/Dockerfile`).

| Fayl                      | Nima                                                                               |
| ------------------------- | ---------------------------------------------------------------------------------- |
| `model/*.er`, `logic.sql` | baza qanday bölişi kerak; `schema.sql` modeldan yasaladi (`python db/generate.py`) |
| `migrations/`             | bazani oldingi holatdan yangisiga olib boradigan qadamlar, tartib bilan            |
| `migrate.py`              | qadamlarni qöllaydi va qaytaradi, har qanday `psql` orqali                         |
| `with-db.mjs`             | buyruqni migratsiyalardan qurilgan vaqtinçalik bazada yurgizadi (sinovlar)         |
| `test.sh`                 | hammasini toza konteynerda tekşiradi                                               |

## Özgariş kiritiş

1. `model/*.er` yoki `logic.sql` ni özgartir, `python db/generate.py`.
2. `migrations/NNNN_nomi.sql` va `NNNN_nomi.down.sql` yoz. Qöllanib bölgan fayl özgartirilmaydi.
3. `pnpm --filter @uz3d/api db:types`: API turlari yangi bazadan qayta yasaladi.
4. `test.sql` ga tekşiruv qoş, `bash db/test.sh`. U migratsiyalar bilan model bir xil baza berişini,
   har qadam ortga qaytişini va zaxiradan tiklanişni tekşiradi.

## Serverlarning rollari

API va öyin serveri bazaga `postgres` bölib emas, öz roli bilan ulanadi (`uz3d_api`, `uz3d_game`, migratsiya 0015).
Har rolga faqat serverning kodi qiladigan iş berilgan: jadval, kerak joyda ustun. Rol hech narsa yarata va öçira
olmaydi. `postgres` faqat migratsiya va zaxira uçun.

- Rollar parolsiz yaratiladi. Joylaşda: `alter role uz3d_api login password '...'` (parol buyruq qatorida emas,
  `psql` ning kiriş oqimida).
- **Yangi jadval yoki yangi sörovga ruxsat özi berilmaydi:** sinovda `permission denied` çiqadi, yangi migratsiyada
  `grant` yoziladi. Trigger, `on conflict`, `returning` va `for update` ham ruxsat söraydi.
- Zaxirani toza bazaga (yangi server yoki tiklaş maşqi) tiklaşdan oldin rollar yaratiladi, aks holda `pg_restore`
  töxtaydi: `create role uz3d_api; create role uz3d_game;`
- Server buzib kirilgan deb gumon qilinsa: `alter role uz3d_api reset all;` va yangi parol (`uz3d_game` ham). Rol öz
  paroli va sozlamasini özgartira oladi.

## Serverda qöllaş

Avval zaxira, keyin qadamlar:

```bash
docker exec <konteyner> pg_dump -U postgres -Fc uz3d > uz3d-$(date +%F-%H%M).dump
python db/migrate.py up -- docker exec -i <konteyner> psql -U postgres -d uz3d
```

Har fayl bitta tranzaksiya: yarmida uzilsa, hech narsa qolmaydi va buyruqni qayta yurgizsa böladi.

## Orqaga qaytiş

- Oxirgi qadamni bekor qiliş: `python db/migrate.py down -- <psql buyrug'i>`.
  Qaytariş ma'lumotni yöqotadigan bölsa (masalan `uz_latn` matn yozilgan bölsa), rad etiladi.
- Boşlanğiç sxema va rad etilgan qaytariş uçun zaxiradan tiklanadi, yangi bazaga:

```bash
docker exec <konteyner> createdb -U postgres uz3d_restored
docker exec -i <konteyner> pg_restore -U postgres --exit-on-error -d uz3d_restored < uz3d-....dump
```

Tekşirib bölgaç, ilova `DATABASE_URL` i yangi bazaga ötkaziladi. Eski baza öçirilmaydi.
