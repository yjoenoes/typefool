# How Type Fool was tested

December 2026. Checked in Chrome and in WebKit 26.6, the engine behind Safari on iPad, iPhone and Mac.

## A feature-length story

The test story is synthetic: a 133-page script (148 scenes, 2,312 paragraphs), 501 notes (82,000 words, including one pasted 19,000-word treatment and 21 notes with images), 40 characters, 60 locations and ten 1 MB audio files attached to notes.

The times were taken on a server, then again with the processor slowed four times to stand in for an older phone or tablet. An iPad Air M3 is faster than both.

| | Normal | 4× slower |
|---|---|---|
| Open the script | 0.24 s | 0.88 s |
| Each key typed mid-script (typical / slowest 5%) | 4.5 / 17.5 ms | 15.7 / 27.8 ms |
| Each key typed in the 19,000-word note | 1.6 / 17.3 ms | 7.4 ms typical |
| Open any section | 0.16–0.19 s | 0.23–0.65 s |
| All of Review's checks | 0.02 s | 0.12 s |
| Save (in the background) | 0.05 s | 0.24 s |
| Search everything | 0.11 s | 0.16 s |
| PDF of the 133-page script | 0.18 s | 0.89 s |
| .fdx export / Fountain export | 0.01 s / 0.005 s | 0.02 s / 0.01 s |
| Back up with all attachments (2.7 MB file) | 0.3 s | 1.9 s |

A frame lasts about 17 ms, so typing keeps up with the screen at normal speed. Memory in use stays around 100 MB.

## What the stress test changed

- **Characters took 2.2 seconds to open** on this story. The writing partner read every note once per character; it now reads each note once, and works out its questions after the section has appeared. It opens in 0.16 s.
- **Typing in a long note had small stalls.** Checking which text styles were on ran on every key, and the day's automatic snapshot could land mid-sentence. Both now wait for a pause.
- **The last few keystrokes could miss a save.** Pressing ⌘S, switching apps or closing the window now always includes what you just typed.
- **The same story open in two windows could overwrite itself.** Each save now checks whether the other window saved writing in the meantime. A window that's behind catches up quietly. If both hold unsaved writing, the second pauses and asks which to keep, and the other version is kept as a snapshot.
- **A damaged backup could break a screen.** Restores and loads now repair missing or malformed parts with safe defaults.

## Edits, files and offline use

