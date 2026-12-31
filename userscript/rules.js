/*
 * HotsOff rules for the Hotstar webOS app (livingroom.hotstar.com).
 * Ported 1:1 from the standalone HotsOff 0.2.x user script.
 *
 *  1. Live/SSAI ads: drops "ssai" from the client_capabilities the player sends,
 *     so the server returns the clean, non ad-stitched stream. Same idea as the
 *     Morphe Android "Remove ads" patch (empty ssaiTag). The web app already
 *     uses this exact downgrade (removeSSAI -> ads:["non_ssai"]) as an error
 *     fallback, so the backend accepts it.
 *  2. VOD ads: removes preroll / midroll / pause-ad entries from the player
 *     "interventions" in API responses, blanks ssai_tag / live_stream_ad and
 *     removes display-ad widgets (DisplayAdWidget, ImageDisplayAdWidget, ...).
 *  3. Any VAST / VMAP ad response that still gets through is emptied (OffCore).
 *  4. Pause ads: drops the DELAYED_PAUSE_FOR_ADS event intervention that adds
 *     the DisplayAdContainerWidget overlay when the player is paused, and hides
 *     that overlay with CSS as a fallback.
 *  5. Removes the "Upgrade" / "Subscribe" side-nav entry and
 *     SubscriptionNudgeWidget banners.
 *  6. Blocks third-party telemetry (Coralogix RUM, GTM, Moat, Firebase logging).
 */
