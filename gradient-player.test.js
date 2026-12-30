// node --test gradient-player.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const { swatches, palette, contrast, mix, position, played, measure, listen, sections, blends, runsOut, melt, pulse, readLyrics, lineAt, readMix, songList, songOptions, queueCall, grip, playingFrom, hsv, readSettings } = require("./gradient-player.js");

const pixels = (...parts) => Uint8ClampedArray.from(parts.flatMap(([c, n]) => Array.from({ length: n }, () => [...c, 255]).flat()));
const WHITE = [255, 255, 255];

test("white text stays readable over any cover", () => {
  for (const c of [[255, 255, 255], [0, 0, 0], [255, 240, 0], [255, 0, 0], [0, 255, 255], [128, 128, 128]]) {
    const p = palette(swatches(pixels([c, 100])));
    for (const bg of [p.bg, p.bg2]) assert.ok(contrast(WHITE, mix(bg, WHITE, 0.2)) >= 6, `${c}`);
    for (const acc of [p.acc, p.acc2]) assert.ok(contrast(acc, mix(p.bg2, WHITE, 0.2)) >= 3, `${c}`);
  }
});
test("text and accents stay readable on every background", () => {
  for (const c of [[255, 255, 255], [255, 240, 0], [20, 20, 200]]) for (const back of ["blur", "colours", "dark"]) {
    const p = palette(swatches(pixels([c, 100])), back), over = back === "blur" ? mix(p.bg2, WHITE, 0.2) : p.bg2;
    assert.ok(contrast(WHITE, over) >= 6 && contrast(p.acc, over) >= 3, `${back} ${c}`);
  }
});
test("settings start at their defaults and ignore values that don't exist", () => {
  const defaults = { back: "both", bar: "live", marks: "on", lyrics: "on", heart: "off", wide: "off", visual: "glow", beat: "on" };
  for (const text of [null, "", "broken", "null", '{"bar":"zigzag","visual":"toString"}']) assert.deepEqual(readSettings(text), defaults);
  assert.deepEqual(readSettings('{"heart":"on","wide":"on","visual":"waves"}'), { ...defaults, heart: "on", wide: "on", visual: "waves" });
});
test("a two-colour cover gives two different accents, a grey one stays grey", () => {
  const two = palette(swatches(pixels([[230, 90, 60], 60], [[40, 90, 220], 40])));
  assert.ok(Math.abs(hsv(two.acc)[0] - hsv(two.acc2)[0]) > 0.1);
  const grey = palette(swatches(pixels([[90, 90, 90], 60], [[200, 200, 200], 40])));
  assert.ok(hsv(grey.acc)[1] < 0.05);
});
test("small bright details colour a plain cover, but not one that has a colour of its own", () => {
  assert.ok(hsv(palette(swatches(pixels([[250, 250, 250], 990], [[220, 30, 30], 5]))).acc)[1] > 0.3);
  assert.ok(Math.abs(hsv(palette(swatches(pixels([[60, 90, 160], 990], [[220, 30, 30], 5]))).acc)[0] - 0.61) < 0.05);
});
test("a cover with no visible pixels still gives colours", () => {
  assert.ok(palette(swatches(new Uint8ClampedArray(400))).acc.every(Number.isFinite));
});

