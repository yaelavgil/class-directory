# Class Directory · דפי קשר

Contact pages for school classes: kids, parents, phones (call / WhatsApp), addresses (Google Maps), birthdays.
Live: https://yaelavgil.github.io/class-directory/

- **No data in this repo.** Everything lives in Firestore (`class-directory-20a3b`, me-west1) behind `firestore.rules`.
- Sign-in: Google, email + password (the address must be verified), or an email link.
- First sign-in: the parent types the child's name, sees the match and confirms. The first parent of a card is linked at once
  (`claimKid`); a second parent, a child, or a name that is not found becomes a request that an admin approves, and the admin
  then sends the invitation by hand (WhatsApp / email buttons — no automatic sending, because there is no Blaze plan).
- Only admins and members tied to a child (`members/{me}.kids` not empty) can read the cards. Parents edit only their own child.
- A parent whose child is not on the list can add them: the full form (details + photo) goes to the admins as a request (`newKid` on the request, 480px crop only); nothing is created until an admin approves. Photos: camera/gallery/file/drag/paste; JPEG/PNG/WEBP/GIF/AVIF open natively; iPhone HEIC/HEIF (which Chrome and Firefox cannot open) is decoded in the browser by `libheif-js@1.23.7` (LGPL-3.0, unmodified), loaded lazily from jsDelivr and pinned by SRI hash. `heic2any` was tried first and rejects current iPhone files.
- Cards carry `verified/verifiedAt/verifiedBy`: set when a linked parent confirms ("this is my child", or the one-tap "הפרטים נכונים") or saves the card. Unverified cards show "ממתין לאישור ההורים"; admins get a filter + count. An admin's own edits do not verify.
- Admins can unlink, remove and **block** an email (`dirs/{d}/blocked/{email}`, checked by the rules) and see who joined recently. The Auth account itself cannot be deleted without a server (Blaze); removal + block cuts all access.
- The class list is never shown before linking: names are looked up through a hashed index (`dirs/{d}/lookup`, built by `app/names.js`).
- One folder per directory (`d3-2026/`) so each class has its own link, tab title, favicon and WhatsApp preview.
  Add the directory to `dirs.json`, run `python3 build.py <id>`, commit, push.
- `?demo` on any page runs an offline demo with a persona switcher, on `app/demo-seed.json` (fictional). `?demo&fiction` forces the fictional roster even when a local `seed.local.json` exists.

```
app/            shared app (app.js, api-firebase.js, api-mock.js, names.js, photo.js, text.js, slots.js, style.css, config.js)
tests/          rules.test.mjs — Firebase-emulator scenarios for firestore.rules (see header for how to run)
app/demo-seed.json  fictional roster the published ?demo runs on
templates/      page / og image / icon templates used by build.py
<dir-id>/       generated per-directory page + og.jpg + icons
firestore.rules security rules (paste into Firebase console → Firestore → Rules); not in the repo
```

## Kid document

`first, last, bookName, gender, birth, address, kidPhone, parents[{role,name,phone}], parentEmails[],
photo, babyPhoto, grade1Photo, order`

- `bookName` is the spelling to print, offered pre-filled from the name for the parent to confirm.
- `gender` is `f` / `m` / `x`, because Hebrew phrasing depends on it.
- `photo` is the 480px card crop; `babyPhoto` and `grade1Photo` are 144px thumbnails only.
  Each photo's 1200px original and framing live in their own document — `dirs/{d}/photos/{kidId}`
  for the card photo, `dirs/{d}/kids/{kidId}/assets/{slot}` for the rest — because a Firestore
  document caps at 1MB and lists would get heavy. Slots are declared in `app/slots.js`;
  the rules accept any slot id, so a new one needs no rules deploy.
- Fields a directory can switch off live in `FIELD_DEFS` (app.js) → `dir.settings.fields`.
- Any input marked `data-maxlen="N"` gets a live counter and print-safe filtering (`app/text.js`):
  emoji, curly quotes, pipes and bidi controls are stripped before the value is ever stored.