var HO = (function () {
  var isArray = OffCore.util.isArray;
  var hasOwn = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); };

  var AD_WIDGET_RE = /DisplayAd/;
  var AD_META_KEYS = ['preroll', 'midroll', 'instream_display', 'pause_ad'];
  var NUDGE_WIDGET_RE = /SubscriptionNudge/;
  var UPGRADE_TITLE_RE = /^\s*(upgrade|subscribe)\s*$/i;
  var PAUSE_AD_RE = /pause[-_ ]?ads?\b|DisplayAdContainer|instream_display/i;
  var api = null; // set in init, used for counters

  function count(k) { if (api) api.count(k); }

  // ---- 1. client capabilities: remove "ssai" --------------------------------
  function fixCaps(caps) {
    if (!caps || typeof caps !== 'object' || !isArray(caps.ads)) return false;
    var out = [];
    for (var i = 0; i < caps.ads.length; i++) {
      if (caps.ads[i] !== 'ssai') out.push(caps.ads[i]);
    }
    if (out.length === caps.ads.length) return false;
    if (!out.length) out.push('non_ssai');
    caps.ads = out;
    return true;
  }

  function fixCapsDeep(obj, depth) {
    if (!obj || typeof obj !== 'object' || depth > 6) return false;
    var changed = false;
    if (fixCaps(obj)) changed = true;
    for (var k in obj) {
      if (!hasOwn(obj, k)) continue;
      var v = obj[k];
      if (v && typeof v === 'object' && fixCapsDeep(v, depth + 1)) changed = true;
    }
    return changed;
  }

  function fixCapsString(str) {
    if (typeof str !== 'string' || str.indexOf('ssai') < 0) return str;
    var t = str.replace(/^\s+/, '');
    if (t.charAt(0) !== '{' && t.charAt(0) !== '[') return str;
    try {
      var obj = JSON.parse(str);
      if (fixCapsDeep(obj, 0)) { count('caps'); return JSON.stringify(obj); }
    } catch (e) {}
    return str;
  }

  function rewriteUrl(url) {
    if (typeof url !== 'string') return url;
    var q = url.indexOf('?');
    if (q < 0 || url.indexOf('ssai', q) < 0) return url;
    var hash = '';
    var h = url.indexOf('#', q);
    if (h >= 0) { hash = url.slice(h); url = url.slice(0, h); }
    var parts = url.slice(q + 1).split('&');
    var changed = false;
    for (var i = 0; i < parts.length; i++) {
      var eq = parts[i].indexOf('=');
      if (eq < 0) continue;
      var raw = parts[i].slice(eq + 1);
      var val;
      try { val = decodeURIComponent(raw.replace(/\+/g, ' ')); } catch (e) { continue; }
      if (val.indexOf('ssai') < 0) continue;
      var fixed = fixCapsString(val);
      if (fixed !== val) {
        parts[i] = parts[i].slice(0, eq + 1) + encodeURIComponent(fixed);
        changed = true;
      }
    }
    if (!changed) return url + hash;
    return url.slice(0, q + 1) + parts.join('&') + hash;
  }

  // ---- 2. response sanitizing -----------------------------------------------
  function stripAdMeta(item) {
    // Player interventions: { event_time_s, is_skippable, meta: { preroll|midroll|... } }
    var meta = item && item.meta;
    if (!meta || typeof meta !== 'object' || isArray(meta)) return false;
    var hit = false;
    for (var i = 0; i < AD_META_KEYS.length; i++) {
      if (hasOwn(meta, AD_META_KEYS[i])) { delete meta[AD_META_KEYS[i]]; hit = true; }
    }
    return hit;
  }

  function isEmptyObject(o) {
    for (var k in o) if (hasOwn(o, k)) return false;
    return true;
  }

  function templateMatches(item, re) {
    return (typeof item.template === 'string' && re.test(item.template)) ||
      (typeof item.widget_type === 'string' && re.test(item.widget_type));
  }

  function isAdWidget(item) {
    if (!item || typeof item !== 'object') return false;
    return templateMatches(item, AD_WIDGET_RE) || templateMatches(item, NUDGE_WIDGET_RE);
  }

  // Side-nav entry: { title: "Upgrade", default_icon, active_icon, actions, sub_items }
  function isUpgradeNavItem(item) {
    if (!item || typeof item !== 'object') return false;
    if (typeof item.title !== 'string' || !UPGRADE_TITLE_RE.test(item.title)) return false;
    return 'default_icon' in item || 'active_icon' in item || 'actions' in item;
  }

  // { event_name: "DELAYED_PAUSE_FOR_ADS", meta: { compose_display: { add_widget ... } } }
  function isPauseAdIntervention(item) {
    if (!item || typeof item !== 'object' || typeof item.event_name !== 'string') return false;
    if (/PAUSE/i.test(item.event_name) && /ADS?\b|_ADS?_/i.test(item.event_name)) return true;
    try {
      return !!item.meta && PAUSE_AD_RE.test(JSON.stringify(item.meta));
    } catch (e) {
      return false;
    }
  }

  function sanitize(node, depth) {
    if (!node || typeof node !== 'object' || depth > 40) return false;
    var changed = false;

    if (isArray(node)) {
      for (var i = node.length - 1; i >= 0; i--) {
        var item = node[i];
        if (isAdWidget(item) || isUpgradeNavItem(item) || isPauseAdIntervention(item)) {
          node.splice(i, 1); changed = true; continue;
        }
        if (stripAdMeta(item)) {
          changed = true;
          if (isEmptyObject(item.meta)) { node.splice(i, 1); continue; }
        }
        if (sanitize(item, depth + 1)) changed = true;
      }
      return changed;
    }

    for (var k in node) {
      if (!hasOwn(node, k)) continue;
      var v = node[k];
      if ((k === 'ssai_tag' || k === 'ssaiTag') && typeof v === 'string' && v) {
        node[k] = ''; changed = true; continue;
      }
      if (k === 'live_stream_ad' && v) { node[k] = null; changed = true; continue; }
      // Remote config flag (Firebase entries are strings, defaults are booleans).
      if (k === 'web.playback.enableSSAI' && v !== false && v !== 'false') {
        node[k] = typeof v === 'string' ? 'false' : false; changed = true; continue;
      }
      if (k === 'client_capabilities' || k === 'clientCapabilities') {
        if (fixCaps(v)) { count('caps'); changed = true; }
      }
      if (v && typeof v === 'object' && sanitize(v, depth + 1)) changed = true;
    }
    return changed;
  }

  // Cached capabilities in storage (read on start, before any request).
  function fixStoredCaps(win) {
    var stores = [];
    try { stores.push(win.localStorage); } catch (e) {}
    try { stores.push(win.sessionStorage); } catch (e) {}
    for (var s = 0; s < stores.length; s++) {
      var st = stores[s];
      if (!st) continue;
      try {
        for (var i = 0; i < st.length; i++) {
          var key = st.key(i);
          var val = st.getItem(key);
          if (!val || val.indexOf('ssai') < 0 || val.indexOf('"ads"') < 0) continue;
          var fixed = fixCapsString(val);
          if (fixed !== val) st.setItem(key, fixed);
        }
      } catch (e) {}
    }
  }

  return {
    setApi: function (a) { api = a; },
    rewriteUrl: rewriteUrl,
    fixCapsString: fixCapsString,
    sanitize: sanitize,
    fixStoredCaps: fixStoredCaps
  };
})();

OffCore.run({
  name: 'HotsOff',
  version: SERVICE_VERSION,
  debugBodies: /hotstar\.com\/api\/.*(watch|play)/i,
  pages: /(^|\.)hotstar\.com$/,

  telemetry: /rum-ingress-coralogix\.com|api\.coralogix\.com|googletagmanager\.com|google-analytics\.com|moatads\.com|firebaselogging\.googleapis\.com|firebaselogging-pa\.googleapis\.com|hspx\.hotstar\.com/i,

  json: [{
    url: /hotstar\.com|hotstarext\.com|firebaseremoteconfig\.googleapis\.com/i,
    name: 'sanitize',
    fn: function (obj) { return HO.sanitize(obj, 0); }
  }],

  rewriteUrl: HO.rewriteUrl,
  rewriteBody: function (url, body) { return HO.fixCapsString(body); },

  css: '[data-testid="pause-ad-skin-container"],.PAUSE_AD_BACKGROUND_GRADIENT' +
    '{display:none!important;visibility:hidden!important;opacity:0!important}',

  init: function (api) {
    HO.setApi(api);
    api.hotsoff = HO; // debug / tests
    HO.fixStoredCaps(window);
  }
});
