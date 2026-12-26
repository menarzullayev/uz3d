# API va öyin serveriga kiriş

## Yöllar

`token` — seans kaliti, `Authorization: Bearer <token>` sarlavhasida yuboriladi.

| Sörov               | Kimga   | Javob                                                              |
| ------------------- | ------- | ------------------------------------------------------------------ |
| `POST /auth/guest`  | hammaga | `201 {token, account:{code,name,state,age}}`; juda köp bölsa `429` |
| `GET /me`           | token   | `{code,name,state,age}`                                            |
| `POST /auth/logout` | token   | `204`, shu seans yopiladi                                          |
| `POST /game/ticket` | token   | `201 {ticket, expiresIn:60}`; kalit yöq bölsa `503`                |
| `GET /health`       | hammaga | `200`, baza javob bermasa yoki migratsiya yetişmasa `503`          |

Mijoz çiptani öyin serveriga `hello.token` da beradi. Çipta bir marta işlaydi; öyin serveri qayta işga tuşsa,
oldin berilgan çiptalar ötmaydi (mijoz yangisini oladi). Yaroqsiz çipta — `bad-token`. Bir akkaunt ikkinçi marta
kirsa, birinçisi `elsewhere` bilan uziladi.

Çeklovlar: bitta tarmoqdan (IPv6 da /64) daqiqasiga 600 sörov; `POST /auth/guest` uçun tarmoqdan 30, IPv6 /48 dan
300 va hammadan 3000 (10 daqiqada). Brauzerdan kelgan `POST /auth/guest` faqat `API_CORS_ORIGINS` dagi sahifadan
qabul qilinadi (sahifa va API bitta manzilda bölsa ham u röyxatda turişi kerak).

Ma'lum kamçilik: seansdan çiqiş öyindagi ulanişni uzmaydi va oldin olingan çipta 60 soniya amal qiladi.

## Brauzer mijozi

Sahifa `VITE_API_URL` bilan qurilsa, mijoz birinçi kirişda mehmon akkaunti oçadi (seans `localStorage` da), har
ulanişdan oldin çipta oladi. Manzil berilmasa nomsiz mehmon bölib ulanadi; kalitli öyin serveri uni kiritmaydi.

## Sozlamalar

| Özgaruvçi              | Qayerda | Nima                                                |
| ---------------------- | ------- | --------------------------------------------------- |
| `DATABASE_URL`         | API     | majburiy                                            |
| `TICKET_PRIVATE_KEY`   | API     | çiptani imzolaydi; bölmasa çipta berilmaydi         |
| `TICKET_PUBLIC_KEY`    | öyin    | çiptani tekşiradi; bölmasa kiriş öçiq, hamma mehmon |
| `API_CORS_ORIGINS`     | API     | öyin sahifasining manzillari, vergul bilan          |
| `API_REQUEST_LIMIT`    | API     | bitta tarmoqdan daqiqasiga sörov, odatda 600        |
| `API_GUEST_LIMIT`      | API     | bitta tarmoqdan 10 daqiqada yangi mehmon, odatda 30 |
| `API_GUEST_LIMIT_ALL`  | API     | hammadan 10 daqiqada, odatda 3000                   |
| `API_PORT`, `API_HOST` | API     | odatda 4600, 127.0.0.1                              |

Kalit juftini yasaş (ekranga çiqmaydi, faylga qoşiladi):

```bash
node apps/api/scripts/ticket-keys.mjs <API env fayli> <öyin env fayli>
```

Tarmoqqa oçiladigan öyin serverida `TICKET_PUBLIC_KEY` albatta bölsin.
