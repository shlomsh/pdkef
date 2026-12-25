# The PDkef logo kit

One hoopoe, drawn three times so it stays clear from a poster down to a browser tab. The three colour
drawings live in [`src/assets/logo/`](../../src/assets/logo/), because the site uses them. This folder holds
the other versions, made from the same drawings.

## Which drawing for which size

| Size | Drawing | Crest |
| --- | --- | --- |
| 40px and up | `logo` | eight feathers with small squares |
| 20 to 39px | `logo-small` | six feathers, fewer squares |
| 16px | `logo-16` | five feathers, no squares |

## Which version for which place

| Version | Use it on |
| --- | --- |
| colour (`src/assets/logo/logo.svg`) | cream, white and other light grounds |
| `-disc` | dark or unknown grounds: tab bars, search results, avatars |
| `logo-tile` | places that cut their own shape: Android home screens |
| `logo-tile-iphone` | iPhone home screens, which only round the corners, so the bird is larger |
| `-ink` | one-colour print on a light ground |
| `-white` | one colour on a dark ground |

## The same in every copy

- Pointy feathers with black blade tips, a white band under them, and squares in the full drawing: Blackout,
  Whiteout and Blur.
- A pointy bill, nearly straight on top and gently curved underneath, and a small eye.
- A nape that drops, then sweeps out to the shoulder.
- Three body strokes that touch: black, white, black.
- Flat colours: teal `#007979`, cinnamon `#e8935a`, light `#f8cda3`, dark `#cc6a33`, near-black `#14201f`,
  white `#fffdf8`. The disc and the tile are that same white.

The tab icons, phone icons and share card are drawn from `src/assets/logo/` by
`node scripts/generate-logo-icons.mjs`. The share card sets the name and the home page's own line beside the
bird; its words are outlines, in `src/assets/logo/share-card-words.svg`. On the video cover the page itself
lays the logo, on its white disc, above the name.
