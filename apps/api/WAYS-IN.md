# Serverga hamma kiriş yöllari

Xavfsizlik köriği uçun: koddagi holat (2026-12-28, main + PR 487). Server yöli, xabari, porti yoki huquqi özgarsa,
şu sahifa ham özgaradi. Repozitoriy oçiq: har bir himoya kodni öqigan odamga qarşi ham turişi kerak.

## Portlar

Kompyuterda hammasi faqat `127.0.0.1`: mijoz 4400, koʻrik (`preview`) 4401, panel 4402, öyin serveri 4500, hisob xizmati 4600.

Sinov serverida (`deploy/server.sh`):

| Konteyner                          | Tarmoq                    | Kim yeta oladi                                    |
| ---------------------------------- | ------------------------- | ------------------------------------------------- |
| `uz3d-web` (Caddy), 80             | nashr qilingan bitta port | uy tarmoği                                        |
| `uz3d-web`, 81                     | tunnel va içki tarmoq     | jamoat (`tunnel on` dan keyin); içki konteynerlar |
| `uz3d-game`, `uz3d-api`, `uz3d-db` | içki (`--internal`)       | faqat proksi va bir-biri                          |
| `uz3d-backup` (`daily/` ga damp)   | içki                      | hech kim ulanmaydi                                |
| `uz3d-tunnel` (cloudflared)        | tashqariga va 81-portga   | Cloudflare                                        |

API va öyin serveri bazaga superfoydalanuvçi bölib emas, öz roli bilan ulanadi (`uz3d_api`, `uz3d_game`; `db/README.md`).

Proksi (`deploy/Caddyfile`): `/ws` va `/health/game` (faqat 80-portda) öyin serveriga, `/api/*` hisob xizmatiga; `X-Forwarded-For` ni
özi yozadi; 81-portda istalgan xususiy manzildan kelgan `Cf-Connecting-Ip` ga işonadi. 81-portda `404`: `/api/mod*`, `/api/staff*`, `/panel*`,
`/health/game`, `/check*` va kodlangan `/` li (`%2f`) `/api` manzillari. `/mod` va `/staff` uçun ikkinçi devor:
proksi 80-portdan kelgan sörovga `X-Uz3d-House: 1` qöyadi (81-portda mijoz yozganini olib taşlaydi); proksi ortidagi
API (`API_TRUST_PROXY` berilgan) busiz bu yöllarga `404` deydi. Faqat uy tarmoğida (80-port) `GET /check/report`
parolsiz: sörov satri va `User-Agent` `/reports/check.log` ga yoziladi, `deploy/check/iphone.mjs` uni tozalab öqiydi.
Serverga boşqaruv yöli — SSH: `deploy/staging.mjs` kodni yuklab, öşa yerda bajaradi.

## Kimligini nima bilan isbotlaydi

| Belgi                 | Qanday                                                                          | Muddati, çegarasi                                  |
| --------------------- | ------------------------------------------------------------------------------- | -------------------------------------------------- |
| Seans tokeni          | `Authorization: Bearer <uuid>.<32 bayt>`, bazada faqat SHA-256                  | 90 kun işlatilmasa tugaydi; cookie yöq             |
| Öyin çiptasi          | Ed25519 imzo; öyin serverida faqat oçiq kalit                                   | 60 s, bir marta, server yongandan keyin imzolangan |
| Mehmonning yopiq kodi | AES-256-GCM (akkaunt + kun)                                                     | 30 kun; boşqalar doimiy kodni körmaydi             |
| Google / Telegram     | `idToken` RS256: beruvçi, auditoriya, `verifier` xeşi `nonce` da                | 5 daqiqa, bir marta                                |
| Payme                 | `Authorization: Basic`, kalit                                                   | kalitsiz `503`                                     |
| Click                 | sörovdagi MD5 imzo (Click protokoli)                                            | kalitsiz `503`                                     |
| Xodim                 | rol (`moderator`, `cashier`) faqat bazada qölda beriladi; akkaunt faol, jazosiz | `moderation.*`: 12 soat içida kirilgan seans       |

## Hisob xizmati (`apps/api`)

Hammasiga: bitta tarmoqdan daqiqasiga 600 sörov (IPv6 /48 dan 10x), tana 256 KB, CORS — faqat `API_CORS_ORIGINS`, zod sxema.

