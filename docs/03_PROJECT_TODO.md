# მიმდინარე სამუშაო

## რა არის ეს ფაილი?

აქ არის მხოლოდ დარჩენილი სამუშაო, პრიორიტეტი და სტატუსი.

დასრულებული სპრინტის ძველი ჩანაწერი: [archive/PROJECT_TODO_SNAPSHOT.md](archive/PROJECT_TODO_SNAPSHOT.md). ის მიმდინარე სტატუსი არ არის.

განხორციელებული ისტორია: [06_CHANGELOG.md](06_CHANGELOG.md). ეტაპები: [02_ROADMAP.md](02_ROADMAP.md). მოწყობა: [04_ARCHITECTURE.md](04_ARCHITECTURE.md).

სტატუსის მნიშვნელობა: **Implemented** კოდშია; **Verified** კონკრეტული შემოწმებით დასტურდება; **Planned** დაგეგმილია; **Deferred** გადადებულია; **Known issue** ცნობილი პრობლემაა.

---

## 1. BOG — ახლა (**Implemented** ნაწილობრივ, ინტეგრაცია დაუსრულებელია)

BOG ინტეგრაცია **დასრულებული არ არის**. Commit `cb374d85996bb7574c6ad5160ffcfefe5f3e9879` აქტიური Production deployment-ია და მისი Checkout იძახებს BOG helper-ებს. Callback-ის კოდი დამუშავებულ შედეგზე აბრუნებს HTTP 200-ს, შესაბამის წარუმატებელ გზაზე კი 503-ს. რეალური საბანკო ოპერაცია დადასტურებული არ არის. Callback URL-ის რეგისტრაცია ცოცხალ ბანკში ამ დოკუმენტით არ დასტურდება.

**Implemented**, commit `00c1bf0` და წინა საფუძველი:

- OAuth, Create Order, Payment Details და Callback-ის კოდი `src/lib/payments/bog/`-ში
- `prepareOnlineBogCreateOrderInput` და `createOnlineBogOrder` — `src/lib/orders/prepare-bog-create-order.ts`
- server-only `BOG_CALLBACK_URL`: აბსოლუტური `https`; request Origin არ გამოიყენება
- Create Order-ში `capture` (`"automatic"` | `"manual"`). helper იყენებს `"automatic"`
- `orders.id` არის `external_order_id` და `Idempotency-Key`. კალათა და ჯამი შენახული `orders` / `order_items`-იდანაა. ვალუტა `GEL`. მხოლოდ `payment_method = online`

**არ არის Verified:**

- ცოცხალი OAuth, Create Order, Payment Details ან Callback ბანკთან
- `BOG_CLIENT_ID`, `BOG_CLIENT_SECRET` ან `BOG_CALLBACK_URL` გარემოში დაყენებულია თუ არა. დოკუმენტირებულია მხოლოდ სახელები

**Known issue:**

- `POST /api/payments/bog/callback` ყოველთვის HTTP 503-ს არ აბრუნებს. დამუშავებული შედეგი აბრუნებს 200-ს. შესაბამისი წარუმატებელი გზა აბრუნებს 503-ს. უარყოფილი ხელმოწერა ან დაზიანებული სხეული აბრუნებს 400-ს. ეს არის commit `cb374d85996bb7574c6ad5160ffcfefe5f3e9879`-ის კოდი. ცოცხალი საბანკო callback არ გაშვებულა
- `Callback-Signature`-ის Base64 კოდირება რეალურ callback-ზე დადასტურებული არ არის

**Planned**, ამ ეტაპის შემდეგი სამუშაო:

1. ცოცხალი ბანკის end-to-end შემოწმება. კოდში Checkout უკვე იძახებს BOG helper-ებს (`createOnlineAttemptBogOrder` → `createBogOrder`). `pay_at_pickup` BOG-ზე არ მიდის. კოდის არსებობა რეალურ საბანკო წარმატებას არ ნიშნავს
2. ბანკის Order ID-ის ჩაწერა `payment_provider_order_id`-ში. ახლა helper ამ სვეტს არ წერს
3. Callback-ის შემდეგ თანხის, ვალუტის და შეკვეთის იდენტიფიკატორების სერვერზე შედარება და გადახდის სტატუსის იდემპოტენტური განახლება
4. რეალური ბანკის გადახდის end-to-end შემოწმება

