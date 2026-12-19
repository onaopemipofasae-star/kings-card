/* King's Card — card artwork, drawn as SVG so it stays sharp at any size.
   Original designs: ivory stock, oxblood ink, each shape filled with a resist-dye (adire) motif. */
(function (root) {
  'use strict';
  var KC = root.KC = root.KC || {};

  var INK = '#7D1424', INK_DEEP = '#4E0A16', STOCK = '#F7EEDA', STOCK_EDGE = '#DCCBA2', GOLD = '#E9B44C', GOLD_DEEP = '#B8862B';

  var LABEL = { holdon: 'Hold on', pick2: 'Pick two', pick3: 'Pick three', suspend: 'Suspension', market: 'General market', whot: 'Any shape' };
  var SHAPE_NAME = { circle: 'Circle', triangle: 'Triangle', cross: 'Cross', square: 'Square', star: 'Star' };

  function starPath(R, r) {
    var p = '';
    for (var i = 0; i < 10; i++) {
      var rad = i % 2 ? r : R, a = -Math.PI / 2 + i * Math.PI / 5;
      p += (i ? 'L' : 'M') + (rad * Math.cos(a)).toFixed(2) + ' ' + (rad * Math.sin(a)).toFixed(2);
    }
    return p + 'Z';
  }
  function triPath(R) {
    var h = R * 0.92;
    return 'M0 ' + (-R * 0.98).toFixed(2) + 'L' + (R * 1.02).toFixed(2) + ' ' + (h * 0.8).toFixed(2) + 'L' + (-R * 1.02).toFixed(2) + ' ' + (h * 0.8).toFixed(2) + 'Z';
  }
  function crossPath(R, a) {
    return 'M' + (-a) + ' ' + (-R) + 'H' + a + 'V' + (-a) + 'H' + R + 'V' + a + 'H' + a + 'V' + R + 'H' + (-a) + 'V' + a + 'H' + (-R) + 'V' + (-a) + 'H' + (-a) + 'Z';
  }

  /* One shape centred on 0,0 with radius R. `detail` adds the motif inside. */
  function shape(s, R, ink, paper, detail, extra) {
    var o = '', sw = Math.max(0.6, R * 0.055);
    if (s === 'circle') {
      o += '<circle r="' + R + '" fill="' + ink + '"/>';
      if (detail) {
        o += '<circle r="' + (R * 0.7) + '" fill="none" stroke="' + paper + '" stroke-width="' + (sw * 1.5) + '" stroke-dasharray="0.1 ' + (R * 0.22) + '" stroke-linecap="round"/>';
        o += '<circle r="' + (R * 0.4) + '" fill="none" stroke="' + paper + '" stroke-width="' + sw + '"/>';
        o += '<circle r="' + (R * 0.13) + '" fill="' + paper + '"/>';
      }
    } else if (s === 'triangle') {
      o += '<path d="' + triPath(R) + '" fill="' + ink + '" stroke="' + ink + '" stroke-width="' + (R * 0.12) + '" stroke-linejoin="round"/>';
      if (detail) {
        o += '<g transform="translate(0 ' + (R * 0.16) + ')">';
        o += '<path d="' + triPath(R * 0.52) + '" fill="none" stroke="' + paper + '" stroke-width="' + sw + '" stroke-linejoin="round"/>';
        o += '<path d="' + triPath(R * 0.2) + '" fill="' + paper + '" transform="rotate(180) translate(0 ' + (-R * 0.06) + ')"/>';
        o += '</g>';
      }
    } else if (s === 'cross') {
      var a = +(R * 0.36).toFixed(2);
      o += '<path d="' + crossPath(R, a) + '" fill="' + ink + '" stroke="' + ink + '" stroke-width="' + (R * 0.1) + '" stroke-linejoin="round"/>';
      if (detail) {
        var e = R * 0.72;
        o += '<path d="M' + (-e) + ' 0H' + e + 'M0 ' + (-e) + 'V' + e + '" stroke="' + paper + '" stroke-width="' + sw + '" stroke-linecap="round" stroke-dasharray="' + (R * 0.14) + ' ' + (R * 0.14) + '"/>';
        o += '<rect x="' + (-R * 0.16) + '" y="' + (-R * 0.16) + '" width="' + (R * 0.32) + '" height="' + (R * 0.32) + '" fill="' + paper + '" transform="rotate(45)"/>';
      }
    } else if (s === 'square') {
      var h = R * 0.86;
      o += '<rect x="' + (-h) + '" y="' + (-h) + '" width="' + (2 * h) + '" height="' + (2 * h) + '" rx="' + (R * 0.12) + '" fill="' + ink + '"/>';
      if (detail) {
        var t = h / 3, g = h * 0.74;
        o += '<path d="M' + (-t) + ' ' + (-g) + 'V' + g + 'M' + t + ' ' + (-g) + 'V' + g + 'M' + (-g) + ' ' + (-t) + 'H' + g + 'M' + (-g) + ' ' + t + 'H' + g + '" stroke="' + paper + '" stroke-width="' + sw + '" stroke-linecap="round"/>';
        [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]].forEach(function (c) {
          o += '<circle cx="' + (c[0] * t * 2) + '" cy="' + (c[1] * t * 2) + '" r="' + (R * 0.09) + '" fill="' + paper + '"/>';
        });
      }
    } else if (s === 'star') {
      o += '<path d="' + starPath(R * 1.08, R * 0.47) + '" fill="' + ink + '" stroke="' + ink + '" stroke-width="' + (R * 0.1) + '" stroke-linejoin="round"/>';
      if (detail && extra != null) {
        o += '<text y="' + (R * 0.2) + '" text-anchor="middle" font-family="Caprasimo, Georgia, serif" font-size="' + (R * 0.52) + '" fill="' + paper + '">' + extra + '</text>';
      } else if (detail) {
        o += '<circle r="' + (R * 0.16) + '" fill="' + paper + '"/>';
      }
    }
    return o;
  }

  function crown(R, fill, gem) {
    // three peaks on a band
    var o = '<path d="M' + (-R) + ' ' + (R * 0.34) + 'L' + (-R * 1.06) + ' ' + (-R * 0.42) + 'L' + (-R * 0.48) + ' ' + (R * 0.02) + 'L0 ' + (-R * 0.74) + 'L' + (R * 0.48) + ' ' + (R * 0.02) + 'L' + (R * 1.06) + ' ' + (-R * 0.42) + 'L' + R + ' ' + (R * 0.34) + 'Z" fill="' + fill + '" stroke="' + fill + '" stroke-width="' + (R * 0.08) + '" stroke-linejoin="round"/>';
    o += '<rect x="' + (-R) + '" y="' + (R * 0.46) + '" width="' + (2 * R) + '" height="' + (R * 0.24) + '" rx="' + (R * 0.08) + '" fill="' + fill + '"/>';
    o += '<circle cx="0" cy="' + (-R * 0.86) + '" r="' + (R * 0.13) + '" fill="' + fill + '"/>';
    o += '<circle cx="' + (-R * 1.1) + '" cy="' + (-R * 0.52) + '" r="' + (R * 0.11) + '" fill="' + fill + '"/>';
    o += '<circle cx="' + (R * 1.1) + '" cy="' + (-R * 0.52) + '" r="' + (R * 0.11) + '" fill="' + fill + '"/>';
    if (gem) {
      o += '<circle cx="0" cy="' + (R * 0.12) + '" r="' + (R * 0.13) + '" fill="' + gem + '"/>';
      o += '<circle cx="' + (-R * 0.52) + '" cy="' + (R * 0.2) + '" r="' + (R * 0.08) + '" fill="' + gem + '"/>';
      o += '<circle cx="' + (R * 0.52) + '" cy="' + (R * 0.2) + '" r="' + (R * 0.08) + '" fill="' + gem + '"/>';
    }
    return o;
  }

  function corner(n, s, ink, paper) {
    var two = n >= 10;
    var o = '<text x="15.5" y="25" text-anchor="middle" font-family="Caprasimo, Georgia, serif" font-size="' + (two ? 17 : 20) + '" fill="' + ink + '"' + (two ? ' letter-spacing="-0.8"' : '') + '>' + n + '</text>';
    if (s !== 'whot') o += '<g transform="translate(15.5 36.5)">' + shape(s, 5.4, ink, paper, false) + '</g>';
    else o += '<g transform="translate(15.5 35.5)">' + crown(5, ink) + '</g>';
    return o;
  }

  function face(card, rules) {
    var E = KC.Engine;
    var act = rules ? E.actionName(rules, card.n) : null;
    var o = '<svg viewBox="0 0 100 140" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">';
    if (card.s === 'whot') {
      o += '<rect x="1" y="1" width="98" height="138" rx="9" fill="url(#kc-wg)" stroke="' + GOLD_DEEP + '" stroke-width="1"/>';
      o += '<rect x="6" y="6" width="88" height="128" rx="6" fill="none" stroke="' + GOLD + '" stroke-width="0.9" opacity="0.7"/>';
      o += corner(20, 'whot', STOCK, INK);
      o += '<g transform="rotate(180 50 70)">' + corner(20, 'whot', STOCK, INK) + '</g>';
      o += '<circle cx="50" cy="68" r="27" fill="none" stroke="' + GOLD + '" stroke-width="1.2" stroke-dasharray="0.1 4.2" stroke-linecap="round"/>';
      o += '<g transform="translate(50 70)">' + crown(17, GOLD, INK_DEEP) + '</g>';
      o += '<text x="50" y="113" text-anchor="middle" font-family="Figtree, sans-serif" font-weight="700" font-size="8.2" fill="' + GOLD + '">' + LABEL.whot + '</text>';
    } else {
      o += '<rect x="1" y="1" width="98" height="138" rx="9" fill="' + STOCK + '" stroke="' + STOCK_EDGE + '" stroke-width="1"/>';
      o += '<rect x="6" y="6" width="88" height="128" rx="6" fill="none" stroke="' + INK + '" stroke-width="0.8" opacity="0.28"/>';
      o += corner(card.n, card.s, INK, STOCK);
      o += '<g transform="rotate(180 50 70)">' + corner(card.n, card.s, INK, STOCK) + '</g>';
      o += '<g transform="translate(50 ' + (act ? 67 : 70) + ')">' + shape(card.s, 25, INK, STOCK, true, card.s === 'star' ? card.n * 2 : null) + '</g>';
      if (act) {
        var txt = LABEL[act];
        var w = txt.length * 4.5 + 12;
        o += '<rect x="' + (50 - w / 2) + '" y="103.5" width="' + w + '" height="13" rx="6.5" fill="' + INK + '"/>';
        o += '<text x="50" y="112.8" text-anchor="middle" font-family="Figtree, sans-serif" font-weight="700" font-size="7.8" fill="' + STOCK + '">' + txt + '</text>';
      }
    }
    return o + '</svg>';
  }

  var backSvg = null;
  function back() {
    if (backSvg) return backSvg;
    var o = '<svg viewBox="0 0 100 140" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">';
    o += '<rect x="1" y="1" width="98" height="138" rx="9" fill="' + STOCK + '" stroke="' + STOCK_EDGE + '" stroke-width="1"/>';
    o += '<rect x="6" y="6" width="88" height="128" rx="6" fill="url(#kc-bp)"/>';
    o += '<rect x="6" y="6" width="88" height="128" rx="6" fill="none" stroke="' + GOLD_DEEP + '" stroke-width="1"/>';
    o += '<circle cx="50" cy="70" r="21" fill="#141C5C" stroke="' + GOLD + '" stroke-width="1.6"/>';
    o += '<g transform="translate(50 72)">' + crown(11, GOLD) + '</g>';
    backSvg = o + '</svg>';
    return backSvg;
  }

  /* Standalone icons (shape chooser, "needs" chip, rule rows). */
  function shapeIcon(s, ink, paper) {
    return '<svg viewBox="-32 -32 64 64" aria-hidden="true">' + shape(s, 25, ink || INK, paper || STOCK, true) + '</svg>';
  }
  function crownIcon(fill, gem) {
    return '<svg viewBox="-34 -30 68 56" aria-hidden="true">' + crown(26, fill || GOLD, gem) + '</svg>';
  }

  KC.Cards = { face: face, back: back, shapeIcon: shapeIcon, crownIcon: crownIcon, LABEL: LABEL, SHAPE_NAME: SHAPE_NAME };
})(typeof window !== 'undefined' ? window : globalThis);
