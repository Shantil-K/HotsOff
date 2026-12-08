// HotsOff rule tests (ported from the standalone 0.2.x suite). Run: node tests/rules.test.js
'use strict';
const assert = require('assert');
const path = require('path');
const { load } = require('../core/test/harness');

const ROOT = path.join(__dirname, '..');
const ORIGIN = 'https://livingroom.hotstar.com';

(async function () {
  const t = load(ROOT, {
    hostname: 'livingroom.hotstar.com',
    localStorage: { caps: JSON.stringify({ value: { clientCapabilities: { ads: ['non_ssai', 'ssai'], package: ['dash'] } } }) },
    responses: [
      { match: /vast/, body: '<?xml version="1.0"?><VAST version="3.0"><Ad id="1"><InLine/></Ad></VAST>', type: 'application/xml' },
      { match: /plainvast/, body: '<VAST version="3.0"><Ad id="2"/></VAST>', type: 'text/plain' },
      { match: /hotstar\.com/, body: { ssai_tag: 'abc' } }
    ]
  });
  const api = t.api, I = api.internal, HO = api.hotsoff;
  assert(api && HO, 'debug handle');
  assert.strictEqual(t.svc.target.appIds[0], 'hotstar');
  assert(t.src.indexOf('HotsOff user script') > 0 && t.src.indexOf('__HOTSOFF__') > 0, 'marker + global');

  // URL rewrite
  const caps = encodeURIComponent(JSON.stringify({ ads: ['non_ssai', 'ssai'], container: ['fmp4'] }));
  const u = HO.rewriteUrl('/api/internal/bff/v2/slugs/in/watch?client_capabilities=' + caps + '&x=1#h');
  const got = JSON.parse(decodeURIComponent(u.split('client_capabilities=')[1].split('&')[0]));
  assert.deepStrictEqual(got.ads, ['non_ssai']); assert(u.endsWith('&x=1#h'));
  assert.strictEqual(HO.rewriteUrl('/a?b=1'), '/a?b=1');
  // ssai-only -> non_ssai
  assert.deepStrictEqual(JSON.parse(HO.fixCapsString('{"client_capabilities":{"ads":["ssai"]}}')).client_capabilities.ads, ['non_ssai']);
  // storage fixed at start
  assert.deepStrictEqual(JSON.parse(t.win.localStorage.getItem('caps')).value.clientCapabilities.ads, ['non_ssai']);

  // Response sanitize
  const resp = { success: { page: { spaces: { tray: { widget_wrappers: [
    { template: 'DisplayAdContainerWidget', widget: {} }, { template: 'HorizontalContentPosterWidget', widget: { data: {} } }] } },
    player: { data: { player_config: { media_asset_v2: {} }, live_stream_ad: { ssai_tag: 'x' },
      interventions: [{ event_time_s: 0, meta: { preroll: { url: 'vast' } } }, { event_time_s: 300, meta: { midroll: {} } },
        { event_time_s: 900, meta: { action_handler: { a: 1 } } }, { event_time_s: 5, meta: { midroll: {}, compose_display: {} } }],
      user: { ssaiTag: 'tag1' } }, 'web.playback.enableSSAI': 'true' } } } };
  const out = JSON.parse(I.transformText(ORIGIN + '/api/internal/bff/v2/page', JSON.stringify(resp)));
  const ww = out.success.page.spaces.tray.widget_wrappers;
  assert.strictEqual(ww.length, 1); assert.strictEqual(ww[0].template, 'HorizontalContentPosterWidget');
  const d = out.success.page.player.data;
  assert.strictEqual(d.live_stream_ad, null); assert.strictEqual(d.user.ssaiTag, '');
  assert.deepStrictEqual(d.interventions.map(x => x.event_time_s), [900, 5]);
  assert.deepStrictEqual(Object.keys(d.interventions[1].meta), ['compose_display']);
  assert.strictEqual(out.success.page.player['web.playback.enableSSAI'], 'false');
  // unchanged JSON -> null; non hotstar json untouched
  assert.strictEqual(I.transformText(ORIGIN + '/x', '{"a":1}'), null);
  assert.strictEqual(I.transformText('https://example.com/x', '{"ssai_tag":"a"}'), null);
  // Firebase remote config is a JSON target too
  assert.strictEqual(JSON.parse(I.transformText('https://firebaseremoteconfig.googleapis.com/v1/x',
    '{"entries":{"web.playback.enableSSAI":"true"}}')).entries['web.playback.enableSSAI'], 'false');
  // VAST / VMAP
  assert(/<VAST version="4.0"><\/VAST>/.test(I.transformText('https://ads.x/vast', '<?xml version="1.0"?><VAST version="3.0"><Ad id="1"></Ad></VAST>')));
  assert(/VMAP/.test(I.transformText('https://ads.x/v', '<vmap:VMAP xmlns:vmap="x" version="1.0"><vmap:AdBreak/></vmap:VMAP>')));
  assert.strictEqual(I.transformText('https://x/manifest.mpd', '<?xml version="1.0"?><MPD></MPD>'), null);

  // Pause ad + upgrade nav
  const page2 = { success: { player: { data: { event_interventions: [
    { event_name: 'DELAYED_PAUSE_FOR_ADS', meta: { compose_display: { operation: { add_widget: { widget: { widget_url: '/v2/pages/watch/pause-ad?x=1' } } } } } },
    { event_name: 'RESUME', meta: { compose_display: { operation: { remove_widget: { widget: { widget_data: { template: 'DisplayAdContainerWidget' } } } } } } },
    { event_name: 'FORCE_REFRESH_EVENT', meta: { refresh: { a: 1 } } },
    { event_name: 'INACTIVITY_DETECTED', meta: { action_handler: { x: 1 } } }] } },
  nav: { menu_items: [{ title: 'Upgrade', default_icon: 'i', actions: { on_click: [{ page_navigation: { page_url: '/subscribe' } }] } },
    { title: 'Home', default_icon: 'h', actions: {} }, { title: 'Search', default_icon: 's', actions: {} }] },
  header: { widget_wrappers: [{ template: 'SubscriptionNudgeWidget', widget: {} }, { template: 'LogoWidget', widget: {} }] },
  content: { items: [{ title: 'Upgrade', description: 'a movie called Upgrade', content_id: 1 }] } } };
  const o2 = JSON.parse(I.transformText(ORIGIN + '/api/internal/bff/v2/pages/watch', JSON.stringify(page2)));
  assert.deepStrictEqual(o2.success.player.data.event_interventions.map(x => x.event_name), ['FORCE_REFRESH_EVENT', 'INACTIVITY_DETECTED']);
  assert.deepStrictEqual(o2.success.nav.menu_items.map(x => x.title), ['Home', 'Search']);
  assert.deepStrictEqual(o2.success.header.widget_wrappers.map(x => x.template), ['LogoWidget']);
  assert.strictEqual(o2.success.content.items.length, 1, 'movie titled Upgrade must stay');

  // XHR hook end-to-end
  const x = t.xhr('GET', '/api/internal/bff/v2/watch?client_capabilities=' + caps, { text: { ssai_tag: 'zz' } });
  assert(!x.openedUrl.includes('%22ssai%22') && x.openedUrl.includes('non_ssai'), 'xhr url rewritten');
  assert.strictEqual(JSON.parse(x.responseText).ssai_tag, ''); assert.strictEqual(JSON.parse(x.response).ssai_tag, '');
  const xj = t.xhr('GET', '/api/internal/bff/x', { type: 'json', json: { ssai_tag: 'q' } });
  assert.strictEqual(xj.response.ssai_tag, '');
  const xt = t.xhr('POST', 'https://ingress.ap1.rum-ingress-coralogix.com/browser/v1beta/logs');
  assert(xt.openedUrl.includes('127.0.0.1:9'));
  const xp = t.xhr('POST', '/api/internal/bff/play', { body: '{"client_capabilities":{"ads":["non_ssai","ssai"]}}' });
  assert.strictEqual(xp.sentBody, '{"client_capabilities":{"ads":["non_ssai"]}}');
  // beacon
  assert.strictEqual(t.win.navigator.sendBeacon('https://www.googletagmanager.com/x'), true);
  assert.strictEqual(t.win.navigator.sendBeacon(ORIGIN + '/y'), 'orig');

  // fetch
  const r = await t.fetch(ORIGIN + '/api/internal/bff/v2/watch?client_capabilities=' + caps);
  assert.strictEqual((await r.json()).ssai_tag, '');
  assert(!t.fetched[0][0].includes('%22ssai%22'));
  const v = await t.fetch('https://adserver.example/vast?x'); assert(/<VAST version="4.0"><\/VAST>/.test(await v.text()));
  const vp = await t.fetch('https://adserver.example/plainvast'); assert(/<VAST version="4.0"><\/VAST>/.test(await vp.text()), 'text/plain VAST');
  const tl = await t.fetch('https://cdn.rum-ingress-coralogix.com/x'); assert.strictEqual(tl.status, 204);
  await t.fetch('/api/internal/bff/play', { method: 'POST', body: '{"client_capabilities":{"ads":["ssai","non_ssai"]}}' });
  assert.strictEqual(t.fetched[t.fetched.length - 1][1].body, '{"client_capabilities":{"ads":["non_ssai"]}}');

  // CSS fallback for the pause-ad overlay
  assert(t.head.children.some(e => e.children.some(c => /pause-ad-skin-container/.test(c.text))));

  // Not active outside Hotstar (the local redirect page)
  const off = load(ROOT, { hostname: '' });
  assert.strictEqual(off.api.internal, undefined);

  console.log('HotsOff: ALL TESTS PASSED', JSON.stringify(api.stats));
})().catch(function (e) { console.error(e); process.exit(1); });
