# API va öyin serveriga kiriş

## Yöllar

`token` — seans kaliti, `Authorization: Bearer <token>` sarlavhasida yuboriladi.

| Sörov                                     | Kimga              | Javob                                                                                                         |
| ----------------------------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------- |
| `POST /auth/guest`                        | hammaga            | `201 {token, account:{code,name,state,age}}`; juda köp bölsa `429`                                            |
| `POST /auth/login/google`, `.../telegram` | hammaga yoki token | `{idToken}` → `200 {token, account}`                                                                          |
| `GET /me`                                 | token              | `{code,name,state,age}`                                                                                       |
| `POST /me/age`                            | token              | `{birthDate:"YYYY-MM-DD"}` bir marta; `/me` javobi qaytadi, ikkinçi marta `409`                               |
| `POST /auth/logout`                       | token              | `204`, shu seans yopiladi                                                                                     |
| `POST /game/ticket`                       | token              | `201 {ticket, expiresIn:60, guest}`; kalit yöq bölsa `503`. `{friend}` bilan: javobda `friend: near/gone/age` |
| `POST /game/invite`                       | token, 18+         | `201 {code, expiresIn:3600}`; 10 daqiqada 10                                                                  |
| `GET /race/:track/top?period=week\|all`   | token              | 20 ta eng yaxshi vaqt va özining örni                                                                         |
| `GET /race/week`                          | token              | haftaning poygasi: `{track, ends, prizes, last?: {track, list}}`                                              |
| `GET /race/:track/ghost?who=record\|me`   | token              | `{ms, hz, data}`; `data`: `@uz3d/core/ghost`                                                                  |
| `GET /health`                             | hammaga            | `200`, baza javob bermasa yoki migratsiya yetişmasa `503`                                                     |

Mijoz çiptani öyin serveriga `hello.token` da beradi. Çipta bir marta işlaydi; öyin serveri qayta işga tuşsa,
oldin berilgan çiptalar ötmaydi (mijoz yangisini oladi). Yaroqsiz çipta — `bad-token`. Bir akkaunt ikkinçi marta
kirsa, birinçisi `elsewhere` bilan uziladi.

Çeklovlar: bitta tarmoqdan (IPv6 da /64) daqiqasiga 600 sörov, IPv6 /48 dan 10 baravar; `POST /auth/guest` uçun
tarmoqdan 30, IPv6 /48 dan 300, katta tarmoqdan (IPv6 /32, IPv4 /16) hammanikining uçdan biri va hammadan 3000
(10 daqiqada). Brauzerdan kelgan `POST /auth/guest` faqat `API_CORS_ORIGINS` dagi sahifadan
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

## Dökon va tölov

Faqat öyin buyumlari sotiladi (0001.A3); pulli quti sotilmaydi (yurist xulosasigaça, 0001.A10). Summalar tiyinda.

| Sörov                 | Kimga   | Javob                                                                         |
| --------------------- | ------- | ----------------------------------------------------------------------------- |
| `GET /shop`           | hammaga | `{providers, test, items:[{code,name,amount}]}`; yopiq bölsa röyxat böş       |
| `POST /shop/orders`   | token   | `{item, provider:"click"\|"payme"}` → `201 {order,amount,checkout,expiresAt}` |
| `GET /me/orders`      | token   | öz buyurtmalari va çek holati                                                 |
| `POST /pay/click`     | Click   | SHOP API: Prepare va Complete (MD5 imzo bilan); ikkala manzilga şu yoziladi   |
| `POST /pay/payme`     | Payme   | Merchant API (JSON-RPC, `Authorization: Basic`); hisob maydoni `order_id`     |
| `POST /staff/refunds` | kassir  | `{order, reason, reference}` → `204`; faqat Click                             |

Sotib oliş uçun: kirgan (mehmon emas), tuğilgan sanasini aytgan, 18 yoşdan katta, jazosiz akkaunt. Ota-ona
tasdiği bilan bola xaridi hali qurilmagan. Xarajat chegaralari (`pay.spending_limit`) buyurtma paytida
tekşiriladi. Xarajat buyurtma ochilgan kunga yoziladi (tölov keyingi kunga ötsa ham). Bitta buyum uçun bir vaqtda bitta tölov. Tölanmagan buyurtma 12 soatdan keyin keyingi buyurtmada
yopiladi. Tölov kelganda buyum `pay.entitlement` ga yoziladi (öyin serveri uni hali öqimaydi), buxgalteriyaga
ikki tomonlama yozuv va fiskal çek `pending` holatda tuşadi: fiskal terminal hali ulanmagan.

