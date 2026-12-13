-- New published terms for checkouts started after this version.
-- Inserts one row. Does not update or delete versions 2026-11-27 or 2026-12-12.
-- Does not update orders, checkouts, stock, or payment records.
-- Run this statement before deploying the application that sends 2026-12-13.
-- A checkout already stored with 2026-12-12 keeps that version when its order is created.

INSERT INTO public.terms_versions (version, body_ka, body_en)
SELECT
  '2026-12-13',
  $blades_terms_ka$ზემოთ მითითებული მოვაჭრე მომხმარებელს აძლევს საშუალებას, ისარგებლოს Blades.ge-ით და მის მომსახურებით, რათა მოძებნოს და შეიძინოს სასურველი ნივთი.

ეს წესები და პირობები არის მოვაჭრესა და მომხმარებელს შორის დადებული, სავალდებულო ძალის მქონე შეთანხმება. საიტით სარგებლობისთვის მომხმარებელი უნდა დაეთანხმოს ამ წესებს.

ამ წესების განუყოფელი დანართებია უსაფრთხოების პოლიტიკა და ნივთის შეძენის, მიწოდებისა და დაბრუნების წესი. ამ წესებზე თანხმობა ამ დანართებზეც ვრცელდება.

მოვაჭრესა და მომხმარებელს შორის წარმოშობილ ურთიერთობას არეგულირებს ეს წესები და მათი დანართები, თუ კონკრეტულ მომხმარებელთან ცალკე გაფორმებული შეთანხმებით სხვა რამ არ არის დადგენილი.

გთხოვთ, ყურადღებით გაეცნოთ ამ წესებს და დანართებს.

შეკვეთის ღილაკზე დაჭერით მომხმარებელი ადასტურებს, რომ წესებს ყურადღებით გაეცნო და თანახმაა, საიტი გამოიყენოს მათ შესაბამისად. იგივე მოქმედებით იგი ადასტურებს, რომ თანახმაა, მისი პერსონალური მონაცემები დამუშავდეს უსაფრთხოების პოლიტიკის მიხედვით, და რომ შეძენით, მიწოდებითა და დაბრუნებით ისარგებლებს შესაბამისი წესის მიხედვით. დადასტურებული ფასის მქონე ხაზთან ერთად Checkout აგზავნის მოქმედი პირობების ვერსიას. სერვერი ამ ვერსიას და თანხმობის დროს ინახავს Checkout-ის ჩანაწერში. თანხმობის დროს ბრაუზერი არ აგზავნის. ღილაკზე დაჭერა ელექტრონულ ხელმოწერად არ არის გამოცხადებული.

უკვე დადასტურებული შეკვეთა ინარჩუნებს იმ პირობებს, რომლებიც მის დადასტურებისას მოქმედებდა. საიტზე მოგვიანებით გამოქვეყნებული ტექსტი მომდევნო სარგებლობაზე ვრცელდება. კანონით ხელშეკრულების ნაწილად ქცეული ინფორმაცია იცვლება მხოლოდ მხარეთა მკაფიოდ გამოხატული თანხმობით.

ამ წესებსა და დანართებში ტერმინებს აქვს ქვემოთ მოცემული მნიშვნელობა, თუ კონკრეტული ტერმინის შინაარსიდან აშკარად სხვა რამ არ გამომდინარეობს:

ა) მოვაჭრე — ზემოთ მითითებული პირი, რომელიც მართავს Blades.ge-ს და მაღაზიას;
ბ) საიტი — Blades.ge;
გ) მომხმარებელი — საიტზე რეგისტრირებული პირი ან ერთჯერადი შეძენისას ის ფიზიკური ან იურიდიული პირი თუ პირთა გაერთიანება, რომელსაც სურს საიტზე განთავსებული ნივთის შეძენა და რომელიც შეძენამდე ეთანხმება ამ წესებს;
დ) მხარე ან მხარეები — მოვაჭრე, მომხმარებელი ან ორივე;
ე) ხელშეკრულება — ეს წესები, მათი დანართები და მოვაჭრესა და კონკრეტულ მომხმარებელს შორის დადებული სხვა ინდივიდუალური შეთანხმება;
ვ) ნივთი — მოვაჭრის საკუთრებაში ან კანონიერ მფლობელობაში არსებული საქონელი, რომელიც საიტზე რეალიზაციისთვის არის განთავსებული;
ზ) პირადი ანგარიში — მომხმარებლის მიერ საიტზე გახსნილი ანგარიში;
თ) ავტორიზაცია — პირად ანგარიშზე წვდომა ამ წესებით დადგენილი წესით;
ი) საკონტაქტო ინფორმაცია — მომხმარებლის ტელეფონის ნომერი ან ელექტრონული ფოსტის მისამართი;
კ) ოპერაცია — პირადი ანგარიშით შესრულებული ნებისმიერი მოქმედება, მათ შორის ნივთის მოძიება, შეძენა და შეტყობინების ან პრეტენზიის დაფიქსირება;
ლ) საიდენტიფიკაციო მონაცემები — მომხმარებლის მიერ მითითებული სახელი, ტელეფონის ნომერი, ელექტრონული ფოსტა და, მიწოდების არჩევისას, მიწოდების მისამართი. რეგისტრაციისა და ჩვეულებრივი შეკვეთის დროს პირად ნომერს არ ვითხოვთ;
მ) მესამე პირი — ნებისმიერი პირი, გარდა მოვაჭრისა და მომხმარებლისა;
ნ) თანხმობის დაფიქსირება — შეკვეთის ღილაკზე დაჭერა, როცა Checkout დადასტურებული ფასის მქონე ხაზთან ერთად აგზავნის მოქმედი პირობების ვერსიას და სერვერი ამ ვერსიასა და თანხმობის დროს Checkout-ის ჩანაწერში ინახავს, აგრეთვე ელექტრონული ფოსტით ან სხვა ელექტრონული საშუალებით გაცვლილი წერილობითი შეტყობინება. თანხმობის დროს ბრაუზერი არ აგზავნის. ღილაკზე დაჭერა ელექტრონულ ხელმოწერად არ ცხადდება.

1.1. ეს წესები და პირობები არის მოვაჭრესა და მომხმარებელს შორის გაფორმებული, სავალდებულო ძალის მქონე შეთანხმება.

1.2. შეთანხმებაზე ნება გამოიხატება თანხმობის დაფიქსირებით.

