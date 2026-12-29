# POP-PHOTO-303 — People on popups, and a Popups page that lines up

- Status: review (waits for the owner's yes to merge)
- Branch: `claude/popup-photos`
- Owner request: "why is it all showing like this though" (every popup showed the same honeycomb photo; cards out of line; tiny pictures in the list). He wants real people with the product.
- Cause: the photo check counts a readable product label as text, so all 35 of HeavenTallow's photos with people were turned down.
- Changed: `labelIsNotText` clears the text flag for a person or real scene when the check found no promotional words, badges or watermark (its stored `promotional_words` is an empty list). Photos never read for promotional words stay as they were. People rank first (`photoScore`). Library cards each take their own photo while there are enough.
- Popups page: pictures and buttons line up, the list's pictures are twice as wide, and each row names its style.
- No migration. No AI call added. Popups already made keep the photo they have.
- Tests: `photo-pick.test.ts`, `library-preview.test.ts`, `page-model.test.ts`.