### Yoqiş

`PAY_MODE` berilmasa hammasi yopiq. `PAY_MODE=test` — sinov rejimi. `PAY_MODE=live` hozir rad etiladi: haqiqiy
pul Click yoki Payme şartnomasidan keyin, `src/pay.ts` dagi `CONTRACT` ni özgartirgan PR bilan oçiladi.

| Özgaruvçi                                                   | Nima                                                                                    |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `PAYME_MERCHANT_ID`, `PAYME_KEY`                            | kassa raqami va **sinov** kaliti (`TEST_KEY`)                                           |
| `CLICK_SERVICE_ID`, `CLICK_MERCHANT_ID`, `CLICK_SECRET_KEY` | Click bergan qiymatlar                                                                  |
| `CLICK_TEST_SERVICE`                                        | `1`: bu kalitlar pul olmaydigan sinov xizmatiniki; bösh bölsa sinov rejimida Click öçiq |

Kaliti yöq provayder öçiq va bu logda aytiladi. Sinov rejimida Payme havolasi `test.paycom.uz` ga olib boradi.
Click ning sinov sahifasi yöq, şuning uçun havola berilmaydi (`checkout: null`): Click ning tekşiruv dasturiga
buyurtma raqami beriladi. Click da faqat oxirgi `Prepare` tranzaksiyasi yakunlanadi: boşqasi `-6` oladi.

Sinov rejimida ochilgan tölovlar `pay.payment.is_test` bilan belgilanadi; haqiqiy rejim oçilişidan oldin ular
orqali berilgan buyumlar qaytarib olinadi.

Sotuvga qöyiş (hozir qölda, bazada): `pay.sku` (`kind = 'game_item'`) va unga `UZS` da `pay.price`.

Pul qaytariş: Payme kabinetida qaytarilsa, Payme özi `CancelTransaction` yuboradi. Click kabinetida qaytarilsa,
kassir `POST /staff/refunds` bilan yozib qöyadi. Kassir — `cashier` roli va oxirgi 5 daqiqada ikkinçi tasdiq
(`iam.session.mfa_at`); ikki bosqiçli kiriş hali qurilmagan, şuning uçun bu yöl hozir hamma uçun `403`.

## Şikoyat, blok, jazo

| Sörov                                    | Kimga     | Javob                                                                        |
| ---------------------------------------- | --------- | ---------------------------------------------------------------------------- |
| `POST /reports`                          | token     | `{player, subject, category, body?}` → `201` (boş); 10 daqiqada 10 ta, `429` |
| `GET`, `POST`, `DELETE /blocks...`       | token     | röyxat; `POST /blocks/:code`, `DELETE /blocks/:code` → `204`                 |
| `GET /me/sanctions`                      | token     | `[{id,kind,reason,from,until,revokedAt,appeal,mayAppeal}]`                   |
| `POST /me/sanctions/:id/appeal`          | token     | `{body}` → `201`, ikkinçi marta `409`                                        |
| `GET /mod/cases?state=open&page=0`       | nazoratçi | ochiq işlar, navbat bilan (pastda); `?kind=child_safety`                     |
| `GET /mod/cases/:id`                     | nazoratçi | `latest`, şikoyatlar va oldingi jazolar                                      |
| `POST /mod/cases/:id`                    | nazoratçi | `{seen}` = rad; `{seen, sanction:{kind,reason,hours?}}`                      |
| `GET /mod/appeals`                       | nazoratçi | kutayotgan arizalar, işning şikoyatlari bilan (`name`, `reports`, `own`)     |
| `POST /mod/appeals/:id`                  | nazoratçi | `{state:"upheld"\|"overturned"}` → `204`                                     |
| `POST /mod/sanctions/:id/lift`           | nazoratçi | `{reason}` → `204`; kuçda bolmasa `409`                                      |
| `GET /staff/players?code=` yoki `?name=` | nazoratçi | bitta öyinçi kartasi: kod (ochiq yoki yopiq) yoki aynan nomi; röyxat yöq     |
| `GET /staff/server`                      | nazoratçi | protsessor, xotira, disk va baza hajmi (baytda)                              |