1.2.1. ნების ნამდვილობა ივარაუდება მანამ, სანამ უფლებამოსილი პირი სათანადო და სარწმუნო მტკიცებულებით არ დაადასტურებს, რომ ნება ნამდვილი არ იყო.

1.3. ამ წესების განუყოფელი დანართებია უსაფრთხოების პოლიტიკა და ნივთის შეძენის, მიწოდებისა და დაბრუნების წესი.

1.4. ამ წესებზე თანხმობით მომხმარებელი ადასტურებს, რომ ტექსტს ყურადღებით გაეცნო და თანახმაა, საიტი გამოიყენოს მის შესაბამისად.

1.5. მხარეთა შორის წარმოშობილ ნებისმიერ ურთიერთობას არეგულირებს ეს წესები და დანართები, თუ კონკრეტულ მომხმარებელთან ცალკე შეთანხმებით სხვა რამ არ არის დადგენილი.

ამ წესებზე თანხმობით მომხმარებელი აცხადებს და იძლევა გარანტიას, რომ:

2.1. არის არანაკლებ 18 წლის და სრული ქმედუნარიანობის მქონე ფიზიკური პირი, ან საქართველოს კანონმდებლობით დაფუძნებული იურიდიული პირი ან პირთა გაერთიანება. ფიზიკურ პირს საქონელი შეთავაზებულია 18 წლის ასაკიდან;

2.2. თანხმობის მომენტში არ იმყოფება ნარკოტიკული, ალკოჰოლური, ფსიქოტროპული ან ტოქსიკური საშუალების ზემოქმედების ქვეშ, არც შეცდომის, მოტყუების, ზეწოლის, მუქარის ან სხვა მართლსაწინააღმდეგო ზემოქმედების ქვეშ, და სრულად აცნობიერებს საკუთარი ნების შინაარსსა და მის სამართლებრივ შედეგს;

2.3. აქვს სურვილი და სრული უფლება, დაეთანხმოს ამ წესებს და შეასრულოს მათით ნაკისრი ვალდებულება;

2.4. წესებს ყურადღებით გაეცნო და ისინი მისთვის მისაღებია;

2.5. მის მიერ მითითებული ინფორმაცია ზუსტია;

2.6. არ მონაწილეობს არც ერთი ქვეყნის კანონმდებლობით აკრძალულ საქმიანობაში, მათ შორის ფულის გათეთრებაში, იარაღით უკანონო ვაჭრობაში ან ტერორიზმში;

2.7. ანგარიშის გახსნისას და შეთანხმების მთელი მოქმედების განმავლობაში მისი ქმედება შეესაბამება მოქმედ კანონმდებლობას და ასეთ შესაბამისობაში დარჩება;

2.8. მისი ქმედება არ არის მიმართული მოვაჭრის ან მესამე პირის მოტყუებაზე. შეთანხმების დასადებად ან შესასრულებლად წარდგენილი დოკუმენტი და ინფორმაცია, ასეთის არსებობისას, წარდგენის მომენტისთვის არის და იქნება სარწმუნო, ზუსტი და სრული;

2.9. ამ წესებით ნაკისრ ვალდებულებას შეასრულებს კეთილსინდისიერად, სრულად, ჯეროვნად და დათქმულ დროსა და ადგილას;

2.10. თანახმაა, რომ ანგარიშის გახსნიდან შეთანხმების შეწყვეტამდე მოვაჭრემ, გაცემული თანხმობისა და უსაფრთხოების პოლიტიკის ფარგლებში, შეამოწმოს და დაამუშაოს მომხმარებლის მიერ მითითებული ინფორმაცია;

2.11. დაუყოვნებლივ წერილობით აცნობებს მოვაჭრეს ყოველ გარემოებას, რომელიც ეწინააღმდეგება ამ განცხადებებს ან გამოიწვევს ამ გარანტიის დარღვევას;

2.12. თანახმაა, რომ მისი პერსონალური ინფორმაცია, რომელიც მუშავდება უსაფრთხოების პოლიტიკის მიხედვით, გადაეცეს საქართველოს უფლებამოსილ სახელმწიფო ორგანოს, როცა კანონი ამას მოითხოვს, და იმ პირს, რომელსაც კანონიერი მოთხოვნა აქვს, მხოლოდ ამ მოთხოვნის განხილვისთვის საჭირო ფარგლით;

2.13. აანაზღაურებს ზიანს, რომელიც მისი მიერ ამ წესების დარღვევით მიადგება მოვაჭრეს, სხვა მომხმარებელს ან მესამე პირს.

3.1. საიტით სარგებლობისთვის მომხმარებელი გადის რეგისტრაციას და ქმნის პირად ანგარიშს, ან ყიდულობს ნივთს ერთჯერადად. ორივე შემთხვევაში, შეძენამდე, იგი უნდა დაეთანხმოს ამ წესებს.

3.1.1. ნივთის შესაძენად რეგისტრაცია სავალდებულო არ არის. მომხმარებელს შეუძლია ერთხელ დარეგისტრირდეს და დაეთანხმოს წესებს, ან ყოველ სტუმრის შეძენაზე, შეძენამდე, თავიდან დაეთანხმოს წესებს.

3.2. რეგისტრაციისას ივსება ფორმის სავალდებულო ველები. პირად ნომერს ამ ფორმაში არ ვითხოვთ.

3.3. ამ მონაცემების მითითების შემდეგ მომხმარებელი ვალდებულია, ყურადღებით გაეცნოს წესებს და დაეთანხმოს მათ.

3.4. თანხმობისა და საჭირო მონაცემების მითითების შემდეგ მომხმარებელი რეგისტრირებულად ითვლება და შეუძლია ავტორიზაცია და პირადი ანგარიშით სარგებლობა ამ წესების შესაბამისად.

3.5. პირადი ანგარიშით სარგებლობა ნიშნავს საიტზე ნივთის მოძიებას, შეძენას და ამ წესებით დაშვებულ სხვა მოქმედებას.

3.6. მომხმარებელს შეუძლია მოითხოვოს პირადი ანგარიშის დახურვა და შეთანხმების შეწყვეტა ამ წესებით დადგენილი წესით.

მომხმარებელს უფლება აქვს, შეიძინოს ნივთი, მიიღოს იგი და დააბრუნოს ამ წესების განუყოფელი დანართით — ნივთის შეძენის, მიწოდებისა და დაბრუნების წესით.

