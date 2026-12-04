// An original sample story that shows each part of Type Fool working together.
// It deliberately contains a few things for Review to catch: a retired name and a place spelt two ways.
import { uid, plain, wordCount } from './core/util.js';
import { newProject, syncCards, cardForScene } from './core/model.js';
import { titleFromFields } from './script/layout.js';

export function sampleProject() {
  const p = newProject({ title: 'Night Ferry', kind: 'short', author: 'A sample by Type Fool', template: 'short' });
  p.color = 'teal';
  p.sample = true;
  const day = (s) => new Date(s).getTime();
  const P = (t, text, extra = {}) => ({ id: uid('p'), t, r: Array.isArray(text) ? text : [{ t: text }], ...extra });

  /* ---------- characters ---------- */
  const margit = { id: uid('ch'), name: 'Margit', cue: 'MARGIT', role: 'Protagonist', color: 'teal', age: '64', occupation: 'Retired radio host', aliases: [], retired: [], logline: 'The voice everyone knew, gone quiet.',
    want: 'To get home without being recognised.', need: 'To finish her sentence, and be answered.', wound: '', arc: 'From keeping her silence to giving it away.',
    voice: 'Before she speaks: notes in a neat hand, short and dry. When she does: low, unhurried, every word set down like a stone.', look: 'Coat buttoned to the throat. Holds a ticket the way people hold a letter they haven’t opened.',
    backstory: 'Thirty-one years presenting a late-night request show. Never married. Kept every listener letter.', notes: '<p>Never explain her silence in dialogue. The audience should feel it before they understand it.</p>',
    lines: [{ id: uid('l'), text: 'Thirty-one years of goodnights.', at: day('2026-10-09T21:10') }], rels: [], photo: '', created: day('2026-10-02T09:00') };
  const teo = { id: uid('ch'), name: 'Teo', cue: 'TEO', role: 'Deuteragonist', color: 'orange', age: '27', occupation: 'Sound recordist', aliases: [], retired: ['Theo'], logline: 'Listens to everything except the people in front of him.',
    want: 'Twelve minutes of silence for a film score.', need: 'To take the headphones off.', wound: 'Grew up in a house where nobody stopped talking, so nobody listened.', arc: 'From collecting silence to sharing it.',
    voice: 'Quick, apologetic, finishes other people’s sentences. Fills every pause, then apologises for filling it.', look: 'Enormous headphones, one ear always half off.', backstory: '', notes: '',
    lines: [{ id: uid('l'), text: 'Silence isn’t nothing. It’s everything being quiet at the same time.', at: day('2026-10-12T22:30') }], rels: [], photo: '', created: day('2026-10-02T09:05') };
  const aune = { id: uid('ch'), name: 'Aune', cue: 'AUNE', role: 'Supporting', color: 'purple', age: '', occupation: 'Works the ferry café', aliases: [], retired: [], logline: 'Has seen every kind of night crossing.', want: '', need: '', wound: '', arc: '', voice: 'One word where three would do. Sings under her breath.', look: '', backstory: '', notes: '', lines: [], rels: [], photo: '', created: day('2026-10-03T10:00') };
  margit.rels = [{ id: uid('r'), who: teo.id, text: 'A stranger who wants the one thing she has too much of.' }];
  teo.rels = [{ id: uid('r'), who: margit.id, text: 'Recognises her voice before he knows her face.' }];
  p.characters = [margit, teo, aune];

  /* ---------- places ---------- */
  p.places = [
    { id: uid('pl'), name: 'Ferry cafeteria', heading: 'FERRY CAFETERIA', aliases: [], ie: 'INT', desc: 'Formica tables bolted to the floor. A television nobody watches. Condensation on the windows.', senses: 'Fluorescent buzz, the coffee machine, the hum through the soles of your shoes.', history: 'Where strangers sit closest without touching.', notes: '', photo: '', created: day('2026-10-04T11:00') },
    { id: uid('pl'), name: 'Upper deck', heading: 'FERRY UPPER DECK', aliases: [], ie: 'EXT', desc: 'Wet rail, orange lifebelts, the dark that starts where the deck lights stop.', senses: 'Wind, diesel, gulls that follow the boat out and give up.', history: '', notes: '', photo: '', created: day('2026-10-04T11:05') },
  ];

  /* ---------- notebook ---------- */
  const k1 = uid('k'), k2 = uid('k');
  const notes = [
    { id: uid('n'), title: 'First spark', created: day('2026-10-02T23:40'), updated: day('2026-10-02T23:58'), tags: ['idea'], folder: 'f_ideas',
      html: `<p>A ferry at night. Everyone on it is between two places, which means nobody is anywhere. I keep thinking about a woman who used to talk for a living, the voice on the radio at 2am, and has gone quiet.</p><p><mark class="clip" data-clip="${k1}">A retired radio host who has stopped speaking meets a sound recordist who is hunting for silence.</mark> They want opposite things from the same night.</p><p>His name: Theo? Teo. Shorter. Like a tap on a microphone.</p>` },
    { id: uid('n'), title: 'Why she stopped', created: day('2026-10-09T21:02'), updated: day('2026-10-09T21:25'), tags: ['margit'], folder: 'f_ideas',
      html: `<p>Her last broadcast: she was mid-sentence when the station cut to the national feed. Thirty-one years, and they didn’t let her finish the sentence.</p><p><mark class="clip" data-clip="${k2}">She has been holding the end of that sentence ever since. Nobody has asked for it.</mark></p><p>Don’t explain this in dialogue. Ever. Let Teo find it out from the sound of her.</p>` },
    { id: uid('n'), title: 'Sounds on a ferry at night', created: day('2026-10-12T22:10'), updated: day('2026-10-12T22:31'), tags: ['research', 'sound'], folder: 'f_research',
      html: '<ul data-check><li data-checked>Engine hum: a low note under everything</li><li data-checked>Chains on the car deck</li><li>Television in an empty cafeteria</li><li>Wind across the mic: bring a windshield</li><li>The horn on arrival, felt more than heard</li></ul><p>Ask a deckhand what the ship sounds like when it’s empty. Do they still hear it?</p>' },
    { id: uid('n'), title: 'Try this', created: day('2026-10-14T08:15'), updated: day('2026-10-14T08:15'), tags: [], folder: '', pinned: true,
      html: '<p>This is a sample story. Select any sentence in a note and choose <b>File to…</b> to send it to a character, a scene card, the logline or a decision. The dotted underlines above are passages already filed.</p><p>Then open <b>Review</b>: it has spotted that Teo’s old name is still in the script, and that one scene heading spells the cafeteria differently. Fix both with a tap.</p><p>Everything here is yours to change or delete. Your own stories live in the Library.</p>' },
  ];
  p.notes = notes.map((n) => { const text = plain(n.html); return { pinned: false, superseded: false, ...n, text, words: wordCount(text) }; });

  /* ---------- story ---------- */
  p.story.logline = 'On the season’s last night ferry, a radio host who has stopped speaking meets a young sound recordist hunting for silence, and each has until dawn to give the other what they came for.';
  p.story.premise = '<p>A retired radio host who has stopped speaking meets a sound recordist who is hunting for silence.</p>';
  p.story.theme = '<p>What do we owe the people who listened to us? Silence as something you keep, or something you give away.</p>';
  p.story.synopsis = '<p>MARGIT, sixty-four, was the voice of a late-night radio show for thirty-one years until it was cut off mid-sentence. She hasn’t spoken since. On the last ferry of the season she meets TEO, a sound recordist who needs twelve minutes of silence for a film score. Over one crossing, his silence and hers turn out to be different things: he hides in his, she has been keeping hers for someone. As the ferry reaches Port Ellery, Teo understands the recording he wanted isn’t the one worth keeping, and Margit says the end of her sentence to someone who will answer.</p>';
  p.story.world = '<p>A small car-and-passenger ferry, two decks, a four-hour overnight crossing. Off-season: a handful of passengers, one café worker, a captain we only hear on the PA.</p>';
  p.story.tone = '<p>Deadpan and tender. Long held shots, almost no score: the engine hum is the music. Late-night radio as a feeling: intimate voices in empty rooms.</p>';
  p.story.questions = [
    { id: uid('q'), text: 'Do we hear what Margit finally says, or only see her say it?', done: false, at: day('2026-10-14T08:20') },
    { id: uid('q'), text: 'What exactly was she saying on air when they cut her off?', done: false, at: day('2026-10-14T08:21') },
    { id: uid('q'), text: 'Where is Teo travelling to, and why tonight?', done: true, at: day('2026-10-10T19:00') },
  ];

  /* ---------- decisions ---------- */
  const dGoodbye = { id: uid('d'), title: 'Margit never says “goodbye”', state: 'locked', body: '<p>It’s the word she couldn’t say on air. Keeping it out of her mouth keeps the ending honest.</p>', options: [], created: day('2026-10-09T21:30'), updated: day('2026-10-09T21:30') };
  const dEnd = { id: uid('d'), title: 'How does the night end?', state: 'open', body: '<p>Whatever she says, it should be small.</p>', options: [
    { id: uid('o'), text: 'She finishes her sentence to Teo, off-mic', isDefault: true },
    { id: uid('o'), text: 'She records it and gives him the tape', isDefault: false },
    { id: uid('o'), text: 'The arrival horn covers her words', isDefault: false }], created: day('2026-10-12T22:40'), updated: day('2026-10-13T09:00') };
  const dScore = { id: uid('d'), title: 'Score: only sounds recorded on the ferry?', state: 'horizon', body: '<p>Could Teo’s recordings become the film’s score? Decide after the first cut.</p>', options: [], created: day('2026-10-13T09:10'), updated: day('2026-10-13T09:10') };
  p.decisions = [dGoodbye, dEnd, dScore];
  p.rules = [{ id: uid('r'), kind: 'speaker', who: margit.id, terms: ['goodbye', 'good-bye'], decision: dGoodbye.id, note: 'Decision: Margit never says “goodbye”.' }];
  p.motifs = [{ id: uid('m'), name: 'the hum', terms: ['hum', 'hums', 'humming'], target: 3, desc: 'The engine’s note. Constant, so nobody hears it until someone asks them to listen.', color: 'purple' }];

  /* ---------- script ---------- */
  const S = [];
  const sc1 = P('scene', 'EXT. HARBOUR - NIGHT');
  S.push(sc1,
    P('action', 'Rain on black water. A small ferry, lit like a birthday cake, idles at the quay. Its engine hums, one low note that never resolves.'),
    P('action', 'MARGIT (60s), coat buttoned to the throat, waits at the foot of the gangway. She holds her paper ticket the way people hold a letter they haven’t opened.'));
  const sc2 = P('scene', 'INT. FERRY CAFETERIA - NIGHT');
  S.push(sc2,
    P('action', 'Formica tables bolted to the floor. A television with the sound off. AUNE (40s) wipes the counter in slow circles.'),
    P('action', 'TEO (20s) sits alone under enormous headphones, a recorder on the table, its red light blinking.'),
    P('action', 'Margit sets a coin on the counter and points at the coffee pot.'),
    P('character', 'AUNE'), P('dialogue', 'Milk?'),
    P('action', 'Margit shakes her head. Stirs anyway. The spoon rings against the cup.'),
    P('action', 'Teo slides one side of his headphones off.'),
    P('character', 'TEO'), P('dialogue', 'Sorry. Could you... would you mind not stirring? I’m recording.'),
    P('action', 'She looks at the spoon in her hand. Lays it down on a napkin. Very gently.'),
    P('character', 'TEO'), P('paren', '(too grateful)'), P('dialogue', 'Thank you. It’s the boat. The hum. You can’t get it anywhere else.'));
  const sc3 = P('scene', 'EXT. FERRY UPPER DECK - NIGHT');
  S.push(sc3,
    P('action', 'Wind. The harbour lights shrinking. Margit at the rail.'),
    P('action', 'Theo appears beside her, recorder held out like an offering.'),
    P('character', 'TEO'), P('dialogue', 'Twelve minutes. That’s all I need. Twelve minutes where nobody says anything.'),
    P('action', 'Margit takes a notebook from her pocket, writes, tears out the page and hands it to him.'),
    P('character', 'TEO'), P('paren', '(reading)'), P('dialogue', '“You came on the wrong boat. Everyone talks on this one.”'),
    P('action', 'He looks up. She hasn’t said a word.'),
    P('character', 'TEO'), P('dialogue', 'Except you.'),
    P('action', 'The PA crackles.'),
    P('character', 'CAPTAIN (V.O.)', { dual: 'L' }), P('dialogue', 'Ladies and gentlemen, we expect to arrive in Port Ellery in about forty minutes.', { dual: 'L' }),
    P('character', 'TEO', { dual: 'R' }), P('dialogue', 'Forty minutes. That’s fine. That’s plenty.', { dual: 'R' }));
  const sc4 = P('scene', 'INT. FERRY CAFÉTERIA - LATER');
  S.push(sc4,
    P('action', 'The television is off. Aune sings along to a radio only she can hear.'),
    P('character', 'AUNE'), P('paren', '(singing, under her breath)'), P('lyrics', 'Row me over, row me home,\nleave the lantern on.'),
    P('action', 'Margit’s coffee has gone cold. Teo sets the recorder between them and presses RECORD. The red light. The hum.'),
    P('action', 'They sit inside the quiet together. Thirty seconds. A minute.'),
    P('action', 'Margit’s lips part.'),
    P('character', 'TEO'), P('dialogue', 'Wait. Not yet.'),
    P('action', 'He reaches across and switches the recorder off.'),
    P('character', 'TEO'), P('dialogue', 'Say it to someone who’ll answer.'));
  const sc5 = P('scene', 'EXT. PORT ELLERY HARBOUR - DAWN');
  S.push(sc5,
    P('outline', 'Margit on the quay. The horn. She says one sentence to Teo. Decide in Story → Decisions whether we hear it.'),
    P('transition', 'FADE OUT.'));
  p.script = S;

  /* ---------- cards, beats, timeline ---------- */
  syncCards(p);
  const beat = (name) => p.beats.items.find((b) => b.name === name);
  const card = (sc, fields) => Object.assign(cardForScene(p, sc.id), fields);
  card(sc1, { title: 'The last crossing', summary: 'Margit boards the season’s last ferry, unrecognised.', color: 'teal', status: 'revised', date: '2026-10-31', time: '22:40', beat: beat('Hook').id, chars: [margit.id] });
  card(sc2, { title: 'Please don’t stir', summary: 'Teo asks the silent stranger to be quieter. She obliges, too well.', color: 'orange', status: 'revised', date: '2026-10-31', time: '23:05', beat: beat('Want').id });
  card(sc3, { title: 'Twelve minutes', summary: 'Teo explains what he needs. Margit answers on paper. The captain counts down.', color: 'orange', status: 'draft', date: '2026-11-01', time: '00:20', beat: beat('Pressure').id });
  card(sc4, { title: 'Not yet', summary: 'In the shared quiet Margit almost speaks, and Teo stops the recording.', color: 'purple', status: 'draft', date: '2026-11-01', time: '01:10', beat: beat('Turn').id });
  card(sc5, { title: 'Port Ellery', summary: 'Dawn. One sentence, finally finished.', color: 'teal', status: 'outline', date: '2026-11-01', time: '06:40', beat: beat('Resonance').id, chars: [margit.id, teo.id] });
  p.cards.push({ id: uid('c'), pid: null, title: 'Her own silence, played back', summary: 'Teo plays Margit the recording of the two of them saying nothing. She hears herself for the first time in years.', color: 'purple', status: 'idea', chars: [margit.id, teo.id], date: '', time: '', flashback: false, beat: beat('Turn').id, notes: '', motifs: [] });
  beat('Hook').notes = 'The ferry as a birthday cake on black water. A woman who won’t speak.';
  beat('Want').notes = 'Teo wants silence; the one person who could give it to him is the one person he can’t stop talking to.';
  beat('Turn').notes = 'She is about to speak into his microphone. He stops her.';
  p.settings.startDate = '2026-10-31';
  p.settings.targetPages = 12;

  /* ---------- clips and title page ---------- */
  p.clips = [
    { id: k1, text: 'A retired radio host who has stopped speaking meets a sound recordist who is hunting for silence.', from: { noteId: p.notes[0].id, title: 'First spark' }, noteDate: p.notes[0].updated, at: day('2026-10-03T08:00'), to: { kind: 'story', field: 'premise' } },
    { id: k2, text: 'She has been holding the end of that sentence ever since. Nobody has asked for it.', from: { noteId: p.notes[1].id, title: 'Why she stopped' }, noteDate: p.notes[1].updated, at: day('2026-10-09T21:26'), to: { kind: 'character', id: margit.id, field: 'wound' } },
  ];
  margit.wound = 'She has been holding the end of that sentence ever since. Nobody has asked for it.';
  p.titlePage.fields = { title: 'Night Ferry', credit: 'Written by', author: 'A sample story', source: '', draft: 'Sample draft', date: '', contact: 'Made with Type Fool' };
  p.titlePage.fieldsParas = titleFromFields(p.titlePage.fields);
  p.created = day('2026-10-02T23:40');
  p.updated = Date.now();
  return p;
}