Nazoratçiga mehmonning doimiy kodi ham, nomi ham berilmaydi (`/mod/cases...`, `/mod/appeals`): nom `Mehmon`,
`player` va `reporter` örnida şu işgagina tegişli yorliq (`#3F9A2C`; arizada ham oşa). Keyin kirgan bölsa ham
eski işda yorliq qoladi. `/staff/players` mehmonni faqat kod böyiça topadi va kodini, raqamli nomini aytmaydi.

`player` va `code` — öyinçining ochiq kodi. Avtomatik filtr yöq (0003.A26): hammasini odam köradi. `suspension` va
`permanent_ban` amal qilayotgan akkauntga çipta berilmaydi (`403 suspended`), öyindagisi 1 soniya içida uziladi;
seans qoladi, sababni körib ariza berişi mumkin. `text_mute` va blok öyin chatiga ta'sir qiladi. `trade_lock`
sovğa (berişni ham, olişni ham) va bino sotişni töxtatadi. `voice_mute` yozib qöyiladi (ovoz hali yöq).
Yaşirilgan öyinçi (blok) istalgan mehmondek körinadi: ismsiz, juftlik uçun barqaror töqima davlat raqami bilan.
Hamma joydan çiqiş, kiriş usulini uziş va öçirişni sörash öyindagi ochiq ulanişni ham uzadi (`signed-out`).

Xodim kartasi (`/staff/players`): `{players:[{name,state,code?,reports,sanctions}], more}`. Tuğilgan sana, kiriş
manzili va usuli yöq; mehmonning doimiy kodi yöq; `reports` — işga qoşilgan şikoyatlar soni. Bir nomdagi
eng yangi 10 tasi (`more` — yana bor). Har körsatilgan karta auditda `moderation.player` (kim, qaysi akkaunt).
`/staff/server`: `{cores,load,memory:{total,free},disk:{total,free},database}`. Ikkalasi ham jamoat portida (81)
yöq: `deploy/Caddyfile`. Bir nazoratçiga 10 daqiqada 30 ta qidiruv (topilmagani ham), keyin `429`.

Mehmonning ochiq kodi serverdan boşqalarga çiqmaydi (`code` chiptada va yaqindagilarda — har taşrifda yangi,
akkaunt va kun muhrlangan 62 belgi; 30 kundan eski yoki buzilgani `400`). Şu kod bilan `POST /reports` va
`/blocks` ishlaydi, hammasi akkaunt boyiça saqlanadi. Mehmon kodi bilan qoyilgan blok royxatda `Mehmon`, sana va
oşa kod bilan turadi (kod faqat qaytarib olişga); har kodga alohida yozuv, ochiq kod unga tegmaydi. Eksportda
bunday blok va şikoyat kimniki ekani yozilmaydi. `POST /reports` har doim bir xil javob beradi (`201`, boş):
işga qoşilgan-qoşilmagani bilinmaydi, aks holda ikki kod bitta odamniki ekani korinib qolardi.

Işlar röyxati (`/mod/cases`, bir sahifada 100 ta) navbat bilan tuziladi: avval har bir şikoyatçining bittadan
işi, keyin ikkinçisi; bir tarmoqdan kelganlar öz içida ham şu tartibda turadi. Navbat içida avval `child_safety`,
keyin şoşilinçlik, kirgan odam, eng eski akkaunt. Javob sarlavhalari: `X-Total-Count`; `X-Oldest-Unread-Since` va
`X-Oldest-Unread-Kind` — hali köz tuşmagan eng eski şikoyat (bölmasa sarlavha yöq). Tarmoq manzili saqlanmaydi:
faqat kunlik, xotiradagi tuz bilan olingan belgi, u iş hal bölgaç bir kundan keyin öçiriladi.

Işga qoşiladigani:

- xavf haqidagi (`child_safety`, `threat`) yangi soz — doim, oldin nima aytilganidan qatʼi nazar; iş yopilgan bolsa
  yangisi oçiladi. Bitta odamdan kuniga 20 tagaça;
- qolgani — bir odam haqida kuniga 3 ta; bitta işda 5 tadan keyin faqat yangi turdagi.

Qoşilmagani nazoratçiga korinmaydi va 30 kundan keyin oçadi. Aynan oşa soz oşa kod bilan qayta yuborilsa, yangi qator
emas, sanoq (`repeats`) oşadi. Eksportda faqat oxirgi 30 kundagi şikoyatlar turadi: eskilaridan qolganini korsatiş
qaysi biri işga qoşilganini bildirib qoyardi.