const segment = (start, loud, pitches = Array(12).fill(1)) => ({ start, duration: 1, loudness_start: -40, loudness_max: loud, loudness_max_time: 0.1, pitches });
test("the waveform is tall where the song is loud", () => {
  const m = measure({ track: { duration: 100 }, segments: Array.from({ length: 100 }, (_, i) => segment(i, i < 50 ? -30 : -5)) });
  assert.ok(m.bars[20] < 0.2 && m.bars[100] > 0.9);
  assert.ok(m.bars.every((v) => v >= 0.07 && v <= 1.001));
});
test("the clock follows the song's own speed, and stops with it", () => {
  const state = { positionAsOfTimestamp: 7000, timestamp: 1000, duration: 193000 };
  assert.equal(position(state, 11000), 17000);
  assert.equal(position({ ...state, speed: 0.98 }, 101000), 105000);
  assert.equal(position({ ...state, speed: 1.02 }, 101000), 109000);
  for (const still of [{ isPaused: true }, { isBuffering: true }]) assert.equal(position({ ...state, ...still }, 11000), 7000);
  assert.equal(position(state, 999000), 193000);
  assert.equal(position({ timestamp: 0 }, 5), 5);
});
test("a song that Mix leaves early shows only the part that plays", () => {
  const sound = measure({ track: { duration: 200 }, segments: [segment(0, -5)] });
  assert.equal(played(sound, 180000), 0.9);
  assert.equal(played(sound, 200000), 1);
  assert.equal(played(sound, 200400), 1);
  assert.equal(played(sound, 0), 1);
});
test("a blend is marked at the start of the new song, and where the song before leaves early", () => {
  const song = (fades) => ({ name: "Song", metadata: Object.fromEntries(Object.entries(fades).map(([k, v]) => [`audio.${k}`, String(v)])) });
  const first = song({ fade_out_start_time: 100000, fade_out_duration: 5000 }), second = song({ fade_overlap: 5000, fade_in_start_time: 1000, fade_out_start_time: 200000 });
  const none = { into: null, out: null };
  assert.deepEqual(blends({ item: first, duration: 100000, nextItems: [{ uri: "spotify:delimiter" }, second] }), { into: null, out: [0.95, 1] });
  assert.deepEqual(blends({ item: first, duration: 100000, nextItems: [second], repeat: 2 }), none);
  assert.deepEqual(blends({ item: first, duration: 110000, nextItems: [second] }), none);
  assert.deepEqual(blends({ item: second, duration: 200000, nextItems: [] }, true), { into: [0.005, 0.03], out: null });
  assert.deepEqual(blends({ item: second, duration: 200000, nextItems: [] }, false), none);
  assert.deepEqual(blends({ item: song({}), duration: 100000, nextItems: [song({})] }, true), none);
  assert.deepEqual(blends({}, true), none);
});
test("covers and colours melt for as long as a blend still lasts, and for the usual time without one", () => {
  const at = (positionAsOfTimestamp, overlap = 7000) => ({ item: { metadata: { "audio.fade_overlap": String(overlap), "audio.fade_in_start_time": "4000" } }, duration: 200000, timestamp: 0, positionAsOfTimestamp });
  assert.equal(Math.round(melt(at(4000), true, 500)), 6500);
  assert.equal(melt(at(4000), false, 0), 2000);
  assert.equal(melt(at(10900), true, 0), 2000);
  assert.equal(melt(at(60000), true, 0), 2000);
  assert.equal(melt(at(4000, 60000), true, 0), 20000);
});
test("a song only counts as flowing into the next when it was at its end", () => {
  const at = (positionAsOfTimestamp, more) => runsOut({ item: {}, timestamp: 0, positionAsOfTimestamp, duration: 100000, ...more }, 500);
  assert.equal(at(98500), true);
  assert.equal(at(50000), false);
  assert.equal(at(99000, { isPaused: true }), false);
  assert.equal(runsOut(null, 0), false);
});
test("listening follows the loudness and notes at that moment", () => {
  const only = Array(12).fill(0); only[3] = 1;
  const m = measure({ track: { duration: 3 }, segments: [segment(0, -30), segment(1, -5, only), segment(2, -30)] });
  const at = (s) => [...listen(m, s, new Float32Array(12))];
  assert.ok(at(1.1)[3] > at(0.1)[3]); assert.ok(at(1.1)[3] > at(1.1)[4]);
  assert.ok(at(99).every((v) => v >= 0 && v <= 1));
});
test("section marks leave out the start, doubtful changes and near doubles", () => {
  const list = [[0, 1], [1, 0.9], [20, 0.6], [21, 0.9], [50, 0.1], [60, 0.49], [70, 0.5], [99, 1]].map(([start, confidence]) => ({ start, confidence }));
  assert.deepEqual(sections(list, 100), [0.21, 0.7]);
  assert.deepEqual(sections(undefined, 100), []);
});
test("the pulse jumps on each beat, most on the first of a bar, and stays soft when the rhythm is unclear", () => {
  const song = (confidence) => measure({ track: { duration: 10 }, segments: [segment(0, -5)], bars: [{ start: 1 }, { start: 3 }], beats: Array.from({ length: 8 }, (_, i) => ({ start: 1 + i / 2, confidence })) });
  const clear = song(0.8);
  assert.equal(pulse(clear, 0.5), 0);
  assert.ok(pulse(clear, 1.01) > 0.9 && pulse(clear, 1.45) < 0.1);
  assert.ok(pulse(clear, 1.51) > 0.5 && pulse(clear, 1.51) < pulse(clear, 3.01));
  assert.ok(pulse(song(0.05), 1.01) < 0.2);
  assert.equal(pulse(clear, 9), 0);
  assert.equal(pulse(measure({ segments: [segment(0, -5)] }), 0.5), 0);
});
const lyrics = (syncType, ...lines) => ({ lyrics: { syncType, providerDisplayName: "Someone", lines: lines.map(([at, words]) => ({ startTimeMs: String(at), words })) } });
test("each lyric line lasts until the next one", () => {
  const words = readLyrics(lyrics("LINE_SYNCED", [1000, "one"], [2000, ""], [3000, "two"], [4000, "♪"], [4500, ""]));
  assert.deepEqual(words.lines.map((x) => x.text), ["one", "♪", "two", "♪"]);
  assert.deepEqual([0, 999, 1000, 2500, 3999, 9000].map((ms) => lineAt(words, ms)), [-1, -1, 0, 1, 2, 3]);
});
test("lyrics without times are only read, and none gives none", () => {
  assert.equal(readLyrics(lyrics("UNSYNCED", [0, "one"], [0, "two"])).timed, false);
  for (const body of [undefined, {}, { code: 404 }, lyrics("LINE_SYNCED"), lyrics("LINE_SYNCED", [0, ""], [5, "♪"])]) assert.equal(readLyrics(body), null);
});
test("no analysis gives no waveform", () => {
  assert.equal(measure(null), null); assert.equal(measure({ segments: [] }), null);
});

