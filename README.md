# Type Fool

From free-writing to a finished screenplay, short story or collection of poems. A notebook, a story bible, characters and locations, beat sheet and scene cards, a Final Draft-compatible script editor and a manuscript editor, with checks that catch contradictions across all of it.

It is free, works offline, and keeps everything on your own device. There is no account, no server and no AI.

## Put it online for free (once)

The app is a folder of plain files. It needs to be served from one web address so iPad, iPhone and Mac can install it. GitHub Pages does this for free.

1. Sign in at github.com and choose **New repository**. Call it `typefool`, make it **Public** and create it.
2. On the new repository page choose **uploading an existing file**. Drag in everything inside this folder (not the folder itself), then **Commit changes**.
3. Open **Settings → Pages**. Under *Build and deployment* choose **Deploy from a branch**, branch **main**, folder **/ (root)**, then **Save**.
4. After a minute the address appears at the top of that page, like `https://YOUR-NAME.github.io/typefool/`.

The repository holds only the app. Your stories never go there.

Other free options that work the same way: drag the folder onto **app.netlify.com/drop**, or use **Cloudflare Pages**.

## Install it

**iPad and iPhone.** Open the address in **Safari**, tap **Share**, then **Add to Home Screen**. Open it once while online and wait a few seconds; after that it starts and works with no connection. Always open it from the Home Screen icon: the Home Screen app keeps its own storage, and Safari can clear the storage of a website you haven't visited in seven days, but not of a Home Screen app.

**Mac.** In Safari choose **File → Add to Dock**. In Chrome or Edge use the install icon in the address bar.

Updates arrive by themselves the next time you open the app online. The icon and the launch screen are the exception: iOS copies them when you add the app, so a new icon only shows after you add it again. Back up first (**Back up** on the library screen): deleting a Home Screen app also deletes the work stored in it. Then delete the app, add it again, and import the backup: your stories, your writing history and your settings come back with it.

Settings → Storage & backup shows whether your work is protected and ready for offline use.

## Your work, and moving it between devices

Everything is saved as you type, on the device you're using. Nothing syncs by itself. **How saving and moving works** (on the library screen) explains it in full; in short:

- **Back up** makes one `.typefool` file with every note, attachment, saved draft and note history. The file name says which device it came from and when.
- AirDrop it, or save it to Files, then **Import** it on the other device. If a story is on both, Type Fool shows which copy is newer and keeps the newer one by default. Whatever gets replaced is kept as a snapshot first.
- Final Draft files go back and forth the same way. A `.fdx` you import and export again is byte-for-byte identical where you haven't changed anything.
- Type Fool reminds you, gently and at most once a day, when a story has changed since its last backup. The reminder can be changed in Settings → Storage & backup.

If the same story is open in two windows on one device (Split View, Stage Manager, two Mac windows), the window you're not using catches up by itself. If both have unsaved writing at once, the second one to save pauses and asks which version to keep; the other is kept as a snapshot either way.

## Writing

- **Notebook.** Free-write, paste or import notes (text, Markdown, Word, HTML, Evernote `.enex`, PDF). Each note shows when it was created, last edited and last opened, and keeps its earlier versions under **History**.
- **Handwriting.** Import a photo of a handwritten page (or several) and it becomes a note with the page above an empty page to type it up on. In Safari on iPhone, iPad and Mac you can select the words in the photo and copy them (Live Text); on iPhone and iPad, **Scan handwriting** in a note's menu reads a page straight in with the camera. Your device does the reading, offline. The photo stays with the note.
- **Develop.** Reads a note and suggests where each passage belongs: characters, locations, logline, beats, scene cards. Only what's new since last time; nothing is filed without you.
- **Writing partner.** Questions drawn from your own notes, a few at a time: who someone is, what they want, how two people are tied, what a place feels like, and the questions you left yourself in a note. Your answers go into the right section and into the note, under a dated *Developed* heading. Edit either one and the other follows; edit both and Review flags it instead of choosing for you. Switch it off, or stop the pop-ups, in Settings → Writing.
- **Focus.** After developing one note, the sections show what came from it first. **Show all** brings everything back; the script is never limited.
- **Renames.** Change a name in a note and Type Fool asks what you meant: rename everywhere, only in this note, a new person, or undo. Renames in Characters or Locations offer to change the script too.
- **Writing sessions.** Like a run: press Start, write anywhere in the story, stop when you're done. One sprint of any length, or a set of sprints with short breaks between, with an optional word goal. A small timer sits in the corner showing minutes (or just a ring); tap it to pause, add five minutes or stop. Words written and words cut are counted separately, sprint by sprint and place by place, and Session done shows where you wrote and the last line you wrote. Defaults live in Settings → Writing. Optional "hold me to it" hides everything but the page while each sprint runs.
- **Your writing.** Opened from the Library's Your writing card: the week in time, words written, words cut and sessions against a usual week, a day-by-day chart, streaks, the time of day you write fastest, personal bests, stories this month and every session. Writing done away from the app can be logged by hand. Optional daily and weekly targets, in time or words written; no reminders, no badges. Backups carry the history.
- **Activity.** Review → Activity shows what you added and changed in a story, day by day: notes developed, the partner's questions answered, imports, restores, snapshots, sessions, and which parts you edited and when. Tap anything to open it.
- **Script.** Final Draft-style editor with a title page, page breaks, (MORE) and (CONT'D), revision snapshots and comparison. Import a script from `.fdx`, Fountain or a PDF; **Break down** fills Characters and Locations from it.

## Keyboard and trackpad

⌘K finds anything and runs any command. ⌘⇧F searches every note, scene and profile. ⌘/ lists every shortcut. On iPad with a trackpad, and on Mac, a two-finger click on a note, story or card opens its menu.

## Updating

Upload the new files over the old ones in the same repository. The next time you open the app online it says *A new version is ready*; tap **Restart**.

## What runs on the device

All of it: the screenplay formatting and page breaks, PDF, Word, Final Draft and Fountain export, reading PDFs, the thesaurus (WordNet), the proofreader, Review's checks and Next steps, Develop, Break down and the writing partner's questions. These are rules and dictionaries, not an AI model: they ask, suggest and point things out, but never write for you, and nothing you write leaves the device unless you export or share it.

Spelling underlines use your device's own dictionary. A script imported from PDF is rebuilt from the page layout, so give it a read against the original.

## Licences

Courier Prime by Alan Dague-Greene (SIL Open Font License 1.1, `assets/fonts/OFL-CourierPrime.txt`). Lucide icons (ISC, `assets/LICENSE-lucide.txt`). WordNet 3.1 © Princeton University (`assets/LICENSE-wordnet.txt`). PDF.js by Mozilla (Apache License 2.0, `assets/vendor/pdfjs/LICENSE-pdfjs.txt`). Final Draft is a trademark of its owner; Type Fool is independent and reads and writes the open `.fdx` format.

The `brand` folder holds the logo and wordmark options as SVG files. R3 in ink, a lowercase *tf* with a straight *t* and the gold bar where a *t*'s crossbar sits, is the app icon, on ink everywhere in the app; R1 and R2 are the other two takes on it. Each comes in ink and on paper. It isn't needed to run the app. The launch screens in `assets/splash` show the app icon on ink; iOS reads them when the app is added to the Home Screen.
