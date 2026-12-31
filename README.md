# דף הקשר שלנו (Class Directory)

השם ״דף הקשר שלנו״ הוא זמני (יעל, 24.12.2026), ויוחלף בעתיד. הכתובת והריפו `class-directory` נשארים.
הפלטפורמה מיועדת לכל כיתה, ולכן שום שם בה לא קשור לכיתה מסוימת.

Contact pages for school classes: kids, parents, phones (call / WhatsApp), addresses (Google Maps), birthdays.
Live: https://yaelavgil.github.io/class-directory/

- **No data in this repo.** Everything lives in Firestore (`class-directory-20a3b`, me-west1) behind `firestore.rules`.
- Sign-in: Google, email + password (the address must be verified), or an email link.
- First sign-in: the parent types the child's name, sees the match and confirms. Any signed-in parent with the link is linked at once
  (`claimKid`: adds them to the card's `parentEmails`, up to 4), a second parent included (Yael's decision, 24.12.2026: an unwanted
  joiner is removed by hand from the "recently joined" tab). A child, a name that is not found, or a card an admin unlinked someone from
  becomes a request that an admin approves, and the admin
  then sends the invitation by hand (WhatsApp / email buttons — no automatic sending, because there is no Blaze plan).
- Settings (admin → הגדרות): `claimMode` self/approve; `newKidMode` self/approve (a parent whose child is not on the list creates the card at
  once, in one batch with their member document; default approve); `kidsEdit` (may a child's own account, role viewer, edit; default off).
  `addParents` (default on) and `addStudents` (default off) decide who gets the small "+ ילד/ה" button and the "not found, add" screen. Managers always may.
  A student's addition is always a request for the managers (the rules only let role parent create a card). The rules know only `joinMode` and
  `newKidMode`, so saving writes them too: parents off forces `newKidMode: approve`, and `joinMode` is `open` only when parents may add without approval.
- Only admins and members tied to a child (`members/{me}.kids` not empty) can read the cards. Parents edit only their own child.
- A parent whose child is not on the list can add them: the full form (details + photo) goes to the admins as a request (`newKid` on the request, 480px crop only); nothing is created until an admin approves. Photos: camera/gallery/file/drag/paste; JPEG/PNG/WEBP/GIF/AVIF open natively; iPhone HEIC/HEIF (which Chrome and Firefox cannot open) is decoded in the browser by `libheif-js@1.23.7` (LGPL-3.0, unmodified), loaded lazily from jsDelivr and pinned by SRI hash. `heic2any` was tried first and rejects current iPhone files.
- Cards carry `verified/verifiedAt/verifiedBy`: set when a linked parent confirms ("this is my child", or the one-tap "הפרטים נכונים") or saves the card. Unverified cards show "ממתין לאישור ההורים"; admins get a filter + count. An admin's own edits do not verify.
- Admins can unlink, remove and **block** an email (`dirs/{d}/blocked/{email}`, checked by the rules) and see who joined recently. The Auth account itself cannot be deleted without a server (Blaze); removal + block cuts all access.
- Before linking, a parent finds their child by typing in ONE field: matching names appear as they type (type-ahead over `lookup/_names`: names + card ids only, no parents or contact details, readable by any signed-in, unblocked person). Picking a name loads that child's hashed entry (`lookup/{key}`) for the confirm screen (child's name + parent names only). An unreachable index is reported as such, never as "not found". Built by `app/names.js`, kept in step by an admin's open page.
- Background doodles (`app/doodles.js`): sets, per-doodle position (drag and drop), layer (behind the cards by default, or above), opacity (default 80%, global and per doodle). Edited in a draft with a live preview; saved to `dir.bg` only on confirm. More sets: one entry in `DOODLE_SETS`.
- Card designer, tab "עורך" (admin toolbar, `app/editor.js` + `app/layout.js`, loaded on demand): one layout for every card, saved as `dir.layout`
  (`{v:1, icons, card:{blocks}, detail:{blocks}}`; "card" = the card in the grid, "detail" = the open card). A field with no block in a view is not shown there.
  Layout is a tree of flex boxes per view (`dir.layout` v2: `{card:{root}, detail:{root}}`), modelled on the Wix mobile widget builder: boxes are rows or columns and can nest; every element is Fill / Hug / Fixed px / Percent in width and height, with align-self, align-items, justify-content, gap, padding, wrap, box background and radius. Spacers push what follows to the end (phones sit at the bottom of equal-size cards). Version 1 layouts (flat blocks) are converted on load. Each parent (up to 3) is its own field.
  Every element (a field, or a free icon) is chosen and moved on its own; a field's icon can be detached into its own element. Per element: shown in the card / in the open card (hide from the card only = turn off the first), or delete for good (`layout.deleted`, with a confirm; restorable). A block with `bottom` is pinned to the bottom of the card, so phones sit at the bottom in cards of equal size.
  Per block: size, font (12, Hebrew + English), bold/italic, align, colour, label, icon (18 built in, or up to 8 uploaded, 64px/8KB) and, for the photo, a mask shape.
  Drag to reorder (list or preview), floating text toolbar, undo/redo, draft until "שמירה והחלה על כולם". No `dir.layout` = the original `card()` / `contactSheet()`;
  "חזרה לעיצוב המקורי" writes `layout:null`. Everything read from the document goes through `cleanLayout()` (whitelists + ranges). Writing it needs no rules change (`dirs/{d}` update is admin-only).
  Lazy Google Fonts: only the fonts a layout uses are loaded. On a designed card, a click anywhere opens the open card.