ამ წესებით რეგულირებულ ურთიერთობაში მომხმარებლის პერსონალურ მონაცემებს მოვაჭრე ამუშავებს, ინახავს და იცავს უსაფრთხოების პოლიტიკის შესაბამისად. ეს პოლიტიკა ამ წესების განუყოფელი დანართია.

6.1. რეგისტრირებული მომხმარებლისთვის შეთანხმება მოქმედებს რეგისტრაციის წარმატებით დასრულებიდან პირადი ანგარიშის გაუქმებამდე. რეგისტრაციის გარეშე ერთჯერადი შეძენისას იგი მოქმედებს შეძენიდან მხარეთა ვალდებულებების სრულ და ჯეროვან შესრულებამდე.

6.2. რეგისტრირებულ მომხმარებელს ნებისმიერ დროს შეუძლია შეწყვიტოს ეს შეთანხმება.

6.3. ამ უფლებით სარგებლობისთვის მომხმარებელი წერილობით მოთხოვნას წარადგენს კომუნიკაციის მუხლით დადგენილი წესით. მოვაჭრე ანგარიშს ხურავს მოთხოვნის მიღებიდან არაუგვიანეს 7 კალენდარული დღისა.

7.1. საკითხს, რომელსაც ეს წესები და დანართები არ არეგულირებს, აწესრიგებს საქართველოს მოქმედი კანონმდებლობა.

7.2. დავის წარმოშობისას მხარეები ჯერ ურთიერთშეთანხმებას ეცდებიან.

7.3. თუ შეთანხმება ვერ შედგა, დავას განიხილავს ქალაქ თბილისის საქალაქო სასამართლო საქართველოს კანონმდებლობით. ეს ჩანაწერი მომხმარებელს არ ართმევს უფლებას, მიმართოს იმ სასამართლოს ან ორგანოს, რომელსაც კანონი უშვებს.

8.1. მხარეებს შეუძლიათ ისაუბრონ წერილობითაც და ზეპირადაც.

8.2. პრეტენზია, საჩივარი და ნებისმიერი შეთანხმება ფორმდება წერილობით: შეტყობინება იგზავნება ქვემოთ მითითებულ ელფოსტაზე ან განცხადება — მაღაზიის მისამართზე.

8.3. შეგიძლიათ გამოიყენოთ კანონით დაშვებული შეტყობინების სხვა ფორმაც. მომხმარებლის უფლებების შესაძლო დარღვევაზე შეგიძლიათ მიმართოთ საქართველოს კონკურენციისა და მომხმარებლის დაცვის სააგენტოს, მისი კომპეტენციის ფარგლებში, ან ისარგებლოთ კანონით გათვალისწინებული სხვა საშუალებით, მათ შორის სასამართლოთი.

8.4. მოვაჭრის საკონტაქტო მონაცემებია:

9.1. მხარეები თანხმდებიან, რომ მათ შორის კომუნიკაცია მიმდინარეობს მე-8 მუხლით დადგენილი წესით.

9.2. მხარეები ადასტურებენ, რომ ტექსტი ზუსტად გამოხატავს მათ ნებას და რომ ეს ნება ტექსტის გონივრული წაკითხვის შედეგია, და არა მხოლოდ ცალკეული სიტყვის იზოლირებული მნიშვნელობისა.

9.3. რომელიმე მუხლის, პუნქტის ან ქვეპუნქტის ბათილობა არ იწვევს წესების ან მათთან დაკავშირებული სხვა შეთანხმების დანარჩენი ნაწილის ბათილობას. ბათილი დებულების ნაცვლად გამოიყენება ის დებულება, რომლითაც უფრო ახლოს მიიღწევა ამ წესების, მათ შორის ბათილი დებულების, მიზანი.

9.4. მუხლების ნომრები და სათაურები მოცემულია მხოლოდ მოხერხებულობისთვის და ტექსტის განმარტებაზე არ მოქმედებს.

9.5. ამ შეთანხმებით გაუთვალისწინებელ შემთხვევაში მხარეები იყენებენ შესაბამის საკანონმდებლო ნორმას ან დამატებით შეთანხმებულ პირობას.

9.6. საიტზე გამოქვეყნებული შემდგომი ცვლილება მომდევნო სარგებლობაზე ვრცელდება. იგი არ ცვლის უკვე დადასტურებული შეკვეთის პირობებს. კანონით ხელშეკრულების ნაწილად ქცეული ინფორმაცია იცვლება მხოლოდ მხარეთა მკაფიოდ გამოხატული თანხმობით.

ამ წესებით რეგულირებულ ურთიერთობაში მოვაჭრე ამუშავებს და ინახავს მომხმარებლის პერსონალურ მონაცემებს და იცავს მათ კონფიდენციალურობას ამ პოლიტიკის შესაბამისად. პოლიტიკის მიზანია, აგიხსნათ, რა პრინციპით მუშავდება პერსონალური ინფორმაცია და რა საშუალება აქვს მხარეებს სამართლებრივი დაცვისთვის.

პერსონალური მონაცემია ნებისმიერი ინფორმაცია, რომელიც უკავშირდება იდენტიფიცირებულ ან იდენტიფიცირებად ფიზიკურ პირს. პირი იდენტიფიცირებადია, როცა მისი პირდაპირ ან ირიბად ამოცნობა შესაძლებელია, მათ შორის საიდენტიფიკაციო ნომრით ან ფიზიკური, ფიზიოლოგიური, ფსიქოლოგიური, ეკონომიკური, კულტურული თუ სოციალური ნიშნით.

მოვაჭრე ამუშავებს მომხმარებლის იდენტიფიცირებისთვის საჭირო მონაცემებს, რომლებსაც თავად მომხმარებელი გვაწვდის: სახელს, ტელეფონის ნომერს, ელექტრონულ ფოსტას და, მიწოდების არჩევისას, მიწოდების მისამართს. რეგისტრაციისას და ჩვეულებრივ შეკვეთაზე პირად ნომერს არ ვითხოვთ. ბარათის ნომერს ჩვენს საიტზე არ წერთ. გადახდა ხდება ბანკის გვერდზე.

მონაცემს ვამუშავებთ და ვინახავთ ამ მიზნებისთვის:

1. ანგარიშის შექმნა და წარმოება;
2. შეკვეთის მიღება, შესრულება და მასზე დაკავშირება;
3. განცხადებისა და საჩივრის განხილვა;
4. ამ წესებით ნაკისრი უფლებისა და ვალდებულების განხორციელება;
5. კანონით დაკისრებული მოვალეობის შესრულება, სადაც კანონი ამას მოითხოვს.

