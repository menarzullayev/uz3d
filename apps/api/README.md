# API va öyin serveriga kiriş

## Yöllar

`token` — seans kaliti, `Authorization: Bearer <token>` sarlavhasida yuboriladi.

| Sörov                                     | Kimga              | Javob                                                                           |
| ----------------------------------------- | ------------------ | ------------------------------------------------------------------------------- |
| `POST /auth/guest`                        | hammaga            | `201 {token, account:{code,name,state,age}}`; juda köp bölsa `429`              |
| `POST /auth/login/google`, `.../telegram` | hammaga yoki token | `{idToken}` → `200 {token, account}`                                            |
| `GET /me`                                 | token              | `{code,name,state,age}`                                                         |
| `POST /me/age`                            | token              | `{birthDate:"YYYY-MM-DD"}` bir marta; `/me` javobi qaytadi, ikkinçi marta `409` |
| `POST /auth/logout`                       | token              | `204`, shu seans yopiladi                                                       |
| `POST /game/ticket`                       | token              | `201 {ticket, expiresIn:60, guest}`; kalit yöq bölsa `503`                      |
| `GET /health`                             | hammaga            | `200`, baza javob bermasa yoki migratsiya yetişmasa `503`                       |

Mijoz çiptani öyin serveriga `hello.token` da beradi. Çipta bir marta işlaydi; öyin serveri qayta işga tuşsa,
oldin berilgan çiptalar ötmaydi (mijoz yangisini oladi). Yaroqsiz çipta — `bad-token`. Bir akkaunt ikkinçi marta
kirsa, birinçisi `elsewhere` bilan uziladi.

Çeklovlar: bitta tarmoqdan (IPv6 da /64) daqiqasiga 600 sörov; `POST /auth/guest` uçun tarmoqdan 30, IPv6 /48 dan
300 va hammadan 3000 (10 daqiqada). Brauzerdan kelgan `POST /auth/guest` faqat `API_CORS_ORIGINS` dagi sahifadan
qabul qilinadi (sahifa va API bitta manzilda bölsa ham u röyxatda turişi kerak).

Ma'lum kamçilik: seansdan çiqiş öyindagi ulanişni uzmaydi va oldin olingan çipta 60 soniya amal qiladi.

## Google va Telegram

Mijoz tasodifiy `verifier` (kamida 32 belgi) yasaydi, uning SHA-256 qiymatini (base64url) provayderga `nonce`
qilib beradi, qaytgan ID tokenni `{idToken, verifier}` qilib yuboradi. `Authorization` bölmasa — şu kirişga
bog'langan akkaunt oçiladi, bölmasa yangisi yaratiladi. `Authorization` bilan — kiriş şu akkauntga qöşiladi
(mehmon hamma narsasi bilan `active` böladi) va eski token örniga yangisi beriladi. Kiriş usuli bor akkauntga
yana bittasini qöşiş uçun seans 10 daqiqadan yangi bölişi kerak (`403 sign in again first`).

- `409` — bu kiriş boşqa akkauntniki yoki akkauntda şu provayderdan boşqasi bor. `401` — token yaroqsiz.
  `503` — client id berilmagan yoki provayder kalitlari olinmadi.
- Token bir marta va berilganidan 5 daqiqa içida qabul qilinadi; API işga tuşguniça berilgani ötmaydi.
- Faqat provayderdagi doimiy raqam (`sub`) saqlanadi: ism, pocta, rasm, telefon saqlanmaydi.
- Sirli kalit kerak emas. Telegram da imzo algoritmi `RS256` bölsin (BotFather dagi standart qiymat).

## Yoş

Yoşni öyinçi özi aytadi, bir marta. 12 yoşdan kiçikka çipta berilmaydi (`403 too young`); aytmagan öyinçi 12+
rejimida. 18 yoşga tölgani öz-özidan hisobga olinadi. `GAME_ADULTS_ONLY=1` li öyin serveri faqat kattalarni
kiritadi (`adults-only`). Pulli quti özi aytgan yoş bilan oçilmaydi (baza qoidasi).
Özi aytilgan yoş akkauntga yoziladi, odamga emas: yangi akkaunt oçgan kişi boşqa javob bera oladi. Xato
yozilgan sanani faqat qöllab-quvvatlaş tuzata oladi (panel keyin).

## Brauzer mijozi

Sahifa `VITE_API_URL` bilan qurilsa, mijoz birinçi kirişda mehmon akkaunti oçadi (seans `localStorage` da), har
ulanişdan oldin çipta oladi. Haqiqiy kirişli akkauntning seansi tugasa yangi mehmon oçilmaydi: holat `signed-out`. Manzil berilmasa nomsiz mehmon bölib ulanadi; kalitli öyin serveri uni kiritmaydi.

## Öyinda saqlaş