- **Random edits.** 1,440 random edits included emoji, right-to-left text, XML special characters, empty and 6,000-character paragraphs, splits, merges and type changes. After every batch, the script survived .fdx with its element types, text and bold, italic and underline intact. Fountain kept every word, except its own `[[notes]]` and `/* boneyard */` syntax, which Fountain drops by design. Pages and PDFs were made without error.
- **A real script.** A test copy of a 23-page short round-trips through .fdx byte for byte. Its PDF rebuild matches 582 of its 585 paragraphs.
- **Broken and hostile files.** 18 files were tried: truncated, random bytes, empty, wrong format, damaged backups, fake PDFs, a 5 MB text file, and HTML, Markdown and .fdx with code hidden in them. Each one ends in a clear message or a clean import, and nothing hidden in them ran.
- **Offline.** With the server switched off, the installed app started, opened a story, read a 135-page PDF and exported a .fdx.
- **Screens.** Every section was checked on iPad 11″ and 13″ in both orientations, at iPad Split View widths of a half, a third and two thirds, on iPhone in both orientations, on iPhone SE and on Mac. Nothing scrolls sideways or overflows. Touch targets are at least 28 points, and small chips have larger invisible tap areas.
- **The edges of the screen.** With an iPhone's status bar, camera, rounded corners and home bar simulated, the top bar and the side bar run to the edges of the screen in every theme, and their contents stay clear of the camera and the corners. The strip iOS takes the status bar's colour from matches the top bar in all four themes and darkens while a sheet is open. On iPad and the Mac the top bar is as tall as the side bar is wide, and the two are one surface; the page meets them along a single hairline with a rounded corner. On iPad, the Mac and an iPhone held sideways, the side bar's first button starts exactly where the page starts, and the side bar fits without scrolling, down to an iPhone mini held sideways (its buttons get a little shorter on the smaller phones). In the Library, the app's name sits in the middle of the screen at every size, iPhone upright included, not just in the middle of the bar beside the side bar. In the top bar, the timer's and the magnifier's circles are the same size and sit in the middle of their buttons, on one line: the two drawings put their circles in different places, so each is moved by a fraction of a point to line them up. In an iPad window, the side bar's empty top cell sits beside the top bar, where the window buttons go; in a narrow window, the top bar's contents move along to make room for them.
- **Turning the phone.** Turned from sideways to upright and back, the layout lands in one step. Before, the side bar slid between its side and bottom positions each time: a control run that puts the old sliding back shows it passing through 6 to 17 in-between widths on each turn. Now it passes through none, in Chrome and in Safari's engine. Animations are held only while the size changes and come back once it settles. iOS's own turning animation, which briefly shows a picture of the old layout, belongs to iOS and can't be changed by an app.
- **Updates.** "A new version of Type Fool is ready" appears only when an update replaces a version that's already running, and Restart brings it in. A first install never shows it. Safari's engine could pass on news of a first install after that install had already taken over the page, so a brand-new install sometimes showed the notice. Eight fresh installs in a row in each engine now show none, and a real update still gets it.
- **Taps after turning.** On an iPhone Home Screen app, the top bar's timer and search stopped answering taps after the phone was turned sideways and back upright. That's an iOS fault: after a turn, iOS can keep drawing a page in the right place while working out taps from where things were before. Chrome and Safari's engine on a computer don't have it, so the test there (turn sideways, back upright, then tap the timer, the search and the name) passes either way. The app now does what's known to make iOS work things out afresh. Once a Home Screen app has turned, it takes the app out of the layout and puts it straight back, in one step, so nothing is drawn in between. Scroll positions are kept, and while you're typing it waits until you stop, so the keyboard stays up. Measured on the longest sample screen, it takes about 10 ms. The app also no longer refreshes the status-bar strip when the screen turns, because its colour doesn't change then. The top bar is no longer sticky either, since it never scrolled.
- **The launch intro.** Its first frame matches the iOS launch screen on nine iPhone and iPad sizes, upright and sideways, in Safari's engine: the same ink, and the icon at the same size and place, within half a device pixel (a sixth of a point on an iPhone), differing only in the smoothing of its edges. It holds for three seconds and then fades in one movement, frame by frame: the intro's opacity only ever falls, and the page under it never fades or moves. Turned sideways in the middle of the hold, the screen shows nothing but ink and the icon, edge to edge. On every launch screen the icon is centred across on its two letters' strokes, with the gold bar reaching equally past both. Top to bottom it sits 1.5% of the screen's height above the middle, because something at the exact middle reads as a touch low: 14 points on an upright iPhone Pro Max, 6.5 sideways, 18 and 12 on an 11″ iPad. The intro uses the same rule, so it lines up with every launch screen in both orientations. With Reduce Motion on, the fade is quicker. (Automated tests use a short hold, so they don't wait on it.)
- **Stories that aren't the sample.** A sitcom pilot with a 112-character title, a 70-scene thriller with a cast of 40, a 12-chapter novel, a collection of 25 poems, stories titled in Japanese, in Arabic (right to left) and with an emoji, and a library of 34 stories with titles from one letter to 80 characters. Every section of each was opened on iPhone upright, iPhone sideways at three sizes (Pro Max, standard and mini), iPhone SE, 11″ and 13″ iPads, an iPad window and a narrow one, and the Mac, in Chrome and in Safari's engine: 550 screens each. On every one nothing scrolls sideways, no top-bar control leaves the screen or overlaps another, and the frame keeps its shape: the side bar's first button starts where the page starts, the side bar never scrolls, and the Library's name is centred on the screen.

## In Final Draft

Three exported `.fdx` files were opened in Final Draft 12 on a Mac: the sample story, a script built in the app with every element (a title page, dual dialogue, a speech long enough to break across pages), and the 23-page test short after a round trip with edits. Element types, page breaks with (MORE) and (CONT'D), dual dialogue and the title page all came through. One bug was found and fixed: on the title page, the contact details and the draft date (one on the left, one on the right of the same line) ran together; they now sit apart, as Final Draft lays them out.

## The writing partner and Review, read line by line

- **The partner** was given realistic notes: free-writing, a research note with sources, a dream, a list of open questions, scraps of dialogue and an ending, with Balinese and Icelandic names (Wayan, Ketut, Sigrún, Þórir, Pak Made). Every question was read. Changes: names and places from research notes are no longer asked about; a name after a verb ("Ask Pak Made…") is read correctly; the line it quotes for a beat is the strongest one ("The last image: …"), not a question you asked yourself; theme words no longer include names; questions come a few at a time, mixed, rather than four about one person in a row; and the questions you left yourself in a note are asked back.
- **Review** was run on the sample story and a feature script. Two false alarms were fixed (an email shown on screen was read as past-tense action; a voicemail cue was counted as a new character), Checks and Next steps now agree on who has no profile, and a check repeated in many places folds into one line you can open.

## Not covered

A real device. Safari on iPadOS uses the WebKit engine tested here, but touch, the on-screen keyboard and storage limits are best confirmed by using the app for a few days. The same goes for the status bar's colour, the launch screen and the iPad's window buttons, which only iOS draws.

Reading handwriting is done by the device itself (Live Text), so it can only be tried on an iPhone, iPad or Mac: import a photo of a handwritten page, then select the words in it; and on iPhone or iPad, choose **Scan handwriting** from a note's menu.