მონაცემთა სუბიექტს უფლება აქვს იცოდეს:

1. რომელი მონაცემი მუშავდება მის შესახებ;
2. რა არის დამუშავების მიზანი;
3. რა არის სამართლებრივი საფუძველი;
4. რა გზით შეგროვდა მონაცემი;
5. ვის გადაეცა მონაცემი, რა საფუძვლით და რა მიზნით.

ამ კითხვებზე პასუხს მიიღებთ მოთხოვნის წარდგენიდან არაუგვიანეს 10 სამუშაო დღისა. მოთხოვნა წარადგინეთ ამ წესების კომუნიკაციის წესით.

გარდა ამისა, კანონით დადგენილ ფარგლებში შეგიძლიათ მოითხოვოთ მონაცემის გაცნობა და ასლი, გასწორება, განახლება ან შევსება, დამუშავების შეწყვეტა, წაშლა ან განადგურება, დაბლოკვა და, კანონით გათვალისწინებულ შემთხვევაში, გადატანა ან თანხმობის გამოხმობა. უფლება შეიძლება შეიზღუდოს კანონით. დარღვევის შემთხვევაში შეგიძლიათ მიმართოთ სახელმწიფო აუდიტის სამსახურს, სასამართლოს ან ზემდგომ ადმინისტრაციულ ორგანოს.

მონაცემს ვამუშავებთ ამ საფუძვლებით:

1. მომხმარებლის თანხმობა, როცა დამუშავება თანხმობას ეფუძნება;
2. ხელშეკრულების მომზადება და შესრულება, როცა მონაცემი შეკვეთისთვის არის საჭირო;
3. კანონით დაკისრებული მოვალეობა, სადაც კანონი ამას მოითხოვს.

ჩანაწერი რჩება ანგარიშის ან შეკვეთის ურთიერთობის განმავლობაში და იმ ვადით, რომელსაც კანონიერი მოვალეობა მოითხოვს. ერთ ფიქსირებულ წაშლის თარიღს ეს გვერდი არ ასახელებს.

რეგისტრაციით ან შეძენამდე წესებზე თანხმობით მომხმარებელი, როგორც მონაცემთა სუბიექტი, ნებაყოფლობით უფლებას აძლევს მოვაჭრეს, დაამუშაოს მის მიერ მითითებული პერსონალური მონაცემები ანგარიშის, შეკვეთის, მომსახურებისა და ამ პოლიტიკაში ჩამოთვლილი სხვა კანონიერი მიზნისთვის.

იგივე თანხმობით მომხმარებელი უფლებას აძლევს მოვაჭრეს, კანონით გათვალისწინებულ შემთხვევაში გადასცეს საჭირო მონაცემი საქართველოს უფლებამოსილ სახელმწიფო ორგანოს, აგრეთვე პირს, რომელიც ამ წესების კომუნიკაციის წესით წარადგენს კანონიერ მოთხოვნას მომხმარებლის ბრალით გამოწვეულ დარღვევასთან დაკავშირებით, მხოლოდ ამ მოთხოვნის განხილვისთვის საჭირო ფარგლით.

მონაცემის დამუშავება ასევე შეიძლება იყოს საჭირო კანონით დაკისრებული მოვალეობის შესასრულებლად და მომხმარებლისთვის შეკვეთილი მომსახურების გასაწევად.

საიტმა შეიძლება გამოიყენოს cookies და ჩვეულებრივი ტექნიკური ჩანაწერი, რათა საიტი იმუშაოს და გაუმჯობესდეს მომსახურების ხარისხი. ამ გზით შეიძლება დაფიქსირდეს IP მისამართი, მოწყობილობის ტიპი, ბრაუზერი, ვიზიტის დრო, თარიღი და ხანგრძლივობა, საიტზე შემოსვლის წინა გვერდი და საიტზე შესრულებული მოქმედების ზოგადი მონაცემი.

ეს ინფორმაცია, თავისთავად, კონკრეტული მომხმარებლის სახელით იდენტიფიცირებისთვის არ გამოიყენება.

ასეთი ჩანაწერის მიზანია ტენდენციის დანახვა, საიტის წარმოება, სტატისტიკა და საიტზე ქმედების გათვალისწინება მომსახურების მოსაწყობად.

საიტის გახსნა ან გვერდის დათვალიერება, თავისთავად, cookies-ზე თანხმობად არ ითვლება. Cookie-ს პარამეტრის შეცვლა შესაძლებელია ბრაუზერის პარამეტრებიდან.

მონაცემს ვიღებთ ამ წყაროებიდან:

1. რეგისტრაციის ფორმის შევსებიდან;
2. ერთჯერადი ან ანგარიშით შეძენისას, შეძენამდე შევსებული მონაცემებიდან;
3. მომხმარებელსა და მოვაჭრეს შორის ელექტრონული ფოსტით გაცვლილი შეტყობინებიდან;
4. მომხმარებლის მიერ ზეპირად ან წერილობით სხვაგვარად მიწოდებული ინფორმაციიდან.

პერსონალურ მონაცემებზე მოთხოვნა გამოგვიგზავნეთ ამ ელფოსტაზე:

ამ დანართით დგინდება, პირველი, Blades.ge-ზე განთავსებული ნივთის შეძენისა და მიწოდების წესი და, მეორე, შეძენილი ნივთის დაბრუნების წესი.

შეძენა ნიშნავს საიტზე ნივთის არჩევას, შეკვეთის გაფორმებაზე გადასვლას, ამ წესებზე თანხმობას და ონლაინ გადახდას. გადახდა ხდება საქართველოს ბანკის გვერდზე. ბარათის ნომერს ჩვენს საიტზე არ წერთ.

რეგისტრაცია სავალდებულო არ არის. შეგიძლიათ ერთხელ დარეგისტრირდეთ და დაეთანხმოთ წესებს, ან ყოველ სტუმრის შეძენაზე, შეძენამდე, თავიდან დაეთანხმოთ წესებს.

ფასი და შეკვეთის თანხა მითითებულია ლარში (GEL). მოვაჭრე დღგ-ის გადამხდელი არ არის. შეკვეთის გაგზავნამდე გადაამოწმეთ კალათა და გადასახდელი თანხა.