| Yöl                                                     | Kim                                       | Alohida çegara                                                                                                               |
| ------------------------------------------------------- | ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `GET /health`                                           | hamma                                     |                                                                                                                              |
| `POST /faults`, `POST /faults/frames`                   | hamma, akkauntsiz; begona `Origin` `403`  | tarmoqdan 10 daqiqada 20 (`API_FAULT_LIMIT`), /48 dan soatiga 200, jami 600 (har turiga)                                     |
| `POST /faults/report`                                   | hamma, akkauntsiz                         | tarmoqdan 10 daqiqada 6, /48 dan soatiga 30, jami kuniga 200; rasm faqat 120 KB JPEG                                         |
| `POST /auth/guest`                                      | hamma; begona `Origin` `403`              | 10 daqiqada tarmoqdan 30 (sinov serverida 300, tunnel bilan 200), /48 dan 10x, jami 3000 (IPv6 /32, IPv4 /16 dan uçdan biri) |
| `POST /auth/login/:provider`                            | hamma; token bilan — qöşiş                | qöşiş uçun yangi seans                                                                                                       |
| `POST /game/invite`                                     | token, 18+, jazosiz                       | 10 daqiqada akkauntdan 10, tarmoqdan 100, /48 dan 300; kod 128 bit, bir martalik, 1 soat, bazada xeşi                        |
| `POST /auth/logout`, `GET /me`, `POST /game/ticket`     | token                                     | jazodagiga çipta yöq                                                                                                         |
| `GET /race/:track/top`, `GET /race/:track/ghost`        | token                                     | 10 daqiqada 120; ism faqat kirgan 18+ niki, jazodagilar köringan emas                                                        |
| `POST /me/age`                                          | token                                     | bir marta; 12 yoşgaça bölsa faqat çipta berilmaydi                                                                           |
| `POST /reports`                                         | token, jazosiz                            | 10 daqiqada akkauntdan 10, tarmoqdan 60, /48 dan 200                                                                         |
| `GET`, `POST`, `DELETE /blocks...`                      | token                                     | 500 tagaça                                                                                                                   |
| `GET /me/sanctions`, `POST /me/sanctions/:id/appeal`    | token, faqat özi                          | bitta ariza (doimiy ban: yana bitta)                                                                                         |
| `GET /me/export`                                        | token, yangi seans (mehmondan söralmaydi) | soatiga 3                                                                                                                    |
| `POST /me/delete`                                       | token, yangi seans, öz kodi               |                                                                                                                              |
| `GET /me/identities`, `DELETE /me/identities/:provider` | token; öçirişga yangi seans               | oxirgisi va jazodagi öçirilmaydi                                                                                             |
| `POST /auth/logout-all`, `GET/POST/DELETE /me/consents` | token                                     |                                                                                                                              |
| `GET /shop`                                             | hamma                                     |                                                                                                                              |
| `POST /shop/orders`, `GET /me/orders`                   | token                                     | 10 daqiqada 20 buyurtma                                                                                                      |
| `POST /pay/payme`, `POST /pay/click`                    | faqat provayder kaliti bilan              |                                                                                                                              |
| `GET /mod/cases`, `/mod/cases/:id`, `/mod/appeals`      | `moderation.read`                         | köriş auditga yoziladi                                                                                                       |
| `POST /mod/cases/:id`, `/mod/appeals/:id`               | `moderation.decide`                       | özi haqidagi va özi şikoyat qilganini hal qilmaydi                                                                           |
| `POST /mod/sanctions/:id/lift`                          | `moderation.decide`                       | faqat özinikini bekor qila olmaydi; auditga                                                                                  |
| `GET /staff/players`                                    | `moderation.read`                         | 10 daqiqada 30; har karta auditga                                                                                            |
| `GET /staff/server`                                     | `moderation.read`                         |                                                                                                                              |
| `POST /staff/refunds`                                   | `pay.refund`                              | ikkinçi tasdiq talab qilinadi, u hali yöq: hammaga `403`                                                                     |

## Öyin serveri (`apps/game`)

