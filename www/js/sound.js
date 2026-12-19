/* King's Card — sound and vibration.
   Every sound is synthesised with Web Audio, so the app carries no audio files and works offline.
   The call-outs use a talking-drum voice (a pitched drum that bends between notes). */
(function (root) {
  'use strict';
  var KC = root.KC = root.KC || {};

  var ctx = null, master = null, noiseBuf = null;
  var enabled = true, hapticsOn = true;

  function ensure() {
    if (ctx) return ctx;
    var AC = root.AudioContext || root.webkitAudioContext;
    if (!AC) return null;
    try {
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.9;
      var comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14; comp.ratio.value = 4;
      master.connect(comp); comp.connect(ctx.destination);
      var len = ctx.sampleRate;
      noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
      var d = noiseBuf.getChannelData(0);
      for (var i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    } catch (e) { ctx = null; }
    return ctx;
  }

  function unlock() {
    if (!ensure()) return;
    if (ctx.state === 'suspended') { try { ctx.resume(); } catch (e) {} }
  }

  function now() { return ctx.currentTime; }

  // A burst of filtered noise: the body of every card sound.
  function noise(t, dur, freq, q, gain, type, freqEnd) {
    var src = ctx.createBufferSource(); src.buffer = noiseBuf;
    src.playbackRate.value = 0.8 + Math.random() * 0.5;
    var f = ctx.createBiquadFilter(); f.type = type || 'bandpass';
    f.frequency.setValueAtTime(freq, t); f.Q.value = q || 1;
    if (freqEnd) f.frequency.exponentialRampToValueAtTime(freqEnd, t + dur);
    var g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(master);
    src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.02);
  }

  function tone(t, dur, f0, f1, gain, type, attack) {
    var o = ctx.createOscillator(); o.type = type || 'sine';
    o.frequency.setValueAtTime(f0, t);
    if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur * 0.9);
    var g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + (attack || 0.005));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(master);
    o.start(t); o.stop(t + dur + 0.02);
  }

  // Talking drum: a skin hit whose pitch slides from f0 to f1.
  function drum(t, f0, f1, dur, gain) {
    gain = gain || 0.5;
    tone(t, dur, f0, f1, gain, 'triangle', 0.004);
    tone(t, dur * 0.7, f0 * 1.5, f1 * 1.5, gain * 0.22, 'sine', 0.004);
    noise(t, 0.035, 900, 0.8, gain * 0.5, 'bandpass');
  }

  // Plucked note for the win tune.
  function pluck(t, f, dur, gain) {
    tone(t, dur, f, f, gain, 'triangle', 0.003);
    tone(t, dur * 0.5, f * 2, f * 2, gain * 0.3, 'sine', 0.003);
  }

  var S = {
    tap: function (t) { tone(t, 0.05, 520, 380, 0.18, 'triangle'); },
    card: function (t) { // a card slapped on the pile
      noise(t, 0.07, 2600, 0.7, 0.5, 'bandpass', 900);
      tone(t + 0.012, 0.09, 150, 70, 0.42, 'sine');
    },
    slide: function (t) { noise(t, 0.1, 1800, 0.9, 0.22, 'bandpass', 4200); },
    flip: function (t) { noise(t, 0.05, 3200, 1.2, 0.2, 'bandpass'); },
    shuffle: function (t) {
      for (var i = 0; i < 16; i++) {
        var tt = t + i * 0.038 + Math.random() * 0.008;
        noise(tt, 0.045, 2200 + i * 90, 1.1, 0.2, 'bandpass');
      }
      noise(t + 0.66, 0.16, 1400, 0.6, 0.28, 'bandpass', 500);
      tone(t + 0.7, 0.1, 130, 70, 0.3, 'sine');
    },
    invalid: function (t) { tone(t, 0.09, 170, 150, 0.22, 'square'); tone(t + 0.1, 0.12, 140, 120, 0.2, 'square'); },
    turn: function (t) { pluck(t, 784, 0.25, 0.16); pluck(t + 0.1, 1046.5, 0.35, 0.14); },
    holdon: function (t) { drum(t, 300, 300, 0.16); drum(t + 0.17, 300, 340, 0.24); },
    pick2: function (t) { drum(t, 380, 250, 0.2); drum(t + 0.2, 300, 190, 0.3); },
    pick3: function (t) { drum(t, 400, 300, 0.16); drum(t + 0.15, 330, 240, 0.16); drum(t + 0.3, 270, 150, 0.36, 0.6); },
    suspend: function (t) { drum(t, 420, 160, 0.5, 0.5); noise(t, 0.3, 5000, 0.8, 0.08, 'highpass'); },
    market: function (t) {
      for (var i = 0; i < 4; i++) noise(t + i * 0.085, 0.05, 5200, 1.4, 0.2, 'bandpass');
      drum(t + 0.36, 260, 330, 0.26);
    },
    whot: function (t) {
      drum(t, 220, 440, 0.32, 0.45);
      [659.3, 784, 987.8, 1318.5].forEach(function (f, i) { pluck(t + 0.16 + i * 0.07, f, 0.4, 0.12); });
    },
    need: function (t) { drum(t, 280, 360, 0.18, 0.4); drum(t + 0.16, 360, 360, 0.2, 0.4); },
    defend: function (t) { tone(t, 0.14, 500, 900, 0.2, 'triangle'); drum(t + 0.08, 330, 420, 0.22); },
    last: function (t) { pluck(t, 1046.5, 0.3, 0.2); pluck(t + 0.13, 1318.5, 0.5, 0.2); drum(t, 340, 340, 0.12, 0.3); },
    caught: function (t) { tone(t, 0.22, 196, 150, 0.25, 'sawtooth'); tone(t + 0.2, 0.34, 150, 98, 0.25, 'sawtooth'); },
    reshuffle: function (t) { for (var i = 0; i < 9; i++) noise(t + i * 0.05, 0.05, 2000 + i * 120, 1.1, 0.18, 'bandpass'); },
    win: function (t) {
      // drum roll into a bright run up the scale
      for (var i = 0; i < 6; i++) drum(t + i * 0.07, 240 + i * 18, 250 + i * 18, 0.09, 0.3);
      [523.3, 659.3, 784, 1046.5, 1318.5, 1568].forEach(function (f, i) { pluck(t + 0.46 + i * 0.09, f, 0.5, 0.2); });
      pluck(t + 1.05, 2093, 0.9, 0.18); pluck(t + 1.05, 1568, 0.9, 0.14); pluck(t + 1.05, 1046.5, 0.9, 0.14);
      drum(t + 1.05, 200, 260, 0.5, 0.5);
    },
    lose: function (t) { drum(t, 300, 240, 0.25, 0.45); drum(t + 0.26, 240, 180, 0.3, 0.45); drum(t + 0.56, 180, 110, 0.6, 0.5); },
    count: function (t) { for (var i = 0; i < 5; i++) pluck(t + i * 0.09, 440 + i * 55, 0.14, 0.12); }
  };

  function play(name, delayMs) {
    if (!enabled || !ensure() || !S[name]) return;
    if (ctx.state === 'suspended') { try { ctx.resume(); } catch (e) {} }
    try { S[name](now() + (delayMs || 0) / 1000 + 0.01); } catch (e) {}
  }

  function haptic(ms) {
    if (!hapticsOn) return;
    try {
      if (root.KCBridge && root.KCBridge.vibrate) root.KCBridge.vibrate(ms || 15);
      else if (root.navigator && navigator.vibrate) navigator.vibrate(ms || 15);
    } catch (e) {}
  }

  KC.Sound = {
    play: play, unlock: unlock, haptic: haptic,
    setEnabled: function (v) { enabled = !!v; },
    setHaptics: function (v) { hapticsOn = !!v; },
    names: Object.keys(S)
  };
})(typeof window !== 'undefined' ? window : globalThis);