საიტზე გამოფენილი საქონელი ჯერ შეთავაზება არ არის. შეკვეთის ღილაკზე დაჭერით თქვენ იხდით და სთავაზობთ მაღაზიას ამ საქონლის ყიდვას. გადახდა დადასტურებულია მაშინ, როცა ბანკი ამას ადასტურებს. მხოლოდ ეს დადასტურება ყიდვა-გაყიდვის ხელშეკრულებას არ დებს. ხელშეკრულება იდება მაშინ, როცა მაღაზია გადახდილ შეკვეთას იღებს. თუ მაღაზია შეკვეთას არ მიიღებს, თანხა დაბრუნებულად ჩაითვლება მხოლოდ მას შემდეგ, რაც ბანკი დაბრუნებას დაადასტურებს.

ონლაინ დაჯავშნისა და ინდივიდუალური გრავირების მომსახურება არ გვაქვს.

მიწოდების არჩევა შეიძლება მაშინ, როცა შეკვეთის თანხა არანაკლებ 150 ლარია. როცა შეკვეთის გაფორმება თვითგატანას გთავაზობთ, ნივთის მაღაზიიდან წაღება შეიძლება 150 ლარზე ნაკლებ თანხაზეც. ორივე შემთხვევაში გადახდა ონლაინ ხდება, ნივთის მიღებამდე.

თბილისში მიწოდება უფასოა.

თუ ხელშეკრულება სხვა ვადას არ ადგენს, კანონით საქონელი უნდა მიეწოდოს დაყოვნების გარეშე და ხელშეკრულების დადებიდან არაუგვიანეს 30 კალენდარული დღისა.

ონლაინ დადებული ხელშეკრულება დისტანციურად რჩება მაშინაც, როცა ნივთს მაღაზიიდან იღებთ.

კანონით დადგენილ შემთხვევებში დისტანციურ ნასყიდობაზე შეგიძლიათ უარი თქვათ მიზეზის მითითების გარეშე, საქონლის მიღებიდან 14 კალენდარულ დღეში. ვადა იწყება, როცა საქონელს თქვენ ან თქვენ მიერ დასახელებული პირი მიიღებთ, გადამზიდავის გარდა. ერთი შეკვეთის ნივთები თუ სხვადასხვა დროს მიიღეთ, ვადა იწყება ბოლო ნივთის მიღებიდან. ონლაინ დადებული ნასყიდობა დისტანციურად რჩება მაღაზიიდან გატანის შემთხვევაშიც.

დისტანციური და სარეწის გარეთ დადებული ხელშეკრულების თავის მოთხოვნები არ ვრცელდება ცალკეულ საქონელზე ან მომსახურებაზე, რომლის ფასი 30 ლარს არ აღემატება. ეს გამონაკლისი ნაკლიან საქონელზე კანონისმიერ უფლებას არ ხსნის. კანონი სხვა შემთხვევებსაც ასახელებს, როცა უარის უფლება არ მოქმედებს. გამოიყენება თუ არა ასეთი გამონაკლისი, კონკრეტულ საქონელსა და კანონის პირობებზეა დამოკიდებული.

უარის სათქმელად ვადის ამოწურვამდე გამოგვიგზავნეთ ფორმა ან სხვა ცალსახა შეტყობინება და შეინახეთ გაგზავნის მტკიცებულება. უარის უფლება დამოკიდებული არ არის ჩვენს ცალკე თანხმობაზე.

თუ ნივთის წაღებას თავად არ ვიღებთ, დააბრუნეთ იგი დაყოვნების გარეშე, შეტყობინების გაგზავნიდან არაუგვიანეს 7 კალენდარული დღისა. პირდაპირი დაბრუნების ხარჯს იხდით მაშინ, როცა ეს ხარჯი წინასწარ გეცნობათ, იგი ჩვენ არ აგვიღია და კანონი ამის საშუალებას იძლევა. თუ საქონლის ბუნების გამო ფოსტით დაბრუნება შეუძლებელია, ამ ხარჯს წინასწარ გაცნობებთ, როცა მისი გადახდა თქვენ გეკისრებათ. ტრანსპორტირების შეზღუდვისას დაბრუნების კანონიერ გზას ცალკე შევათანხმებთ.

გადახდილ თანხას, მათ შორის სტანდარტული მიწოდებისთვის გადახდილ თანხას, დაგიბრუნებთ დაყოვნების გარეშე და უარის შეტყობინების მიღებიდან არაუგვიანეს 14 კალენდარული დღისა, იმავე გადახდის საშუალებით, თუ სხვა საშუალებაზე არ დავთანხმდებით და ის თქვენთვის დამატებით ხარჯს არ ქმნის. თუ ნივთის წაღება ჩვენ არ გვიკისრია, ანაზღაურება შეიძლება შეჩერდეს საქონლის ან გაგზავნის მტკიცებულების მიღებამდე, იმის მიხედვით, რომელი მოხდება პირველად.

საქონლის შემოწმება შეგიძლიათ მისი ბუნების, მახასიათებლებისა და მუშაობის დასადგენად. თუ ამისთვის აუცილებელ ფარგლებზე მეტმა გამოყენებამ ღირებულება შეამცირა, სხვაობა შეიძლება მოგეთხოვოთ მხოლოდ მაშინ, როცა უარის უფლებაზე კანონით გათვალისწინებული სრული ინფორმაცია მოგაწოდეთ.

თუ უარის უფლების შესახებ სავალდებულო ინფორმაცია არ მოგაწოდეთ, უფლებით სარგებლობა შეიძლება ჩვეულებრივი 14-დღიანი ვადის გასვლიდან კიდევ 12 თვის განმავლობაში. თუ ამ ინფორმაციას თავდაპირველი ვადის დაწყებიდან 12 თვეში მიიღებთ, საქონლის დაბრუნების 7-დღიანი ვადა აითვლება ინფორმაციის მიღებიდან.

ფიზიკურ მაღაზიაში, და არა ონლაინ შეკვეთის მაღაზიიდან გატანით, ნაყიდი უნაკლო ნივთის დაბრუნება შეგიძლიათ შეძენიდან 2 კალენდარულ დღეში, თუ ნივთი გამოუყენებელი და დაუზიანებელია და გაქვთ შეძენის დამადასტურებელი საბუთი. ეს პირობა დამატებითია და კანონისმიერ უფლებას არ ზღუდავს.