const track = (n, album = "a", more = {}) => ({ uri: `spotify:track:${n}`, uid: `${n}`, name: `Song ${n}`, album: { uri: album }, provider: "context", ...more });
const album = (item, nextItems, more = {}) => ({ item, nextItems, context: { uri: "a", metadata: { playlist_number_of_tracks: "4" } }, ...more });
test("an album played from the start keeps its whole list as it goes on", () => {
  const albums = new Map();
  const first = songList(album(track(1), [track(2), track(3), track(4), track(9, "b", { provider: "autoplay" })]), albums);
  assert.deepEqual([first.album, first.items.length, first.at, first.missing], [true, 4, 0, undefined]);
  const later = songList(album(track(3), [track(4)]), albums);
  assert.deepEqual([later.items.length, later.at, later.missing], [4, 2, undefined]);
});
test("an album played from the middle numbers its tracks right and asks for the rest", () => {
  const l = songList(album(track(3), [track(4)]), new Map());
  assert.deepEqual([l.album, l.start, l.at, l.missing], [true, 2, 0, "a"]);
});
test("anything but a plain album starts at the current song", () => {
  const next = [track(2), track(3), track(4)];
  for (const more of [{ shuffle: true }, { context: { uri: "playlist" } }, { nextItems: [track(9, "c", { provider: "queue" }), ...next] }]) {
    const l = songList(album(track(1), next, more), new Map());
    assert.equal(l.album, false); assert.equal(l.at, 0); assert.equal(l.items[0].name, "Song 1");
  }
});

