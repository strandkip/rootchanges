# The site's drawings

`rootchanges-avatar.svg` is the site's icon, the gull as a museum
exhibit, under a bell jar, with its PNGs at 180 and 32 pixels.
`rootchanges-museum.svg` is the front page's seal, the same gull with
ROOT ZONE MUSEUM around it, and `rootchanges-theme-NAME.svg` the gull
for each theme, all served at `/art/`.

They come from `graphics/avatars/` in strandkip/private, where they are
drawn, and were copied here as they are. Change them there first, then
copy them here and run `make icons`, which builds `src/icons.data.ts`
from these files.

These files are © Joe Abley, all rights reserved: see `LICENCE.artwork`
at the top of the repository. They are not under the ISC licence.