თუ ნივთი ხელშეკრულებას არ შეესაბამება, პირველ რიგში შეგიძლიათ მოითხოვოთ უსასყიდლო შეკეთება ან შეცვლა. მოთხოვნილი საშუალება შესრულებადი უნდა იყოს და არაპროპორციულ ხარჯს არ უნდა იწვევდეს. ფოსტის, მასალისა და სამუშაოს აუცილებელ ხარჯს ვფარავთ. შეკეთება ან შეცვლა სრულდება გონივრულ ვადაში, თქვენთვის მნიშვნელოვანი შეფერხების გარეშე. ფასის შემცირება ან ხელშეკრულებიდან გასვლა შეგიძლიათ მოითხოვოთ, როცა შეკეთება ან შეცვლა შეუძლებელია, გონივრულ ვადაში არ შესრულდა და შესრულებისადმი ინტერესი დაკარგეთ, ან მნიშვნელოვან შეფერხებას გამოიწვევს. უმნიშვნელო ნაკლი ხელშეკრულებიდან გასვლის საფუძველი არ არის.

ეს უფლებები, ჩვეულებრივ, გაქვთ, თუ ნაკლი საქონლის გადმოცემიდან 2 წლის განმავლობაში გამოვლინდა. პირველ 6 თვეში გამოვლენილი ნაკლი გადაცემისას არსებულად ითვლება, თუ საქონლისა და ნაკლის ბუნება ამის საშუალებას იძლევა; საწინააღმდეგოს მტკიცება მოვაჭრეს ეკისრება. ამის შემდეგ ნაკლის გადაცემისას არსებობას მომხმარებელი ამტკიცებს. მეორეულ საქონელზე პასუხისმგებლობის ვადა მხარეთა ინდივიდუალური შეთანხმების საგანია.

შეუსაბამობის ან დაზიანების შესახებ განცხადება გამოგვიგზავნეთ ელფოსტაზე. განცხადებას, საჭიროებისამებრ, დაურთეთ შეკვეთის ნომერი და გადახდის დამადასტურებელი დოკუმენტი. გამოსაკვლევად შეიძლება მოგთხოვოთ ფოტოსურათი, თავად ნივთი და შეძენისას გადაცემული თანმხლები ნაწილი ან დოკუმენტი, ასეთის არსებობისას, მათ შორის დაუზიანებელი ყუთი და აქსესუარი. ეს მოთხოვნა დისტანციურ ნასყიდობაზე უარის ფორმას არ აფართოებს: უარის ფორმაზე კანონით დაშვებულზე მეტ მონაცემს არ მოვითხოვთ.

შეუსაბამობის განცხადებაზე პასუხს მიიღებთ მისი ელფოსტაზე მიღებიდან არაუგვიანეს 5 სამუშაო დღისა, განცხადების დაკმაყოფილების ან უარყოფის შესახებ.

განცხადების დაკმაყოფილების შემთხვევაში ნივთის საფასურს და მიწოდებაში გადახდილ თანხას, ასეთის არსებობისას, დაგიბრუნებთ გადაწყვეტილებიდან 14 კალენდარულ დღეში, უნაღდოდ, იმავე გადახდის საშუალებით, რომლითაც გადაიხადეთ. დაკმაყოფილებული განცხადების შემდეგ ნივთი დააბრუნეთ 1-დან 5 სამუშაო დღემდე.

თუ მიწოდების შემდეგ ნივთის მდგომარეობა მომხმარებლის ბრალით გაუარესდა და ეს გაუარესება გადაცემისას არსებული შეუსაბამობა არ არის, შეგვიძლია უარი ვთქვათ ასეთ დაბრუნებაზე. ამ შემთხვევაში ნივთის წაღება შეგიძლიათ მაღაზიიდან. ეს წესი არ ზღუდავს დისტანციურ ნასყიდობაზე უარის კანონისმიერ უფლებას და არც იმ ნაკლს, რომელიც გადაცემისას არსებობდა.$blades_terms_ka$,
  $blades_terms_en$The trader named above lets you use Blades.ge and its services so that you can find and buy an item you want.

These terms and conditions are a binding agreement between the trader and you. To use the site, you must accept them.

The Security Policy and the Rules for Purchase, Delivery and Return are integral annexes of these terms. Accepting the terms also accepts those annexes.

Any relationship between the trader and you is governed by these terms and their annexes, unless a separate agreement with you provides otherwise.

Please read these terms and the annexes carefully.

By pressing the order button, you confirm that you have read the terms carefully and agree to use the site in accordance with them. By the same act you confirm that your personal data may be processed under the Security Policy, and that purchase, delivery and return will follow the corresponding rules. When a line is sent with a confirmed price, checkout also sends the current terms version. The server stores that version and the time of acceptance on the checkout record. The browser does not send the acceptance time. Pressing the button is not described as an electronic signature.

An order that has already been confirmed keeps the terms in force when it was confirmed. A text published on the site later applies to later use. Information that the law makes part of the contract changes only with the parties' clear agreement.

In these terms and the annexes, the following words have the meanings below, unless a particular word clearly means something else:

a) Trader — the person named above, who operates Blades.ge and the shop;
b) Site — Blades.ge;
c) Customer — a person registered on the site, or, for a one-time purchase, a natural or legal person or association of persons who wishes to buy an item listed on the site and who accepts these terms before buying;
d) Party or parties — the trader, the customer, or both;
e) Agreement — these terms, their annexes, and any other individual agreement between the trader and a particular customer;
f) Item — goods owned or lawfully held by the trader and listed on the site for sale;
g) Account — an account the customer opens on the site;
h) Sign-in — access to the account in the manner set by these terms;
i) Contact details — the customer's phone number or email address;
j) Operation — any action taken through the account, including searching for an item, buying it, and sending a notice or a complaint;
k) Identifying details — the name, phone number and email address the customer gives and, when delivery is chosen, the delivery address. We do not ask for a personal identification number at registration or during an ordinary order;
l) Third party — any person other than the trader and the customer;
m) Recorded acceptance — pressing the order button, when checkout sends the current terms version with a line that has a confirmed price and the server stores that version and the time of acceptance on the checkout record, and a written notice exchanged by email or another electronic means. The browser does not send the acceptance time. Pressing the button is not described as an electronic signature.

1.1. These terms and conditions are a binding agreement concluded between the trader and the customer.

1.2. The will to enter into the agreement is expressed by recorded acceptance.