test("a song's menu offers only what works for it", () => {
  const song = (n, more = {}) => ({ ...track(n), artists: [{ name: "One", uri: "spotify:artist:x1" }, { name: "Two", uri: "spotify:artist:x2" }], album: { uri: "spotify:album:a1" }, ...more });
  const labels = (list, i) => songOptions(list, i).map((x) => x.label), pages = ["Go to One", "Go to Two", "Go to album"];
  const queue = { album: false, at: 0, items: [song(1), song(2), song(3)] };
  assert.deepEqual(labels(queue, 0), pages);
  assert.deepEqual(labels(queue, 1), ["Remove from queue", ...pages]);
  assert.deepEqual(labels(queue, 2), ["Play next", "Remove from queue", ...pages]);
  const tracks = { ...queue, album: true, at: 1 };
  assert.deepEqual(labels(tracks, 0), ["Play next", ...pages]);
  assert.deepEqual(labels(tracks, 1), pages);
  assert.deepEqual(labels({ album: false, at: 0, items: [{ uri: "spotify:local:x", name: "File", artists: [{ name: "One", uri: "" }], album: {} }] }, 0), []);
});
test("play next and remove only change the queue", () => {
  const items = [1, 2, 3].map((n) => ({ uri: `spotify:track:${n}`, uid: `u${n}` })), queue = { album: false, at: 0, items };
  assert.deepEqual(queueCall(queue, "next", items[2]), ["reorderQueue", [{ uri: "spotify:track:3", uid: "u3" }], { before: { uri: "spotify:track:2", uid: "u2" } }]);
  assert.deepEqual(queueCall({ ...queue, album: true }, "next", items[2]), ["addToQueue", [{ uri: "spotify:track:3", uid: null }]]);
  assert.deepEqual(queueCall(queue, "remove", items[1]), ["removeFromQueue", [{ uri: "spotify:track:2", uid: "u2" }]]);
});
test("the bar lets go after a click, even if the pointer moves on", () => {
  const sought = [], timers = [], hold = grip((to) => sought.push(to), (fn) => timers.push(fn));
  hold.move(5); assert.equal(hold.at, null); // only hovering
  hold.press(10); hold.move(20); assert.equal(hold.at, 20);
  hold.release(); hold.move(90); assert.equal(hold.at, 20);
  timers.shift()(); assert.equal(hold.at, null);
  hold.move(95); hold.release(); assert.equal(hold.at, null);
  hold.press(30); hold.release(); hold.press(40); timers.shift()(); assert.equal(hold.at, 40); // pressed again meanwhile
  hold.cancel(); assert.equal(hold.at, null);
  assert.deepEqual(sought, [20, 30]);
});
test("the playlist is named and linked, and left out where it says nothing new", () => {
  const from = (uri, more = {}, name = "") => playingFrom({ item: { album: { uri: "spotify:album:a1" }, ...more }, context: { uri, metadata: { context_description: "Old name" } } }, name);
  assert.deepEqual(from("spotify:playlist:p1", {}, "New name"), { name: "New name", path: "/playlist/p1" });
  assert.deepEqual(from("spotify:user:username:playlist:p1"), { name: "Old name", path: "/playlist/p1" });
  assert.deepEqual(from("spotify:artist:x1"), { name: "Old name", path: "/artist/x1" });
  assert.deepEqual(from("spotify:search:words"), { name: "Old name", path: null });
  assert.deepEqual(from("spotify:station:track:t1", { metadata: { station_title: "Song Radio" } }), { name: "Song Radio", path: null });
  for (const uri of ["spotify:user:username:collection", "spotify:collection:tracks"]) assert.equal(from(uri).path, "/collection/tracks");
  assert.equal(playingFrom({ item: {}, context: { uri: "spotify:user:username:collection" } }).name, "Liked Songs");
  assert.equal(from("spotify:album:a1"), null);
  assert.equal(from("spotify:playlist:p1", { provider: "queue" }), null);
  assert.equal(from("spotify:playlist:p1", { provider: "autoplay" }), null);
  assert.equal(playingFrom({ item: {} }), null);
  assert.equal(playingFrom({ item: {}, context: { uri: "spotify:playlist:p1" } }), null);
});

test("Mix is read for each kind of playlist, and is off the table elsewhere", () => {
  const meta = (more, attributes = {}, ...signals) => ({ isOwnedBySelf: false, canMixPlaylist: false, formatListData: { attributes }, availableSignals: signals.map((name) => ({ name })), ...more });
  const mine = { isOwnedBySelf: true, canMixPlaylist: true };
  assert.deepEqual(readMix(meta(mine, { mix: "true" }, "mix-state")), { how: "owner", on: true });
  assert.deepEqual(readMix(meta(mine)), { how: "owner", on: false });
  assert.deepEqual(readMix(meta({}, { mix: "true" }, "mix-opt-out")), { how: "guest", on: true });
  assert.deepEqual(readMix(meta({}, {}, "mix-remove-opt-out")), { how: "guest", on: false });
  assert.deepEqual(readMix(meta({}, { "mix-type": "only-auto" }, "mix-auto-toggle-off", "mix-auto-reorder-off")), { how: "auto", on: true });
  assert.deepEqual(readMix(meta({})), { how: "auto", on: false });
  assert.equal(readMix(meta({}, { is_video_first: "true" })), null);
  assert.equal(readMix(meta({ isOwnedBySelf: true })), null);
  assert.equal(readMix(undefined), null);
});