Öyin serveri öyinçi turgan joyni har 10 soniyada va çiqişda saqlaydi. Pul, tajriba, buyurtma, topilgan joylar va
mulk qoidalar `saves` xizmatidan foydalanganda saqlanadi (`apps/game/src/save`). Har bir özgariş avval faylga,
keyin bazaga yoziladi: server öldirilsa, qayta yonganda fayldan yoziladi va ikki marta tölanmaydi. Baza rad etgan
yozuv `*.failed` faylida qoladi. Hozircha bitta bazaga bitta öyin serveri: hamyon va egalik server xotirasida.

## Şikoyat, blok, jazo

| Sörov                              | Kimga     | Javob                                                                       |
| ---------------------------------- | --------- | --------------------------------------------------------------------------- |
| `POST /reports`                    | token     | `{player, subject, category, body?}` → `201 {id}`; 10 daqiqada 10 ta, `429` |
| `GET`, `POST`, `DELETE /blocks...` | token     | röyxat; `POST /blocks/:code`, `DELETE /blocks/:code` → `204`                |
| `GET /me/sanctions`                | token     | `[{id,kind,reason,from,until,revokedAt,appeal}]`                            |
| `POST /me/sanctions/:id/appeal`    | token     | `{body}` → `201`, ikkinçi marta `409`                                       |
| `GET /mod/cases?state=open`        | nazoratçi | ochiq işlar, şoşilinçi birinçi                                              |
| `GET /mod/cases/:id`               | nazoratçi | şikoyatlar va oldingi jazolar                                               |
| `POST /mod/cases/:id`              | nazoratçi | `{}` = rad; `{sanction:{kind,reason,hours?}}`                               |
| `GET /mod/appeals`                 | nazoratçi | kutayotgan arizalar                                                         |
| `POST /mod/appeals/:id`            | nazoratçi | `{state:"upheld"\|"overturned"}` → `204`                                    |

`player` va `code` — öyinçining ochiq kodi. Avtomatik filtr yöq (0003.A26): hammasini odam köradi. `suspension` va
`permanent_ban` amal qilayotgan akkauntga çipta berilmaydi (`403 suspended`), öyindagisi 10 soniyada uziladi;
seans qoladi, sababni körib ariza berişi mumkin. `text_mute` va blok öyin chatiga ta'sir qiladi. `voice_mute`,
`trade_lock` yozib qöyiladi, hali qöllanmaydi.

Nazoratçi rolini faqat baza egasi qölda beradi (mehmon bölmagan, ochiq akkauntga):

```sql
insert into iam.account_role (account_id, role_id)
select a.id, r.id from iam.account a, iam.role r where a.public_code = '<kod>' and r.code = 'moderator';
```

## Menyular uçun akkaunt xizmati

`ctx.find('account')` (`apps/web/src/net/account.ts`): `me()`, `declareAge()`, `logout()`, `google(element, done)`,
`telegram(done)`. Sahifa `VITE_GOOGLE_CLIENT_ID`, `VITE_TELEGRAM_CLIENT_ID` bilan qurilmasa şu kiriş öçiq
(`providers` da yöq). Provayder kutubxonasi faqat kiriş soralganda yuklanadi: sahifada CSP bölsa
`accounts.google.com` va `oauth.telegram.org` ga ruxsat, `Cross-Origin-Opener-Policy` esa `same-origin` bölmasligi
kerak.

## Sozlamalar

| Özgaruvçi              | Qayerda   | Nima                                                    |
| ---------------------- | --------- | ------------------------------------------------------- |
| `DATABASE_URL`         | API, öyin | API uçun majburiy; öyinda bölmasa hec narsa saqlanmaydi |
| `TICKET_PRIVATE_KEY`   | API       | çiptani imzolaydi; bölmasa çipta berilmaydi             |
| `TICKET_PUBLIC_KEY`    | öyin      | çiptani tekşiradi; bölmasa kiriş öçiq, hamma mehmon     |
| `GAME_SAVE_DIR`        | öyin      | saqlanmay qolganlar fayli, odatda `apps/game/data`      |
| `GOOGLE_CLIENT_ID`     | API       | bölmasa Google bilan kiriş öçiq                         |
| `TELEGRAM_CLIENT_ID`   | API       | BotFather bergan Client ID; bölmasa Telegram öçiq       |
| `API_CORS_ORIGINS`     | API       | öyin sahifasining manzillari, vergul bilan              |
| `API_REQUEST_LIMIT`    | API       | bitta tarmoqdan daqiqasiga sörov, odatda 600            |
| `API_GUEST_LIMIT`      | API       | bitta tarmoqdan 10 daqiqada yangi mehmon, odatda 30     |
| `API_GUEST_LIMIT_ALL`  | API       | hammadan 10 daqiqada, odatda 3000                       |
| `API_REPORT_LIMIT`     | API       | bitta akkauntdan 10 daqiqada şikoyat, odatda 10         |
| `API_PORT`, `API_HOST` | API       | odatda 4600, 127.0.0.1                                  |

Kalit juftini yasaş (ekranga çiqmaydi, faylga qoşiladi):

```bash
node apps/api/scripts/ticket-keys.mjs <API env fayli> <öyin env fayli>
```

Tarmoqqa oçiladigan öyin serverida `TICKET_PUBLIC_KEY` albatta bölsin.
