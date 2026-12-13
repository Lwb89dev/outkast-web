# OUTKAST emoji assets

The picker contains all **3,963 fully-qualified Unicode 18.0 sequences**, including skin tones, mixed-tone combinations, ZWJ sequences and flags. The official source is vendored at `notices/unicode/emoji-test.txt`, with Unicode License v3 both beside it and in `public/notices/UNICODE-LICENSE.txt`. No external emoji catalog is downloaded at runtime. Glyph appearance follows the device's emoji font.

OUTKAST's original mascot has **132 expressions**, one for every face in that catalog, including the cat, monkey and costume variations. Each face keeps the orange silhouette, asymmetric quiff, dark cocoa features, highlights and darker orange lower-right shading. Files are transparent, head-only artwork; expression props stay close to the face.

- Editable artwork: `public/emoji/outkast/*.svg`.
- Interoperable emoji images: `public/emoji/outkast/*.png`, 256 × 256 RGBA.
- Expression mapping and public image URLs: `src/ui/outkast-emoji.json`.
- Unsigned NIP-30 pack template: `public/emoji/outkast/pack.json`.
- Design master: `notices/outkast-mascot/design-master.png`.
- Local contact sheet: `artifacts/outkast-emoji-preview.png` (generated, not shipped).

The initial design master was generated using the **built-in imagegen tool**. The production expression system is original, editable SVG artwork based on that visual design, exported with Chromium to transparent PNG. The generated design master is retained unchanged; it is not an external dependency or a sprite sheet sliced into expressions.

The final design prompt was:

```text
Use case: stylized-concept. Asset type: original OUTKAST custom emoji mascot design master, one isolated face only, no body. A very cute but cheeky mischievous orange mascot, a plump rounded-square orange face / soft bean silhouette with a small asymmetric swept tuft at top, compact little ears integrated in the silhouette, bold espresso brown oval eyes with tiny white sparkles, confident playful asymmetric happy grin, peach-orange cheeks. Smooth vivid orange #FF763B with a darker burnt-orange #C6471E shaded lower-right rim and warm pale-orange upper-left highlight to give a soft 3D dimensional effect. This is a polished emoji UI icon, clean vector-friendly 2.5D illustration with a small number of smooth solid shapes and restrained gradients, thick clean facial features readable at 24px, no fine texture. Entire head centered, full silhouette visible, square framing with 12 percent transparent padding. Only the face, no torso, hands, props, words, letters, logos, watermark, backdrop or ground shadow. Truly transparent background. One expression: cheeky joyful closed smile, gently raised left eyebrow. The design will be adapted into a complete vector facial-expression emoji set.
```

## Regeneration

```sh
node scripts/update-emoji-catalog.mjs
node scripts/build-outkast-emoji.mjs
node scripts/render-outkast-emoji.mjs
npm run build
```

The first script reads the vendored official data. The second requires an explicit expression specification for every face and generates SVGs and the pack manifest. The third uses the project's Playwright Chromium to export PNGs and a contact sheet. No raster image editing or Python dependency is needed.

## Nostr behavior

Both the composer and the heart's reaction picker offer the Unicode and OUTKAST sets. Categories, text search, tone filters and paged results keep thousands of entries from mounting at once. Selecting a built-in face in a note inserts its shortcode and retains its metadata in the draft; publication includes only emoji tags whose shortcode is present. Note rendering and notifications resolve the same tags. A reaction is a kind-7 event with `:shortcode:` content and an `emoji` tag, following NIP-25 and NIP-30.

The optional **Pubblica il set OUTKAST** action signs a **kind-30030** event with `d=outkast-faces`, then adds its `a` address to the person's **kind-10030** list. Existing emoji, linked packs and other tags are preserved. Reading or choosing an expression does not automatically publish a pack. No events have been published on the user's behalf as part of implementation or testing.

Interoperable URLs use `https://outkast.app/emoji/outkast/…png`. They become available to other clients when this build's static assets are deployed there. The app previews its own bundled images locally. The Nginx template serves this public emoji directory with cross-origin resource and CORS headers; other resources retain the existing policy. Emoji PNGs cache only when requested, up to the fixed 132-file set, rather than adding a five-megabyte download to service-worker installation.