`GET /health` — ulanişlar, öyinçilar, jismlar, tik vaqti, xatolar soni (faqat uy tarmoğidan; tunnel orqali `404`).

`WS /ws`: xabar 5 KB gaça; salom (`hello`) 10 s içida; 30 s jim bölsa uziladi (uWebSockets qoidasi; sinalmagan); öqimagan mijozga navbat 64 KB.
Salomsiz ulanişlar: jami 300; 150 dan oşgandagina manzildan 10, tarmoqdan 60 (3 s muhlat). Salomlilar: çiptasiz manzildan 40, çiptali
rejimda şaharning yarmi (300); jami 600; akkauntga bitta seans. `Origin` tekşirilmaydi (cookie yöq).

| Xabar           | Çegara va tekşiruv                                                                                                              |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| ikkilik `input` | soniyasiga 30; tezlik, xarita çeti va balandlik tekşiriladi, devor yöq; balandlik faqat şahar yer maʼlumoti yuklansa            |
| `hello`         | çipta; `adults-only` serverda faqat kattalar                                                                                    |
| qolgan hammasi  | soniyasiga 10 (`ping` ham)                                                                                                      |
| `chat`          | pastda                                                                                                                          |
| `car`           | faqat öz moşinasi körinişi; pullik rang tekşiriladi                                                                             |
| `ride`          | avtobusga çiqiş va tuşiş                                                                                                        |
| `play`          | iş, mulk, biznes, döken, döstlik: pulni server hisoblaydi; `social gift` öyinçidan öyinçiga pul beradi (kunlik çegara xotirada) |

`chat`: 300 belgi (eşitiladigani 200); 2 s da 1, 30 s da 5; yoş guruhlari bir-birini eşitmaydi; yoşini aytmagan
yozmaydi; matn filtrlanmaydi; blok va `text_mute` qöllanadi. Öyinga kirgandan 2 s keyin yoziladi; har satr
yuboruvçining ismi va şikoyat kodi bilan keladi.

Jazo va blok bazadan öqiladi: blokni, jazoni va uning bekor qilinişini API `NOTIFY` bilan darhol aytadi (u yetmasa,
10 s içida öqiladi). Öqilmagan
qoidalar odamlarni ajratib turadi. Şikoyat kelsa, öyin serveri eşitilgan çat satrlarini `social.report.heard` ga
yozadi. Saqlanmagan pul va tajriba `/saves/journal-4500.jsonl` jurnalida turadi va yonganda bazaga qayta yoziladi.

## Sirlar va baza

`TICKET_PRIVATE_KEY` faqat hisob xizmatida, öyin serverida `TICKET_PUBLIC_KEY`; `TUNNEL_TOKEN` server
papkasidagi faylda; repozitoriyda kalit yöq; sinov serveriga pul kalitlari berilmaydi (tölov öçiq). Ikkala server `DATABASE_URL` bilan bazaga ulanadi; API öyin
serveriga `moderation` va `report` kanallari orqali xabar beradi.

## Muhit özgaruvçilari nimani oçadi

| Özgaruvçi                                  | Nima böladi                                                                       |
| ------------------------------------------ | --------------------------------------------------------------------------------- |
| `TICKET_PUBLIC_KEY` yöq (öyin)             | **har kim çiptasiz kiradi** (faqat lokalda)                                       |
| `DATABASE_URL` yöq (öyin)                  | **ban va blok qöllanmaydi** (faqat lokalda)                                       |
| `GAME_HOST`, `API_HOST`                    | qaysi manzilda eşitiladi (odatda `127.0.0.1`)                                     |
| `GAME_HOST` `127.0.0.1` emas               | yuqoridagi ikkisisiz server işga tuşmaydi                                         |
| `GAME_ADDRESS_HEADER`, `API_TRUST_PROXY`   | kimning manzili işonarli                                                          |
| `API_*_LIMIT`, `GAME_ADULTS_ONLY`          | çegaralar; faqat kattalar                                                         |
| `GAME_WEATHER_URL`                         | ob-havo manbasi; soʻrovda faqat Toshkent koordinatasi ketadi. Boʻş: öz jadvalimiz |
| `PAY_MODE`, `CLICK_TEST_SERVICE`, kalitlar | tölov yöllari (kalitsiz öçiq)                                                     |