ბრაუზერის redirect ან callback-ის HTTP 200 შეკვეთას `paid`-ად არ მონიშნავს. დამუშავებული შედეგი 200-ია, შესაბამისი წარუმატებელი გზა 503. ზემოთ ჩამოთვლილი TypeScript helper-ების წინადადება, რომ ისინი `stock`-სა და `payment_status`-ს არ ცვლის, ამ წაკითხვით ხელახლა არ შემოწმებულა. `apply_bog_payment_receipt` არსებულ შეკვეთაზე `payment_status = paid` წერს და `stock`-საც და `reserved_quantity`-საც არ ცვლის. `payment_events`-ის უნიკალური გასაღები `disposition`-ს შეიცავს. მიმდინარე Checkout გზა `create_checkout_order` არ არის: `createOrder` იძახებს `begin_online_checkout`-ს, რომელიც `reserved_quantity`-ს ზრდის და შეკვეთას არ ქმნის. შეკვეთა იქმნება `apply_checkout_payment_receipt`-ში, როცა ამ ფუნქციის შესაბამისობა სრულდება: წარმატებაზე `checkout_consume_held` აკლებს ფიზიკურ `stock`-ს და `reserved_quantity`-ს ერთად, უარყოფაზე `checkout_release_held` `stock`-ს არ ცვლის. წარმატებული საბანკო ქვითარი ყველა შემთხვევაში შეკვეთას არ ქმნის. ეს მარაგის წესი მხოლოდ მიმდინარე Checkout Lifecycle-ს ეხება. იხილე შემდეგი სექცია.

---

## 2. Checkout შეკვეთის შექმნა (**Implemented**; Production-ში ნაწილობრივ **Verified**)

ისტორიული ჩანაწერი, commit `b8d7bf8`: Production-ში ხელით გაშვებულია `docs/sql/add-checkout-idempotency.sql` და `docs/sql/create-checkout-order.sql`. ეს BOG გადახდა არ არის. 10-არგუმენტიანი `create_checkout_order` კვლავ არსებობს და მისი სხეული კვლავ წერს `orders`-ს და `order_items`-ს და აკლებს `products.stock`-ს. 9-არგუმენტიან სხეულში ეს ოპერაციები არ არის. 2026-12-12 წაკითხვაზე `service_role`-ს არც ერთ overload-ზე `EXECUTE` არ აქვს. SQL ფაილები `GRANT EXECUTE`-ს `service_role`-ზე ტოვებს. ეს ცოცხალი სხვაობაა. განზრახ მდგომარეობაა თუ აცდენა, აქ არ წყდება, და უფლება აღდგენილად არ არის აღწერილი.

მიმდინარე Production, 2026-12-12 წაკითხვა: აქტიური deployment არის `dpl_GbPcQK5dvxh2MK1mu1AL5W71VbLd`, სტატუსი Ready, 2026-12-11 14:59:05 +04. Commit `cb374d85996bb7574c6ad5160ffcfefe5f3e9879`, შეტყობინება `feat(product): add premium YouTube Shorts showcase`. Alias-ებია `blades.ge` და `www.blades.ge`. ეს SHA ემთხვევა `main`-ს და `origin/main`-ს. უფრო ძველი Ready deployment-ები `blades.ge`-ზე მიბმული არ არის. ბაზა არის Production `blades`, ref `kkdbbhddjfcacvtlitmw`, PostgreSQL 17.6. წაკითხვა იყო `supabase_read_only_user`-ით. TEST ref არ გამოყენებულა. `createOrder` იძახებს `begin_online_checkout`-ს და 10-არგუმენტიან `create_checkout_order`-ს არა. `products.sellable_stock` არის generated: `CASE WHEN stock IS NULL THEN NULL ELSE stock - reserved_quantity END`. `reserved_quantity` არის `integer NOT NULL DEFAULT 0`.

**Verified:** `#10003` შეიქმნა ლოკალური development-იდან Production-ის წინააღმდეგ. `#10004` შეიქმნა განთავსებული საიტიდან. `#10004`: `pending`, Freetiger FT961-CF, რაოდენობა 1, ჯამი 90 GEL, პროდუქტის მიმდინარე მარაგი 0, idempotency key არსებობს.

**დამოუკიდებლად Verified არ არის:** ზუსტი მარაგის დელტა, concurrency და Production replay. Guest `createOrder` abuse controls კვლავ **Planned**-ია.

---

## 3. YouTube hydration — Home (**Implemented**, ლოკალურად **Verified**)

Commit `a0e3bc2`. ფაილი: `src/components/home/LatestYoutubeVideos.tsx`.

დაგვიანებული `Suspense` boundary და KA/EN `localStorage` ენა ტექსტს აღარ შლის ამ სექციაში. პირველი render სერვერის `ka` ტექსტს ემთხვევა; შემდეგ გამოიყენება არჩეული ენა. `Suspense`, RSS და cache fallback შენარჩუნებულია.

Cursor-ის ლოკალურ შემოწმებაში ამ YouTube შეუსაბამობა აღარ გამოჩენილა. ეს არ ნიშნავს, რომ პროექტის ყველა hydration პრობლემა მოგვარებულია.

---

## 4. Checkout Lifecycle — TEST Acceptance (**Verified** იზოლირებულ TEST-ზე)

