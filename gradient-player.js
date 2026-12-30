// NAME: Gradient Player
// AUTHOR: okiseme
// VERSION: 1.0.3
// DESCRIPTION: A full-window player with the whole album cover, its colors, a waveform and the queue.
// Icons: Phosphor 2.1.1 (MIT), and Spotify's own for lyrics and Mix. Font: Figtree (OFL).

(() => {
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  const WHITE = [255, 255, 255];
  const BLACK = [0, 0, 0];

  // ---- Colours from the cover ----
  function hsv([r, g, b]) {
    const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
    let h = 0;
    if (d) h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [h / 6, max ? d / max : 0, max / 255];
  }
  function rgb(h, s, v) {
    const f = (n) => { const k = (n + h * 6) % 6; return 255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))); };
    return [f(5), f(3), f(1)];
  }
  function luminance(c) {
    const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  function contrast(a, b) {
    const x = luminance(a), y = luminance(b);
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  }
  const vivid = (c) => { const [, s, v] = hsv(c); return s * v; };
  const apart = (a, b) => { const d = Math.abs(hsv(a)[0] - hsv(b)[0]); return Math.min(d, 1 - d) * 2; };

  // The cover's main colours, most common first, and the one that stands out most.
  function swatches(data) {
    const cells = new Map();
    let total = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 128) continue;
      const key = (data[i] >> 4 << 8) | (data[i + 1] >> 4 << 4) | (data[i + 2] >> 4);
      const cell = cells.get(key) ?? [0, 0, 0, 0];
      cell[0] += data[i]; cell[1] += data[i + 1]; cell[2] += data[i + 2]; cell[3]++;
      cells.set(key, cell); total++;
    }
    const groups = [];
    for (const [r, g, b, n] of [...cells.values()].sort((a, b) => b[3] - a[3])) {
      const c = [r / n, g / n, b / n];
      const near = groups.find((o) => Math.hypot(o.c[0] - c[0], o.c[1] - c[1], o.c[2] - c[2]) < 52);
      if (near) near.n += n; else groups.push({ c, n });
    }
    groups.sort((a, b) => b.n - a.n);
    if (!groups.length) return { art: [[30, 32, 42]], accent: [160, 165, 180] };
    const notable = groups.filter((o) => o.n / total >= 0.008);
    const pool = notable.length ? notable : groups;
    const score = (o) => vivid(o.c) * (0.35 + Math.sqrt(o.n / total));
    const strongest = (from) => from.reduce((a, b) => (score(b) > score(a) ? b : a)).c;
    let accent = strongest(pool);
    if (vivid(accent) < 0.15) accent = strongest([...pool, ...groups.filter((o) => o.n / total >= 0.002)]); // small bright details on a plain cover
    return { art: pool.slice(0, 4).map((o) => o.c), accent };
  }

  const GLOW = 0.2; // how much of the blurred cover shows through
  function palette({ art, accent }, back = "both") {
    const glass = back === "both" || back === "blur", blend = back === "both" || back === "colours";
    const first = art.reduce((best, c, i) => { const v = vivid(c) + (i ? 0 : 0.12); return v > best.v ? { c, v } : best; }, { c: art[0], v: -1 }).c;
    const second = (from) => [...art, accent].reduce((best, c) => { const v = vivid(c) * apart(c, from); return v > best.v ? { c, v } : best; }, { c: from, v: 0.03 }).c;
    const ground = (from, value, ratio) => {
      const [h, s] = hsv(from);
      let c = rgb(h, Math.min(s, 0.7), value);
      for (let i = 0; i < 12 && contrast(WHITE, c) < ratio; i++) c = mix(c, BLACK, 0.1);
      for (let i = 0; glass && i < 20 && contrast(WHITE, mix(c, WHITE, GLOW)) < 6.5; i++) c = mix(c, BLACK, 0.12);
      return c;
    };
    const bg = back === "dark" ? [12, 13, 18] : ground(first, 0.19, 14);
    const bg2 = blend ? ground(second(first), glass ? 0.24 : 0.3, glass ? 13 : 11) : bg;
    const under = glass ? mix(bg2, WHITE, GLOW) : bg2, ratio = glass ? 3.2 : blend ? 4.5 : 6;
    const lift = (from) => {
      const [h, s, v] = hsv(from);
      let c = rgb(h, Math.min(s, 0.75), Math.max(v, 0.85));
      for (let i = 0; i < 16 && contrast(c, under) < ratio; i++) c = mix(c, WHITE, 0.12);
      return c;
    };
    const acc = lift(accent), other = second(accent);
    return { bg, bg2, acc, acc2: apart(other, accent) > 0.12 ? lift(other) : mix(acc, WHITE, 0.6) };
  }

  // ---- Loudness from Spotify's analysis of the song ----
  const BARS = 128;
  const amp = (db) => 10 ** (db / 20);
  // Where the song is, as Spotify counts it: Mix plays songs a little faster or slower to match their beats.
  function position(state, now) {
    const at = state.positionAsOfTimestamp ?? 0;
    return state.isPaused || state.isBuffering ? at : Math.min(at + (now - state.timestamp) * (state.speed ?? 1), state.duration ?? Infinity);
  }
  // How much of the song gets played: Mix leaves it early for the next one.
  const played = (sound, duration) => (duration > 0 ? clamp(duration / 1000 / sound.length, 0.01, 1) : 1);
  // The parts of the seek bar where songs blend, as shares of it. Spotify moves on to the next song as a blend starts, so the
  // blend itself plays early in the new song, and the song before only ends sooner. `flowed` says the song before ran into
  // this one: Spotify names a blend for songs that were started by hand too.
  function blends(state, flowed) {
    const now = state.item?.metadata ?? {}, next = state.nextItems?.find((x) => x?.name)?.metadata, length = state.duration, ms = (meta, key) => Number(meta?.[`audio.${key}`]) || 0;
    const share = (from, time) => [clamp(from / length, 0, 1), clamp((from + time) / length, 0, 1)];
    if (!(length > 0)) return { into: null, out: null };
    const came = flowed ? ms(now, "fade_overlap") : 0, goes = state.repeat === 2 || Math.abs(ms(now, "fade_out_start_time") - length) > 1000 ? 0 : ms(next, "fade_overlap");
    return { into: came ? share(ms(now, "fade_in_start_time"), came) : null, out: goes ? share(length - goes, goes) : null };
  }
  // Whether the song was playing its last moments, so the one after it wasn't picked by hand.
  const runsOut = (state, now) => !!state?.item && !state.isPaused && state.duration - position(state, now) < 1500;
  // How long, in ms, the cover and colours take to change with the song: as long as a blend still lasts, or the usual time,
  // which is the Plexamp skin's too.
  const CHANGE = 2000;
  function melt(state, flowed, now) {
    const { into } = blends(state, flowed), left = into ? into[1] * state.duration - position(state, now) : 0;
    return clamp(left, CHANGE, 20000);
  }
  function measure(analysis) {
    const segments = analysis?.segments;
    if (!segments?.length) return null;
    const n = segments.length, last = segments[n - 1];
    const length = analysis.track?.duration || last.start + last.duration;
    const out = { start: new Float32Array(n), from: new Float32Array(n), peak: new Float32Array(n), at: new Float32Array(n), end: new Float32Array(n), notes: new Float32Array(n * 12), bars: new Float32Array(BARS), top: 0.001, length };
    const sum = new Float32Array(BARS), weight = new Float32Array(BARS);
    segments.forEach((s, i) => {
      out.start[i] = s.start; out.from[i] = amp(s.loudness_start); out.peak[i] = amp(s.loudness_max); out.at[i] = s.loudness_max_time;
      out.end[i] = amp(segments[i + 1]?.loudness_start ?? -60);
      out.top = Math.max(out.top, out.peak[i]);
      for (let k = 0; k < 12; k++) out.notes[i * 12 + k] = s.pitches?.[k] ?? 0.5;
      const a = s.start / length * BARS, b = (s.start + s.duration) / length * BARS;
      for (let k = Math.max(0, Math.floor(a)); k < Math.min(BARS, Math.ceil(b)); k++) {
        const w = Math.min(b, k + 1) - Math.max(a, k);
        if (w > 0) { sum[k] += out.peak[i] * w; weight[k] += w; }
      }
    });
    const v = Array.from(sum, (s, k) => (weight[k] ? s / weight[k] : 0));
    const lo = Math.min(...v) * 0.8, hi = Math.max(...v);
    v.forEach((x, k) => { out.bars[k] = 0.08 + 0.92 * clamp((x - lo) / Math.max(hi - lo, 0.02), 0, 1) ** 1.25; });
    out.marks = sections(analysis.sections, length);
    const beats = analysis.beats ?? [], strong = new Set((analysis.bars ?? []).map((b) => b.start.toFixed(2)));
    out.beat = Float32Array.from(beats, (b) => b.start);
    out.force = Float32Array.from(beats, (b, i) => { // how sure the analysis is around here, more on the first beat of a bar
      const near = beats.slice(Math.max(0, i - 4), i + 5);
      return clamp(near.reduce((sum, x) => sum + x.confidence, 0) / near.length / 0.4, 0, 1) * (strong.has(b.start.toFixed(2)) ? 1 : 0.65);
    });
    return out;
  }
  // Where the song changes section, 0 to 1, without doubtful changes or ones too close together to tell apart.
  function sections(list, length) {
    const kept = [];
    for (const { start, confidence } of [...(list ?? [])].sort((a, b) => b.confidence - a.confidence)) {
      const at = start / length;
      if (confidence >= 0.5 && at > 0.02 && at < 0.98 && kept.every((x) => Math.abs(x - at) > 0.025)) kept.push(at);
    }
    return kept.sort((a, b) => a - b);
  }
  function latest(starts, seconds) { // index of the last one that has started
    let lo = 0, hi = starts.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= seconds) lo = mid; else hi = mid - 1; }
    return lo;
  }
  // Jumps up on each beat and falls away before the next, 0 to 1.
  function pulse(m, seconds) {
    const i = latest(m.beat, seconds), since = seconds - m.beat[i];
    return since >= 0 && since < 2 ? m.force[i] * Math.exp(-since / 0.16) : 0;
  }
  // How loud each of the twelve notes is at a moment, 0 to 1.
  function listen(m, seconds, into) {
    const lo = latest(m.start, seconds), next = m.start[lo + 1] ?? m.start[lo] + 0.3, t = seconds - m.start[lo], at = Math.max(m.at[lo], 0.005);
    const level = (t < at ? m.from[lo] + (m.peak[lo] - m.from[lo]) * clamp(t / at, 0, 1)
      : m.peak[lo] + (m.end[lo] - m.peak[lo]) * clamp((t - at) / Math.max(next - m.start[lo] - at, 0.01), 0, 1)) / m.top;
    for (let k = 0; k < 12; k++) into[k] = clamp(level * (0.45 + 0.55 * m.notes[lo * 12 + k]), 0, 1);
    return into;
  }

  // ---- Spotify's lyrics ----
  function readLyrics(body) {
    const lines = (body?.lyrics?.lines ?? []).map((x) => ({ at: Number(x.startTimeMs) || 0, text: x.words?.trim() || "♪" }));
    while (lines.at(-1)?.text === "♪" && lines.at(-2)?.text === "♪") lines.pop();
    if (!lines.some((x) => x.text !== "♪")) return null;
    return { timed: body.lyrics.syncType === "LINE_SYNCED", lines, start: lines.map((x) => x.at), by: body.lyrics.providerDisplayName ?? "" };
  }
  const lineAt = (words, ms) => (ms < words.start[0] ? -1 : latest(words.start, ms)); // -1 before the first line

  // Spotify's Mix belongs to a playlist and is switched in one of three ways: on a playlist you can edit it is saved for
  // everyone, one its owner mixed can only be left or rejoined, and any other is mixed just for you. Null: no Mix here.
  function readMix(meta) {
    if (!meta) return null;
    const about = meta.formatListData?.attributes ?? {}, has = (...names) => (meta.availableSignals ?? []).some((x) => names.includes(x.name));
    if (meta.canMixPlaylist) return { how: "owner", on: about.mix === "true" };
    if (meta.isOwnedBySelf) return null;
    if (has("mix-opt-out", "mix-remove-opt-out")) return { how: "guest", on: about.mix === "true" };
    if (has("mix-auto-toggle-off")) return { how: "auto", on: true };
    return about.mix === "true" || about.is_video_first === "true" ? null : { how: "auto", on: false };
  }

  const songId = (x) => x?.uid || x?.uri;
  // An album shows its whole track list; anything else starts at the song playing. The player only knows the songs still to
  // come, so `albums` holds the lists read in full; `missing` names one that isn't there yet.
  function songList(state, albums) {
    const now = state.item, next = (state.nextItems ?? []).filter((x) => x?.uri && x.name && !x.uri.startsWith("spotify:delimiter"));
    const home = now.album?.uri, queue = { album: false, items: [now, ...next], at: 0, start: 0 };
    if (!home || state.context?.uri !== home || state.shuffle || now.provider === "autoplay" || next.some((x) => x.provider === "queue")) return queue;
    const left = [now, ...next.filter((x) => x.album?.uri === home && x.provider !== "autoplay")];
    const total = Number(state.context.metadata?.playlist_number_of_tracks) || left.length;
    if (left.length === total) albums.set(home, left);
    const all = albums.get(home);
    if (all) {
      const at = all.findIndex((x) => songId(x) === songId(now));
      const found = at < 0 ? all.findIndex((x) => x.uri === now.uri) : at;
      return found < 0 || all.length < 3 ? queue : { album: true, items: all, at: found, start: 0 };
    }
    return total < 3 ? queue : { album: true, items: left, at: 0, start: Math.max(0, total - left.length), missing: home };
  }

  // The menu of a song in the list. An album is listed whole, so nothing can be removed there.
  function songOptions({ album, items, at }, i) {
    const item = items[i], options = [];
    if (i !== at && (album || i > at + 1)) options.push({ act: "next", label: "Play next" });
    if (!album && i > at) options.push({ act: "remove", label: "Remove from queue" });
    for (const { name, uri } of (item.artists ?? []).slice(0, 5)) if (uri?.startsWith("spotify:artist:")) options.push({ act: "open", label: `Go to ${name}`, uri });
    if (item.album?.uri?.startsWith("spotify:album:")) options.push({ act: "open", label: "Go to album", uri: item.album.uri });
    return options;
  }
  // Where the bar is held. The spot stays for a moment after letting go, until Spotify reports the new position.
  function grip(seek, later = setTimeout) {
    let at = null, held = false;
    return {
      get at() { return at; },
      press(to) { held = true; at = to; },
      move(to) { if (held) at = to; },
      cancel() { held = false; at = null; },
      release() {
        if (!held) return;
        held = false; seek(at);
        later(() => { if (!held) at = null; }, 250);
      }
    };
  }
  // Spotify's playAsNextInQueue starts the song at once, so it is not used. An album is only listed while nothing is queued.
  function queueCall({ album, items, at }, act, item) {
    const id = ({ uri, uid }) => ({ uri, uid: uid ?? null });
    if (act === "remove") return ["removeFromQueue", [id(item)]];
    return album ? ["addToQueue", [{ uri: item.uri, uid: null }]] : ["reorderQueue", [id(item)], { before: id(items[at + 1]) }];
  }
  // What the song plays from, named and linked as Spotify does it. Nothing for songs from the queue or autoplay, or where the album line already says it.
  function playingFrom({ item, context }, name) {
    const uri = context?.uri ?? "", station = [item.metadata?.station_title, item.metadata?.station_subtitle].filter(Boolean).join(" • ");
    if (!uri || uri === item.album?.uri || item.provider === "queue" || item.provider === "autoplay") return null;
    if (/^spotify:(user:[^:]+:)?collection(:tracks)?$/.test(uri)) return { name: context.metadata?.context_description || "Liked Songs", path: "/collection/tracks" };
    if (station) return { name: station, path: null };
    const [, kind, id] = /(?:^spotify|^spotify:user:[^:]+):(playlist|album|artist|show):(\w+)$/.exec(uri) ?? [];
    const title = name || context.metadata?.context_description;
    return title ? { name: title, path: kind ? `/${kind}/${id}` : null } : null;
  }

  const MIXABLE = 235; // the number Spotify files "may this playlist be mixed" under
  const SETTINGS = [
    { key: "back", label: "Background", options: { both: "Blur and colors", blur: "Blur", colours: "Colors", dark: "Dark" } },
    { key: "bar", label: "Seek bar", options: { live: "Live bars", bars: "Bars", wave: "Wave", line: "Line" } },
    { key: "marks", label: "Section marks", options: { on: "Shown", off: "Hidden" } },
    { key: "lyrics", label: "Lyrics", options: { on: "Shown", off: "Hidden" } },
    { key: "heart", label: "Heart", options: { off: "Hidden", on: "Shown" } },
    { key: "wide", label: "Full-width volume", options: { off: "Off", on: "On" } },
    { key: "visual", label: "Visualizer", group: "Minimal mode (click the cover)", options: { glow: "Glow", waves: "Waves", standing: "Standing bars", centred: "Centered bars", off: "Off" } },
    { key: "beat", label: "Beat pulse", options: { on: "On", off: "Off" } }
  ];
  // The first option of each is the default, also for a saved value that no longer exists.
  function readSettings(text) {
    let saved = {};
    try { saved = JSON.parse(text) ?? {}; } catch { /* nothing saved yet */ }
    return Object.fromEntries(SETTINGS.map(({ key, options }) => [key, Object.hasOwn(options, saved[key]) ? saved[key] : Object.keys(options)[0]]));
  }

  if (typeof module !== "undefined") { module.exports = { readSettings, swatches, palette, contrast, mix, position, played, measure, listen, sections, blends, runsOut, melt, pulse, readLyrics, lineAt, readMix, songList, songOptions, queueCall, grip, playingFrom, hsv, rgb }; return; }

  // ---- The view ----
  const P = {
    play: "M240,128a15.74,15.74,0,0,1-7.6,13.51L88.32,229.65a16,16,0,0,1-16.2.3A15.86,15.86,0,0,1,64,216.13V39.87a15.86,15.86,0,0,1,8.12-13.82,16,16,0,0,1,16.2.3L232.4,114.49A15.74,15.74,0,0,1,240,128Z",
    pause: "M216,48V208a16,16,0,0,1-16,16H160a16,16,0,0,1-16-16V48a16,16,0,0,1,16-16h40A16,16,0,0,1,216,48ZM96,32H56A16,16,0,0,0,40,48V208a16,16,0,0,0,16,16H96a16,16,0,0,0,16-16V48A16,16,0,0,0,96,32Z",
    prev: "M208,47.88V208.12a16,16,0,0,1-24.43,13.43L64,146.77V216a8,8,0,0,1-16,0V40a8,8,0,0,1,16,0v69.23L183.57,34.45A15.95,15.95,0,0,1,208,47.88Z",
    next: "M208,40V216a8,8,0,0,1-16,0V146.77L72.43,221.55A15.95,15.95,0,0,1,48,208.12V47.88A15.95,15.95,0,0,1,72.43,34.45L192,109.23V40a8,8,0,0,1,16,0Z",
    shuffle: "M240.49,175.51a12,12,0,0,1,0,17l-24,24a12,12,0,0,1-17-17L203,196h-2.09a76.17,76.17,0,0,1-61.85-31.83L97.38,105.78A52.1,52.1,0,0,0,55.06,84H32a12,12,0,0,1,0-24H55.06a76.17,76.17,0,0,1,61.85,31.83l41.71,58.39A52.1,52.1,0,0,0,200.94,172H203l-3.52-3.51a12,12,0,0,1,17-17Zm-95.62-72.62a12,12,0,0,0,16.93-1.13A52,52,0,0,1,200.94,84H203l-3.52,3.51a12,12,0,0,0,17,17l24-24a12,12,0,0,0,0-17l-24-24a12,12,0,0,0-17,17L203,60h-2.09a76,76,0,0,0-57.2,26A12,12,0,0,0,144.87,102.89Zm-33.74,50.22a12,12,0,0,0-16.93,1.13A52,52,0,0,1,55.06,172H32a12,12,0,0,0,0,24H55.06a76,76,0,0,0,57.2-26A12,12,0,0,0,111.13,153.11Z",
    repeat: "M20,128A76.08,76.08,0,0,1,96,52h99l-3.52-3.51a12,12,0,1,1,17-17l24,24a12,12,0,0,1,0,17l-24,24a12,12,0,0,1-17-17L195,76H96a52.06,52.06,0,0,0-52,52,12,12,0,0,1-24,0Zm204-12a12,12,0,0,0-12,12,52.06,52.06,0,0,1-52,52H61l3.52-3.51a12,12,0,1,0-17-17l-24,24a12,12,0,0,0,0,17l24,24a12,12,0,1,0,17-17L61,204h99a76.08,76.08,0,0,0,76-76A12,12,0,0,0,224,116Z",
    one: "M20,128A76.08,76.08,0,0,1,96,52h99l-3.52-3.51a12,12,0,1,1,17-17l24,24a12,12,0,0,1,0,17l-24,24a12,12,0,0,1-17-17L195,76H96a52.06,52.06,0,0,0-52,52,12,12,0,0,1-24,0Zm204-12a12,12,0,0,0-12,12,52.06,52.06,0,0,1-52,52H61l3.52-3.51a12,12,0,1,0-17-17l-24,24a12,12,0,0,0,0,17l24,24a12,12,0,1,0,17-17L61,204h99a76.08,76.08,0,0,0,76-76A12,12,0,0,0,224,116Zm-88,48a12,12,0,0,0,12-12V104a12,12,0,0,0-17.36-10.74l-16,8a12,12,0,0,0,9.36,22V152A12,12,0,0,0,136,164Z",
    volume: "M160,32.25V223.69a8.29,8.29,0,0,1-3.91,7.18,8,8,0,0,1-9-.56l-65.57-51A4,4,0,0,1,80,176.16V79.84a4,4,0,0,1,1.55-3.15l65.57-51a8,8,0,0,1,10,.16A8.27,8.27,0,0,1,160,32.25ZM60,80H32A16,16,0,0,0,16,96v64a16,16,0,0,0,16,16H60a4,4,0,0,0,4-4V84A4,4,0,0,0,60,80Zm126.77,20.84a8,8,0,0,0-.72,11.3,24,24,0,0,1,0,31.72,8,8,0,1,0,12,10.58,40,40,0,0,0,0-52.88A8,8,0,0,0,186.74,100.84Zm40.89-26.17a8,8,0,1,0-11.92,10.66,64,64,0,0,1,0,85.34,8,8,0,1,0,11.92,10.66,80,80,0,0,0,0-106.66Z",
    muted: "M245.66,146.34a8,8,0,0,1-11.32,11.32L216,139.31l-18.34,18.35a8,8,0,0,1-11.32-11.32L204.69,128l-18.35-18.34a8,8,0,0,1,11.32-11.32L216,116.69l18.34-18.35a8,8,0,0,1,11.32,11.32L227.31,128ZM60,80H32A16,16,0,0,0,16,96v64a16,16,0,0,0,16,16H60a4,4,0,0,0,4-4V84A4,4,0,0,0,60,80Zm97.15-54.15a8,8,0,0,0-10-.16l-65.57,51A4,4,0,0,0,80,79.84v96.32a4,4,0,0,0,1.55,3.15l65.57,51a8,8,0,0,0,9,.56,8.29,8.29,0,0,0,3.91-7.18V32.25A8.27,8.27,0,0,0,157.12,25.85Z",
    close: "M216.49,104.49l-80,80a12,12,0,0,1-17,0l-80-80a12,12,0,0,1,17-17L128,159l71.51-71.52a12,12,0,0,1,17,17Z",
    heart: "M178,40c-20.65,0-38.73,8.88-50,23.89C116.73,48.88,98.65,40,78,40a62.07,62.07,0,0,0-62,62c0,70,103.79,126.66,108.21,129a8,8,0,0,0,7.58,0C136.21,228.66,240,172,240,102A62.07,62.07,0,0,0,178,40ZM128,214.8C109.74,204.16,32,155.69,32,102A46.06,46.06,0,0,1,78,56c19.45,0,35.78,10.36,42.6,27a8,8,0,0,0,14.8,0c6.82-16.67,23.15-27,42.6-27a46.06,46.06,0,0,1,46,46C224,155.61,146.24,204.15,128,214.8Z",
    saved: "M240,102c0,70-103.79,126.66-108.21,129a8,8,0,0,1-7.58,0C119.79,228.66,16,172,16,102A62.07,62.07,0,0,1,78,40c20.65,0,38.73,8.88,50,23.89C139.27,48.88,157.35,40,178,40A62.07,62.07,0,0,1,240,102Z",
    devices: "M224,72H208V64a24,24,0,0,0-24-24H40A24,24,0,0,0,16,64v96a24,24,0,0,0,24,24H152v8a24,24,0,0,0,24,24h48a24,24,0,0,0,24-24V96A24,24,0,0,0,224,72Zm8,120a8,8,0,0,1-8,8H176a8,8,0,0,1-8-8V96a8,8,0,0,1,8-8h48a8,8,0,0,1,8,8Zm-96,16a8,8,0,0,1-8,8H88a8,8,0,0,1,0-16h40A8,8,0,0,1,136,208Zm80-96a8,8,0,0,1-8,8H192a8,8,0,0,1,0-16h16A8,8,0,0,1,216,112Z",
    whole: "M220,48V88a12,12,0,0,1-24,0V60H168a12,12,0,0,1,0-24h40A12,12,0,0,1,220,48ZM88,196H60V168a12,12,0,0,0-24,0v40a12,12,0,0,0,12,12H88a12,12,0,0,0,0-24Zm120-40a12,12,0,0,0-12,12v28H168a12,12,0,0,0,0,24h40a12,12,0,0,0,12-12V168A12,12,0,0,0,208,156ZM88,36H48A12,12,0,0,0,36,48V88a12,12,0,0,0,24,0V60H88a12,12,0,0,0,0-24Z",
    unwhole: "M148,96V48a12,12,0,0,1,24,0V84h36a12,12,0,0,1,0,24H160A12,12,0,0,1,148,96ZM96,148H48a12,12,0,0,0,0,24H84v36a12,12,0,0,0,24,0V160A12,12,0,0,0,96,148Zm112,0H160a12,12,0,0,0-12,12v48a12,12,0,0,0,24,0V172h36a12,12,0,0,0,0-24ZM96,36A12,12,0,0,0,84,48V84H48a12,12,0,0,0,0,24H96a12,12,0,0,0,12-12V48A12,12,0,0,0,96,36Z",
    check: "M232.49,80.49l-128,128a12,12,0,0,1-17,0l-56-56a12,12,0,1,1,17-17L96,183,215.51,63.51a12,12,0,0,1,17,17Z",
    more: "M144,128a16,16,0,1,1-16-16A16,16,0,0,1,144,128ZM60,112a16,16,0,1,0,16,16A16,16,0,0,0,60,112Zm136,0a16,16,0,1,0,16,16A16,16,0,0,0,196,112Z",
    note: "M212.92,17.71a7.89,7.89,0,0,0-6.86-1.46l-128,32A8,8,0,0,0,72,56V166.1A36,36,0,1,0,88,196V102.25l112-28V134.1A36,36,0,1,0,216,164V24A8,8,0,0,0,212.92,17.71Z",
    waveform: "M60,96v64a12,12,0,0,1-24,0V96a12,12,0,0,1,24,0ZM88,20A12,12,0,0,0,76,32V224a12,12,0,0,0,24,0V32A12,12,0,0,0,88,20Zm40,32a12,12,0,0,0-12,12V192a12,12,0,0,0,24,0V64A12,12,0,0,0,128,52Zm40,32a12,12,0,0,0-12,12v64a12,12,0,0,0,24,0V96A12,12,0,0,0,168,84Zm40-16a12,12,0,0,0-12,12v96a12,12,0,0,0,24,0V80A12,12,0,0,0,208,68Z"
  };
  const icon = (name, size) => `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 256 256" fill="currentColor"><path d="${P[name]}"/></svg>`;
  // Spotify's own Mix icon
  const blendIcon = `<svg aria-hidden="true" width="18" height="18" viewBox="0 0 16 16" fill="currentColor"><path d="M1.25 9a.5.5 0 0 1 .5-.5H3.5V.75a.75.75 0 0 1 1.5 0V8.5h1.75a.5.5 0 0 1 .5.5v1.5a.5.5 0 0 1-.5.5h-5a.5.5 0 0 1-.5-.5zm7.5-4a.5.5 0 0 1 .5-.5H11V.75a.75.75 0 0 1 1.5 0V4.5h1.75a.5.5 0 0 1 .5.5v1.5a.5.5 0 0 1-.5.5h-5a.5.5 0 0 1-.5-.5zM3.5 12.5v2.75a.75.75 0 0 0 1.5 0V12.5zm7.5 2.75V8.5h1.5v6.75a.75.75 0 0 1-1.5 0"/></svg>`;
  const button = (act, label, inner, cls = "") => `<button type="button" class="g-key ${cls}" data-act="${act}" aria-label="${label}">${inner}</button>`;
  const play = (size) => button("toggle", "Play or pause", `<span class="g-if-playing">${icon("pause", size)}</span><span class="g-if-paused">${icon("play", size)}</span>`, "g-play");
  const seekBar = `<div class="g-seek" role="slider" tabindex="0" aria-label="Seek" aria-valuemin="0"><canvas></canvas></div>`;
  const slider = `<input type="range" class="g-volume" aria-label="Volume" min="0" max="1" step="0.01">`;
  const card = (act, label) => `<button type="button" class="g-card" data-act="${act}"><span class="g-thumb"></span><span class="g-words"><span class="g-label">${label}</span><span class="g-name"></span><span class="g-by"></span></span></button>`;
  const options = SETTINGS.map(({ key, label, group, options: o }) => `${group ? `<h2>${group}</h2>` : ""}<label><span>${label}</span><select data-set="${key}">${Object.entries(o).map(([v, t]) => `<option value="${v}">${t}</option>`).join("")}</select></label>`).join("");
  const HTML = `
    <div class="g-drag"></div><div class="g-back"></div><canvas class="g-glow" width="96" height="96"></canvas>
    <div class="g-side"><button type="button" class="g-cover" data-act="minimal" aria-label="Minimal mode"></button></div>
    <div class="g-panel">
      <section class="g-full">
        <div class="g-head"><div class="g-words"><button type="button" class="g-title g-line" data-act="album"><span></span></button><button type="button" class="g-artist g-line" data-act="artist"><span></span></button><button type="button" class="g-album g-line" data-act="album"><span></span></button></div>${button("whole", "Full screen", `<span class="g-to-whole">${icon("whole", 20)}</span><span class="g-from-whole">${icon("unwhole", 20)}</span>`)}${button("close", "Close", icon("close", 22), "g-close")}</div>
        ${seekBar}
        <div class="g-times"><span class="g-time"></span><span class="g-quality"><i></i>Lossless</span><span class="g-length"></span></div>
        <div class="g-transport">${button("shuffle", "Shuffle", icon("shuffle", 18), "g-mode")}${button("prev", "Previous", icon("prev", 21))}${play(22)}${button("next", "Next", icon("next", 21))}${button("repeat", "Repeat", `<span class="g-all">${icon("repeat", 18)}</span><span class="g-one">${icon("one", 18)}</span>`, "g-mode")}</div>
        <div class="g-tools">${button("mute", "Mute", `<span class="g-loud">${icon("volume", 18)}</span><span class="g-silent">${icon("muted", 18)}</span>`)}${slider}${button("mix", "Mix", blendIcon, "g-mode g-mix")}${button("save", "Save to Liked Songs", `<span class="g-unsaved">${icon("heart", 18)}</span><span class="g-saved">${icon("saved", 18)}</span>`, "g-heart")}${button("devices", "Devices", icon("devices", 18))}${button("settings", "Settings", icon("more", 20), "g-last")}<div class="g-pop g-devices" hidden></div><div class="g-pop g-settings" hidden>${options}</div></div>
        <div class="g-heading"><button type="button" class="g-tab" data-act="songs"></button><button type="button" class="g-tab" data-act="lyrics">Lyrics</button><span class="g-place"></span><button type="button" class="g-from" data-act="from" hidden>From <b></b></button><button type="button" class="g-home" data-act="home">Back to playing</button></div>
        <div class="g-list"><div class="g-rows"></div></div>
        <div class="g-lyrics"></div>
        <div class="g-pop g-menu" role="menu" hidden></div>
      </section>
      <section class="g-min">
        ${card("playPrev", "Previous")}
        <div class="g-big"></div><div class="g-credits"><div class="g-big-by"></div>${button("mic", "Lyrics", "", "g-mode g-mic")}</div>
        <div class="g-swap">${seekBar}<div class="g-turned"><span class="g-loud">${icon("volume", 18)}</span><span class="g-silent">${icon("muted", 18)}</span>${slider}</div></div>
        <div class="g-times g-keys"><span class="g-time"></span>${button("prev", "Previous", icon("prev", 20))}${play(19)}${button("next", "Next", icon("next", 20))}<span class="g-length"></span></div>
        ${card("playNext", "Next")}
      </section>
    </div>`;
  const CSS = `
@property --g-acc { syntax: "<color>"; inherits: true; initial-value: #ffffff; }
#gradient-view { --ink: #fff; --mut: rgba(255,255,255,.82); --key: rgba(255,255,255,.68); --pan: rgba(255,255,255,.12); position: fixed; inset: 0; z-index: 100; display: flex; overflow: hidden; background: #0c0d12; color: var(--ink); font-family: Figtree, var(--encore-body-font-stack, system-ui), sans-serif; font-size: 14px; line-height: 18px; outline: none; user-select: none; transition: --g-acc var(--melt, .6s) ease-in-out; animation: g-in .25s ease-out; }
@keyframes g-in { from { opacity: 0; } }
#gradient-view.g-out { opacity: 0; transition: opacity .18s; }
#gradient-view :is(button, input) { font: inherit; color: inherit; margin: 0; }
#gradient-view button { border: 0; padding: 0; background: none; cursor: pointer; text-align: left; }
#gradient-view button:disabled { opacity: .35; cursor: default; }
#gradient-view :is(button, input, select, .g-seek):focus-visible { outline: 2px solid #fff; outline-offset: 2px; border-radius: 8px; }
#gradient-view svg { display: block; }
#gradient-view [hidden] { display: none !important; }
.g-back, .g-wash { position: absolute; inset: 0; overflow: hidden; }
.g-wash i { position: absolute; left: -1%; top: -1%; width: 10.2%; height: 10.2%; transform-origin: 0 0; transform: scale(10); filter: blur(7px); opacity: ${GLOW}; background-size: cover; background-position: center; }
.g-glow { position: absolute; right: 0; bottom: 0; opacity: 0; transition: opacity .5s; pointer-events: none; }
.g-minimal.g-playing:not(.g-plain) .g-glow { opacity: 1; }
.g-side { position: relative; flex: none; display: flex; align-items: center; justify-content: center; }
#gradient-view .g-cover { position: relative; width: var(--cover); height: var(--cover); overflow: hidden; transition: transform .35s, border-radius .35s; }
#gradient-view .g-cover:focus-visible { outline-offset: -4px; }
.g-framed .g-cover, .g-tall .g-cover { border-radius: 12px; }
#gradient-view:not(.g-playing) .g-cover { transform: scale(.92); border-radius: 16px; }
.g-cover > * { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; }
#gradient-view .g-cover::after { content: ""; position: absolute; inset: 0; background: #fff; opacity: 0; transition: opacity .15s; }
#gradient-view .g-cover:hover::after { opacity: .07; }
.g-blank { display: flex; align-items: center; justify-content: center; background: #1c1f2a; color: #8a90a0; }
.g-drag { position: absolute; left: 0; right: 0; top: 0; height: calc(var(--edge) - 4px); z-index: 1; -webkit-app-region: drag; } /* ends where the buttons start */
.g-panel { position: relative; flex: 1; min-width: 0; }
.g-panel section { position: absolute; inset: 0; box-sizing: border-box; display: flex; flex-direction: column; transition: opacity .18s, visibility 0s; }
.g-full { padding: 36px 36px 0; }
.g-min { padding: 48px 44px 10vh; justify-content: center; opacity: 0; visibility: hidden; }
.g-minimal .g-full { opacity: 0; visibility: hidden; transition: opacity .16s, visibility 0s .16s !important; }
.g-minimal .g-min { opacity: 1; visibility: visible; transition: opacity .2s .14s, visibility 0s .14s !important; }
#gradient-view:not(.g-minimal) .g-full { transition-delay: .14s; }
.g-head { position: relative; display: flex; align-items: flex-start; gap: 4px; margin-bottom: 14px; }
.g-words { flex: 1; min-width: 0; display: block; }
#gradient-view .g-line { display: block; max-width: 100%; overflow: hidden; white-space: nowrap; }
.g-line span { display: inline-block; }
.g-line.g-long { -webkit-mask-image: linear-gradient(90deg, #000 calc(100% - 18px), transparent); }
#gradient-view .g-title { font-size: 30px; line-height: 36px; font-weight: 700; }
#gradient-view .g-artist { font-size: 17px; line-height: 24px; margin-top: 4px; }
#gradient-view .g-album { font-size: 15px; line-height: 22px; color: var(--mut); }
#gradient-view .g-line:not(:disabled):hover { color: var(--ink); }
#gradient-view .g-line:not(:disabled):hover span { text-decoration: underline; text-decoration-thickness: 1px; text-underline-offset: 3px; }
#gradient-view .g-line:disabled { opacity: 1; }
#gradient-view .g-key { flex: none; display: flex; align-items: center; justify-content: center; width: 44px; height: 44px; position: relative; color: var(--key); transition: transform .12s, color .12s; }
#gradient-view .g-key:not(:disabled):hover { transform: scale(1.08); color: #fff; }
#gradient-view .g-key:not(:disabled):active { transform: scale(.86); }
#gradient-view .g-head .g-key { margin-top: -4px; }
#gradient-view .g-head .g-close { margin-right: -11px; }
.g-whole :is(.g-drag, .g-to-whole), #gradient-view:not(.g-whole) .g-from-whole { display: none; }
#gradient-view .g-play, #gradient-view .g-play:hover { width: 48px; height: 48px; border-radius: 50%; background: var(--g-acc); color: #0c0d12 !important; }
.g-playing .g-if-paused, #gradient-view:not(.g-playing) .g-if-playing { display: none; }
#gradient-view .g-play:not(:disabled):hover { filter: brightness(1.12); }
#gradient-view .g-mode.g-on { color: #fff; }
.g-mode.g-on::after { content: ""; position: absolute; left: 20px; bottom: 4px; width: 4px; height: 4px; border-radius: 50%; background: var(--g-acc); }
.g-key .g-one, .g-key.g-single .g-all { display: none; }
.g-key.g-single .g-one { display: block; }
.g-seek { height: 40px; cursor: pointer; touch-action: none; flex: none; }
.g-seek canvas { display: block; width: 100%; height: 100%; }
.g-times { display: flex; align-items: center; height: 24px; margin-top: 2px; color: var(--mut); font-variant-numeric: tabular-nums; flex: none; }
.g-time, .g-length { flex: 1; }
.g-length { text-align: right; }
.g-quality { display: flex; align-items: center; gap: 7px; }
.g-quality i { width: 7px; height: 7px; border-radius: 50%; background: #34d399; }
.g-transport { display: flex; align-items: center; justify-content: space-between; width: 100%; max-width: 320px; margin: 6px auto 0; flex: none; }
.g-tools { position: relative; display: flex; align-items: center; margin-top: 4px; flex: none; }
#gradient-view .g-tools .g-key { width: 40px; }
#gradient-view .g-tools .g-key:first-child { width: 32px; margin-left: -7px; margin-right: 4px; }
#gradient-view .g-tools .g-last { margin-right: -10px; }
#gradient-view:not(.g-hearts) .g-heart, .g-wide .g-tools .g-key:not(:first-child) { display: none !important; }
#gradient-view.g-wide .g-volume { margin-right: 0; }
.g-saved, .g-silent { display: none; }
.g-liked .g-saved, .g-mute .g-silent { display: block; color: var(--g-acc); }
.g-liked .g-unsaved, .g-mute .g-loud { display: none; }
#gradient-view .g-volume { -webkit-appearance: none; appearance: none; flex: 1; min-width: 0; height: 24px; background: none; cursor: pointer; margin-right: 8px; }
.g-volume::-webkit-slider-runnable-track { height: 4px; border-radius: 2px; background: linear-gradient(90deg, var(--g-acc) var(--at, 50%), rgba(255,255,255,.24) var(--at, 50%)); }
.g-volume::-webkit-slider-thumb { -webkit-appearance: none; width: 12px; height: 12px; margin-top: -4px; border-radius: 50%; background: var(--g-acc); transition: transform .12s; }
.g-volume:hover::-webkit-slider-thumb { transform: scale(1.35); }
.g-pop { position: absolute; right: -8px; top: 46px; z-index: 2; min-width: 220px; max-width: 100%; padding: 6px; box-sizing: border-box; border-radius: 12px; background: #1c1f2a; box-shadow: 0 8px 30px rgba(0,0,0,.5); }
.g-menu { right: auto; min-width: 200px; max-width: 300px; }
#gradient-view :is(.g-devices, .g-menu) button { display: flex; align-items: center; justify-content: space-between; gap: 12px; width: 100%; height: 44px; padding: 0 12px; border-radius: 8px; font-size: 15px; font-weight: 600; }
#gradient-view :is(.g-devices, .g-menu) button:hover { background: var(--pan); }
.g-settings { width: 320px; padding: 8px 14px 10px; }
.g-settings h2 { margin: 10px 0 2px; padding-top: 12px; border-top: 1px solid var(--pan); font-size: 13px; line-height: 18px; font-weight: 600; color: var(--mut); }
.g-settings label { display: flex; align-items: center; justify-content: space-between; height: 44px; font-size: 15px; font-weight: 600; }
#gradient-view select { width: 160px; height: 34px; padding: 0 8px; border: 0; border-radius: 8px; background: #2b2f3d; color: #fff; color-scheme: dark; font: 400 14px Figtree, system-ui, sans-serif; cursor: pointer; }
#gradient-view select:hover { background: #3a4052; }
#gradient-view .g-devices .g-here { color: var(--g-acc); }
.g-heading { display: flex; align-items: center; height: 44px; margin-top: 4px; border-bottom: 1px solid var(--pan); flex: none; }
#gradient-view .g-tab { height: 44px; margin-right: 22px; font-size: 15px; font-weight: 700; color: var(--mut); }
#gradient-view .g-tab[aria-pressed=true], #gradient-view .g-tab:hover { color: var(--ink); }
#gradient-view.g-worded .g-tab[aria-pressed=true] { background: linear-gradient(var(--g-acc), var(--g-acc)) bottom / 100% 2px no-repeat; }
#gradient-view:not(.g-worded) [data-act=lyrics], .g-reading .g-place, .g-reading .g-list, #gradient-view:not(.g-reading) .g-full .g-lyrics, #gradient-view:not(.g-singing) .g-min .g-lyrics { display: none; }
.g-place { margin-left: auto; color: var(--mut); }
#gradient-view :is(.g-tab, .g-home) { flex: none; }
#gradient-view .g-home { display: none; margin-left: auto; height: 44px; color: var(--g-acc); font-weight: 600; }
.g-strayed .g-home { display: block !important; }
.g-strayed :is(.g-place, .g-from) { display: none !important; }
#gradient-view .g-from { margin-left: auto; min-width: 0; height: 44px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; color: var(--mut); }
.g-from b { font-weight: 600; color: var(--ink); }
#gradient-view .g-from:disabled { opacity: 1; }
#gradient-view :is(.g-home, .g-from:not(:disabled) b):hover, #gradient-view .g-from:not(:disabled):hover b { text-decoration: underline; }
:is(.g-list, .g-lyrics)::-webkit-scrollbar { display: none; }
.g-lyrics { position: relative; flex: 1; min-height: 0; overflow-y: auto; scrollbar-width: none; margin: 0 -12px; padding: 12px 0 40px; box-sizing: border-box; }
#gradient-view .g-lyric { display: block; width: 100%; margin: 0; padding: 6px 12px; border-radius: 8px; box-sizing: border-box; font-size: 22px; line-height: 30px; font-weight: 700; text-align: start; text-wrap: balance; color: rgba(255,255,255,.55); transition: color .25s; }
#gradient-view button.g-lyric:hover, #gradient-view .g-lyric.g-now, #gradient-view p.g-lyric { color: var(--ink); }
.g-credit { margin: 20px 12px 0; color: var(--mut); }
.g-min .g-lyrics { flex: 0 1 300px; min-height: 90px; margin-top: 8px; padding: 24px 0 40px; mask-image: linear-gradient(transparent, #000 32px, #000 calc(100% - 48px), transparent); }
.g-list { flex: 1; min-height: 0; overflow-y: auto; scrollbar-width: none; margin: 0 -12px; padding: 4px 0 24px; box-sizing: border-box; }
#gradient-view .g-row { display: flex; align-items: center; gap: 14px; width: 100%; height: 56px; padding: 0 12px; border-radius: 8px; box-sizing: border-box; transition: background .15s; }
.g-item { position: relative; }
#gradient-view .g-item:is(:hover, .g-open) .g-row { background: rgba(255,255,255,.07); }
.g-item:is(:hover, .g-open, :has(:focus-visible)) .g-row > span:last-child { opacity: 0; }
#gradient-view .g-more { position: absolute; right: 0; top: 0; height: 100%; opacity: 0; transition: transform .12s, color .12s, opacity .15s; }
.g-item:is(:hover, .g-open, :has(:focus-visible)) .g-more { opacity: 1 !important; }
#gradient-view .g-item .g-row.g-now { background: var(--pan); }
.g-row.g-now :is(.g-name, .g-number) { color: var(--g-acc); }
.g-tracks .g-row { height: 44px !important; }
.g-row.g-played > * { opacity: .55; }
.g-number { width: 28px; text-align: center; font-size: 15px; font-weight: 600; color: var(--mut); flex: none; }
.g-thumb { flex: none; width: 40px; height: 40px; border-radius: 4px; background: #1c1f2a center / cover; }
.g-name, .g-by, .g-label { display: block; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.g-name { font-size: 15px; line-height: 20px; font-weight: 600; }
.g-by { color: var(--mut); }
.g-row > span:last-child { color: var(--mut); font-variant-numeric: tabular-nums; transition: opacity .15s; }
#gradient-view .g-card { display: flex; align-items: center; gap: 10px; width: 100%; max-width: 460px; height: 56px; padding: 0 12px 0 8px; border-radius: 12px; background: var(--pan); flex: none; }
#gradient-view .g-card:hover { background: rgba(255,255,255,.18); }
.g-card .g-label { font-size: 11px; line-height: 14px; font-weight: 600; color: var(--mut); }
.g-card .g-name { font-size: 14px; line-height: 18px; font-weight: 700; }
.g-card .g-by { font-size: 12px; line-height: 16px; }
.g-big { margin-top: 24px; font-size: 38px; line-height: 46px; font-weight: 700; text-wrap: balance; overflow: hidden; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; flex: none; }
.g-credits { display: flex; align-items: center; height: 44px; margin: -4px -13px 10px 0; flex: none; }
.g-big-by { flex: 1; min-width: 0; font-size: 20px; line-height: 28px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
#gradient-view:not(.g-worded) .g-mic, #gradient-view:not(.g-mixable) .g-mix { display: none; }
#gradient-view .g-tools .g-mode.g-on::after { left: 18px; }
.g-swap { position: relative; flex: none; }
.g-swap .g-seek { height: 36px; transition: opacity .25s; }
.g-turned { position: absolute; inset: 0; display: flex; align-items: center; gap: 12px; opacity: 0; visibility: hidden; transition: opacity .25s, visibility 0s .25s; }
.g-louder .g-turned { opacity: 1; visibility: visible; transition: none; }
.g-louder .g-swap .g-seek { opacity: 0; transition: none; }
.g-keys { height: 48px; margin-bottom: 26px; gap: 12px; }
#gradient-view .g-keys .g-play { width: 44px; height: 44px; }
.g-tall { flex-direction: column; }
.g-tall .g-side { margin: var(--edge) 0 0; }
.g-tall .g-panel { width: 100%; max-width: 640px; align-self: center; }
.g-tall .g-full { padding: 16px 24px 0; }
.g-tall .g-min { padding: 16px 24px 24px; }
.g-short .g-title { font-size: 24px !important; line-height: 30px !important; }
.g-short .g-big { font-size: 28px; line-height: 34px; }
.g-narrow .g-full { padding-left: 24px; padding-right: 24px; }
.g-narrow .g-min { padding-left: 28px; padding-right: 28px; }`;

  const cssColor = (c) => `rgb(${c.map(Math.round).join(" ")})`;
  const clock = (ms) => {
    const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), two = (n) => String(n).padStart(2, "0");
    return h ? `${h}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`;
  };
  const web = (url) => url?.replace(/^spotify:image:/, "https://i.scdn.co/image/") ?? "";
  const art = (item, label) => {
    const list = item?.album?.images?.length ? item.album.images : item?.images ?? [];
    return web((list.find((x) => x.label === label) ?? list[0])?.url);
  };
  const by = (item) => item?.artists?.map((a) => a.name).join(", ") || item?.show?.name || item?.metadata?.album_artist_name || "";
  function remember(cache, key, value, limit) {
    cache.delete(key); cache.set(key, value);
    if (cache.size > limit) cache.delete(cache.keys().next().value);
    return value;
  }
  const PLAIN = { art: [[40, 44, 60]], accent: [190, 196, 214] };
  const colours = new Map(), loudness = new Map(), lyrics = new Map(), albums = new Map(), asked = new Set();

  async function loadImage(url) {
    const img = new Image();
    img.crossOrigin = "anonymous"; img.alt = ""; img.draggable = false; img.src = url;
    await img.decode();
    return img;
  }
  function coloursOf(img, key) {
    if (colours.has(key)) return colours.get(key);
    let found = PLAIN;
    try {
      const c = document.createElement("canvas"); c.width = c.height = 48;
      const g = c.getContext("2d", { willReadFrequently: true });
      g.drawImage(img, 0, 0, 48, 48);
      found = swatches(g.getImageData(0, 0, 48, 48).data);
    } catch { /* a local cover may not let its pixels be read */ }
    return remember(colours, key, found, 60);
  }
  async function loudnessOf(uri) {
    if (loudness.has(uri)) return loudness.get(uri);
    if (!uri?.startsWith("spotify:track:")) return null;
    let found = null;
    try { found = measure(await Spicetify.getAudioData(uri)); } catch { /* not every song has one */ }
    return remember(loudness, uri, found, 20);
  }

  const mayHaveLyrics = (item) => item.uri.startsWith("spotify:track:") && item.metadata?.has_lyrics !== "false";
  async function lyricsOf(uri) {
    if (lyrics.has(uri)) return lyrics.get(uri);
    try {
      const body = await Spicetify.CosmosAsync.get(`https://spclient.wg.spotify.com/color-lyrics/v2/track/${uri.split(":")[2]}?format=json&vocalRemoval=false&market=from_token`);
      if (body?.lyrics || body?.code === 404) return remember(lyrics, uri, readLyrics(body), 20);
    } catch (e) { console.error("[Gradient]", e); }
    return null; // a failed request is asked again next time
  }

  async function readAlbum(uri) { // once for each album, and only when it's playing from the middle
    if (asked.has(uri)) return false;
    asked.add(uri);
    try {
      const { data } = await Spicetify.GraphQL.Request(Spicetify.GraphQL.Definitions.queryAlbumTracks, { uri, offset: 0, limit: 300 });
      const items = data.albumUnion.tracksV2.items.map(({ uid, track }) => ({
        uid, uri: track.uri, name: track.name, album: { uri }, duration: { milliseconds: track.duration.totalMilliseconds },
        artists: track.artists.items.map((a) => ({ name: a.profile.name, uri: a.uri }))
      }));
      if (items.length) remember(albums, uri, items, 30);
      return items.length > 0;
    } catch (e) { console.error("[Gradient]", e); return false; }
  }

  const STORE = "gradient:settings";
  const TAB = "gradient:tab", SINGING = "gradient:singing"; // what the normal view's list and minimal mode show
  let view = null;
  // Windows draws the window's buttons over the page, so Spotify has to hide them itself.
  const windowButtons = (shown) => Spicetify.Platform.NativeAPI?.setWindowButtonsVisibility?.(shown)?.catch((e) => console.error("[Gradient]", e));
  function open(onClose) {
    const player = Spicetify.Player, origin = player.origin;
    if (view || !origin?._state?.item) { if (!view) Spicetify.showNotification("Nothing is playing"); return; }
    if (!document.getElementById("gradient-font")) {
      const link = Object.assign(document.createElement("link"), { id: "gradient-font", rel: "stylesheet", href: "https://fonts.googleapis.com/css2?family=Figtree:wght@400;600;700&display=swap" });
      document.head.append(link);
    }
    const root = document.createElement("div");
    root.id = "gradient-view"; root.tabIndex = -1; root.setAttribute("role", "dialog"); root.setAttribute("aria-label", "Gradient player");
    root.innerHTML = `<style>${CSS}</style>${HTML}`;
    const $ = (s) => root.querySelector(s), $$ = (s) => [...root.querySelectorAll(s)];
    const back = $(".g-back"), cover = $(".g-cover"), glow = $(".g-glow"), list = $(".g-list"), rows = $(".g-rows"), lines = $(".g-lyrics");
    const mic = document.querySelector("[data-testid=lyrics-button] svg"); // Spotify's own icon
    $(".g-mic").innerHTML = `<svg aria-hidden="true" width="18" height="18" viewBox="${mic?.getAttribute("viewBox") ?? "0 0 16 16"}" fill="currentColor">${mic?.innerHTML ?? Spicetify.SVGIcons?.lyrics ?? ""}</svg>`;
    const bars = $$(".g-seek").map((el) => ({ el, canvas: el.firstChild, w: 0, h: 0, over: null }));
    const undo = new AbortController(), on = (el, type, fn, more) => el.addEventListener(type, fn, { signal: undo.signal, ...more });

    let place = null, placeName = "", from = null, blend = null; // what is playing from, and its Mix
    let reading = Spicetify.LocalStorage.get(TAB) === "lyrics", singing = Spicetify.LocalStorage.get(SINGING) === "true", words = null, line = -1; // no lyrics is null, not known yet is undefined
    let state = null, song = null, coverUrl = null, sound = null, songs = null, listKey = "", volume = -1, before = 1, second = -1;
    let beat = 0, dirty = true, drawn = 0, frameId = 0, switched = 0, homeAt = 0, scrolledAt = 0, louderTimer = 0, soundTimer = 0, volumeFrame = 0;
    const set = readSettings(Spicetify.LocalStorage.get(STORE));
    let flowed = false, swatch = PLAIN, small = "", tint = { from: palette(PLAIN), to: palette(PLAIN), t: 1, time: 600 }, span = [0, 1], room = 0;
    const notes = new Float32Array(12), band = new Float32Array(12);

    // ---- Song ----
    function paint(time) {
      const colour = palette(swatch, set.back), el = document.createElement("div"); el.className = "g-wash";
      el.style.background = `linear-gradient(${cssColor(colour.bg)}, ${cssColor(colour.bg2)})`;
      if (small && (set.back === "both" || set.back === "blur")) { const i = document.createElement("i"); i.style.backgroundImage = `url("${small}")`; el.append(i); }
      fade(back, el, time);
      tint = { from: tintNow(), to: colour, t: 0, time: time || 600 };
      root.style.setProperty("--melt", `${tint.time}ms`);
      root.style.setProperty("--g-acc", cssColor(colour.acc));
    }
    function fade(host, el, time) {
      const first = !host.firstChild;
      host.append(el);
      if (first) return;
      el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: time || 800, easing: "ease-in-out" }).finished
        .then(() => { while (host.firstChild && host.firstChild !== el && el.parentNode === host) host.firstChild.remove(); }, () => {});
    }
    // The accents of the songs on either side, for the parts of the seek bar where they blend.
    const accents = { into: null, out: null };
    function accentOf(side) {
      if (side.back !== set.back) { side.back = set.back; side.acc = palette(side.swatch, set.back).acc; }
      return side.acc;
    }
    function findAccents() {
      const { into, out } = blends(state, flowed), sides = { into: into && state.previousItems?.at(-1), out: out && state.nextItems?.find((x) => x?.name) };
      for (const [side, item] of Object.entries(sides)) {
        const url = item ? art(item, "xlarge") : "";
        if (accents[side]?.url === url) continue;
        accents[side] = { url, swatch: colours.get(url) ?? null };
        if (!url || accents[side].swatch) continue;
        const mine = accents[side];
        loadImage(url).then((img) => { mine.swatch = coloursOf(img, url); dirty = true; }, () => { /* the blend stays unmarked */ });
      }
    }
    async function showCover(item) {
      const url = art(item, "xlarge");
      if (url === coverUrl) return;
      coverUrl = url;
      let img = null;
      if (url) try { img = await loadImage(url); } catch { /* the blank cover stands in */ }
      if (coverUrl !== url || !view) return;
      swatch = img ? coloursOf(img, url) : PLAIN; small = img ? art(item, "small") : "";
      let el = img;
      if (!el) { el = document.createElement("div"); el.className = "g-blank"; el.innerHTML = icon("note", 96); }
      const time = cover.firstChild ? melt(state, flowed, Date.now()) : 0; // nothing to change from as the player opens
      fade(cover, el, time);
      paint(time);
      const large = url.replace("ab67616d0000b273", "ab67616d000082c1");
      if (img && large !== url && cover.clientWidth * devicePixelRatio > 700) {
        try { const big = await loadImage(large); if (coverUrl === url && img.isConnected) img.src = big.src; } catch { /* no larger copy */ }
      }
    }
    const tintNow = () => {
      const k = tint.t * tint.t * (3 - 2 * tint.t);
      return { ...tint.to, acc: mix(tint.from.acc, tint.to.acc, k), acc2: mix(tint.from.acc2, tint.to.acc2, k) };
    };
    function fit(el, text) {
      const span = el.firstChild;
      el.classList.remove("g-long");
      span.getAnimations().forEach((a) => a.cancel());
      span.textContent = text; el.hidden = !text;
      const over = span.offsetWidth - el.clientWidth;
      if (over < 2) return;
      el.classList.add("g-long");
      const go = (over + 18) / 18 * 1000, total = 3000 + go + 2000 + 800;
      span.animate([{ transform: "none" }, { transform: "none", offset: 3000 / total }, { transform: `translateX(${-over - 18}px)`, offset: (3000 + go) / total }, { transform: `translateX(${-over - 18}px)`, offset: (5000 + go) / total, easing: "ease-in-out" }, { transform: "none" }], { duration: total });
    }
    function showSong(item) {
      const context = state.context?.metadata, year = context?.albumUri === item.album?.uri ? context?.releaseDate?.slice(0, 4) : "";
      fit($(".g-title"), item.name); fit($(".g-artist"), by(item)); fit($(".g-album"), [item.album?.name, year].filter(Boolean).join(" · "));
      const albumPage = item.album?.uri?.startsWith("spotify:album:");
      $(".g-title").disabled = $(".g-album").disabled = !albumPage; $(".g-artist").disabled = !item.artists?.[0]?.uri?.startsWith("spotify:artist:");
      $(".g-big").textContent = item.name; $(".g-big-by").textContent = by(item);
      showCover(item);
      sound = loudness.get(item.uri) ?? null;
      clearTimeout(soundTimer);
      soundTimer = setTimeout(async () => { // skipping quickly through songs asks for none of them
        findLyrics(item);
        if (sound) return;
        const found = await loudnessOf(item.uri);
        if (song.uri === item.uri) { sound = found; dirty = true; }
      }, 300);
      showLyrics(knownLyrics(item));
      second = -1;
    }
    const knownLyrics = (item) => (set.lyrics === "off" || !mayHaveLyrics(item) ? null : lyrics.get(item.uri));
    async function findLyrics(item) {
      if (words !== undefined) return;
      const found = await lyricsOf(item.uri);
      if (view && song.uri === item.uri && words === undefined) showLyrics(found);
    }
    function showLyrics(next) {
      words = next; line = -1;
      lines.replaceChildren(...(words?.lines ?? []).map(({ text }, i) => {
        const el = document.createElement(words.timed ? "button" : "p");
        if (words.timed) { el.type = "button"; el.dataset.line = i; }
        el.className = "g-lyric"; el.dir = "auto"; el.textContent = text;
        return el;
      }));
      if (words) {
        const credit = document.createElement("p");
        credit.className = "g-credit"; credit.textContent = [!words.timed && "Not timed to the song", words.by && `Lyrics provided by ${words.by}`].filter(Boolean).join(" · ");
        lines.append(credit);
      }
      showTab();
    }
    function chooseTab(tab) {
      reading = tab === "lyrics";
      Spicetify.LocalStorage.set(TAB, tab);
      showTab();
    }
    function sing() { // the lyrics of minimal mode, below everything else
      singing = !singing;
      Spicetify.LocalStorage.set(SINGING, String(singing));
      const held = [...$(".g-min").children].filter((el) => el !== lines), from = held[1].offsetTop;
      showTab();
      if (singing) lines.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220 });
      const moved = from - held[1].offsetTop;
      if (moved) held.forEach((el) => el.animate([{ transform: `translateY(${moved}px)` }, { transform: "none" }], { duration: 220, easing: "ease-out" }));
    }
    function showTab() {
      root.classList.toggle("g-worded", words !== null);
      const now = reading && words !== null, sung = singing && words !== null;
      root.classList.toggle("g-reading", now); root.classList.toggle("g-singing", sung);
      const home = $(root.classList.contains("g-minimal") ? ".g-min" : ".g-full");
      if (pane() === lines && lines.parentNode !== home) home.append(lines);
      $("[data-act=songs]").setAttribute("aria-pressed", !now); $("[data-act=lyrics]").setAttribute("aria-pressed", now);
      $(".g-mic").setAttribute("aria-pressed", sung); $(".g-mic").classList.toggle("g-on", sung);
      if (songs) { goHome(false); placeVisual(); }
    }
    function showLine(next) {
      lines.children[line]?.classList.remove("g-now");
      line = next;
      lines.children[line]?.classList.add("g-now");
      if (pane() === lines && !scrolledAt) goHome(true);
    }
    function fillCard(el, item) {
      el.hidden = !item;
      if (!item) return;
      el.querySelector(".g-thumb").style.backgroundImage = `url("${art(item, "small")}")`;
      el.querySelector(".g-name").textContent = item.name; el.querySelector(".g-by").textContent = by(item);
    }

    // ---- Mix ----
    async function findBlend(uri) {
      blend = null; placeName = ""; showBlend();
      const api = Spicetify.Platform.PlaylistMixingAPI;
      if (!uri.startsWith("spotify:playlist:")) return;
      let found = null;
      try {
        const list = await Spicetify.Platform.PlaylistAPI.getMetadata(uri);
        if (view && place === uri) { placeName = list?.name ?? ""; showFrom(); }
        if (!api) return;
        found = readMix(list);
        if (found?.how === "auto" && !found.on) {
          const about = (await api._metadataExtensionsAPI.fetch([uri, MIXABLE]))[uri]?.[MIXABLE];
          if (!about || about.allowMixing === false) found = null;
        }
      } catch (e) { console.error("[Gradient]", e); found = null; }
      if (view && place === uri) { blend = found; showBlend(); }
    }
    function showFrom() {
      from = playingFrom(state, placeName);
      const el = $(".g-from");
      el.hidden = !from; el.disabled = !from?.path;
      el.title = el.querySelector("b").textContent = from?.name ?? "";
    }
    function showBlend() {
      root.classList.toggle("g-mixable", !!blend);
      const el = $(".g-mix");
      el.classList.toggle("g-on", !!blend?.on); el.setAttribute("aria-pressed", !!blend?.on); el.disabled = !!blend?.busy;
    }
    async function toggleBlend() {
      const api = Spicetify.Platform.PlaylistMixingAPI, uri = place, mine = blend;
      if (!mine || mine.busy) return;
      mine.on = !mine.on; mine.busy = true; showBlend();
      try {
        if (mine.how === "owner") {
          await api.setMixState(uri, mine.on);
          if (mine.on && place === uri && state.shuffle) player.setShuffle(false); // as Spotify does: a mix is made for its order
        } else if (mine.how === "guest") await api.emitOptOutSignal(uri, !mine.on);
        else await api.setAutoMix(uri, mine.on);
      } catch (e) { console.error("[Gradient]", e); mine.on = !mine.on; Spicetify.showNotification("Couldn't change Mix", true); }
      mine.busy = false;
      if (view) showBlend();
    }

    // ---- Queue ----
    function row(item, i, { album, start, items, at }) {
      const el = document.createElement("button"); el.type = "button"; el.className = "g-row"; el.dataset.at = i;
      const lead = document.createElement("span"), mid = document.createElement("span"), name = document.createElement("span"), end = document.createElement("span");
      if (album) { lead.className = "g-number"; lead.textContent = start + i + 1; }
      else { lead.className = "g-thumb"; lead.style.backgroundImage = `url("${art(item, "small")}")`; }
      mid.className = "g-words"; name.className = "g-name"; name.textContent = item.name; mid.append(name);
      const artist = by(item), albumBy = state.item.metadata?.album_artist_name || by(items[at]);
      if (!album || artist !== albumBy) {
        const who = document.createElement("span"); who.className = "g-by"; who.textContent = artist; mid.append(who);
      }
      end.textContent = clock(item.duration?.milliseconds ?? 0);
      el.append(lead, mid, end);
      const box = document.createElement("div"); box.className = "g-item"; box.append(el);
      if (songOptions(songs, i).length) {
        box.insertAdjacentHTML("beforeend", button("options", "", icon("more", 18), "g-more"));
        box.lastChild.setAttribute("aria-label", `More for ${item.name}`); box.lastChild.setAttribute("aria-haspopup", "menu");
      }
      return box;
    }
    function showList(changed) {
      const previous = songs;
      songs = songList(state, albums);
      if (songs.missing) readAlbum(songs.missing).then((found) => { if (found && view) showList(false); });
      const key = `${songs.album}|${songs.items.map(songId).join()}`;
      const same = key === listKey;
      if (!same) {
        listKey = key; closeMenu();
        rows.replaceChildren(...songs.items.map((x, i) => row(x, i, songs)));
        rows.classList.toggle("g-tracks", songs.album);
      }
      rows.querySelectorAll(".g-row").forEach((el, i) => { el.classList.toggle("g-now", i === songs.at); el.classList.toggle("g-played", i < songs.at); });
      $("[data-act=songs]").textContent = songs.album ? "Tracks" : "Queue";
      $(".g-place").textContent = songs.album ? `${songs.start + songs.at + 1} of ${songs.start + songs.items.length}` : "";
      const now = songs.items[songs.at];
      if (!same && changed && previous && !songs.album && !previous.album && songId(previous.items[1]) === songId(now)) {
        rows.animate([{ transform: "translateY(56px)" }, { transform: "none" }], { duration: 220, easing: "ease-out" });
      }
      if (changed || (!same && !scrolledAt)) goHome(same);
      fillCard($("[data-act=playPrev]"), state.previousItems?.at(-1));
      fillCard($("[data-act=playNext]"), state.nextItems?.find((x) => x.name));
      placeVisual();
    }
    const menu = $(".g-menu");
    function closeMenu() { menu.hidden = true; $(".g-open")?.classList.remove("g-open"); }
    function openMenu(i, { left, right, top, bottom }) {
      const options = songOptions(songs, i), item = songs.items[i];
      closeMenu();
      if (!options.length) return;
      menu.replaceChildren(...options.map(({ act, label, uri }) => {
        const b = document.createElement("button"), name = document.createElement("span");
        b.type = "button"; b.setAttribute("role", "menuitem"); name.className = "g-name"; name.textContent = label; b.append(name);
        b.onclick = () => { closeMenu(); if (act === "open") visit(uri); else change(act, item); };
        return b;
      }));
      menu.hidden = false; rows.children[i].classList.add("g-open");
      const zoom = $(".g-panel").style.zoom, area = $(".g-full").getBoundingClientRect(), size = menu.getBoundingClientRect();
      const y = bottom + size.height + 8 > area.bottom ? Math.max(area.top + 8, top - size.height) : bottom;
      menu.style.top = `${(y - area.top) / zoom}px`;
      menu.style.left = `${(clamp(left ?? right - size.width, area.left + 8, area.right - size.width - 8) - area.left) / zoom}px`;
    }
    async function change(act, item) {
      const [method, ...args] = queueCall(songs, act, item);
      try {
        await origin[method](...args);
        if (act === "next") Spicetify.showNotification(`Plays next: ${item.name}`);
      } catch (e) { console.error("[Gradient]", e); Spicetify.showNotification("Couldn't change the queue", true); }
    }
    const pane = () => (root.classList.contains(root.classList.contains("g-minimal") ? "g-singing" : "g-reading") ? lines : list);
    function goHome(smooth) {
      const height = songs.album ? 44 : 56, box = pane(), shown = box.clientHeight - 28;
      const want = box === lines ? (lines.children[line]?.offsetTop ?? 0) - box.clientHeight * 0.35 : Math.min((songs.at + 3) * height - shown, (songs.at - 1) * height);
      homeAt = clamp(want, 0, Math.max(0, box.scrollHeight - box.clientHeight));
      box.scrollTo({ top: homeAt, behavior: smooth ? "smooth" : "instant" });
      scrolledAt = 0; root.classList.remove("g-strayed");
    }

    // ---- State ----
    function sync(next) {
      const over = runsOut(state, Date.now());
      state = next;
      const item = next.item;
      if (!item) return close();
      const changed = (item.uid || "") + item.uri !== song?.id;
      root.classList.toggle("g-playing", !next.isPaused);
      if (changed) { flowed = over && !!song && next.previousItems?.at(-1)?.uri === song.uri; song = { id: (item.uid || "") + item.uri, uri: item.uri }; showSong(item); }
      if (changed) root.classList.toggle("g-liked", player.getHeart());
      if ((next.context?.uri ?? "") !== place) { place = next.context?.uri ?? ""; findBlend(place); }
      showFrom();
      const can = next.restrictions ?? {};
      $("[data-act=save]").disabled = item.metadata?.["collection.can_add"] !== "true";
      $$("[data-act=next]").forEach((b) => { b.disabled = can.canSkipNext === false; });
      $$("[data-act=prev]").forEach((b) => { b.disabled = can.canSkipPrevious === false && can.canSeek === false; });
      $("[data-act=shuffle]").disabled = can.canToggleShuffle === false;
      $("[data-act=repeat]").disabled = can.canToggleRepeatContext === false && can.canToggleRepeatTrack === false;
      $("[data-act=shuffle]").classList.toggle("g-on", next.shuffle);
      $("[data-act=repeat]").classList.toggle("g-on", next.repeat > 0); $("[data-act=repeat]").classList.toggle("g-single", next.repeat === 2);
      $(".g-quality").hidden = !((next.playbackQuality?.bitrateLevel ?? 0) >= 5);
      $$(".g-length").forEach((el) => { el.textContent = clock(next.duration); });
      bars.forEach(({ el }) => el.setAttribute("aria-valuemax", Math.round(next.duration / 1000)));
      showList(changed);
      findAccents();
      dirty = true;
    }
    function syncVolume(v) {
      const first = volume < 0;
      volume = v;
      if (v > 0) before = v;
      root.classList.toggle("g-mute", v === 0);
      $$(".g-volume").forEach((el) => { if (el !== document.activeElement || !el.matches(":active")) el.value = v; el.style.setProperty("--at", `${v * 100}%`); });
      if (first || !root.classList.contains("g-minimal")) return;
      root.classList.add("g-louder");
      clearTimeout(louderTimer);
      louderTimer = setTimeout(() => root.classList.remove("g-louder"), 1600);
    }
    const heard = () => position(state, Date.now()), progress = () => (hold.at ?? clamp(heard(), 0, state.duration));
    const hold = grip((to) => seek(to), (done, ms) => setTimeout(() => { done(); dirty = true; }, ms));

    // ---- Drawing ----
    function drawBar(bar, colour) {
      const { canvas, w, h: full } = bar, marked = set.marks === "on", h = full - (marked && set.bar !== "line" ? 9 : 0);
      if (!w) return;
      const r = Math.min(devicePixelRatio * $(".g-panel").style.zoom, 3);
      if (canvas.width !== Math.round(w * r) || canvas.height !== Math.round(full * r)) { canvas.width = Math.round(w * r); canvas.height = Math.round(full * r); }
      const g = canvas.getContext("2d");
      g.setTransform(r, 0, 0, r, 0, 0); g.clearRect(0, 0, w, full);
      const at = state.duration ? progress() / state.duration : 0, share = sound ? played(sound, state.duration) : 1;
      const lit = (end) => { const x = g.createLinearGradient(0, 0, Math.max(end, 1), 0); x.addColorStop(0, cssColor(colour.acc2)); x.addColorStop(1, cssColor(colour.acc)); return x; };
      const zones = blends(state, flowed), least = 20 / w; // a few seconds of a long song would hardly show
      const sides = [["into", 0, 1], ["out", 1, 0]].filter(([side]) => zones[side] && accents[side]?.swatch).map(([side, near, far]) => { // from the other song's end of it to this one's
        const from = zones[side][near], to = zones[side][far], way = to < from ? -1 : 1;
        return { from, to: clamp(from + way * Math.max(Math.abs(to - from), least), 0, 1), acc: accentOf(accents[side]) };
      });
      let idle = "rgba(255,255,255,.24)";
      const shape = (x, y, a, b) => { g.beginPath(); g.roundRect(x, y, a, b, Math.min(a, b) / 2); g.fill(); };
      if (bar.over !== null) { // lit up to the pointer, where a click would land
        idle = g.createLinearGradient(0, 0, w, 0);
        for (const [x, a] of [[0, 0.6], [bar.over, 0.6], [bar.over, 0.24], [1, 0.24]]) idle.addColorStop(x, `rgba(255,255,255,${a})`);
        g.fillStyle = "#fff"; shape(clamp(bar.over * w - 1, 0, w - 2), 0, 2, h);
      }
      const unmixed = idle;
      if (sides.length && bar.over === null) { // brighter where songs blend, for the colour to show before it plays
        idle = g.createLinearGradient(0, 0, w, 0);
        for (const { from, to } of sides) { if (from > 0 && from < 1) idle.addColorStop(from, unmixed); idle.addColorStop(from, "rgba(255,255,255,.9)"); idle.addColorStop(to, unmixed); }
      }
      const blendIn = () => {
        g.globalCompositeOperation = "source-atop";
        for (const { from, to, acc } of sides) {
          const x = g.createLinearGradient(from * w, 0, to * w, 0), c = acc.map(Math.round).join(",");
          x.addColorStop(0, `rgba(${c},1)`); x.addColorStop(0.5, `rgba(${c},.8)`); x.addColorStop(1, `rgba(${c},0)`);
          g.fillStyle = x; g.fillRect(Math.min(from, to) * w, 0, Math.abs(to - from) * w, h);
        }
        g.globalCompositeOperation = "source-over";
      };
      if (sound && marked) for (const x of sound.marks.map((m) => m / share).filter((m) => m < 0.985)) {
        g.fillStyle = x <= at ? cssColor(colour.acc) : "rgba(255,255,255,.6)";
        shape(x * w - 1.25, set.bar === "line" ? h / 2 + 7 : h + 3, 2.5, 6);
      }
      if (!sound || set.bar === "line") {
        g.fillStyle = idle; shape(0, h / 2 - 2, w, 4);
        g.fillStyle = lit(at * w); if (at > 0) shape(0, h / 2 - 2, Math.max(4, at * w), 4);
        blendIn(); return;
      }
      if (set.bar === "wave") {
        const tall = (x) => { const k = clamp(x / w * share * BARS - 0.5, 0, BARS - 1), a = Math.floor(k), t = k - a; return Math.max(1, (sound.bars[a] + (sound.bars[Math.min(a + 1, BARS - 1)] - sound.bars[a]) * t * t * (3 - 2 * t)) * h / 2); };
        const whole = new Path2D();
        whole.moveTo(0, h / 2);
        for (let x = 0; x <= w; x += 1) whole.lineTo(x, h / 2 - tall(x));
        for (let x = Math.floor(w); x >= 0; x -= 1) whole.lineTo(x, h / 2 + tall(x));
        g.fillStyle = idle; g.fill(whole);
        g.save(); g.beginPath(); g.rect(0, 0, at * w, h); g.clip(); g.clearRect(0, 0, w, h); g.fillStyle = lit(at * w); g.fill(whole); g.restore();
        blendIn(); return;
      }
      const n = clamp(Math.floor(w / 6), 1, BARS), pitch = w / n, wide = pitch * 0.6, gone = lit(Math.max(at * n, 8) * pitch), live = !state.isPaused;
      for (let i = 0; i < n; i++) {
        const u = (i + 0.5) / n;
        const v = sound.bars[Math.floor(u * share * BARS)] * (set.bar === "bars" ? 1 : 0.55 + 0.45 * (live ? spread(u, 0.9) : 0.5));
        const tall = Math.max(wide, v * h), x = i * pitch + (pitch - wide) / 2, part = clamp(at * n - i, 0, 1);
        g.fillStyle = idle; shape(x, (h - tall) / 2, wide, tall);
        if (part > 0) { g.globalAlpha = part; g.fillStyle = gone; shape(x, (h - tall) / 2, wide, tall); g.globalAlpha = 1; }
      }
      blendIn();
    }
    function spread(u, tight) {
      const x = clamp(u, 0, 1) * 11;
      let sum = 0, weight = 0;
      for (let k = 0; k < 12; k++) { const w = Math.exp(-((x - k) ** 2) * tight); sum += band[k] * w; weight += w; }
      return sum / weight;
    }
    const loud = (u, tight) => clamp(spread(u, tight) * (1 + 0.45 * beat) + 0.12 * beat, 0, 1);
    const glowInk = glow.getContext("2d"), glowData = glowInk.createImageData(96, 96);
    const rich = (c) => { const l = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11; return c.map((v) => clamp(l + (v - l) * 1.7, 0, 255)); };
    function drawGlow(colour, now) {
      const from = rich(colour.acc2), to = rich(colour.acc), px = glowData.data;
      for (let x = 0; x < 96; x++) {
        const u = (x + 0.5) / 96, l = clamp(loud(u + 0.03 * Math.sin(now * 0.7), 0.12) * 1.35, 0, 1);
        const c = mix(from, to, clamp(u + 0.08 * Math.sin(now * 0.3), 0, 1)), tall = 0.1 + 0.5 * l;
        for (let y = 0; y < 96; y++) {
          const up = (95.5 - y) / 96 * 1.1, d = up * room;
          const rim = Math.exp(-d / (2 + 6 * l)) * (0.3 + 0.7 * l), s = up / tall, bloom = Math.exp(-s * (0.6 + 0.4 * s)) * (0.15 + 0.75 * l);
          const fall = clamp((up - 0.65) / 0.45, 0, 1), a = (1 - (1 - rim) * (1 - bloom)) * (1 - fall * fall * (3 - 2 * fall)), i = (y * 96 + x) * 4;
          for (let k = 0; k < 3; k++) px[i + k] = c[k] + (255 - c[k]) * rim * 0.45;
          px[i + 3] = a * 215 + Math.random();
        }
      }
      glowInk.putImageData(glowData, 0, 0);
    }
    const ink = (c, a) => `rgb(${c.map(Math.round).join(" ")} / ${clamp(a, 0, 1).toFixed(3)})`;
    function drawWaves(colour, now) { // a slow tall swell at the back, quick small ripples in front
      const g = glowInk, w = glow.width, h = glow.height, long = w / h;
      g.clearRect(0, 0, w, h);
      for (let k = 0; k < 3; k++) {
        const c = mix(rich(colour.acc), rich(colour.acc2), 0.5 * k), crest = new Path2D();
        for (let x = 0; x <= w + 4; x += 4) {
          const u = x / w, l = loud((k + u) / 3, 0.5), turn = u * long * (1.9 + 2.3 * k) + now * (0.55 + 0.45 * k) * (k === 1 ? -1 : 1) + k * 2.1;
          const y = h * (1 - (0.3 - 0.11 * k + (0.55 - 0.13 * k) * l + (Math.sin(turn) + 0.5 * Math.sin(turn * 1.7 - now * 0.4 + k)) * (0.02 + (0.075 - 0.02 * k) * l)));
          if (x) crest.lineTo(x, y); else crest.moveTo(x, y);
        }
        const body = new Path2D(crest); body.lineTo(w + 4, h); body.lineTo(0, h); body.closePath();
        const fill = g.createLinearGradient(0, h * (0.35 + 0.2 * k), 0, h);
        fill.addColorStop(0, ink(c, 0.55 + 0.12 * k)); fill.addColorStop(1, ink(c, 0.24 + 0.2 * k));
        g.fillStyle = fill; g.fill(body);
        g.strokeStyle = ink(mix(c, WHITE, 0.3), 0.6 - 0.1 * k); g.lineWidth = 1.5; g.stroke(crest);
      }
    }
    function drawRise(colour) {
      const g = glowInk, r = glow.width / glow.clientWidth, h = glow.height, foot = Math.min(h * 0.16, 30 * r), most = h - foot, pitch = (span[1] - span[0]) * r / 64, wide = pitch * 0.56;
      g.clearRect(0, 0, glow.width, h);
      for (let k = 0; k < 64; k++) {
        const u = (k + 0.5) / 64, l = loud(u, 0.9), tall = Math.max(wide, most * l), t = clamp(l / 0.7, 0, 1);
        g.fillStyle = ink(mix(colour.acc2, colour.acc, u), 0.3 + 0.6 * t * t * (3 - 2 * t));
        g.beginPath(); g.roundRect(span[0] * r + k * pitch + (pitch - wide) / 2, set.visual === "centred" ? (most - tall) / 2 : most - tall, wide, tall, wide / 2); g.fill();
      }
    }
    function drawVisual(colour, now) {
      if (root.classList.contains("g-plain")) return;
      if (set.visual === "glow") drawGlow(colour, now); else if (set.visual === "waves") drawWaves(colour, now); else drawRise(colour);
    }
    // The visualizer fills what is left under the next song; the glow is only light, so it may reach behind it.
    function placeVisual() {
      const view = root.getBoundingClientRect(), above = (pane() === lines ? lines : [$("[data-act=playNext]"), $(".g-keys")].find((el) => !el.hidden)).getBoundingClientRect(), keys = $(".g-keys").getBoundingClientRect();
      room = Math.min(view.height * 0.42, view.height - above.bottom - 18);
      if (set.visual === "glow") room = Math.max(room, view.height * 0.2);
      root.classList.toggle("g-plain", set.visual === "off" || room < 56);
      const height = Math.max(1, Math.floor(set.visual === "glow" ? room * 1.1 : room)), r = Math.min(devicePixelRatio, 2);
      glow.style.height = `${height}px`;
      const size = set.visual === "glow" ? [96, 96] : [Math.max(1, Math.round(glow.clientWidth * r)), Math.round(height * r)];
      if (glow.width !== size[0] || glow.height !== size[1]) [glow.width, glow.height] = size;
      const left = glow.getBoundingClientRect().left;
      span = [keys.left - left, keys.right - left];
      dirty = true;
    }
    function applySettings() {
      const wide = set.wide === "on", box = $(".g-settings"), key = $("[data-act=settings]"), focused = document.activeElement;
      root.classList.toggle("g-wide", wide);
      if (wide !== (box.parentNode === $(".g-head"))) { // the volume takes the whole row, so the menu moves up beside Close
        if (wide) { $(".g-head .g-words").after(key); $(".g-head").append(box); } else { $(".g-devices").before(key); $(".g-devices").after(box); }
        if (box.contains(focused)) focused.focus({ preventScroll: true });
      }
      root.classList.toggle("g-hearts", set.heart === "on");
      $$("[data-set]").forEach((el) => { el.value = set[el.dataset.set]; });
      placeVisual(); placeMenu();
    }
    function placeMenu() { // moves up where the window is too short for it
      const box = $(".g-settings");
      box.style.marginTop = "";
      const over = box.getBoundingClientRect().bottom + 8 - root.clientHeight;
      if (over > 0) box.style.marginTop = `${-over / $(".g-panel").style.zoom}px`;
    }
    function frame(now) {
      frameId = requestAnimationFrame(frame);
      if (origin._state !== state) sync(origin._state);
      if (!view) return;
      const v = player.getVolume();
      if (Math.abs(v - volume) > 0.001) syncVolume(v);
      const s = Math.floor(progress() / 1000);
      if (s !== second && !state.isPaused && state.duration - s * 1000 < 15000) loudnessOf(state.nextItems?.find((x) => x.name)?.uri); // ready when the songs blend
      if (s !== second) { second = s; $$(".g-time").forEach((el) => { el.textContent = clock(s * 1000); }); bars.forEach(({ el }) => { el.setAttribute("aria-valuenow", s); el.setAttribute("aria-valuetext", clock(s * 1000)); }); dirty = true; }
      if (scrolledAt && now - scrolledAt > 10000 && (root.classList.contains("g-minimal") || !pane().matches(":hover"))) goHome(true);
      const nowAt = words?.timed ? lineAt(words, progress()) : -1;
      if (nowAt !== line) showLine(nowAt);
      const live = !state.isPaused, dt = Math.min((now - drawn) / 1000, 0.1);
      if (now - drawn < 30 || !(live || dirty || tint.t < 1 || now < switched)) return;
      drawn = now; dirty = false;
      tint.t = Math.min(tint.t + dt * 1000 / tint.time, 1);
      if (sound) listen(sound, heard() / 1000, notes); else notes.fill(0.3);
      for (let k = 0; k < 12; k++) band[k] += (notes[k] - band[k]) * (1 - Math.exp(-dt * (notes[k] > band[k] ? 18 : 5)));
      beat = sound && live && set.beat === "on" ? pulse(sound, heard() / 1000) : 0;
      const colour = tintNow(), minimal = root.classList.contains("g-minimal");
      if (!minimal || now < switched) drawBar(bars[0], colour);
      if (minimal || now < switched) { drawBar(bars[1], colour); if (live) drawVisual(colour, now / 1000); }
    }

    // ---- Layout ----
    function layout() {
      const W = root.clientWidth, H = root.clientHeight;
      const scale = clamp(Math.min(W, H) / 800, 0.9, 2.5), least = 360 * scale;
      const tall = !(W > H || (W >= 640 && W > H * 0.84)), whole = !tall && W - H >= least;
      const size = whole ? H : tall ? Math.min(W - 48, H * 0.46) : Math.min(H - 48, W - least - 24);
      $(".g-panel").style.zoom = scale;
      root.style.setProperty("--edge", `${36 * scale}px`); // the panel's own margin, at its zoom
      root.style.setProperty("--cover", `${Math.floor(size)}px`);
      root.classList.toggle("g-tall", tall); root.classList.toggle("g-framed", !tall && !whole);
      root.classList.toggle("g-short", H / scale < 700 || tall); root.classList.toggle("g-narrow", (W - size) / scale < 460);
      $(".g-side").style.width = tall ? "" : `${Math.floor(whole ? size : size + 24)}px`;
      glow.style.width = `${whole ? W - H : W}px`;
      bars.forEach((b) => { b.w = b.el.clientWidth; b.h = b.el.clientHeight; });
      placeVisual(); placeMenu();
      if (songs && !scrolledAt) goHome(false);
      dirty = true;
    }
    const sized = new ResizeObserver(layout);

    // ---- Controls ----
    const seek = (ms) => player.seek(Math.max(2, Math.round(ms))); // 0 and 1 would be read as fractions
    async function jump(item) {
      if (!item || songId(item) === songId(state.item)) return;
      const ahead = state.nextItems?.find((x) => songId(x) === songId(item));
      try {
        if (ahead || !songs.album || !songs.items.includes(item)) await origin.skipTo(ahead ?? item);
        else await origin.play({ uri: state.context.uri }, {}, { skipTo: { uri: item.uri } }); // an earlier track of the album
      } catch (e) { console.error("[Gradient]", e); Spicetify.showNotification("Couldn't play that song", true); }
    }
    function visit(uri) {
      const [, kind, id] = uri?.split(":") ?? [];
      if (!id) return;
      go(`/${kind}/${id}`);
    }
    function go(path) { close(); Spicetify.Platform.History.push(path); }
    function showDevices() {
      const box = $(".g-devices");
      const api = Spicetify.Platform.ConnectAPI, now = api.getState();
      box.replaceChildren(...now.devices.map((d) => {
        const b = document.createElement("button"), name = document.createElement("span"), active = d.id === now.activeDevice?.id;
        b.type = "button"; name.className = "g-name"; name.textContent = d.isLocal ? "This computer" : d.name; b.append(name);
        if (active) { b.className = "g-here"; b.insertAdjacentHTML("beforeend", icon("check", 16)); }
        b.disabled = d.isDisabled;
        b.onclick = async () => {
          box.hidden = true;
          if (!active) try { await api.transferPlayback(d.id); } catch (e) { console.error("[Gradient]", e); Spicetify.showNotification("Couldn't switch device", true); }
        };
        return b;
      }));
      box.hidden = false;
    }
    const isWhole = () => !!document.fullscreenElement;
    function toggleWhole() {
      if (isWhole()) document.exitFullscreen().catch(() => {});
      else document.documentElement.requestFullscreen().catch((e) => { console.error("[Gradient]", e); Spicetify.showNotification("Couldn't go full screen", true); }); // the whole page, so Spotify's messages still show
    }
    on(document, "fullscreenchange", () => {
      const whole = isWhole();
      root.classList.toggle("g-whole", whole);
      $("[data-act=whole]").setAttribute("aria-label", whole ? "Exit full screen" : "Full screen");
      windowButtons(false);
      layout();
    });
    const acts = {
      close: () => close(), whole: toggleWhole,
      toggle: () => player.togglePlay(), next: () => player.next(), prev: () => player.back(),
      shuffle: () => player.toggleShuffle(), repeat: () => player.toggleRepeat(),
      mute: () => player.setVolume(volume > 0 ? 0 : before),
      save: () => { const liked = root.classList.toggle("g-liked"); player.setHeart(liked); },
      devices: showDevices, settings: () => { $(".g-settings").hidden = false; placeMenu(); },
      songs: () => chooseTab("songs"), lyrics: () => chooseTab("lyrics"), mic: sing, mix: toggleBlend, home: () => goHome(true),
      album: () => visit(state.item.album?.uri), artist: () => visit(state.item.artists?.[0]?.uri),
      from: () => go(from.path),
      playPrev: async () => { if (heard() > 1500) await origin.seekTo(0); await origin.skipToPrevious(); }, // from later on, it would only restart the song
      playNext: () => jump(state.nextItems?.find((x) => x.name)),
      minimal: () => {
        const minimal = root.classList.toggle("g-minimal");
        cover.setAttribute("aria-label", minimal ? "Show everything" : "Minimal mode");
        showTab();
        switched = performance.now() + 500; dirty = true;
      }
    };
    on(root, "click", (e) => {
      const act = e.target.closest("[data-act]")?.dataset.act, at = e.target.closest(".g-row")?.dataset.at, sings = e.target.closest(".g-lyric")?.dataset.line;
      const shown = $(".g-pop:not([hidden])");
      if (shown === menu && !e.target.closest(".g-pop")) { // a click beside it only closes it, instead of playing a song
        const own = e.target.closest(".g-item.g-open"), other = act === "options" && !own;
        closeMenu();
        if (!other) return;
      } else if (shown && !e.target.closest(".g-pop")) {
        shown.hidden = true;
        if (shown.classList.contains(`g-${act}`)) return; // its own button closes it
      }
      if (act === "options") {
        const key = e.target.closest(".g-more");
        openMenu([...rows.children].indexOf(key.parentNode), { right: key.getBoundingClientRect().right, top: key.getBoundingClientRect().top, bottom: key.getBoundingClientRect().bottom });
        if (!e.detail) menu.firstChild?.focus(); // opened from the keyboard
      } else if (at !== undefined) jump(songs.items[at]);
      else if (sings !== undefined) { if (state.restrictions?.canSeek !== false) { scrolledAt = 0; root.classList.remove("g-strayed"); seek(words.lines[sings].at); } }
      else if (act) acts[act]();
    });
    on(rows, "contextmenu", (e) => {
      const at = [...rows.children].indexOf(e.target.closest(".g-item"));
      if (at < 0) return;
      e.preventDefault(); e.stopPropagation();
      openMenu(at, { left: e.clientX, top: e.clientY, bottom: e.clientY });
    });
    on(root, "change", (e) => {
      const key = e.target.dataset.set;
      if (!key) return;
      set[key] = e.target.value;
      Spicetify.LocalStorage.set(STORE, JSON.stringify(set));
      if (key === "back") paint();
      applySettings();
      if (key === "lyrics") { showLyrics(knownLyrics(state.item)); findLyrics(state.item); }
    });
    on(root, "input", (e) => {
      if (!e.target.matches(".g-volume")) return;
      const v = Number(e.target.value);
      cancelAnimationFrame(volumeFrame);
      volumeFrame = requestAnimationFrame(() => player.setVolume(v));
    });
    for (const bar of bars) {
      const { el } = bar;
      const point = (e) => { const r = el.getBoundingClientRect(); return clamp((e.clientX - r.left) / r.width, 0, 1); };
      const at = (e) => point(e) * state.duration;
      on(el, "pointerdown", (e) => { if (e.button || state.restrictions?.canSeek === false) return; el.setPointerCapture(e.pointerId); hold.press(at(e)); dirty = true; });
      on(el, "pointermove", (e) => { bar.over = state.restrictions?.canSeek === false ? null : point(e); hold.move(at(e)); dirty = true; });
      on(el, "pointerleave", () => { bar.over = null; dirty = true; });
      on(el, "pointerup", () => hold.release());
      on(el, "pointercancel", () => { hold.cancel(); dirty = true; });
      on(el, "keydown", (e) => {
        const step = { ArrowLeft: -5000, ArrowRight: 5000 }[e.key];
        if (!step || state.restrictions?.canSeek === false) return;
        e.preventDefault(); e.stopPropagation(); seek(clamp(progress() + step, 0, state.duration));
      });
    }
    for (const box of [list, lines]) {
      on(box, "wheel", () => { scrolledAt = performance.now(); closeMenu(); }, { passive: true });
      on(box, "scroll", () => {
        if (!scrolledAt || box !== pane()) return;
        const near = Math.abs(box.scrollTop - homeAt) <= 20;
        root.classList.toggle("g-strayed", !near); scrolledAt = near ? 0 : performance.now();
      }, { passive: true });
    }
    on(window, "keydown", (e) => {
      if (e.key !== "Escape") return;
      e.preventDefault(); e.stopPropagation();
      const shown = $(".g-pop:not([hidden])");
      if (shown === menu) { const key = $(".g-open .g-more"); closeMenu(); key?.focus({ preventScroll: true }); } else if (shown) shown.hidden = true; else if (isWhole()) { root.focus({ preventScroll: true }); toggleWhole(); } else close();
    }, { capture: true });

    function close() {
      if (!view) return;
      view = null;
      cancelAnimationFrame(frameId); cancelAnimationFrame(volumeFrame); clearTimeout(louderTimer); clearTimeout(soundTimer);
      undo.abort(); sized.disconnect();
      windowButtons(true);
      if (isWhole()) toggleWhole();
      if (main) main.inert = false;
      root.classList.add("g-out"); setTimeout(() => root.remove(), 180);
      onClose?.();
    }
    const main = document.getElementById("main");
    view = { close };
    document.body.append(root);
    if (main) main.inert = true;
    applySettings(); layout(); sync(origin._state);
    if (!view) return;
    windowButtons(false);
    syncVolume(player.getVolume());
    sized.observe(root); root.focus({ preventScroll: true });
    frameId = requestAnimationFrame(frame);
  }

  (function start() {
    if (!Spicetify?.Player?.origin || !Spicetify.Platform?.ConnectAPI || !Spicetify.Playbar?.Button || !Spicetify.showNotification || !Spicetify.LocalStorage) { setTimeout(start, 300); return; }
    windowButtons(true); // in case the page reloaded with the player open
    const key = new Spicetify.Playbar.Button("Gradient Player", icon("waveform", 16), () => {
      if (view) return view.close();
      open(() => { key.active = false; });
      key.active = !!view;
    });
    // Spicetify's own styling for this button no longer matches Spotify's buttons
    key.element.classList.add("gradient-key");
    const look = document.createElement("style");
    look.textContent = `button.gradient-key { display: flex; align-items: center; justify-content: center; width: 32px; height: 32px; padding: 0; border: 0; background: none; color: rgba(255, 255, 255, .7); cursor: pointer; }
button.gradient-key svg { display: block; }
button.gradient-key:hover { color: #fff; }
button.gradient-key.main-genericButton-buttonActive { color: var(--spice-button, #1ed760); }`;
    document.head.append(look);
  })();
})();