Jazo mehmonning çiqişiga va öçirtirişiga toşqinlik qilmaydi. Öçirilgan mehmondan jazo yozuvi (tur, sabab,
muddat) qoladi, muddatsizi bir yildan keyin tugaydi va öçadi. Oyinga kirmagan mehmon 30 kundan keyin
tozalanadi, faqat oçiq işi yoki amaldagi jazosi (ogohlantiriş emas) bolsa qoladi.

Nazoratçining xatosi odamga zarar qilmasligi uçun:

- `seen` — işni oqiganda kelgan `latest` (eng yangi şikoyat). «Rad» qarorida undan keyin şikoyat qoşilgan bolsa
  `409 a newer report`. Jazo qarori otadi, lekin oqilmagan şikoyatlar (yangi yoki 200 dan ortgani) yangi oçiq işga
  koçadi: toşqin qarorni toxtata olmaydi, oqilmagan narsa yopilmaydi.
- Oziga qarşi iş va oz arizasi korsatilmaydi (`403`); jazoni bergan odam uning arizasini korib çiqmaydi.
- Istalgan nazoratçi kuçdagi jazoni sabab bilan bekor qiladi (auditda `moderation.lift`), kutayotgan ariza yopiladi.
- Oyinçiga şikoyat qilgan nazoratçi bir yil davomida u haqdagi biror işni hal qilmaydi va arizasini korib çiqmaydi
  (işga qoşilmagan şikoyat 30 kunda oçadi, taqiq ham şuncha turadi). Ikki nazoratçi çetda qolsa iş toxtab qolmasligi
  uçun **kamida uç nazoratçi** kerak.
- Roli bor akkauntga yangi kiriş usuli qoşilmaydi (`403`): tokenni bir daqiqaga olgan odam uni ozida qoldirolmaydi.
- Rad etilgan ariza oxirgisi; faqat umrbod taqiqqa 30 kundan keyin yana bitta berilişi mumkin.
- `moderation.*` huquqlari songi 12 soat içida kirilgan seansni talab qiladi, eskisiga `403 sign in again first`.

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

## Şaxsiy ma'lumot

| Sörov                             | Javob                                                                                   |
| --------------------------------- | --------------------------------------------------------------------------------------- |
| `GET /me/export`                  | o'yinçi haqida saqlangan hamma narsa (JSON); soatiga 3 marta                            |
| `POST /me/delete`                 | `{confirm:"<öz kodi>"}` → `{due}`: hamma seans yopiladi                                 |
| `GET /me/identities`              | kiriş usullari                                                                          |
| `DELETE /me/identities/:provider` | `204`; oxirgisini va jazo amal qilayotganda uzib bölmaydi; boşqa seanslar yopiladi      |
| `POST /auth/logout-all`           | `204`, hamma joydan çiqiş                                                               |
| `GET /me/consents`                | har turdagi eng yangi matn va rozilik                                                   |
| `POST`, `DELETE /me/consents/:id` | rozilik berildi / qaytarib olindi; bolalar roziligini (`minor`) bu yerda berib bölmaydi |

Export, öçiriş va uziş uçun kirgan akkauntda seans 10 daqiqadan yangi bölişi kerak (`403 sign in again first`).

**Öçiriş.** Kirgan o'yinçida 14 kun muhlat: şu muddatda yana kirsa, bekor böladi (javobda `restored:true`).
Mehmonda 1 soat. Keyin: kiriş usullari, seanslar, ism, tuğilgan sana, bloklar, turgan joyi va mulki öçiriladi,
yoş tekşiruvi va ariza matnlari tozalanadi. Akkaunt qatori nomsiz qoladi: pul yozuvlari, roziliklar, şikoyat va
jazolar unga bog'langan. Jazo amalda bölsa, kiriş usuli jazo tugaguncha saqlanadi.

**Muddatlar** (API har soatda özi bajaradi): öynamagan va 30 kun kelmagan mehmon öçiriladi; tugagan seans 30
kundan keyin; yopilgan şikoyat va ariza matni 1 yildan keyin; şikoyatning tarmoq belgisi iş hal bölgandan 1 kun keyin. Pul, tajriba va amallar jurnali saqlanadi.

Rozilik matnlari hali yöq (yuridik matnni egasi beradi): `iam.consent_document` ga çop etilgani qöşilguncha
röyxat böş.

## Xatolar (yopiq sinov)

