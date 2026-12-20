/* King's Card — game history.
   Every finished round or knockout stage is written down with the time it ended, who sat at the
   table and what each player was left holding. Kept on this phone only. */
(function (root) {
  'use strict';
  var KC = root.KC = root.KC || {};
  var KEY = 'kingscard.history.v1';
  var MAX = 400; // oldest results drop off after this many

  function load() {
    try {
      var a = JSON.parse(root.localStorage.getItem(KEY) || '[]');
      return Array.isArray(a) ? a : [];
    } catch (e) { return []; }
  }
  function save(list) {
    try { root.localStorage.setItem(KEY, JSON.stringify(list.slice(-MAX))); } catch (e) {}
  }

  function add(entry) {
    var list = load();
    list.push(entry);
    save(list);
  }
  function clear() { try { root.localStorage.removeItem(KEY); } catch (e) {} }

  /* A result counts as one finished game for this player when the game was decided,
     or when this player was knocked out (their game ended there). Stages only watched do not count. */
  function countsAsGame(e) { return !e.watched && (e.final || e.meOut); }

  function stats(list) {
    var games = 0, won = 0, streak = 0, best = 0;
    list.forEach(function (e) {
      if (!countsAsGame(e)) return;
      games++;
      if (e.meWon) { won++; streak++; best = Math.max(best, streak); } else streak = 0;
    });
    return { games: games, won: won, lost: games - won, streak: streak, best: best };
  }

  /* What happened, in the player's own terms. */
  function describe(e) {
    var ko = e.ko && e.ko !== 'off';
    if (ko) {
      if (e.final) {
        if (e.meWon) return { title: 'You are the champion', tag: 'Won', tone: 'gold' };
        if (e.meOut) return { title: 'Lost the final to ' + e.win, tag: 'Lost', tone: 'red' };
        return { title: e.win + ' is the champion', tag: 'Watched', tone: '' };
      }
      if (e.meOut) return { title: 'Out in the ' + String(e.stage || 'knockout').toLowerCase(), tag: 'Out', tone: 'red' };
      if (e.watched) return { title: (e.stage || 'Stage') + ' played', tag: 'Watched', tone: '' };
      return { title: 'Through the ' + String(e.stage || 'stage').toLowerCase(), tag: 'Through', tone: 'green' };
    }
    if (e.need > 1 && !e.final) {
      return e.meWon ? { title: 'You took round ' + e.round, tag: 'Round', tone: 'green' } : { title: e.win + ' took round ' + e.round, tag: 'Round', tone: '' };
    }
    var tail = e.need > 1 ? ' the game' : '';
    return e.meWon ? { title: 'You won' + tail, tag: 'Won', tone: 'gold' } : { title: e.win + ' won' + tail, tag: 'Lost', tone: 'red' };
  }

  function sameDay(a, b) { return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate(); }
  function dayLabel(ts, now) {
    var d = new Date(ts), n = new Date(now || Date.now());
    if (sameDay(d, n)) return 'Today';
    var y = new Date(n.getTime()); y.setDate(n.getDate() - 1);
    if (sameDay(d, y)) return 'Yesterday';
    var DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    return DAYS[d.getDay()] + ' ' + d.getDate() + ' ' + MONTHS[d.getMonth()] + (d.getFullYear() !== n.getFullYear() ? ' ' + d.getFullYear() : '');
  }
  function timeLabel(ts) {
    var d = new Date(ts), h = d.getHours(), m = d.getMinutes();
    var ap = h >= 12 ? 'pm' : 'am';
    h = h % 12; if (h === 0) h = 12;
    return h + ':' + (m < 10 ? '0' : '') + m + ' ' + ap;
  }

  KC.History = { load: load, add: add, clear: clear, stats: stats, describe: describe, countsAsGame: countsAsGame, dayLabel: dayLabel, timeLabel: timeLabel };
  if (typeof module !== 'undefined' && module.exports) module.exports = KC;
})(typeof window !== 'undefined' ? window : globalThis);
