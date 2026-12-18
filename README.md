# KCL FlowLab website

Public website: **https://kclflowlab.github.io/**. Redesigned 19 November 2026 around
bio-inspired engineering, fluid physics and scientific AI. The deployable site is in
`site/`: static HTML, CSS and JavaScript, locally hosted fonts and research media,
with no framework, analytics, CDN dependency or backend.

## Two visual experiences

- **Swimmer** (default): https://kclflowlab.github.io/ — the live WakeLab tank (a computed 3D flow around a swimming fish), then the research page.
- **Flow form**: https://kclflowlab.github.io/sculpture.html — the earlier rotating ribbon sculpture.

The footer of the Swimmer page and the in-scene switch of the Flow form page link the two.
The Flow form HTML, JavaScript and CSS were restored from commit `c05e741`; `sculpture.js`
and `sculpture.css` must stay byte-identical to that commit (checked by `qa-versions.cjs`).
It uses `experiences.css`; the Swimmer page does not. Research assets are shared from
`site/assets/`. Research-content corrections apply to both HTML pages.

## Experience

The page opens on the live tank with no text: the fish starts swimming and its wake builds up
from still water. After about 2.6 seconds (or the first click, tap or key) a quiet header, icon
hints (pointer, click, arrow keys; a finger on touch screens), fish silhouettes, layer and grid
controls, pause, about and a scroll arrow fade in; the hint fades out a few seconds after first
use. Design rule: say nothing if it is understood, otherwise prefer an icon, then an
abbreviation, then concise text. Scientific wording (captions, titles, records, provenance)
stays exact. The pointer (or a touch) sets where the fish should go within the tank's control
range and it yaws towards it; a click or tap makes it dart (larger, faster tail beat); the
arrow keys move it up- and downstream and across, W/S raise and lower it, Shift darts. Input
holds its target for six seconds, then the fish wanders. Arrow keys steer only while the water
fills most of the view and nothing else has focus. Fish (mackerel, eel, tuna, boxfish) and grid
(H8–H24) switches restart the tank. Pause and reduced motion stop autonomous
motion; direct input still animates the fish briefly. Rendering stops when the hero is off
screen, in background tabs and behind dialogs.

Scrolling leads to one calm, typographic page: introduction and three direction entrances;
the research vision; **Research** (the four selected studies, then a direction explorer:
three tabs, nine topic branches linking studies, KCL records and explicitly labelled research
interests); publications with the four preprints; **Team**; contact. The header stays transparent
over the water and becomes solid over the page; on phones it collapses into a menu. A study
opens a workspace with the question, authors, paper/code links, the full paper title and
first-preprint date, original figures and controlled animations. Study links open in place,
and closing returns focus to the link used. `#study-…` and `#domain-…` links are deep links.
All text is in the HTML, so the page reads fully without JavaScript.

Featured studies follow first arXiv submission: RA-VFM (13 March), STCO (20 August),
Deforming VFM (31 August), VATO (1 September), all in 2026. These are not project-start
or acceptance dates. Juan Li leads the team presentation; students follow the user-specified
cohort order: Yichen Li, Matteo Liguori, Vedang Joshi, Xingxin Yang, Zhan Zhang. Three
portraits come from official KCL profiles; other members keep initials. No exact student
years or unsupported biographies are inferred. Space Grotesk and Manrope are self-hosted.
The header lockup pairs the unaltered official KCL SVG with the unchanged black-and-white
KCLFlowlab GitHub avatar and the name "FlowLab", as in the October identity (`f2774dd`).

## Science and provenance