Öyinçi qurilmasidagi xato `POST /faults` ga, kadr tezligi `POST /faults/frames` ga keladi: akkauntsiz, manzil
yozilmaydi, audit jurnaliga tuşmaydi. Matn va stek sahifada ham, serverda ham tozalanadi (`@uz3d/core/faults`),
bir manzildan 10 daqiqada 20 tadan köp olinmaydi, 30 kundan keyin öçiriladi. Öqiş: `node deploy/staging.mjs faults`.
Sinovçining öz gapi (menyudagi «Xato haqida yoziş») `POST /faults/report` ga, rasmi bilan `ops.support_ticket` ga
tuşadi va 90 kundan keyin öçadi. Öqiş: `node deploy/staging.mjs reports`.

## Sozlamalar

| Özgaruvçi              | Qayerda   | Nima                                                                                                                                                             |
| ---------------------- | --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`         | API, öyin | API uçun majburiy; öyinda bölmasa hec narsa saqlanmaydi                                                                                                          |
| `TICKET_PRIVATE_KEY`   | API       | çiptani imzolaydi; bölmasa çipta berilmaydi                                                                                                                      |
| `TICKET_PUBLIC_KEY`    | öyin      | çiptani tekşiradi; bölmasa kiriş öçiq, hamma mehmon                                                                                                              |
| `GAME_SAVE_DIR`        | öyin      | saqlanmay qolganlar fayli, odatda `apps/game/data`                                                                                                               |
| `GOOGLE_CLIENT_ID`     | API       | bölmasa Google bilan kiriş öçiq                                                                                                                                  |
| `TELEGRAM_CLIENT_ID`   | API       | BotFather bergan Client ID; bölmasa Telegram öçiq                                                                                                                |
| `API_CORS_ORIGINS`     | API       | öyin sahifasining manzillari, vergul bilan                                                                                                                       |
| `API_REQUEST_LIMIT`    | API       | bitta tarmoqdan daqiqasiga sörov, odatda 600                                                                                                                     |
| `API_TRUST_PROXY`      | API       | `X-Forwarded-For` i ishoniladigan proksi manzillari, odatda `loopback`; proksi boşqa konteynerda bölsa `uniquelocal`; proksi sarlavhani qoşmasin, ustidan yozsin |
| `API_GUEST_LIMIT`      | API       | bitta tarmoqdan 10 daqiqada yangi mehmon, odatda 30                                                                                                              |
| `API_GUEST_LIMIT_ALL`  | API       | hammadan 10 daqiqada, odatda 3000                                                                                                                                |
| `API_REPORT_LIMIT`     | API       | bitta akkauntdan 10 daqiqada şikoyat, odatda 10                                                                                                                  |
| `API_RACE_LIMIT`       | API       | bitta akkauntdan 10 daqiqada reyting va arvoh sörovi, odatda 120                                                                                                 |
| `API_EXPORT_LIMIT`     | API       | bitta akkauntdan soatiga export, odatda 3                                                                                                                        |
| `API_PORT`, `API_HOST` | API       | odatda 4600, 127.0.0.1                                                                                                                                           |

Kalit juftini yasaş (ekranga çiqmaydi, faylga qoşiladi):

```bash
node apps/api/scripts/ticket-keys.mjs <API env fayli> <öyin env fayli>
```

Öyin serveri `127.0.0.1` dan boşqa manzilda (`GAME_HOST`) `TICKET_PUBLIC_KEY` va `DATABASE_URL` siz işga tuşmaydi. Moderatsiya qismi işga tuşmasa (manzil xato yozilgan), server ham tuşmaydi.

## Döstni havola bilan çaqiriş

`POST /game/invite` kod beradi (bir martalik, 1 soat, bazada faqat xeşi; 10 daqiqada akkauntdan 10, tarmoqdan 100, /48 dan 300).
Havola: `/#d=<kod>` (kod serverga ham, jurnalga ham tuşmaydi). Sahifa odamdan soraydi, rozi bölsa çipta sörovida
`{friend:<kod>}` yuboradi: ikkalasi 18+ bölsa `near`, öyin serveri uni çaqiruvçining yonidagi eng yaqin böş joyga
qöyadi. Orada blok bölsa javob baribir `near`, kod sarflanadi, odam şahar boşida paydo böladi: aks holda ikkinçi
akkaunt kim kimni bloklaganini bilib olardi. `age`: yoş hali aytilmagan, kod sarflanmaydi. `gone`: eskirgan,
işlatilgan yoki çaqiruvçi yöq. Çaqiruvçi biror kimni bloklasa, işlatilmagan havolalari öçadi. Çaqiruvçi öyinda
bölmasa mehmon şahar boşida paydo böladi.