1.2.1. That will is presumed genuine until an authorised person proves, with proper and reliable evidence, that it was not genuine.

1.3. The Security Policy and the Rules for Purchase, Delivery and Return are integral annexes of these terms.

1.4. By accepting these terms, the customer confirms that they have read the text carefully and agree to use the site in accordance with it.

1.5. Any relationship between the parties is governed by these terms and the annexes, unless a separate agreement with a particular customer provides otherwise.

By accepting these terms, the customer states and warrants that:

2.1. they are a natural person of at least 18 years of age with full legal capacity, or a legal person or association of persons established under Georgian law. Goods are offered to a natural person from the age of 18;

2.2. at the moment of acceptance they are not under the influence of a narcotic, alcoholic, psychotropic or toxic substance, nor under mistake, deceit, pressure, threat or any other unlawful influence, and they fully understand the content of their will and its legal consequences;

2.3. they wish, and are fully entitled, to accept these terms and to perform the obligations they create;

2.4. they have read the terms carefully and the terms are acceptable to them;

2.5. the information they provide is accurate;

2.6. they are not engaged in activity prohibited by the law of any country, including money laundering, unlawful trade in weapons, or terrorism;

2.7. when the account is opened and throughout the agreement, their conduct complies with applicable law and will remain in compliance;

2.8. their conduct is not aimed at deceiving the trader or a third party. Any document or information submitted to conclude or perform the agreement, where one is submitted, is and will be reliable, accurate and complete at the time it is submitted;

2.9. they will perform the obligations under these terms in good faith, fully, properly, and at the agreed time and place;

2.10. they agree that, from the opening of the account until the agreement ends, the trader may check and process the information the customer has provided, within the consent given and the Security Policy;

2.11. they will promptly notify the trader in writing of any circumstance that contradicts these statements or would cause a breach of these warranties;

2.12. they agree that personal information processed under the Security Policy may be given to a competent Georgian public authority when the law requires it, and to a person who has a lawful claim, only to the extent needed to consider that claim;

2.13. they will compensate damage caused to the trader, another customer or a third party by their breach of these terms.

3.1. To use the site, the customer registers and creates an account, or buys an item once without an account. In both cases the customer must accept these terms before the purchase.

3.1.1. Registration is not required in order to buy an item. The customer may register once and accept the terms, or accept the terms again before each guest purchase.

3.2. Registration requires the mandatory fields of the form. That form does not ask for a personal identification number.

3.3. After providing those details, the customer must read the terms carefully and accept them.

3.4. After acceptance and the required details, the customer is treated as registered and may sign in and use the account in accordance with these terms.

3.5. Use of the account means searching for an item on the site, buying it, and taking any other action these terms allow.

3.6. The customer may ask for the account to be closed and for the agreement to end, in the manner set by these terms.

The customer may buy an item, receive it and return it under the integral annex to these terms, the Rules for Purchase, Delivery and Return.

In a relationship governed by these terms, the trader processes and stores the customer's personal data and protects it under the Security Policy. That policy is an integral annex of these terms.

6.1. For a registered customer, the agreement runs from successful registration until the account is closed. For a one-time purchase without registration, it runs from the purchase until the parties' obligations are fully and properly performed.

6.2. A registered customer may end this agreement at any time.

6.3. To use that right, the customer submits a written request in the manner set by the communication article. The trader closes the account no later than 7 calendar days after receiving the request.

7.1. A matter that these terms and the annexes do not regulate is governed by the law of Georgia in force.

7.2. If a dispute arises, the parties will first try to settle it by agreement.

7.3. If they cannot agree, the dispute is heard by Tbilisi City Court under Georgian law. This clause does not take away a customer's right to apply to a court or authority that the law allows.

8.1. The parties may communicate in writing or orally.

8.2. A complaint, a claim and any agreement is made in writing: a notice is sent to the email address below, or a written application is sent to the shop address.

8.3. You may also use another form of notice that the law allows. If your consumer rights may have been infringed, you may apply to the Georgian Competition and Consumer Agency within its remit, or use another remedy the law provides, including a court.

8.4. The trader's contact details are:

9.1. The parties agree that communication between them follows Article 8.

9.2. The parties confirm that the text accurately expresses their will, and that this will is the result of a reasonable reading of the text, not only of an isolated word.

9.3. The invalidity of an article, paragraph or sub-paragraph does not invalidate the rest of the terms or of another related agreement. The invalid provision is replaced by the provision that comes closest to the purpose of these terms, including the purpose of the invalid provision.

9.4. Article numbers and headings are for convenience only and do not affect interpretation.

9.5. Where this agreement does not provide for a case, the parties follow the applicable legal rule or an additional agreed term.

9.6. A later change published on the site applies to later use. It does not change the terms of an order that has already been confirmed. Information that the law makes part of the contract changes only with the parties' clear agreement.

In a relationship governed by these terms, the trader processes and stores the customer's personal data and protects its confidentiality under this policy. The purpose of the policy is to explain the principles used when personal information is processed and the means the parties have for legal protection.

Personal data is any information relating to an identified or identifiable natural person. A person is identifiable when they can be identified directly or indirectly, including by an identification number or by a physical, physiological, psychological, economic, cultural or social characteristic.

The trader processes the data needed to identify the customer, which the customer provides: name, phone number, email address and, when delivery is chosen, the delivery address. We do not ask for a personal identification number at registration or on an ordinary order. You do not enter your card number on our site. Payment takes place on the bank's page.

We process and store data for these purposes:

1. creating and managing an account;
2. taking an order, performing it and contacting you about it;
3. considering an application or a complaint;
4. exercising a right or performing an obligation under these terms;
5. performing a duty imposed by law, where the law requires it.

As a data subject, you have the right to know:

1. which data is processed about you;
2. the purpose of the processing;
3. the legal basis of the processing;
4. how the data was collected;
5. to whom data about you was disclosed, and the basis and purpose of that disclosure.

You will receive an answer to these questions no later than 10 business days after you submit the request. Submit the request in the manner set by the communication article of these terms.

In addition, within the limits set by law, you may request access to the data and a copy, correction, updating or completion, cessation of processing, erasure or destruction, blocking and, where the law provides it, portability or withdrawal of consent. A right may be limited by law. If a right is infringed, you may apply to the State Audit Service, a court, or a superior administrative body.

We process data on these bases:

1. the customer's consent, where processing is based on consent;
2. preparing and performing the contract, where the data is needed for the order;
3. a duty imposed by law, where the law requires it.

A record remains for the life of the account or the order relationship and for the period a legal duty requires. This page does not state one fixed deletion date.

By registering, or by accepting the terms before a purchase, the customer, as a data subject, voluntarily authorises the trader to process the personal data the customer has provided for the account, the order, the service, and the other lawful purposes listed in this policy.

By the same consent, the customer authorises the trader, where the law provides, to pass the necessary data to a competent Georgian public authority, and to a person who submits a lawful claim under the communication rules of these terms about a breach caused by the customer's fault, only to the extent needed to consider that claim.

Processing may also be required to perform a duty imposed by law and to provide the service the customer has ordered.

The site may use cookies and ordinary technical records so that the site can operate and the quality of the service can be improved. This may record an IP address, device type, browser, the time, date and length of a visit, the page from which the visitor arrived, and general information about actions on the site.

This information is not, by itself, used to identify a named customer.

The purpose of such a record is to see trends, operate the site, keep statistics, and take account of actions on the site when arranging the service.

Opening the site or browsing a page is not, by itself, consent to cookies. Cookie settings can be changed in the browser.

We receive data from these sources:

1. completion of the registration form;
2. details completed before a one-time purchase or a purchase made with an account;
3. messages exchanged by email between the customer and the trader;
4. other information the customer provides orally or in writing.

Send a request about your personal data to this email address:

This annex sets, first, the rules for buying and receiving an item listed on Blades.ge and, second, the rules for returning an item bought there.

A purchase means choosing an item on the site, going to checkout, accepting these terms, and paying online. Payment takes place on the Bank of Georgia page. You do not enter your card number on our site.

Registration is not required. You may register once and accept the terms, or accept the terms again before each guest purchase.

Prices and the order total are shown in Georgian lari (GEL). The trader is not VAT-registered. Review the cart and the amount payable before you submit the order.

Goods shown on the site are not yet an offer. By pressing the order button you pay and offer the store to buy those goods. Payment is confirmed when the bank confirms it. That confirmation alone does not conclude the contract of sale. The contract is concluded when the store accepts the paid order. If the store does not accept the order, the amount is treated as refunded only after the bank confirms the refund.

We do not offer an online reservation service or custom engraving.

Delivery can be chosen when the order amount is at least 150 lari. When checkout offers pickup, you may collect the item from the shop even below 150 lari. In both cases payment is online, before you receive the item.

Delivery in Tbilisi is free.

Unless the contract sets another time, the law requires the goods to be delivered without delay and no later than 30 calendar days after the contract is concluded.

A contract concluded online remains a distance contract even when you collect the item from the shop.

Where the law provides, you may withdraw from a distance sale without giving a reason within 14 calendar days after you receive the goods. The period starts when you, or a person you name, other than the carrier, receive the goods. If items from one order arrive at different times, the period starts when the last item is received. A sale concluded online remains a distance contract if you collect the goods from the shop.

The chapter on distance and off-premises contracts does not apply to an individual item or service whose price does not exceed 30 lari. That exclusion does not remove statutory rights for faulty goods. The law also names other cases in which the right of withdrawal does not apply. Whether such an exception applies depends on the particular goods and the conditions set by law.

To withdraw, send us the form or another clear notice before the deadline and keep proof of sending. The right does not depend on a separate approval from us.

If we do not collect the item ourselves, return it without delay and no later than 7 calendar days after you send the notice. You pay the direct cost of return when that cost was told to you in advance, we have not taken it on, and the law allows it. If the nature of the goods makes return by post impossible, we will tell you that cost in advance when you have to pay it. If transport of the item is restricted, we will agree a lawful way to return it.

We will refund the amount paid, including any amount paid for standard delivery, without delay and no later than 14 calendar days after we receive the withdrawal notice, by the same means of payment, unless we agree another means that does not create an extra cost for you. If we have not undertaken to collect the item, the refund may be withheld until we receive the goods or proof of dispatch, whichever is earlier.

You may inspect the goods to establish their nature, characteristics and functioning. If use beyond what is necessary for that reduces their value, the difference may be claimed from you only if we gave you the full information the law requires about the right of withdrawal.

If we did not give you the mandatory information about the right of withdrawal, you may use the right for a further 12 months after the ordinary 14-day period ends. If you receive that information within 12 months of the start of the original period, the 7-day period for returning the goods runs from when you receive the information.

A fault-free item bought in the physical shop, and not an online order collected from the shop, may be returned within 2 calendar days of purchase if it is unused and undamaged and you have proof of purchase. This condition is additional and does not limit a statutory right.

If an item does not conform to the contract, you may first ask for free repair or replacement. The remedy you ask for must be possible and must not cause a disproportionate cost. We bear the necessary cost of postage, materials and labour. Repair or replacement is completed within a reasonable time and without significant inconvenience to you. You may ask for a price reduction or to leave the contract when repair or replacement is impossible, is not completed within a reasonable time and you have lost interest in performance, or would cause significant inconvenience. A minor defect is not a ground for leaving the contract.

In general you have these rights if the defect appears within 2 years after the goods were handed over. A defect found in the first 6 months is presumed to have existed at handover if the nature of the goods and of the defect allows that presumption; the trader must prove the contrary. After that, the customer proves that the defect existed at handover. For second-hand goods, the period of liability is a matter of individual agreement.

Send a statement about non-conformity or damage to the email address. Where needed, attach the order number and proof of payment. For examination we may ask for photographs, the item itself, and any accompanying part or document supplied at purchase, including an undamaged box and accessories, where they exist. This request does not add fields to the distance-sale withdrawal form: we do not ask the withdrawal form for more than the law allows.

You will receive a reply to a non-conformity statement, accepting or refusing it, no later than 5 business days after we receive it by email.

If the statement is accepted, we will refund the price of the item and any delivery amount you paid, where there was one, within 14 calendar days of the decision, by bank transfer, through the same means of payment you used. After an accepted statement, return the item within 1 to 5 business days.

If, after delivery, the condition of the item worsened through the customer's fault and that worsening is not a non-conformity that existed at handover, we may refuse that return. You may then collect the item from the shop. This rule does not limit the statutory right to withdraw from a distance sale, or a defect that existed at handover.$blades_terms_en$
WHERE NOT EXISTS (
  SELECT 1 FROM public.terms_versions WHERE version = '2026-12-13'
);