The opening scene is **WakeLab**, the free-swimming tank from Xingxin Yang's WakeLab source
(December 2026), running live. `site/wakelab/worker.js` runs its unchanged optimised
WebAssembly kernel (`site/assets/wakelab/pilotH.wasm`, CPU · SIMD, one core) with its own
modules (`cpu.js`, `motion.js`, `grid.js`, `species.js`, `fluid-params.js`, copied unchanged and
hash-checked against the archive's SHA256SUMS): an incompressible 3D flow in a 12 × 6 × 6 L
tank with a velocity inlet, a convective outlet and free-slip sides, on a graded grid from
96 × 24 × 24 (H8) to 288 × 56 × 52 (H24); the moving fish is an immersed boundary with a
prescribed travelling wave; each frame is 0.02 L/U. The homepage swims the fish freely in the
tank (still water by default): `site/wakelab/free-motion.js` is a homepage-owned derivative of
WakeLab's `motion.js` (wider pose range with |y| ≤ 0.75 L to stay near the finely resolved core,
unbounded yaw, a faster anchor and a turning C-bend κ/2·(x²−1/12) whose rate enters the wall
velocity), and `site/wakelab.js` integrates a kinematic swimming model (bounded turn rate
1.6 rad per L/U, speed 0.42 f*A relative to the water plus inflow, κ = ψ̇/v). A panel sets Re
(500–20,000, log scale), f* (0–2.5), amplitude A (0–120%) and inflow U (0–1.5 U₀) live. Laps
with U-turns were stable for H8–H16 and Re 2,000–20,000 in Node tests. `site/wakelab.js` renders the
solver's output with raw WebGL2 (no external library): the fish from its pose and body wave
(WakeLab's species shading), ωz on the horizontal plane through the fish (sampled from the
kernel's vorticity field, ±7 U/L, calm water clear), the kernel's 2,100 tracers as short
trails, and optionally its wake iso-surfaces. The comparison solver in the same archive (`web/`,
`core/`) and the WebGPU path are not used. The grids are coarse enough for real time: the field
is computed but not converged or validated, and "About the visual" says so. Measured on one
cloud CPU core: about 5, 14, 30, 49 and 190 ms per frame at H8, H12, H16, H20 and H24; desktops
start on H12, phones on H8. The archived CFD snapshot is the JavaScript-free/WebGL-free
fallback and appears in "About the visual": calculated cells, phase 0 of
`Afish_St0p40_Lam1p50_Re5000`, qualitative vorticity range −30 to +30.

Scientific media in the study workspaces are unchanged. The Deforming VFM animation
retains its complete 64-phase cycle. VATO clips are discrete direct-prediction lead
and incidence sweeps; STCO frames are independently queried leads. Captions and seek
labels preserve these meanings. The four MP4s retain original frame counts, timing,
labels and complete scientific panels. Controls provide pause, seek and fullscreen.
Closing or switching studies, selecting figures or hiding the page stops hidden media.

The five selected KCL records and four-preprint bibliography retain exact titles,
authors, sources and publication status. The AIAA Journal in-press record and RA-VFM
preprint remain separate records. The wider lab vision is editorial framing informed
by the user's direction and official profiles; engineering ambitions are not described
as delivered products or demonstrated applications.

`asset-manifest.json` records source URLs, exact media commits, processing and SHA-256
hashes. RA-VFM figures are unaltered arXiv images under CC BY-NC-ND 4.0 and use contain
sizing without cropping. Other scientific media remain author-supplied project material;
the website does not relicense them. Fonts retain their SIL Open Font License files.

## Team login (static, encrypted)

A quiet person icon in the header opens `login.html`. GitHub Pages has no server, so the team
area is fixed data prepared locally and published as ciphertext: `site/members/vault.json`
holds the team content and the group-meeting schedule encrypted with a random AES-256-GCM key,
wrapped once per member with a key derived from username + password (PBKDF2-SHA256, 600,000
iterations). Usernames appear only as salted hashes; there are no plaintext passwords or
password hashes. `site/team.js` decrypts in the browser; nothing is sent or stored, and the
decrypted view lives only in memory. Signed in, members see **Schedule** (the fortnightly
group-meeting rota, with the next meeting first) and **Notes**.

Administration is local with `tools/team_admin.py` (prompts for passwords):

```bash
python3 tools/team_admin.py add NAME [--admin]   # passwd NAME, role NAME admin|member, remove NAME, list
python3 tools/team_admin.py publish              # after editing private/schedule.xlsx or private/team-content.json
```

`private/` (registry encrypted with the admin password, `schedule.xlsx`, `team-content.json`) is
git-ignored; keep a backup. Commit the regenerated `vault.json` and publish. Removing a member
rotates the content key. Anyone with valid credentials reads the whole vault, and short
passwords can be guessed offline, so the team area must stay non-sensitive. The schedule sheet
has columns Date, Time, Presenter, Topic, Note; the current one is an illustrative example.
`TEAM_USER=… TEAM_PASSWORD=… node tools/qa-team.cjs` checks the login end to end.

## Preview and checks

```bash
python3 tools/serve.py
```

Open `http://127.0.0.1:8769/` on the same device. The loopback server supports MP4 byte
ranges. Stop it with Ctrl+C. Generate the self-contained offline previews and source zip:

```bash
python3 tools/package.py
node --check site/app.js && node --check site/wakelab.js && node --check site/wakelab/worker.js && node --check site/sculpture.js
python3 tools/check_site.py
```

Chromium QA, with the server running (the scripts enable SwiftShader WebGL for headless runs):

```bash
npm ci --prefix tools/browser
CHROMIUM_PATH=/absolute/path/to/chromium node tools/qa.cjs          # page, directions, studies, media, layouts, no-JS
CHROMIUM_PATH=/absolute/path/to/chromium node tools/qa-swimmer.cjs  # live tank: opening, control, fish/grid/layers, pause
CHROMIUM_PATH=/absolute/path/to/chromium node tools/qa-versions.cjs # Flow form unchanged; switching both ways
```

`PREVIEW_URL` defaults to the local server. Reports and PNGs go to ignored `qa/`. Real
Safari/iOS hardware has not been tested. Keep `preview.html` and `preview-sculpture.html`
together to use their reciprocal version links.

## Deployment and editing

Repository: `KCLFlowlab/kclflowlab.github.io`. GitHub Actions checks JavaScript and
asset integrity and deploys only `site/` on pushes to `main`. QA outputs, tools and the
offline preview are not deployed. This website repository is separate from the research
repositories.

- Page content, sections and bibliography: `site/index.html`.
- Live tank rendering and input: `site/wakelab.js`; solver worker and WakeLab modules: `site/wakelab/`; kernels: `site/assets/wakelab/`.
- Hero states, header, directions/topics, study workspace, routing and media: `site/app.js`.
- Typography, layout and responsive rules for the Swimmer page: `site/styles.css`.
- Preserved flow-form experience: `site/sculpture.html`, `site/sculpture.js`, `site/sculpture.css`, `site/experiences.css`.
- Provenance and exact research records: `asset-manifest.json`.
- Chinese design rationale: `SITE_PLAN.md`.

`tools/render_flow.py` can regenerate the archived scientific field with NumPy, SciPy
and Matplotlib from the source recorded in the manifest. It does not generate the
interactive swimmer or modify the source archive. Refresh hashes after changing assets.