იზოლირებული TEST პროექტი: `iardzinooopwrdekrpbx` (`blades-checkout-test`). ქვემოთ მოცემული A/B/C ჩანაწერი TEST ისტორიაა. 2026-12-12 წაკითხვაზე Production `blades` უკვე შეიცავს lifecycle ობიექტებს (`begin_online_checkout`, `reserved_quantity`, `sellable_stock`, `apply_checkout_payment_receipt`, `checkout_consume_held`, `checkout_release_held`). ობიექტის არსებობა კონკრეტული SQL ფაილის ისტორიულ გაშვებას არ ამტკიცებს. ეს წაკითხვა TEST სცენარებს Production-ზე არ იმეორებს.

**Browser Acceptance (ოპერატორი, 2026-11-30):**

- A / B / C სცენარები პირადად გატესტილია ბრაუზერში და წარმატებით დასრულდა
- C: შეიქმნა შეკვეთა `#6`; გამოჩნდა Admin-სა და მომხმარებლის პროფილში; ნაშთი 10→9; კალათა გასუფთავდა; Success Page გაიხსნა

**დამოუკიდებელი TEST DB შემოწმება იმავე დღეს:**

- პირველი C შემდეგ: `stock=9`, `reserved=0`, `sellable=9`, `orders=1` (`#6` paid), `held=0`
- Paid Replay: იგივე key → `legacy_order`, იგივე `order_id`; მარაგი/შეკვეთები უცვლელი
- აღმოჩენილი ხარვეზი: terminal paid შემდეგ sessionStorage Idempotency ჩანაწერი არ იშლებოდა → იგივე პროდუქტის ახალი შესყიდვა ძველ key-ს იყენებდა
- გამოსწორების შემდეგ: ახალი key → `#7` paid; `stock=8`, `reserved=0`, `orders=2`; მეორე Replay უსაფრთხო

**შენიშვნა:** რეალური ბანკის HTTP 400 ამ ჩანაწერში არ იცვლება. BOG ცოცხალი ინტეგრაცია კვლავ დაუსრულებელია.

### 4.1 Checkout 5-წუთიანი რეზერვი (**TEST applied**; Production ობიექტები 2026-12-12 წაკითხვაზე არსებობს)

- `docs/sql/add-checkout-hold-ttl.sql` TEST-ზე (`iardzinooopwrdekrpbx`) გაშვებულია. Production-ზე ცოცხალია `ensure_checkout_selection_hold` და რეზერვის გათავისუფლება `checkout_release_held`-ით, `stock`-ის ცვლილების გარეშე. ეს ობიექტის არსებობაა, არა იმ ფაილის ისტორიული გაშვების მტკიცებულება
- Checkout enter → `ensure_checkout_selection_hold`; TTL = სერვერის `hold_expires_at` (5 წთ); Reload არ აგრძელებს
- მხოლოდ `prepared`+`unsent` იშლება 5-წთ ტაიმერით; დადასტურებული bank-in-flight (`accepted`+`bog_order_id`) ტერმინალურ ქვითარამდე ინახება
- `uncertain` Create Order (`bog_order_id`-ის გარეშე) და escalate (BOG ttl max / 24სთ backstop) რეზერვს ათავისუფლებს; ფინანსური ჩანაწერი რჩება (`review_required`)
- 24-საათიანი ან უვადო მარაგის ბლოკი გაუქმებულია; დაგვიანებული completed გამოშვების შემდეგ → `quarantine_late_completed`
- Production-ის 2026-12-12 წაკითხვაზე lifecycle და hold-ttl ობიექტები უკვე არის. A/B/C სიმულაციის Production გამორთვა ამ წაკითხვით არ შემოწმებულა

---

## 5. გადადებული და შემდეგი (**Deferred** / **Planned**)

დეტალური ეტაპები: [02_ROADMAP.md](02_ROADMAP.md).

- **Planned:** Checkout BOG redirect და ზემოთ ჩამოთვლილი გადახდის დახურვა
- **Planned:** refunds; ავტომატური `paid` მხოლოდ სერვერზე დადასტურებული სტატუსით
- **Planned:** Order Confirmation email Guest და Customer მისამართზე
- **Planned:** Guest `createOrder` abuse controls. შეკვეთის ტრანზაქცია და idempotency ინფრასტრუქტურა სექცია 2-შია; Production replay დამოუკიდებლად დადასტურებული არ არის
- **Deferred:** მომხმარებლის ელფოსტის შეცვლა; Admin-ის მიერ მომხმარებლის რედაქტირება, წაშლა, ban, invite; Admin-ის პაროლი და როლები
- **Deferred:** კლიენტის მხრიდან შეკვეთის გაუქმება ან რედაქტირება; ინვოისი; კუპონები; გადასახადები; მიწოდების ფასი 150 GEL მინიმუმის და უფასო თბილისის მიწოდების გარდა
- **Deferred:** Dashboard analytics; SEO / metadata / sitemap
- **Deferred:** შეკვეთის სამუდამო წაშლა. ეს ახლანდელი არქიტექტურის ნაწილი არ არის
