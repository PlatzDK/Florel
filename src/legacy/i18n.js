// @ts-nocheck – flyttet uændret fra assets/js/i18n.js (ADR 0002). WP-02 erstatter filen med sprogruter.
'use strict';

/**
 * Lightweight i18n (internationalisation) for Skovkrogen 37.
 *
 * Supported languages: Danish (da), English (en), German (de).
 *
 * Usage in HTML:
 *   <element data-i18n="key">Fallback text</element>
 *   <element data-i18n-html="key">Fallback with <br> tags</element>
 *   <input data-i18n-placeholder="key" placeholder="Fallback">
 *
 * The active language is persisted in localStorage under the key "lang".
 * On first visit the browser's preferred language is used, falling back to DA.
 *
 *   <img data-i18n-alt="key">  <button data-i18n-aria-label="key">
 *
 * Call window.setLang('en') to switch language programmatically.
 * Listen to the "langchange" CustomEvent on document for reactive updates.
 *
 * Sideeffekt-modul: src/main.js importerer det først. Det har ingen import/export, så
 * tests/site.test.js fortsat kan evaluere det som klassisk script og læse ordbøgerne.
 */

(function () {
    var SUPPORTED = ['da', 'en', 'de'];
    var DEFAULT = 'da';

    /* ------------------------------------------------------------------ */
    /* Translations                                                         */
    /* ------------------------------------------------------------------ */
    var translations = {

        /* ---- Danish -------------------------------------------------- */
        da: {
            'nav.about':      'Om stedet',
            'nav.gallery':    'Galleri',
            'nav.facilities': 'Faciliteter',
            'nav.location':   'Vejen hertil',
            'nav.book':       'Forespørg',
            'nav.close':      'Luk menu',
            'nav.menu':       'Navigationsmenu',

            'hero.tagline':     'Anglerens Fristed',
            'hero.title':       'The Karup Å',
            'hero.subtitle':    'Skovhyttens Skjulested',
            'hero.description': 'Direkte adgang til Skygge Å. Naturlig havørred &amp; bækørred på stedet.<br>20 km til Silkeborg.',
            'hero.scroll':      'Scroll',

            'about.title.pre':  'De',
            'about.title.main': 'Vigtigste',

            'about.water.label':    'Vand',
            'about.water.value':    'Skygge Å (Karup Å system) + Egen sø',
            'about.water.note':     'Fiskeret på grunden',

            'about.species.label':  'Arter',
            'about.species.value':  'Havørred, Bækørred',
            'about.species.note':   'Seriøst fiskeri for den øvede',

            'about.area.label':     'Område',
            'about.area.value':     '10+ Put &amp; Take søer &lt; 20 km',
            'about.area.note':      'Perfekt til backup eller begyndere',

            'about.tech.label':     'Tech',
            'about.tech.value':     'Ingen WiFi. Begrænset 4G',
            'about.tech.note':      'Medbring bøger, ikke PlayStation',

            'about.beds.label':     'Sovepladser',
            'about.beds.value':     '3 Værelser (2 senge pr. rum)',
            'about.beds.note':      'Ideelt til 4–6 voksne',

            'about.location.label': 'Lokation',
            'about.location.value': 'Isoleret i skov. 100% Ro.',
            'about.location.note':  'Kræver bil',

            'gallery.title':    'Galleri',
            'gallery.subtitle': '01 — STEMNING',
            'gallery.loading':  'Indlæser galleri…',
            'gallery.error.empty': 'Ingen billeder fundet.',
            'gallery.cat.living_room': 'Stue',
            'gallery.cat.kitchen':     'Køkken',
            'gallery.cat.rooms':       'Rum',
            'gallery.cat.nature':      'Natur',
            'gallery.cat.bathroom':    'Badeværelse',
            'gallery.cat.cover':       'Udvendig',

            'features.tagline':          'Designet til Lystfiskere',
            'features.cleaning.title':   'Rensestation',
            'features.cleaning.desc':    'Dedikeret udendørs facilitet med rindende vand og rustfrie ståloverflader. Falder naturligt ind i omgivelserne.',
            'features.freezer.title':    'Dybfryser',
            'features.freezer.desc':     'Industriel fryskapacitet sikrer, at dit fangst forbliver perfekt. Pålidelig og rummelig.',
            'features.drying.title':     'Gear-tørring',
            'features.drying.desc':      'Ventileret opbevaring til waders og stænger. Hold dit gear tørt og klar til morgenkastet.',

            'prebook.tagline':         'Før booking',
            'prebook.title':           'Det spørger lystfiskere oftest om',
            'prebook.intro':           'Her er de vigtigste svar, vi typisk giver inden en bookingforespørgsel.',
            'prebook.license.label':   'Fisketegn',
            'prebook.license.value':   'Gyldigt dansk fisketegn er påkrævet for alle mellem 18-65 år.',
            'prebook.season.label':    'Sæson & forhold',
            'prebook.season.value':    'Skriv ønsket periode og målarter i beskeden, så vender vi tilbage med lokal status.',
            'prebook.rules.label':     'Regler ved åen',
            'prebook.rules.value':     'Følg lokale fredningstider og mindstemål. Relevante strækregler oplyses ved bekræftelse.',
            'prebook.gear.label':      'Udstyr & faciliteter',
            'prebook.gear.value':      'Renseplads, fryser og tørring til waders er på stedet. Medbring eget fiskegrej.',
            'prebook.transport.label': 'Transport',
            'prebook.transport.value': 'Bil anbefales. Hytten ligger afsondret i skov med ro omkring.',
            'prebook.price.label':     'Pris & ophold',
            'prebook.price.value':     'Pris og vilkår er endnu ikke offentliggjort her. Angiv datoer og antal gæster i formularen, og spørg gerne til pris i beskeden.',

            'booking.title':           'Anmod om adgang',
            'booking.quote':           '"Vi værner om ro og privatliv – skriv til os for at høre om ledige perioder."',
            'booking.success.title':   'Forespørgsel modtaget',
            'booking.success.text':    'Tak – din forespørgsel er gemt. Det er endnu ikke en bekræftet booking: ejeren svarer dig personligt pr. e-mail.',
            'booking.name':            'Navn',
            'booking.email':           'E-mail',
            'booking.phone':           'Telefon',
            'booking.checkin':         'Ankomst',
            'booking.checkout':        'Afrejse',
            'booking.guests.label':    'Antal gæster',
            'booking.guests.select':   'Vælg antal',
            'booking.guests.1':        '1 person',
            'booking.guests.2':        '2 personer',
            'booking.guests.3':        '3 personer',
            'booking.guests.4':        '4 personer',
            'booking.guests.5':        '5 personer',
            'booking.guests.6':        '6 personer',
            'booking.message.label':        'Besked (valgfri)',
            'booking.message.placeholder':  'Fortæl os gerne lidt om jer og jeres fiskeerfaring…',
            'booking.phone.placeholder':    '+45 12 34 56 78',
            'booking.submit':   'Send forespørgsel',
            'booking.sending':  'Sender…',
            'booking.error.server':  'Der opstod en fejl. Prøv venligst igen.',
            'booking.error.network': 'Kunne ikke oprette forbindelse til serveren. Tjek din internetforbindelse og prøv igen – forespørgslen bliver ikke oprettet to gange.',

            'location.tagline':         'Find Vej',
            'location.title':           'Vejen Hertil',
            'location.address.label':   'Adresse',
            'location.address.value':   'Skovkrogen 37, Silkeborg',
            'location.address.note':    'Midtjylland, Danmark',
            'location.car.label':       'Bil',
            'location.car.value':       'Ca. 20 min. fra Silkeborg centrum',
            'location.car.note':        'Bil er eneste transportmulighed',
            'location.parking.label':   'Parkering',
            'location.parking.value':   'Direkte ved hytten',
            'location.parking.note':    'Plads til 2–3 biler på grunden',
            'location.gps.label':       'GPS / Navigation',
            'location.gps.value':       'Skovkrogen 37, Silkeborg',
            'location.gps.note':        'Download ruten offline – GPS kan miste signal i skoven',
            'location.open.maps':       'Åbn i Google Maps',
            'location.open.maps.new':   '(åbner i nyt vindue)',
            'location.map.title':       'Kort over Skovkrogen 37, Silkeborg',

            'footer.copyright': '© 2024 Skovkrogen',
            'footer.location':  'Silkeborg, Danmark',

            /* Added for #49 */
            'skip.link': 'Spring til indhold',
            'nav.open': 'Åbn menu',
            'nav.main': 'Hovednavigation',
            'nav.privacy': 'Privatliv',
            'lang.select': 'Vælg sprog',
            'hero.cta': 'Send en forespørgsel',
            'hero.cta.note': 'Ingen øjeblikkelig booking – ejeren svarer personligt pr. e-mail.',
            'hero.image.alt': 'Sø omkranset af birketræer og højt græs',
            'about.image.alt': 'Lys stue med spisebord, blå sofa og vitrineskab',
            'gallery.error.unavailable': 'Galleriet kunne ikke indlæses.',
            'gallery.alt.fallback': 'Billede',
            'booking.required': 'påkrævet',
            'booking.process.title': 'Sådan foregår en forespørgsel',
            'booking.process.step1': 'Send formularen med ønskede datoer og antal gæster. Det er en forespørgsel – ikke en bekræftet booking.',
            'booking.process.step2': 'Du får en kvittering pr. e-mail med et personligt link. Her kan du følge forespørgslen, svare på et tilbud eller trække forespørgslen tilbage.',
            'booking.process.step3': 'Ejeren vurderer hver forespørgsel personligt og svarer pr. e-mail – med et tilbud, en bekræftelse eller et afslag. Ledige datoer vises ikke offentligt.',
            'booking.privacy.note': 'Oplysningerne bruges kun til at behandle din forespørgsel.',
            'booking.privacy.link': 'Læs om privatliv',
            'booking.success.reference': 'Reference',
            'booking.error.timeout': 'Serveren svarede ikke i tide. Prøv igen – forespørgslen bliver ikke oprettet to gange.',
            'booking.error.unexpected': 'Serveren gav et uventet svar. Prøv igen – forespørgslen bliver ikke oprettet to gange.',
            'booking.error.fields': 'Ret venligst:',
            'booking.success.mail': 'Du får om lidt en kvittering pr. e-mail med et personligt link, hvor du kan følge forespørgslen og svare på et eventuelt tilbud. Kan du ikke finde den, så tjek spamfilteret eller bed om linket igen nedenfor.',
            'booking.process.step4': 'Pris, betaling og vilkår – fx minimumsophold, ankomst- og afrejsetider, afbestilling, depositum og kæledyr – er endnu ikke offentliggjort her. Spørg gerne i beskeden; ejeren skriver dem i et eventuelt tilbud.',
            'booking.unavailable': 'Forespørgselsformularen er midlertidigt lukket. Prøv igen senere.',
            'booking.resend.summary': 'Mistet linket til din forespørgsel?',
            'booking.resend.text': 'Skriv den e-mailadresse, du brugte, så sender vi linket til dine forespørgsler igen.',
            'booking.resend.email': 'E-mail',
            'booking.resend.submit': 'Send linket igen',
            'booking.resend.done': 'Hvis vi har en forespørgsel fra den adresse, er linket sendt nu. Tjek også spamfilteret.',
            'booking.resend.failed': 'Linket kunne ikke sendes lige nu. Prøv igen senere.',
            'booking.error.field.language_invalid': 'Sproget er ugyldigt. Genindlæs siden og prøv igen.',
            'location.map.load': 'Vis kort (Google Maps)',
            'location.map.notice': 'Kortet hentes fra Google først, når du klikker. Google kan derved registrere din IP-adresse og sætte cookies.',
            'privacy.tagline': 'Persondata',
            'privacy.title': 'Privatliv',
            'privacy.collected.label': 'Hvad indsamles',
            'privacy.collected.value': 'Når du sender en forespørgsel: navn, e-mail, telefon (valgfrit), ankomst- og afrejsedato, antal gæster, din besked og dit sprogvalg, så vi kan skrive til dig på dit sprog.',
            'privacy.purpose.label': 'Formål',
            'privacy.purpose.value': 'At ejeren kan vurdere og besvare din forespørgsel og administrere et eventuelt ophold.',
            'privacy.flow.label': 'Hvor data behandles',
            'privacy.flow.value': 'Formularen sendes fra din browser til et separat booking-API og gemmes i dets database – ikke hos GitHub Pages, som kun viser denne side. Ejeren får forespørgslen pr. e-mail via en mailudbyder. Du får kvittering og svar pr. e-mail med et personligt link til din forespørgsel.',
            'privacy.access.label': 'Adgang',
            'privacy.access.value': 'Kun ejeren og den, der driver booking-API’et, har adgang. Dit personlige link viser kun din egen forespørgsel – del det ikke med andre. Oplysninger om andre gæster eller ledige datoer vises aldrig offentligt.',
            'privacy.technical.label': 'Teknisk',
            'privacy.technical.value': 'Siden hostes på GitHub Pages, som behandler tekniske data som IP-adresse, når siden hentes. Booking-API’et kontaktes først, når du sender formularen. Dit sprogvalg gemmes lokalt i din browser. Siden bruger ingen analyse- eller sporingscookies, og kortet indlæses først, når du klikker.',
            'privacy.retention.label': 'Opbevaring',
            'privacy.retention.value': 'Opbevaringsperioden er endnu ikke fastsat af ejeren.',
            'privacy.rights.label': 'Dine rettigheder og kontakt',
            'privacy.rights.value': 'Du kan bede om indsigt i eller sletning af dine oplysninger. Oplysninger om den dataansvarlige og en kontaktadresse er endnu ikke offentliggjort af ejeren.',
            'gallery.alt.bathroom/IMG_0708': 'Bryggers med vaskemaskine og tørretumbler under skråvæggen',
            'gallery.alt.bathroom/IMG_0709': 'Badeværelse med grønt flisebelagt brusenichen og håndvask',
            'gallery.alt.bathroom/IMG_0710': 'Badeværelse med toilet, håndvask, vaskemaskine og tørretumbler',
            'gallery.alt.cover/IMG_0345': 'Sø omkranset af birketræer og højt græs',
            'gallery.alt.kitchen/IMG_0706': 'Køkken med grønne skabe, træbordplade og kogeplade',
            'gallery.alt.kitchen/IMG_0707': 'Køkken under skråvæggen med vindue, kaffemaskine og elkedel',
            'gallery.alt.living_room/IMG_0704': 'Lys stue med spisebord, blå sofa og vitrineskab',
            'gallery.alt.living_room/IMG_0705': 'Spisebord og sofa ved glasdørene ud til terrassen',
            'gallery.alt.living_room/IMG_0715': 'Udsigt fra spisebordet til terrassen med havemøbler, grill og skov',
            'gallery.alt.living_room/IMG_0716': 'Stue med brændeovn, flettede kurve og pendellamper',
            'gallery.alt.living_room/IMG_0717': 'Stue med fjernsyn, vitrineskab og hvide paneldøre',
            'gallery.alt.nature/IMG_0259': 'Hyttens indgang med overdækket veranda og en cykel på græsset',
            'gallery.alt.nature/IMG_0345': 'Sø omkranset af birketræer og højt græs',
            'gallery.alt.nature/IMG_0353': 'Sø med et lille fuglehus set mellem birkestammer',
            'gallery.alt.nature/IMG_0720': 'Vandløb gennem engen med højt græs under aftenhimlen',
            'gallery.alt.nature/IMG_0721': 'Vandløbet slynger sig gennem engen med skov i baggrunden',
            'gallery.alt.rooms/IMG_0711': 'Soveværelse med seng, vindue og hvide panelvægge',
            'gallery.alt.rooms/IMG_0713': 'Soveværelse med seng under skråvæggen',
            'booking.error.code.invalid_json': 'Forespørgslen kunne ikke læses. Genindlæs siden og prøv igen.',
            'booking.error.code.missing_body': 'Forespørgslen var tom. Genindlæs siden og prøv igen.',
            'booking.error.code.invalid_body': 'Forespørgslen kunne ikke læses. Genindlæs siden og prøv igen.',
            'booking.error.code.body_too_large': 'Forespørgslen er for stor. Forkort beskeden og prøv igen.',
            'booking.error.code.unsupported_media_type': 'Forespørgslen kunne ikke læses. Genindlæs siden og prøv igen.',
            'booking.error.code.origin_not_allowed': 'Forespørgsler fra denne side er ikke tilladt.',
            'booking.error.code.rate_limited': 'Der er sendt for mange forespørgsler. Vent lidt, og prøv igen.',
            'booking.error.code.validation_failed': 'Ret de markerede felter og prøv igen.',
            'booking.error.code.invalid_idempotency_key': 'Forespørgslen kunne ikke behandles. Genindlæs siden og prøv igen.',
            'booking.error.code.idempotency_conflict': 'Forespørgslen er allerede sendt med andre oplysninger. Genindlæs siden og prøv igen.',
            'booking.error.code.service_unavailable': 'Bookingsystemet er midlertidigt utilgængeligt. Din forespørgsel er ikke gemt – prøv igen senere.',
            'booking.error.code.server_error': 'Der opstod en serverfejl. Din forespørgsel er ikke gemt – prøv igen senere.',
            'booking.error.field.name_required': 'Skriv dit navn.',
            'booking.error.field.name_invalid_type': 'Navnet er ugyldigt.',
            'booking.error.field.name_length': 'Navnet skal være mellem 2 og 100 tegn.',
            'booking.error.field.email_required': 'Skriv din e-mailadresse.',
            'booking.error.field.email_invalid_type': 'E-mailadressen er ugyldig.',
            'booking.error.field.email_too_long': 'E-mailadressen må højst være 200 tegn.',
            'booking.error.field.email_invalid': 'E-mailadressen er ugyldig.',
            'booking.error.field.phone_invalid_type': 'Telefonnummeret er ugyldigt.',
            'booking.error.field.phone_too_long': 'Telefonnummeret må højst være 30 tegn.',
            'booking.error.field.phone_invalid': 'Telefonnummeret er ugyldigt.',
            'booking.error.field.checkin_required': 'Vælg en ankomstdato.',
            'booking.error.field.checkin_invalid': 'Ankomstdatoen er ugyldig.',
            'booking.error.field.checkin_past': 'Ankomstdatoen kan ikke ligge før i dag.',
            'booking.error.field.checkout_required': 'Vælg en afrejsedato.',
            'booking.error.field.checkout_invalid': 'Afrejsedatoen er ugyldig.',
            'booking.error.field.checkout_not_after_checkin': 'Afrejse skal være mindst én dag efter ankomst.',
            'booking.error.field.guests_required': 'Vælg antal gæster.',
            'booking.error.field.guests_invalid': 'Antal gæster skal være mellem 1 og 6.',
            'booking.error.field.message_invalid_type': 'Beskeden er ugyldig.',
            'booking.error.field.message_too_long': 'Beskeden må højst være 1000 tegn.',
        },

        /* ---- English ------------------------------------------------- */
        en: {
            'nav.about':      'About',
            'nav.gallery':    'Gallery',
            'nav.facilities': 'Facilities',
            'nav.location':   'Location',
            'nav.book':       'Enquire',
            'nav.close':      'Close menu',
            'nav.menu':       'Navigation menu',

            'hero.tagline':     "The Angler's Sanctuary",
            'hero.title':       'The Karup Å',
            'hero.subtitle':    'Tributary Hideaway',
            'hero.description': 'Direct access to Skygge Å. Native Brown Trout &amp; Sea Trout on location.<br>20 km to Silkeborg.',
            'hero.scroll':      'Scroll',

            'about.title.pre':  'The',
            'about.title.main': 'Stats',

            'about.water.label':    'Water',
            'about.water.value':    'Skygge Å (Karup Å system) + Private Lake',
            'about.water.note':     'Fishing rights on the property',

            'about.species.label':  'Species',
            'about.species.value':  'Sea Trout, Brown Trout',
            'about.species.note':   'Serious fishing for the experienced',

            'about.area.label':     'Area',
            'about.area.value':     '10+ Put &amp; Take lakes &lt; 20 km',
            'about.area.note':      'Perfect for backup or beginners',

            'about.tech.label':     'Tech',
            'about.tech.value':     'No WiFi. Limited 4G',
            'about.tech.note':      'Bring books, not PlayStation',

            'about.beds.label':     'Sleeping',
            'about.beds.value':     '3 Bedrooms (2 beds per room)',
            'about.beds.note':      'Ideal for 4–6 adults',

            'about.location.label': 'Location',
            'about.location.value': 'Secluded in forest. 100% Peace.',
            'about.location.note':  'Car required',

            'gallery.title':    'Gallery',
            'gallery.subtitle': '01 — ATMOSPHERE',
            'gallery.loading':  'Loading gallery…',
            'gallery.error.empty': 'No images found.',
            'gallery.cat.living_room': 'Living Space',
            'gallery.cat.kitchen':     'Kitchen',
            'gallery.cat.rooms':       'Rooms',
            'gallery.cat.nature':      'Nature',
            'gallery.cat.bathroom':    'Bathroom',
            'gallery.cat.cover':       'Exterior',

            'features.tagline':          'Designed for Anglers',
            'features.cleaning.title':   'Cleaning Station',
            'features.cleaning.desc':    'Dedicated outdoor facility with running water and stainless steel surfaces. Blends into the surroundings.',
            'features.freezer.title':    'Deep Freeze',
            'features.freezer.desc':     'Industrial grade freezer capacity ensures your catch stays pristine. Reliable and spacious.',
            'features.drying.title':     'Gear Drying',
            'features.drying.desc':      'Ventilated storage for waders and rods. Keep your gear dry and ready for the morning cast.',

            'prebook.tagline': 'Before booking',
            'prebook.title': 'Most common angler questions',
            'prebook.intro': 'Here are the key answers we usually share before a booking enquiry.',
            'prebook.license.label': 'Fishing license',
            'prebook.license.value': 'A valid Danish fishing license is required for all guests aged 18-65.',
            'prebook.season.label': 'Season & conditions',
            'prebook.season.value': 'Share your preferred period and target species in the message and we will reply with local status.',
            'prebook.rules.label': 'River rules',
            'prebook.rules.value': 'Follow local closed seasons and minimum sizes. Relevant stretch rules are shared upon confirmation.',
            'prebook.gear.label': 'Gear & facilities',
            'prebook.gear.value': 'Cleaning station, freezer and wader-drying are on site. Please bring your own fishing gear.',
            'prebook.transport.label': 'Transport',
            'prebook.transport.value': 'Car recommended. The lodge is secluded in forest surroundings.',
            'prebook.price.label': 'Price & stay',
            'prebook.price.value': 'Prices and terms are not yet published here. Enter dates and number of guests in the form, and feel free to ask about the price in your message.',

            'booking.title':           'Request Access',
            'booking.quote':           '"We cherish peace and privacy — write to us to hear about available periods."',
            'booking.success.title':   'Enquiry received',
            'booking.success.text':    'Thank you – your enquiry has been saved. It is not yet a confirmed booking: the owner will reply to you personally by e-mail.',
            'booking.name':            'Name',
            'booking.email':           'E-mail',
            'booking.phone':           'Phone',
            'booking.checkin':         'Arrival',
            'booking.checkout':        'Departure',
            'booking.guests.label':    'Number of guests',
            'booking.guests.select':   'Select number',
            'booking.guests.1':        '1 person',
            'booking.guests.2':        '2 people',
            'booking.guests.3':        '3 people',
            'booking.guests.4':        '4 people',
            'booking.guests.5':        '5 people',
            'booking.guests.6':        '6 people',
            'booking.message.label':        'Message (optional)',
            'booking.message.placeholder':  'Tell us a little about yourselves and your fishing experience…',
            'booking.phone.placeholder':    '+45 12 34 56 78',
            'booking.submit':   'Send enquiry',
            'booking.sending':  'Sending…',
            'booking.error.server':  'An error occurred. Please try again.',
            'booking.error.network': 'Could not connect to the server. Check your internet connection and try again – your enquiry will not be created twice.',

            'location.tagline':         'Find Us',
            'location.title':           'How to Get Here',
            'location.address.label':   'Address',
            'location.address.value':   'Skovkrogen 37, Silkeborg',
            'location.address.note':    'Central Jutland, Denmark',
            'location.car.label':       'By Car',
            'location.car.value':       'Approx. 20 min. from Silkeborg centre',
            'location.car.note':        'Car is the only transport option',
            'location.parking.label':   'Parking',
            'location.parking.value':   'Directly at the lodge',
            'location.parking.note':    'Space for 2–3 cars on the property',
            'location.gps.label':       'GPS / Navigation',
            'location.gps.value':       'Skovkrogen 37, Silkeborg',
            'location.gps.note':        'Download the route offline – GPS may lose signal in the forest',
            'location.open.maps':       'Open in Google Maps',
            'location.open.maps.new':   '(opens in new window)',
            'location.map.title':       'Map of Skovkrogen 37, Silkeborg',

            'footer.copyright': '© 2024 Skovkrogen',
            'footer.location':  'Silkeborg, Denmark',

            /* Added for #49 */
            'skip.link': 'Skip to content',
            'nav.open': 'Open menu',
            'nav.main': 'Main navigation',
            'nav.privacy': 'Privacy',
            'lang.select': 'Select language',
            'hero.cta': 'Send an enquiry',
            'hero.cta.note': 'Not an instant booking – the owner replies personally by e-mail.',
            'hero.image.alt': 'Lake framed by birch trees and tall grass',
            'about.image.alt': 'Bright living room with dining table, blue sofa and glass cabinet',
            'gallery.error.unavailable': 'The gallery could not be loaded.',
            'gallery.alt.fallback': 'Photo',
            'booking.required': 'required',
            'booking.process.title': 'How an enquiry works',
            'booking.process.step1': 'Send the form with your preferred dates and number of guests. This is an enquiry – not a confirmed booking.',
            'booking.process.step2': 'You receive a receipt by e-mail with a personal link. There you can follow your enquiry, reply to an offer or withdraw your enquiry.',
            'booking.process.step3': 'The owner reviews every enquiry personally and replies by e-mail – with an offer, a confirmation or a decline. Availability is not shown publicly.',
            'booking.privacy.note': 'Your details are only used to handle your enquiry.',
            'booking.privacy.link': 'Read about privacy',
            'booking.success.reference': 'Reference',
            'booking.error.timeout': 'The server did not respond in time. Please try again – your enquiry will not be created twice.',
            'booking.error.unexpected': 'The server sent an unexpected response. Please try again – your enquiry will not be created twice.',
            'booking.error.fields': 'Please correct:',
            'booking.success.mail': 'You will shortly receive a receipt by e-mail with a personal link where you can follow your enquiry and reply to an offer. If you cannot find it, check your spam folder or ask for the link again below.',
            'booking.process.step4': 'Price, payment and terms – e.g. minimum stay, arrival and departure times, cancellation, deposit and pets – are not yet published here. Feel free to ask in your message; the owner states them in any offer.',
            'booking.unavailable': 'The enquiry form is temporarily closed. Please try again later.',
            'booking.resend.summary': 'Lost the link to your enquiry?',
            'booking.resend.text': 'Enter the e-mail address you used and we will send the link to your enquiries again.',
            'booking.resend.email': 'E-mail',
            'booking.resend.submit': 'Send the link again',
            'booking.resend.done': 'If we have an enquiry from that address, the link has now been sent. Please also check your spam folder.',
            'booking.resend.failed': 'The link could not be sent right now. Please try again later.',
            'booking.error.field.language_invalid': 'The language is invalid. Reload the page and try again.',
            'location.map.load': 'Show map (Google Maps)',
            'location.map.notice': 'The map is only loaded from Google when you click. Google may then record your IP address and set cookies.',
            'privacy.tagline': 'Personal data',
            'privacy.title': 'Privacy',
            'privacy.collected.label': 'What is collected',
            'privacy.collected.value': 'When you send an enquiry: name, e-mail, phone (optional), arrival and departure date, number of guests, your message and your language, so we can write to you in it.',
            'privacy.purpose.label': 'Purpose',
            'privacy.purpose.value': 'To let the owner review and answer your enquiry and manage a possible stay.',
            'privacy.flow.label': 'Where data is processed',
            'privacy.flow.value': 'The form is sent from your browser to a separate booking API and stored in its database – not on GitHub Pages, which only serves this page. The owner receives the enquiry by e-mail via a mail provider. You receive a receipt and replies by e-mail with a personal link to your enquiry.',
            'privacy.access.label': 'Access',
            'privacy.access.value': 'Only the owner and whoever operates the booking API have access. Your personal link only shows your own enquiry – do not share it. Information about other guests or availability is never shown publicly.',
            'privacy.technical.label': 'Technical',
            'privacy.technical.value': 'The site is hosted on GitHub Pages, which processes technical data such as your IP address when the page is loaded. The booking API is only contacted when you send the form. Your language choice is stored locally in your browser. The site uses no analytics or tracking cookies, and the map only loads when you click.',
            'privacy.retention.label': 'Retention',
            'privacy.retention.value': 'The retention period has not yet been set by the owner.',
            'privacy.rights.label': 'Your rights and contact',
            'privacy.rights.value': 'You can request access to or deletion of your data. Details of the data controller and a contact address have not yet been published by the owner.',
            'gallery.alt.bathroom/IMG_0708': 'Utility area with washing machine and tumble dryer under the sloping ceiling',
            'gallery.alt.bathroom/IMG_0709': 'Bathroom with a green-tiled shower and washbasin',
            'gallery.alt.bathroom/IMG_0710': 'Bathroom with toilet, washbasin, washing machine and tumble dryer',
            'gallery.alt.cover/IMG_0345': 'Lake framed by birch trees and tall grass',
            'gallery.alt.kitchen/IMG_0706': 'Kitchen with green cabinets, wooden worktop and hob',
            'gallery.alt.kitchen/IMG_0707': 'Kitchen under the sloping ceiling with window, coffee maker and kettle',
            'gallery.alt.living_room/IMG_0704': 'Bright living room with dining table, blue sofa and glass cabinet',
            'gallery.alt.living_room/IMG_0705': 'Dining table and sofa by the glass doors to the terrace',
            'gallery.alt.living_room/IMG_0715': 'View from the dining table to the terrace with garden furniture, barbecue and forest',
            'gallery.alt.living_room/IMG_0716': 'Living room with wood-burning stove, wicker baskets and pendant lamps',
            'gallery.alt.living_room/IMG_0717': 'Living room with television, glass cabinet and white panel doors',
            'gallery.alt.nature/IMG_0259': 'Lodge entrance with covered porch and a bicycle on the lawn',
            'gallery.alt.nature/IMG_0345': 'Lake framed by birch trees and tall grass',
            'gallery.alt.nature/IMG_0353': 'Lake with a small bird house seen between birch trunks',
            'gallery.alt.nature/IMG_0720': 'Stream winding through the meadow with tall grass under the evening sky',
            'gallery.alt.nature/IMG_0721': 'The stream meandering through the meadow with forest in the background',
            'gallery.alt.rooms/IMG_0711': 'Bedroom with bed, window and white panelled walls',
            'gallery.alt.rooms/IMG_0713': 'Bedroom with bed under the sloping ceiling',
            'booking.error.code.invalid_json': 'The request could not be read. Reload the page and try again.',
            'booking.error.code.missing_body': 'The request was empty. Reload the page and try again.',
            'booking.error.code.invalid_body': 'The request could not be read. Reload the page and try again.',
            'booking.error.code.body_too_large': 'The request is too large. Shorten your message and try again.',
            'booking.error.code.unsupported_media_type': 'The request could not be read. Reload the page and try again.',
            'booking.error.code.origin_not_allowed': 'Requests from this page are not allowed.',
            'booking.error.code.rate_limited': 'Too many requests have been sent. Please wait a moment and try again.',
            'booking.error.code.validation_failed': 'Please correct the highlighted fields and try again.',
            'booking.error.code.invalid_idempotency_key': 'The request could not be processed. Reload the page and try again.',
            'booking.error.code.idempotency_conflict': 'This request was already sent with different details. Reload the page and try again.',
            'booking.error.code.service_unavailable': 'The booking system is temporarily unavailable. Your request has not been saved – please try again later.',
            'booking.error.code.server_error': 'A server error occurred. Your request has not been saved – please try again later.',
            'booking.error.field.name_required': 'Please enter your name.',
            'booking.error.field.name_invalid_type': 'The name is invalid.',
            'booking.error.field.name_length': 'The name must be between 2 and 100 characters.',
            'booking.error.field.email_required': 'Please enter your e-mail address.',
            'booking.error.field.email_invalid_type': 'The e-mail address is invalid.',
            'booking.error.field.email_too_long': 'The e-mail address may be at most 200 characters.',
            'booking.error.field.email_invalid': 'The e-mail address is invalid.',
            'booking.error.field.phone_invalid_type': 'The phone number is invalid.',
            'booking.error.field.phone_too_long': 'The phone number may be at most 30 characters.',
            'booking.error.field.phone_invalid': 'The phone number is invalid.',
            'booking.error.field.checkin_required': 'Please choose an arrival date.',
            'booking.error.field.checkin_invalid': 'The arrival date is invalid.',
            'booking.error.field.checkin_past': 'The arrival date cannot be in the past.',
            'booking.error.field.checkout_required': 'Please choose a departure date.',
            'booking.error.field.checkout_invalid': 'The departure date is invalid.',
            'booking.error.field.checkout_not_after_checkin': 'Departure must be at least one day after arrival.',
            'booking.error.field.guests_required': 'Please choose the number of guests.',
            'booking.error.field.guests_invalid': 'The number of guests must be between 1 and 6.',
            'booking.error.field.message_invalid_type': 'The message is invalid.',
            'booking.error.field.message_too_long': 'The message may be at most 1000 characters.',
        },

        /* ---- German -------------------------------------------------- */
        de: {
            'nav.about':      'Über uns',
            'nav.gallery':    'Galerie',
            'nav.facilities': 'Ausstattung',
            'nav.location':   'Anreise',
            'nav.book':       'Anfragen',
            'nav.close':      'Menü schließen',
            'nav.menu':       'Navigationsmenü',

            'hero.tagline':     'Das Angler-Refugium',
            'hero.title':       'The Karup Å',
            'hero.subtitle':    'Waldversteck am Fluss',
            'hero.description': 'Direkter Zugang zur Skygge Å. Heimische Meerforelle &amp; Bachforelle vor Ort.<br>20 km bis Silkeborg.',
            'hero.scroll':      'Scrollen',

            'about.title.pre':  'Die',
            'about.title.main': 'Fakten',

            'about.water.label':    'Gewässer',
            'about.water.value':    'Skygge Å (Karup-Å-System) + Privatsee',
            'about.water.note':     'Fischereirecht auf dem Grundstück',

            'about.species.label':  'Arten',
            'about.species.value':  'Meerforelle, Bachforelle',
            'about.species.note':   'Ernsthaftes Angeln für Erfahrene',

            'about.area.label':     'Umgebung',
            'about.area.value':     '10+ Put-&amp;-Take-Seen &lt; 20 km',
            'about.area.note':      'Ideal als Alternative oder für Anfänger',

            'about.tech.label':     'Technik',
            'about.tech.value':     'Kein WLAN. Eingeschränktes 4G',
            'about.tech.note':      'Bücher mitbringen, keine Spielkonsole',

            'about.beds.label':     'Schlafplätze',
            'about.beds.value':     '3 Zimmer (2 Betten pro Zimmer)',
            'about.beds.note':      'Ideal für 4–6 Erwachsene',

            'about.location.label': 'Lage',
            'about.location.value': 'Abgelegen im Wald. 100% Ruhe.',
            'about.location.note':  'Auto erforderlich',

            'gallery.title':    'Galerie',
            'gallery.subtitle': '01 — ATMOSPHÄRE',
            'gallery.loading':  'Galerie wird geladen…',
            'gallery.error.empty': 'Keine Bilder gefunden.',
            'gallery.cat.living_room': 'Wohnraum',
            'gallery.cat.kitchen':     'Küche',
            'gallery.cat.rooms':       'Zimmer',
            'gallery.cat.nature':      'Natur',
            'gallery.cat.bathroom':    'Badezimmer',
            'gallery.cat.cover':       'Außenbereich',

            'features.tagline':          'Konzipiert für Angler',
            'features.cleaning.title':   'Reinigungsstation',
            'features.cleaning.desc':    'Dedizierte Außenanlage mit fließendem Wasser und Edelstahloberflächen. Fügt sich harmonisch in die Umgebung ein.',
            'features.freezer.title':    'Tiefkühlanlage',
            'features.freezer.desc':     'Industrielle Gefrierkapazität hält Ihren Fang in einwandfreiem Zustand. Zuverlässig und geräumig.',
            'features.drying.title':     'Ausrüstungstrocknung',
            'features.drying.desc':      'Belüfteter Stauraum für Wathosen und Ruten. Ausrüstung trocken und bereit für den Morgenauswurf.',

            'prebook.tagline': 'Vor der Buchung',
            'prebook.title': 'Diese Fragen stellen Angler am häufigsten',
            'prebook.intro': 'Hier sind die wichtigsten Antworten, die wir üblicherweise vor einer Buchungsanfrage geben.',
            'prebook.license.label': 'Angelschein',
            'prebook.license.value': 'Ein gültiger dänischer Angelschein ist für alle Gäste zwischen 18 und 65 Jahren erforderlich.',
            'prebook.season.label': 'Saison & Bedingungen',
            'prebook.season.value': 'Nennen Sie im Formular Ihren Zeitraum und Zielfischarten, dann melden wir uns mit lokaler Einschätzung zurück.',
            'prebook.rules.label': 'Regeln am Fluss',
            'prebook.rules.value': 'Bitte lokale Schonzeiten und Mindestmaße beachten. Relevante Streckenregeln teilen wir bei Bestätigung mit.',
            'prebook.gear.label': 'Ausrüstung & Ausstattung',
            'prebook.gear.value': 'Reinigungsplatz, Gefriertruhe und Trocknung für Wathosen sind vor Ort. Bitte eigenes Angelgerät mitbringen.',
            'prebook.transport.label': 'Anreise',
            'prebook.transport.value': 'Auto empfohlen. Die Hütte liegt abgeschieden im Wald.',
            'prebook.price.label': 'Preis & Aufenthalt',
            'prebook.price.value': 'Preise und Bedingungen sind hier noch nicht veröffentlicht. Geben Sie Daten und Gästezahl im Formular an und fragen Sie gern in Ihrer Nachricht nach dem Preis.',

            'booking.title':           'Anfrage stellen',
            'booking.quote':           '"Wir schätzen Ruhe und Privatsphäre – schreiben Sie uns, um freie Zeiträume zu erfragen."',
            'booking.success.title':   'Anfrage erhalten',
            'booking.success.text':    'Vielen Dank – Ihre Anfrage wurde gespeichert. Sie ist noch keine bestätigte Buchung: Der Eigentümer antwortet Ihnen persönlich per E-Mail.',
            'booking.name':            'Name',
            'booking.email':           'E-Mail',
            'booking.phone':           'Telefon',
            'booking.checkin':         'Anreise',
            'booking.checkout':        'Abreise',
            'booking.guests.label':    'Anzahl der Gäste',
            'booking.guests.select':   'Anzahl wählen',
            'booking.guests.1':        '1 Person',
            'booking.guests.2':        '2 Personen',
            'booking.guests.3':        '3 Personen',
            'booking.guests.4':        '4 Personen',
            'booking.guests.5':        '5 Personen',
            'booking.guests.6':        '6 Personen',
            'booking.message.label':        'Nachricht (optional)',
            'booking.message.placeholder':  'Erzählen Sie uns etwas über sich und Ihre Angelerfahrung…',
            'booking.phone.placeholder':    '+45 12 34 56 78',
            'booking.submit':   'Anfrage senden',
            'booking.sending':  'Wird gesendet…',
            'booking.error.server':  'Ein Fehler ist aufgetreten. Bitte versuchen Sie es erneut.',
            'booking.error.network': 'Verbindung zum Server fehlgeschlagen. Prüfen Sie Ihre Internetverbindung und versuchen Sie es erneut – Ihre Anfrage wird nicht doppelt angelegt.',

            'location.tagline':         'Wegbeschreibung',
            'location.title':           'Anreise',
            'location.address.label':   'Adresse',
            'location.address.value':   'Skovkrogen 37, Silkeborg',
            'location.address.note':    'Mitteljütland, Dänemark',
            'location.car.label':       'Mit dem Auto',
            'location.car.value':       'Ca. 20 Min. vom Zentrum Silkeborg',
            'location.car.note':        'Auto ist die einzige Verkehrsoption',
            'location.parking.label':   'Parken',
            'location.parking.value':   'Direkt an der Hütte',
            'location.parking.note':    'Platz für 2–3 Fahrzeuge auf dem Grundstück',
            'location.gps.label':       'GPS / Navigation',
            'location.gps.value':       'Skovkrogen 37, Silkeborg',
            'location.gps.note':        'Route offline herunterladen – GPS-Empfang im Wald kann eingeschränkt sein',
            'location.open.maps':       'In Google Maps öffnen',
            'location.open.maps.new':   '(öffnet in neuem Fenster)',
            'location.map.title':       'Karte von Skovkrogen 37, Silkeborg',

            'footer.copyright': '© 2024 Skovkrogen',
            'footer.location':  'Silkeborg, Dänemark',

            /* Added for #49 */
            'skip.link': 'Zum Inhalt springen',
            'nav.open': 'Menü öffnen',
            'nav.main': 'Hauptnavigation',
            'nav.privacy': 'Datenschutz',
            'lang.select': 'Sprache wählen',
            'hero.cta': 'Anfrage senden',
            'hero.cta.note': 'Keine Sofortbuchung – der Eigentümer antwortet persönlich per E-Mail.',
            'hero.image.alt': 'See mit Birken und hohem Gras',
            'about.image.alt': 'Heller Wohnraum mit Esstisch, blauem Sofa und Vitrinenschrank',
            'gallery.error.unavailable': 'Die Galerie konnte nicht geladen werden.',
            'gallery.alt.fallback': 'Foto',
            'booking.required': 'Pflichtfeld',
            'booking.process.title': 'So funktioniert eine Anfrage',
            'booking.process.step1': 'Senden Sie das Formular mit Wunschdaten und Gästezahl. Dies ist eine Anfrage – keine bestätigte Buchung.',
            'booking.process.step2': 'Sie erhalten eine Eingangsbestätigung per E-Mail mit einem persönlichen Link. Dort können Sie Ihre Anfrage verfolgen, auf ein Angebot antworten oder Ihre Anfrage zurückziehen.',
            'booking.process.step3': 'Der Eigentümer prüft jede Anfrage persönlich und antwortet per E-Mail – mit einem Angebot, einer Bestätigung oder einer Absage. Freie Termine werden nicht öffentlich angezeigt.',
            'booking.privacy.note': 'Ihre Angaben werden nur zur Bearbeitung Ihrer Anfrage verwendet.',
            'booking.privacy.link': 'Mehr zum Datenschutz',
            'booking.success.reference': 'Referenz',
            'booking.error.timeout': 'Der Server hat nicht rechtzeitig geantwortet. Bitte versuchen Sie es erneut – Ihre Anfrage wird nicht doppelt angelegt.',
            'booking.error.unexpected': 'Der Server hat unerwartet geantwortet. Bitte versuchen Sie es erneut – Ihre Anfrage wird nicht doppelt angelegt.',
            'booking.error.fields': 'Bitte korrigieren Sie:',
            'booking.success.mail': 'Sie erhalten in Kürze eine Bestätigung per E-Mail mit einem persönlichen Link, über den Sie Ihre Anfrage verfolgen und auf ein Angebot antworten können. Falls Sie sie nicht finden, prüfen Sie Ihren Spam-Ordner oder fordern Sie den Link unten erneut an.',
            'booking.process.step4': 'Preis, Zahlung und Bedingungen – z. B. Mindestaufenthalt, An- und Abreisezeiten, Stornierung, Kaution und Haustiere – sind hier noch nicht veröffentlicht. Fragen Sie gern in Ihrer Nachricht; der Eigentümer nennt sie in einem Angebot.',
            'booking.unavailable': 'Das Anfrageformular ist vorübergehend geschlossen. Bitte versuchen Sie es später erneut.',
            'booking.resend.summary': 'Link zu Ihrer Anfrage verloren?',
            'booking.resend.text': 'Geben Sie die verwendete E-Mail-Adresse ein, dann senden wir Ihnen den Link zu Ihren Anfragen erneut.',
            'booking.resend.email': 'E-Mail',
            'booking.resend.submit': 'Link erneut senden',
            'booking.resend.done': 'Falls wir eine Anfrage von dieser Adresse haben, wurde der Link jetzt gesendet. Prüfen Sie bitte auch Ihren Spam-Ordner.',
            'booking.resend.failed': 'Der Link konnte gerade nicht gesendet werden. Bitte versuchen Sie es später erneut.',
            'booking.error.field.language_invalid': 'Die Sprache ist ungültig. Laden Sie die Seite neu und versuchen Sie es erneut.',
            'location.map.load': 'Karte anzeigen (Google Maps)',
            'location.map.notice': 'Die Karte wird erst beim Klick von Google geladen. Google kann dabei Ihre IP-Adresse erfassen und Cookies setzen.',
            'privacy.tagline': 'Personenbezogene Daten',
            'privacy.title': 'Datenschutz',
            'privacy.collected.label': 'Was erhoben wird',
            'privacy.collected.value': 'Wenn Sie eine Anfrage senden: Name, E-Mail, Telefon (optional), An- und Abreisedatum, Anzahl der Gäste, Ihre Nachricht und Ihre Sprache, damit wir Ihnen in Ihrer Sprache schreiben können.',
            'privacy.purpose.label': 'Zweck',
            'privacy.purpose.value': 'Damit der Eigentümer Ihre Anfrage prüfen und beantworten und einen möglichen Aufenthalt verwalten kann.',
            'privacy.flow.label': 'Wo Daten verarbeitet werden',
            'privacy.flow.value': 'Das Formular wird von Ihrem Browser an eine separate Buchungs-API gesendet und in deren Datenbank gespeichert – nicht bei GitHub Pages, das nur diese Seite ausliefert. Der Eigentümer erhält die Anfrage per E-Mail über einen Mailanbieter. Sie erhalten Bestätigung und Antworten per E-Mail mit einem persönlichen Link zu Ihrer Anfrage.',
            'privacy.access.label': 'Zugriff',
            'privacy.access.value': 'Zugriff haben nur der Eigentümer und der Betreiber der Buchungs-API. Ihr persönlicher Link zeigt nur Ihre eigene Anfrage – geben Sie ihn nicht weiter. Angaben zu anderen Gästen oder freien Terminen werden nie öffentlich angezeigt.',
            'privacy.technical.label': 'Technisches',
            'privacy.technical.value': 'Die Seite wird von GitHub Pages gehostet, das beim Abruf technische Daten wie Ihre IP-Adresse verarbeitet. Die Buchungs-API wird erst kontaktiert, wenn Sie das Formular senden. Ihre Sprachwahl wird lokal in Ihrem Browser gespeichert. Die Seite verwendet keine Analyse- oder Tracking-Cookies, und die Karte wird erst beim Klick geladen.',
            'privacy.retention.label': 'Speicherdauer',
            'privacy.retention.value': 'Die Speicherdauer wurde vom Eigentümer noch nicht festgelegt.',
            'privacy.rights.label': 'Ihre Rechte und Kontakt',
            'privacy.rights.value': 'Sie können Auskunft über oder Löschung Ihrer Daten verlangen. Angaben zum Verantwortlichen und eine Kontaktadresse wurden vom Eigentümer noch nicht veröffentlicht.',
            'gallery.alt.bathroom/IMG_0708': 'Hauswirtschaftsbereich mit Waschmaschine und Trockner unter der Dachschräge',
            'gallery.alt.bathroom/IMG_0709': 'Badezimmer mit grün gefliester Dusche und Waschbecken',
            'gallery.alt.bathroom/IMG_0710': 'Badezimmer mit WC, Waschbecken, Waschmaschine und Trockner',
            'gallery.alt.cover/IMG_0345': 'See mit Birken und hohem Gras',
            'gallery.alt.kitchen/IMG_0706': 'Küche mit grünen Schränken, Holzarbeitsplatte und Kochfeld',
            'gallery.alt.kitchen/IMG_0707': 'Küche unter der Dachschräge mit Fenster, Kaffeemaschine und Wasserkocher',
            'gallery.alt.living_room/IMG_0704': 'Heller Wohnraum mit Esstisch, blauem Sofa und Vitrinenschrank',
            'gallery.alt.living_room/IMG_0705': 'Esstisch und Sofa an den Glastüren zur Terrasse',
            'gallery.alt.living_room/IMG_0715': 'Blick vom Esstisch auf die Terrasse mit Gartenmöbeln, Grill und Wald',
            'gallery.alt.living_room/IMG_0716': 'Wohnraum mit Kaminofen, Weidenkörben und Pendelleuchten',
            'gallery.alt.living_room/IMG_0717': 'Wohnraum mit Fernseher, Vitrinenschrank und weißen Kassettentüren',
            'gallery.alt.nature/IMG_0259': 'Eingang der Hütte mit überdachter Veranda und einem Fahrrad auf dem Rasen',
            'gallery.alt.nature/IMG_0345': 'See mit Birken und hohem Gras',
            'gallery.alt.nature/IMG_0353': 'See mit einem kleinen Vogelhaus zwischen Birkenstämmen',
            'gallery.alt.nature/IMG_0720': 'Bach durch die Wiese mit hohem Gras unter dem Abendhimmel',
            'gallery.alt.nature/IMG_0721': 'Der Bach schlängelt sich durch die Wiese, im Hintergrund Wald',
            'gallery.alt.rooms/IMG_0711': 'Schlafzimmer mit Bett, Fenster und weißen Holzpaneelen',
            'gallery.alt.rooms/IMG_0713': 'Schlafzimmer mit Bett unter der Dachschräge',
            'booking.error.code.invalid_json': 'Die Anfrage konnte nicht gelesen werden. Laden Sie die Seite neu und versuchen Sie es erneut.',
            'booking.error.code.missing_body': 'Die Anfrage war leer. Laden Sie die Seite neu und versuchen Sie es erneut.',
            'booking.error.code.invalid_body': 'Die Anfrage konnte nicht gelesen werden. Laden Sie die Seite neu und versuchen Sie es erneut.',
            'booking.error.code.body_too_large': 'Die Anfrage ist zu groß. Kürzen Sie Ihre Nachricht und versuchen Sie es erneut.',
            'booking.error.code.unsupported_media_type': 'Die Anfrage konnte nicht gelesen werden. Laden Sie die Seite neu und versuchen Sie es erneut.',
            'booking.error.code.origin_not_allowed': 'Anfragen von dieser Seite sind nicht erlaubt.',
            'booking.error.code.rate_limited': 'Es wurden zu viele Anfragen gesendet. Bitte warten Sie einen Moment und versuchen Sie es erneut.',
            'booking.error.code.validation_failed': 'Bitte korrigieren Sie die markierten Felder und versuchen Sie es erneut.',
            'booking.error.code.invalid_idempotency_key': 'Die Anfrage konnte nicht verarbeitet werden. Laden Sie die Seite neu und versuchen Sie es erneut.',
            'booking.error.code.idempotency_conflict': 'Diese Anfrage wurde bereits mit anderen Angaben gesendet. Laden Sie die Seite neu und versuchen Sie es erneut.',
            'booking.error.code.service_unavailable': 'Das Buchungssystem ist vorübergehend nicht verfügbar. Ihre Anfrage wurde nicht gespeichert – bitte versuchen Sie es später erneut.',
            'booking.error.code.server_error': 'Ein Serverfehler ist aufgetreten. Ihre Anfrage wurde nicht gespeichert – bitte versuchen Sie es später erneut.',
            'booking.error.field.name_required': 'Bitte geben Sie Ihren Namen ein.',
            'booking.error.field.name_invalid_type': 'Der Name ist ungültig.',
            'booking.error.field.name_length': 'Der Name muss zwischen 2 und 100 Zeichen lang sein.',
            'booking.error.field.email_required': 'Bitte geben Sie Ihre E-Mail-Adresse ein.',
            'booking.error.field.email_invalid_type': 'Die E-Mail-Adresse ist ungültig.',
            'booking.error.field.email_too_long': 'Die E-Mail-Adresse darf höchstens 200 Zeichen lang sein.',
            'booking.error.field.email_invalid': 'Die E-Mail-Adresse ist ungültig.',
            'booking.error.field.phone_invalid_type': 'Die Telefonnummer ist ungültig.',
            'booking.error.field.phone_too_long': 'Die Telefonnummer darf höchstens 30 Zeichen lang sein.',
            'booking.error.field.phone_invalid': 'Die Telefonnummer ist ungültig.',
            'booking.error.field.checkin_required': 'Bitte wählen Sie ein Anreisedatum.',
            'booking.error.field.checkin_invalid': 'Das Anreisedatum ist ungültig.',
            'booking.error.field.checkin_past': 'Das Anreisedatum darf nicht in der Vergangenheit liegen.',
            'booking.error.field.checkout_required': 'Bitte wählen Sie ein Abreisedatum.',
            'booking.error.field.checkout_invalid': 'Das Abreisedatum ist ungültig.',
            'booking.error.field.checkout_not_after_checkin': 'Die Abreise muss mindestens einen Tag nach der Anreise liegen.',
            'booking.error.field.guests_required': 'Bitte wählen Sie die Anzahl der Gäste.',
            'booking.error.field.guests_invalid': 'Die Anzahl der Gäste muss zwischen 1 und 6 liegen.',
            'booking.error.field.message_invalid_type': 'Die Nachricht ist ungültig.',
            'booking.error.field.message_too_long': 'Die Nachricht darf höchstens 1000 Zeichen lang sein.',
        },
    };

    /* ------------------------------------------------------------------ */
    /* Language detection                                                   */
    /* ------------------------------------------------------------------ */
    function readStoredLang() {
        try { return localStorage.getItem('lang'); } catch (e) { return null; }
    }

    function storeLang(lang) {
        try { localStorage.setItem('lang', lang); } catch (e) { /* storage blocked */ }
    }

    function detectLang() {
        var stored = readStoredLang();
        if (stored && SUPPORTED.indexOf(stored) !== -1) return stored;
        var browser = ((navigator.language || navigator.userLanguage || '').toLowerCase()).split('-')[0];
        if (SUPPORTED.indexOf(browser) !== -1) return browser;
        return DEFAULT;
    }

    /* ------------------------------------------------------------------ */
    /* Apply translations to DOM                                            */
    /* ------------------------------------------------------------------ */
    function applyLang(lang) {
        var t = translations[lang] || translations[DEFAULT];

        document.documentElement.lang = lang;

        /* Plain text */
        document.querySelectorAll('[data-i18n]').forEach(function (el) {
            var key = el.dataset.i18n;
            if (t[key] !== undefined) el.textContent = t[key];
        });

        /* HTML content (for strings that contain tags such as <br>) */
        document.querySelectorAll('[data-i18n-html]').forEach(function (el) {
            var key = el.dataset.i18nHtml;
            if (t[key] !== undefined) el.innerHTML = t[key];
        });

        /* Placeholder attributes */
        document.querySelectorAll('[data-i18n-placeholder]').forEach(function (el) {
            var key = el.dataset.i18nPlaceholder;
            if (t[key] !== undefined) el.placeholder = t[key];
        });

        /* Title attributes */
        document.querySelectorAll('[data-i18n-title]').forEach(function (el) {
            var key = el.dataset.i18nTitle;
            if (t[key] !== undefined) el.title = t[key];
        });

        /* Alt text and accessible names */
        document.querySelectorAll('[data-i18n-alt]').forEach(function (el) {
            var key = el.dataset.i18nAlt;
            if (t[key] !== undefined) el.alt = t[key];
        });
        document.querySelectorAll('[data-i18n-aria-label]').forEach(function (el) {
            var key = el.dataset.i18nAriaLabel;
            if (t[key] !== undefined) el.setAttribute('aria-label', t[key]);
        });

        /* Language-switcher button states */
        document.querySelectorAll('[data-lang-btn]').forEach(function (btn) {
            var active = btn.dataset.langBtn === lang;
            btn.classList.toggle('text-sand', active);
            btn.classList.toggle('font-bold', active);
            btn.classList.toggle('text-smoke', !active);
            btn.setAttribute('aria-pressed', active ? 'true' : 'false');
        });

        /* Expose for other scripts */
        window.__currentLang = lang;
        window.__i18n = t;

        storeLang(lang);

        document.dispatchEvent(new CustomEvent('langchange', { detail: { lang: lang, t: t } }));
    }

    /* ------------------------------------------------------------------ */
    /* Public API                                                           */
    /* ------------------------------------------------------------------ */
    window.setLang = function (lang) {
        if (SUPPORTED.indexOf(lang) === -1) return;
        applyLang(lang);
    };

    document.addEventListener('DOMContentLoaded', function () {
        applyLang(detectLang());

        document.querySelectorAll('[data-lang-btn]').forEach(function (btn) {
            btn.addEventListener('click', function () {
                window.setLang(btn.dataset.langBtn);
            });
        });
    });
})();
