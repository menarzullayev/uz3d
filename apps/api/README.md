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

Mijoz çiptani öyin serveriga `hello.token` da beradi. Çipta bir marta ishlaydi. Bir akkaunt ikkinçi marta
kirsa, birinçisi `elsewhere` xatosi bilan uziladi. Xato kodlari: `login-needed`, `bad-ticket`, `elsewhere`,
`full`.

## Sozlamalar

| Özgaruvçi              | Qayerda | Nima                                                                     |
| ---------------------- | ------- | ------------------------------------------------------------------------ |
| `DATABASE_URL`         | API     | majburiy                                                                 |
| `TICKET_PRIVATE_KEY`   | API     | çiptani imzolaydi; bölmasa öyinga kiriş öçiq                             |
| `TICKET_PUBLIC_KEY`    | öyin    | çiptani tekşiradi; bölmasa server faqat `--anonymous` bilan ishga tuşadi |
| `API_CORS_ORIGINS`     | API     | öyin sahifasining manzillari, vergul bilan                               |
| `API_GUEST_LIMIT`      | API     | bitta tarmoqdan 10 daqiqada yangi mehmon, odatda 30                      |
| `API_GUEST_LIMIT_ALL`  | API     | hammadan 10 daqiqada, odatda 3000                                        |
| `API_PORT`, `API_HOST` | API     | odatda 4600, 127.0.0.1                                                   |

Kalit juftini yasaş (ekranga çiqmaydi, faylga qoşiladi):

```bash
node apps/api/scripts/ticket-keys.mjs <env fayli>
```

Mahalliy işda `pnpm --filter @uz3d/game dev` kalitsiz, hammani kiritadi (`--anonymous`). Tarmoqqa oçilgan serverda
bu bayroq işlatilmaydi.