- A signed-in, linked user sees a personal hello above the cards: time of day + first name, "הכיתה של {child}" (from their own link) and the class name the admin set.
- An admin cannot change their own role or remove their own membership (rules + UI), so no one can demote themself by mistake.
- One folder per directory (`d3-2026/`) so each class has its own link, tab title, favicon and WhatsApp preview.
  Add the directory to `dirs.json`, run `python3 build.py <id>`, commit, push.
- `?demo` on any page runs an offline demo with a persona switcher, on `app/demo-seed.json` (fictional). `?demo&fiction` forces the fictional roster even when a local `seed.local.json` exists.

```
app/            shared app (app.js, api-firebase.js, api-mock.js, names.js, photo.js, text.js, slots.js, layout.js, editor.js, editor.css, style.css, config.js)
tests/          rules.test.mjs — Firebase-emulator scenarios for firestore.rules (see header for how to run)
app/demo-seed.json  fictional roster the published ?demo runs on
templates/      page / og image / icon templates used by build.py
<dir-id>/       generated per-directory page + og.jpg + icons
firestore.rules security rules (paste into Firebase console → Firestore → Rules); not in the repo
```

## Custom fields, students table, change history (`app/fields.js`, `fields-ui.js`, `phone.js`, `table.js`, `history.js`, `panel.js`, `table.css`)

Off until an admin ticks "הפעלת שדות מותאמים וטבלת תלמידים" (`settings.advOn`), and only after the matching rules are published.

- **Field definitions** live in `dirs/{d}/public/fields` = `{ defs, region, parentIds }`: labels and settings only, never a child's data. Edited in the admin tab "שדות מותאמים" (`fields-ui.js`).
- **Answers** live in one map on the card, `kid.x = { <fieldId>: value }`, so a new field never needs a rules change. Phones are stored as E.164 and shown locally; dates as `YYYY-MM-DD` (or `MM-DD` for day-and-month only).
- **Types** (`fields.js`): text, long text, number, phone, email, date, choice from a list (one or several, optional "other"), yes/no, link (http/https only). Each type validates what it accepts, and any type except yes/no and choice can hold up to 5 values.
- **Who edits:** a field marked "parents may fill" is in `parentIds`; the rules let a parent change only those keys of `x` (`xEditOk`). Every field is visible to everyone who can see the card; there is no admin-only-visible field (a card is readable by all linked members).
- **Students table** (`table.js`): admins only. Edit in place (Enter saves, Esc cancels), sort, search, choose columns. Fields that do not fit in a cell open a small dialog; the name, parents and linked accounts open the full card form.
- **History** `dirs/{d}/history/{id}`: written in one batch with every change an *admin* makes (card form, table, undo, restore). Holds only the fields that changed (`before`/`after`, custom fields as `x:<id>`), never photos. Admins only, read and write; entries are never edited. Parents' own edits are not logged (they cannot write history). Until the history rules are published `saveKidLogged` falls back to a plain save, so editing never breaks.
- **Undo** (button and Ctrl+Z in the table) is a per-session stack; "restore to the values before" in a card's history is permanent. Undo and restore are themselves logged.
- **Removing a child** goes through a designed panel (`panel.js`), not `confirm()`: it says what moves to the trash, what stays, and which parents lose access (those tied only to this child). The linked parents are kept on the card as `deletedParents` and come back on restore. Permanent deletion needs the child's name typed, and also deletes that child's history.
- Not covered: creating a card is not logged; other `confirm()` calls (removing a member, rejecting a request) are still the browser's.

### Custom fields in the free card design (layout)
A custom field is a layout leaf `f:'x:<fieldId>'` (only the id is stored in `dir.layout`, never a value). `layout.registerCustom(defs)` puts the active definitions into `FIELDS` / `FIELD_ORDER`
(the app calls it from `layoutHelpers()` whenever `st.fdoc` or `advOn` changes), so the editor lists them like any other field and `newBlock` gives them their name as the small title.
A node whose definition is archived (or `advOn` is off) draws nothing. In the open card, custom fields that have an answer but no node in either view (and are not in `layout.deleted`) are still listed under "פרטים נוספים".
Rendering gets `show/tel/wa` from the app (`H.cx`), so `layout.js` still imports nothing.

## Print / save as PDF (`app/print.js`, `app/print.css`)

The "🖨 הדפסה" button (every linked user, next to the search box) opens a preview of A4 pages drawn like the site: Amatic SC lettering, the class colour and dotted paper, the class's own doodles (`dir.bg`, positions and opacity respected; off when `dir.doodles === false`), the kids' 480px photos.
"הדפסה / שמירה כ-PDF" calls `window.print()`, and the browser's print dialog offers "Save as PDF" (the tab title is set to the file name meanwhile).
Page 1 carries the title; 9 or 12 cards per page; a checkbox drops the coloured background to save ink.
Fields follow `dir.settings.fields` (photo, birth, address, kid phone); parents with their phones; no photo = the initial in a pale box. Everyone with a live card is printed (the search box filter and "only unverified" are ignored), without the "waiting for parents" flag.
Not printed: custom fields, the designed card layout (`dir.layout`). Nothing is fetched or written, no rules involved. Test with `?demo&fiction`.

## Birthday calendar (`app/birthdays.js`, `app/birthdays.css`)

The "🎂 ימי הולדת" button (everyone who sees the cards; hidden when the class turned the birth field off) opens `st.view === 'bday'`: a year of twelve small months (the coming year in the last 30 days of December, ‹ › to change), a click on a month opens it big with a list of its birthdays underneath.
Each child sits on their date as their own photo (`photo`, the 480px card crop, or the first letter) in a hand-drawn frame (wobbly ring, dashed second ring, party hat) with the age they turn and the first name. No generator, no external service, photos never leave Firestore and the page. Same-day birthdays share the cell; 29 February lands on the 28th in a year without one.
"הדפסה / PDF" opens the shared preview (`openSheet` in `print.js`, landscape A4): 12 pages, one month each, with the class's doodles and colour.
The `@page` rule exists only while a preview is open, so the site's own Ctrl+P is untouched.

## Photo gallery (`app/gallery.js`, `app/gallery.css`)

Off until an admin ticks "הפעלת הגלריה" in settings (`settings.galleryOn`), and only after the gallery rules are published.
Albums plus photos, no Firebase Storage (that needs Blaze): each photo is two documents.

- `dirs/{d}/albums/{id}`: title, date, tags, order, hidden, isDefault. Admin writes, linked members read.
- `dirs/{d}/gallery/{id}`: 360px thumbnail, album, caption, date, tags, `kids` (ids of tagged children), order, hidden, `by` (uploader's email).
- `dirs/{d}/galleryFull/{id}`: the picture itself (up to 1200px, at most ~700k characters). Read only when a photo is opened or downloaded, so a listing reads thumbnails only.

Who may do what: any linked parent uploads and edits or deletes their own photos; students (viewer accounts) view and download; admins do everything, including hiding and reordering.
A hidden photo or album is readable by admins only (rules and queries both require `hidden == false` for everyone else).
Downloads: one photo, a selection, or everything shown, as a store-only zip with one folder per album (`zipFiles` in gallery.js). Never keep a large picture in the thumbnail document.
Test in `?demo&fiction` only; real children's photos go in only on the live site, by Yael.

## Kid document

`first, last, bookName, gender, birth, address, kidPhone, parents[{role,name,phone}], parentEmails[],
photo, babyPhoto, grade1Photo, order`

- `bookName` is the spelling to print, offered pre-filled from the name for the parent to confirm.
- `gender` is optional and off by default (a setting per directory). Values: `f` / `m` / `x` (`x` = neutral, shown as they / they/them) or empty for not stated. The form never forces a choice.
- `photo` is the 480px card crop; `babyPhoto` and `grade1Photo` are 144px thumbnails only.
  Each photo's 1200px original and framing live in their own document — `dirs/{d}/photos/{kidId}`
  for the card photo, `dirs/{d}/kids/{kidId}/assets/{slot}` for the rest — because a Firestore
  document caps at 1MB and lists would get heavy. Slots are declared in `app/slots.js`;
  the rules accept any slot id, so a new one needs no rules deploy.
- Fields a directory can switch off live in `FIELD_DEFS` (app.js) → `dir.settings.fields`.
- Any input marked `data-maxlen="N"` gets a live counter and print-safe filtering (`app/text.js`):
  emoji, curly quotes, pipes and bidi controls are stripped before the value is ever stored.
