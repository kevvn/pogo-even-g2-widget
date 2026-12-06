import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { getHundoCpSheet, resolvePokemonStats } from '../shared/models/cpCalculatorModel.js';
import { parseDailyFeed } from '../shared/models/leekduckFeedModel.js';
import { parseLeekDuckEventHtml } from '../shared/models/leekduckPageModel.js';
import { buildMetaIndex, evaluateSpeciesRelevance } from '../shared/models/pvpokeRankerModel.js';
import { abbreviatePokemon, packList } from '../shared/models/shorthandModel.js';
import { buildWidgetPayload, utf8ByteLength } from '../shared/models/widgetPayloadModel.js';
import { clearWorkerCache, handleWidgetRequest } from '../worker/controllers/widgetApiController.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

function readJson(relPath) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, relPath), 'utf8'));
}

const WIDGET_KEYS = [
  'card_header',
  'card_event',
  'card_raids',
  'card_pvp',
  'exp_header',
  'exp_events',
  'exp_raids_left',
  'exp_pvp_right',
  'exp_footer',
];

function expectZeroEllipsisAndWithinBudget(payload) {
  for (const key of WIDGET_KEYS) {
    expect(typeof payload[key]).toBe('string');
    expect(payload[key].length).toBeGreaterThan(0);
    expect(payload[key]).not.toContain('…');
    expect(utf8ByteLength(payload[key])).toBeLessThanOrEqual(512);
  }
}

describe('CP Calculator & Shorthand Model', () => {
  it('computes exact L20 & L25 100% IV CPs for raids, shadows, and megas', () => {
    const shadowDialga = getHundoCpSheet('Shadow Dialga');
    expect(shadowDialga.l20Raid).toBe(2307);
    expect(shadowDialga.l25Weather).toBe(2884);
    expect(shadowDialga.isShadow).toBe(true);

    const originDialga = getHundoCpSheet('Origin Dialga');
    expect(originDialga.l20Raid).toBe(2337);
    expect(originDialga.l25Weather).toBe(2921);

    const kyogre = getHundoCpSheet('Kyogre');
    expect(kyogre.l20Raid).toBe(2351);
    expect(kyogre.l25Weather).toBe(2939);

    const regidrago = getHundoCpSheet('Regidrago');
    expect(regidrago.l20Raid).toBe(1699);
    expect(regidrago.l25Weather).toBe(2124);

    const megaSlowbro = getHundoCpSheet('Mega Slowbro');
    expect(megaSlowbro.l20Raid).toBe(1454);
    expect(megaSlowbro.l25Weather).toBe(1817);
  });

  it('abbreviates Pokémon and packs lists cleanly without mid-item truncation', () => {
    expect(abbreviatePokemon('Gigantamax Duraludon')).toBe('G.Dural');
    expect(abbreviatePokemon('Alolan Exeggutor')).toBe('A.Eggy');
    expect(abbreviatePokemon('Regidrago')).toBe('R.Drago');
    expect(packList(['Diancie*', 'Honedge*', 'Hawlucha*'], ', ', 20)).toBe('Diancie*, Honedge*');
  });

  it('maps pre-evolutions and variants to familyDexes', () => {
    const inkay = resolvePokemonStats('Shadow Inkay');
    expect(inkay?.dexId).toBe(686);
    expect(inkay?.familyDexes).toContain(687);
  });
});

describe('PvPoke & Organizer Ranker Model', () => {
  const mockGl = [
    { speciesId: 'clodsire', speciesName: 'Clodsire', rating: 950 },
    { speciesId: 'malamar_shadow', speciesName: 'Malamar (Shadow)', rating: 920 },
    { speciesId: 'bastiodon', speciesName: 'Bastiodon', rating: 890 },
  ];
  const mockMl = [
    { speciesId: 'dialga_origin', speciesName: 'Dialga (Origin)', rating: 940 },
    { speciesId: 'dialga_shadow', speciesName: 'Dialga (Shadow)', rating: 910 },
  ];
  const mockGm = [
    {
      speciesId: 'malamar_shadow',
      speciesName: 'Malamar (Shadow)',
      dex: 687,
      tags: ['shadow'],
      defaultIVs: { cp1500: [24, 1, 15, 14] },
    },
    {
      speciesId: 'bastiodon',
      speciesName: 'Bastiodon',
      dex: 411,
      tags: [],
      defaultIVs: { cp1500: [50, 15, 15, 15] },
    },
    {
      speciesId: 'dialga_shadow',
      speciesName: 'Dialga (Shadow)',
      dex: 483,
      tags: ['shadow', 'legendary'],
      defaultIVs: { cp10000: [40, 15, 15, 15] },
    },
  ];

  const metaIndex = buildMetaIndex({
    glRankings: mockGl,
    ulRankings: [],
    mlRankings: mockMl,
    gamemaster: mockGm,
  });

  it('uses prebaked PvPoke Top 150 index by default', () => {
    const prebaked = buildMetaIndex();
    expect(prebaked.source).toBe('pvpoke_prebaked');
    expect(prebaked.leagues.gl.size).toBeGreaterThanOrEqual(100);
  });

  it('maps Shadow Inkay to Malamar GL #2 with LowAtk cue', () => {
    const res = evaluateSpeciesRelevance('Shadow Inkay', { isShadow: true, metaIndex });
    expect(res.pvp?.league).toBe('GL');
    expect(res.pvp?.rank).toBe(2);
    expect(res.pvp?.ivCue).toBe('LowAtk');
  });

  it('flags Bastiodon and prebaked Tinkaton with XL 15s IV cue', () => {
    const res = evaluateSpeciesRelevance('Bastiodon', { metaIndex });
    expect(res.pvp?.ivCue).toBe('XL 15s');

    const tinkaton = evaluateSpeciesRelevance('Tinkaton');
    expect(tinkaton.pvp?.ivCue).toBe('XL 15s');
  });

  it('combines ML ranking and PvE tier for Dialga forms', () => {
    const res = evaluateSpeciesRelevance('Shadow Dialga', { isShadow: true, metaIndex });
    expect(res.pvp?.league).toBe('ML');
    expect(res.pvp?.ivCue).toBe('15A');
    expect(res.pve?.tier).toBe('S');

    const originRes = evaluateSpeciesRelevance('Origin Dialga', { metaIndex });
    expect(originRes.pvp?.league).toBe('ML');
    expect(originRes.pve?.tier).toBe('S+');
  });
});

describe('LeekDuck Feed & Widget Payload Model', () => {
  const sampleEvents = [
    {
      eventID: 'gmax-inteleon-2026',
      name: 'Gigantamax Inteleon Max Battle Day',
      eventType: 'max-battles',
      start: '2026-12-05T14:00:00.000',
      end: '2026-12-05T17:00:00.000',
    },
    {
      eventID: 'gbl-mega-2026',
      name: 'Great League: Mega Edition, Ultra League: Mega Edition, and Master League: Mega Edition | Daydream Destinations',
      eventType: 'go-battle-league',
      start: '2026-12-01T21:00:00.000Z',
      end: '2026-12-08T21:00:00.000Z',
    },
  ];
  const sampleRaids = [
    {
      name: 'Shadow Dialga',
      tier: '5-Star Raids',
      canBeShiny: true,
      combatPower: { normal: { max: 2307 }, boosted: { max: 2884 } },
    },
    {
      name: 'Regidrago',
      tier: '5-Star Raids',
      canBeShiny: true,
      combatPower: { normal: { max: 1699 }, boosted: { max: 2124 } },
    },
    {
      name: 'Shadow Inkay',
      tier: '1-Star Raids',
      canBeShiny: true,
      combatPower: { normal: { max: 529 }, boosted: { max: 662 } },
    },
  ];
  const sampleResearch = [
    {
      text: 'Catch 10 Grass-type Pokémon',
      rewards: [{ name: 'Tangela', canBeShiny: false, combatPower: { min: 909, max: 959 } }],
    },
  ];

  it('extracts active event boss from title and computes countdowns', () => {
    const now = new Date('2026-12-05T20:00:00Z');
    const feed = parseDailyFeed({
      rawEvents: sampleEvents,
      rawRaids: sampleRaids,
      rawResearch: sampleResearch,
      now,
      tz: 'America/Los_Angeles',
    });
    expect(feed.gblSummary).toBe('GL/UL/ML Mega');
    expect(feed.events[0].name).toBe('Gigantamax Inteleon Max Battle Day');
    expect(feed.events[0].featured[0].name).toBe('Gigantamax Inteleon');
    expect(feed.events[0].window).toContain('in 2h');
  });

  it('formats all 9 widget fields without ellipses and within 512 UTF-8 bytes', () => {
    const now = new Date('2026-12-05T20:00:00Z');
    const payload = buildWidgetPayload({
      rawEvents: sampleEvents,
      rawRaids: sampleRaids,
      rawResearch: sampleResearch,
      options: { focus: 'pvp', league: 'gl', tz: 'America/Los_Angeles', pinned: 'Kyogre' },
      now,
    });

    expectZeroEllipsisAndWithinBudget(payload);
    expect(payload.card_raids).toContain('Kyogre*');
    expect(payload.card_pvp).toContain('GL#');
  });
});

describe('Even Hub 2.5 Manifest & Layout Compliance', () => {
  it('validates app.json, 900s manifest interval, layout bounds, fixture, and 24x24 icon.png', () => {
    const appJson = readJson('app.json');
    const layout = readJson('public/widget/layout.json');
    const manifest = readJson('public/widget/manifest.json');
    const fixture = readJson('public/widget/fixture.json');

    expect(appJson.min_app_version).toBe('2.5.0');
    expect(appJson.min_sdk_version).toBe('0.0.16');
    expect(appJson.name.length).toBeLessThanOrEqual(20);

    const checkView = (view, maxW, maxH) => {
      const texts = view.textObject || [];
      const imgs = view.imageObject || [];
      expect(view.containerTotalNum).toBe(texts.length + imgs.length);
      expect(view.containerTotalNum).toBeGreaterThanOrEqual(1);
      expect(texts.length).toBeLessThanOrEqual(8);

      const ids = new Set();
      const names = new Set();
      for (let i = 0; i < texts.length; i += 1) {
        const a = texts[i];
        expect(ids.has(a.containerID)).toBe(false);
        expect(names.has(a.containerName)).toBe(false);
        ids.add(a.containerID);
        names.add(a.containerName);

        expect(a.xPosition).toBeGreaterThanOrEqual(0);
        expect(a.yPosition).toBeGreaterThanOrEqual(0);
        expect(a.xPosition + a.width).toBeLessThanOrEqual(maxW);
        expect(a.yPosition + a.height).toBeLessThanOrEqual(maxH);

        for (let j = i + 1; j < texts.length; j += 1) {
          const b = texts[j];
          const overlaps =
            a.xPosition < b.xPosition + b.width &&
            a.xPosition + a.width > b.xPosition &&
            a.yPosition < b.yPosition + b.height &&
            a.yPosition + a.height > b.yPosition;
          expect(overlaps).toBe(false);
        }
      }
      return names;
    };

    const cardNames = checkView(layout.card, 352, 288);
    const expNames = checkView(layout.expanded, 576, 288);
    const allNames = new Set([...cardNames, ...expNames]);

    expect(Number.isInteger(manifest.data.interval)).toBe(true);
    expect(manifest.data.interval).toBe(900);
    expect(manifest.interval.seconds).toBe(900);
    expect(manifest.config.zone?.source?.localStorage).toBe('pogoHabitatZone');
    expect(manifest.data.request.query.zone?.from).toBe('config.zone');
    expect(manifest.data.request.url).toBe(manifest.data.endpoint);

    for (const name of allNames) {
      expect(manifest.bindings[name]?.from).toBe(`data.${name}`);
      expect(manifest.data.responseMap[name]).toBe(`$.${name}`);
      expect(typeof manifest.defaultData.response[name]).toBe('string');
      expect(utf8ByteLength(manifest.defaultData.response[name])).toBeLessThanOrEqual(32);
      expect(typeof fixture.response[name]).toBe('string');
      expect(utf8ByteLength(fixture.response[name])).toBeLessThanOrEqual(512);
    }

    const iconBuf = fs.readFileSync(path.join(ROOT, 'public/widget/icon.png'));
    expect(iconBuf.subarray(0, 8)).toEqual(
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
    );
    expect(iconBuf.readUInt32BE(16)).toBe(24);
    expect(iconBuf.readUInt32BE(20)).toBe(24);
  });
});

describe('Worker API Controller Resilience, Compact Mode & ETag 304', () => {
  it('returns HTTP 200 valid compact JSON to Even Hub headers and 304 on matching ETag', async () => {
    clearWorkerCache();
    const failingFetch = async () => {
      throw new Error('Network offline');
    };

    const req1 = new Request('https://example.com/api/widget?focus=balanced&league=all', {
      headers: { 'X-EvenHub-Plugin-Version': '1.0.3' },
    });
    const res1 = await handleWidgetRequest(req1, { fetchImpl: failingFetch });
    expect(res1.status).toBe(200);
    const etag = res1.headers.get('ETag');
    expect(etag).toBeTruthy();

    const text1 = await res1.text();
    expect(Buffer.byteLength(text1)).toBeLessThan(1024);
    const json1 = JSON.parse(text1);
    expect(json1.meta).toBeUndefined();
    expect(json1.card_raids).toContain('S.Dialga');

    const req2 = new Request('https://example.com/api/widget?focus=balanced&league=all', {
      headers: {
        'X-EvenHub-Plugin-Version': '1.0.3',
        'If-None-Match': etag,
      },
    });
    const res2 = await handleWidgetRequest(req2, { fetchImpl: failingFetch });
    expect(res2.status).toBe(304);
  });
});

describe('Packaged WebView Compatibility', () => {
  it('uses relative base in vite.config.js and reads widgetManifest.data.endpoint in widgetApiService', () => {
    const viteCfg = fs.readFileSync(path.join(ROOT, 'vite.config.js'), 'utf8');
    const apiSvc = fs.readFileSync(path.join(ROOT, 'src/services/widgetApiService.js'), 'utf8');

    expect(viteCfg).toMatch(/base:\s*['"]\.\/['"]/);
    expect(apiSvc).toContain('widgetManifest?.data?.endpoint');
    expect(apiSvc).toContain("full: '1'");
  });
});

describe('Mega-Event Shorthand, Zero-Ellipsis & 15m Pre-Rollover Regressions', () => {
  const regGl = [
    { speciesId: 'hydreigon_shadow', speciesName: 'Hydreigon (Shadow)', rating: 920 },
    { speciesId: 'tinkaton', speciesName: 'Tinkaton', rating: 910 },
    { speciesId: 'malamar', speciesName: 'Malamar', rating: 900 },
    { speciesId: 'stunfisk_galarian', speciesName: 'Stunfisk (Galarian)', rating: 895 },
  ];
  const regUl = [
    { speciesId: 'tinkaton', speciesName: 'Tinkaton', rating: 960 },
    { speciesId: 'corviknight', speciesName: 'Corviknight', rating: 940 },
    { speciesId: 'greninja_shadow', speciesName: 'Greninja (Shadow)', rating: 930 },
    { speciesId: 'greninja', speciesName: 'Greninja', rating: 915 },
    { speciesId: 'talonflame', speciesName: 'Talonflame', rating: 880 },
  ];
  const regMl = [
    { speciesId: 'reshiram', speciesName: 'Reshiram', rating: 945 },
    { speciesId: 'zekrom', speciesName: 'Zekrom', rating: 930 },
    { speciesId: 'metagross', speciesName: 'Metagross', rating: 910 },
    { speciesId: 'garchomp', speciesName: 'Garchomp', rating: 890 },
  ];
  const regGm = [
    { speciesId: 'hydreigon_shadow', speciesName: 'Hydreigon (Shadow)', dex: 635, tags: ['shadow'], defaultIVs: { cp1500: [19, 1, 15, 14] } },
    { speciesId: 'tinkaton', speciesName: 'Tinkaton', dex: 959, tags: [], defaultIVs: { cp2500: [50, 15, 15, 15] } },
    { speciesId: 'corviknight', speciesName: 'Corviknight', dex: 823, tags: [], defaultIVs: { cp2500: [38, 0, 15, 15] } },
    { speciesId: 'greninja_shadow', speciesName: 'Greninja (Shadow)', dex: 658, tags: ['shadow'], defaultIVs: { cp2500: [36, 1, 15, 15] } },
    { speciesId: 'greninja', speciesName: 'Greninja', dex: 658, tags: [], defaultIVs: { cp2500: [36, 1, 15, 15] } },
    { speciesId: 'malamar', speciesName: 'Malamar', dex: 687, tags: [], defaultIVs: { cp1500: [24, 1, 15, 14] } },
    { speciesId: 'talonflame', speciesName: 'Talonflame', dex: 663, tags: [], defaultIVs: { cp2500: [50, 15, 15, 15] } },
    { speciesId: 'reshiram', speciesName: 'Reshiram', dex: 643, tags: ['legendary'], defaultIVs: { cp10000: [40, 15, 15, 15] } },
    { speciesId: 'zekrom', speciesName: 'Zekrom', dex: 644, tags: ['legendary'], defaultIVs: { cp10000: [40, 15, 15, 15] } },
    { speciesId: 'metagross', speciesName: 'Metagross', dex: 376, tags: [], defaultIVs: { cp10000: [40, 15, 15, 15] } },
    { speciesId: 'garchomp', speciesName: 'Garchomp', dex: 445, tags: [], defaultIVs: { cp10000: [40, 15, 15, 15] } },
  ];
  const regPvpoke = { glRankings: regGl, ulRankings: regUl, mlRankings: regMl, gamemaster: regGm };

  it('prevents non-shadow wild encounters from matching Shadow PvPoke rankings', () => {
    const idx = buildMetaIndex(regPvpoke);
    const deinoEval = evaluateSpeciesRelevance('Deino', { isShadow: false, metaIndex: idx });
    expect(deinoEval.pvp).toBeNull();

    const froakieEval = evaluateSpeciesRelevance('Froakie', { isShadow: false, metaIndex: idx });
    expect(froakieEval.pvp?.targetName).toBe('Greninja');
    expect(froakieEval.pvp?.rank).toBe(4);
  });

  it('deduplicates top raid bosses out of PVP WATCH when distinct standouts exist', () => {
    const out = buildWidgetPayload({
      rawEvents: [],
      rawRaids: [
        { name: 'Reshiram', tier: '5-Star Raids', canBeShiny: true },
        { name: 'Zekrom', tier: '5-Star Raids', canBeShiny: true },
      ],
      rawResearch: [
        { text: 'Catch 5 Pokemon', rewards: [{ name: 'Tinkatink', canBeShiny: false }] },
      ],
      pvpoke: regPvpoke,
      now: new Date('2026-12-06T20:00:00Z'),
    });

    expectZeroEllipsisAndWithinBudget(out);
    expect(out.card_raids).toContain('Reshiram');
    expect(out.exp_pvp_right).toContain('Tinka');
    expect(out.exp_pvp_right).not.toContain('Reshiram');
  });

  it('rolls over GO Wild Area 2026 to next hour 15m early and triggers 5:45p Mighty Surge', () => {
    const wildHtml = `
      <article>
        <div class="bonus-text">GO Safari Balls from PokéStops</div>
        <div class="bonus-text">Daily Max Particle collection limit increased to 3,200</div>
        <h2>Rotating Habitat Hours</h2>
        <h3>Solid as Steel Hour</h3>
        <p><strong>10:00 a.m.</strong> to 11:00 a.m.12:00 p.m. to 1:00 p.m.</p>
        <ul><li><div class="pkmn-name">Tinkatink</div></li><li><div class="pkmn-name">Rookidee</div></li><li><div class="pkmn-name">Beldum</div></li></ul>
        <h3>Daring as Dragons Hour</h3>
        <p><strong>11:00 a.m.</strong> to 12:00 p.m.1:00 p.m. to 2:00 p.m.5:00 p.m. to 6:00 p.m.</p>
        <ul><li><div class="pkmn-name">Gible</div></li><li><div class="pkmn-name">Frigibax</div></li><li><div class="pkmn-name">Deino</div></li></ul>
        <h2>Mighty Pokémon</h2>
        <p>Appear slightly more often from 5:45 p.m. to 6:00 p.m.</p>
        <h3>Saturday, November 14</h3>
        <ul><li><div class="pkmn-name">Alolan Exeggutor</div></li><li><div class="pkmn-name">Metagross</div></li><li><div class="pkmn-name">Conkeldurr</div></li></ul>
      </article>
    `;
    const parsed = parseLeekDuckEventHtml(wildHtml);
    const wildEvents = [{
      eventID: 'wild-area-2026',
      name: 'Pokémon GO Wild Area 2026: Global',
      eventType: 'event',
      start: '2026-11-14T10:00:00.000',
      end: '2026-11-15T18:00:00.000',
      extraData: { generic: { hasSpawns: true } },
    }];
    const wildRaids = [
      { name: 'Gigantamax Duraludon', tier: '6-Star Max Battle', canBeShiny: true },
      { name: 'Reshiram', tier: '5-Star Raids', canBeShiny: true },
    ];

    // 10:30 AM PST -> Solid as Steel (30m left)
    const steelOut = buildWidgetPayload({
      rawEvents: wildEvents,
      rawRaids: wildRaids,
      eventDetails: parsed,
      pvpoke: regPvpoke,
      options: { tz: 'America/Los_Angeles' },
      now: new Date('2026-11-14T18:30:00Z'),
    });
    expectZeroEllipsisAndWithinBudget(steelOut);
    expect(steelOut.card_header).toContain('STEEL 30m');
    expect(steelOut.card_raids).toContain('G.Dural*');
    expect(steelOut.exp_pvp_right).toContain('Tinka');
    expect(steelOut.exp_footer).toContain('A.Eggy');

    // 10:50 AM PST -> 15m Pre-Rollover flips chases early to Dragons!
    const preRollOut = buildWidgetPayload({
      rawEvents: wildEvents,
      rawRaids: wildRaids,
      eventDetails: parsed,
      pvpoke: regPvpoke,
      options: { tz: 'America/Los_Angeles' },
      now: new Date('2026-11-14T18:50:00Z'),
    });
    expectZeroEllipsisAndWithinBudget(preRollOut);
    expect(preRollOut.meta.habitatState.isPreRollover).toBe(true);
    expect(preRollOut.card_header).toContain('NEXT DRAGONS 10m');
    expect(preRollOut.card_event).toContain('PREP 11a: Dragons');
    expect(preRollOut.exp_pvp_right).toContain('NEXT DRAGONS:');
    expect(preRollOut.exp_pvp_right).toContain('Gible');

    // 5:50 PM PST -> Mighty Surge overrides pre-rollover
    const surgeOut = buildWidgetPayload({
      rawEvents: wildEvents,
      rawRaids: wildRaids,
      eventDetails: parsed,
      pvpoke: regPvpoke,
      options: { tz: 'America/Los_Angeles' },
      now: new Date('2026-11-15T01:50:00Z'),
    });
    expectZeroEllipsisAndWithinBudget(surgeOut);
    expect(surgeOut.card_event).toContain('MIGHTY SURGE!');
  });

  it('renders zero-ellipsis All-Zones and single-zone zoom for GO Tour Kalos LA', () => {
    const kalosHtml = `
      <article>
        <div class="bonus-text">Up to 6 Special Trades can be made</div>
        <div class="bonus-text">1/2 Stardust cost for trades</div>
        <h3>Even more Shiny Pokémon debuts? Très bien!</h3>
        <p>Encounter <strong>Shiny Honedge</strong>, <strong>Shiny Hawlucha</strong>, and <strong>Shiny Klefki</strong></p>
        <h2>Wild Habitats</h2>
        <h3>Central Village</h3>
        <ul><li><div class="pkmn-name">Fletchling</div></li><li><div class="pkmn-name">Chespin</div></li></ul>
        <h3>Coastal Laboratory</h3>
        <ul><li><div class="pkmn-name">Froakie</div></li><li><div class="pkmn-name">Inkay</div></li></ul>
        <h3>Mountain Manor</h3>
        <ul><li><div class="pkmn-name">Carbink</div></li><li><div class="pkmn-name">Fennekin</div></li></ul>
        <h2>Five-Star Raids</h2>
        <ul><li><div class="pkmn-name">Xerneas</div></li><li><div class="pkmn-name">Yveltal</div></li></ul>
      </article>
    `;
    const parsed = parseLeekDuckEventHtml(kalosHtml);
    const kalosEvents = [{
      eventID: 'kalos-la-2026',
      name: 'Pokémon GO Tour: Kalos - Los Angeles 2026',
      eventType: 'event',
      start: '2026-02-20T09:00:00.000',
      end: '2026-02-22T17:00:00.000',
      extraData: { generic: { hasSpawns: true } },
    }];

    const allZonesOut = buildWidgetPayload({
      rawEvents: kalosEvents,
      rawRaids: [],
      eventDetails: parsed,
      pvpoke: regPvpoke,
      options: { tz: 'America/Los_Angeles', zone: 'all' },
      now: new Date('2026-02-21T18:30:00Z'),
    });
    expectZeroEllipsisAndWithinBudget(allZonesOut);
    expect(allZonesOut.card_header).toContain('3 ZONES');
    expect(allZonesOut.exp_pvp_right).toContain('ZONES (WALK-TO):');

    const coastalOut = buildWidgetPayload({
      rawEvents: kalosEvents,
      rawRaids: [],
      eventDetails: parsed,
      pvpoke: regPvpoke,
      options: { tz: 'America/Los_Angeles', zone: 'Coastal Laboratory' },
      now: new Date('2026-02-21T18:30:00Z'),
    });
    expectZeroEllipsisAndWithinBudget(coastalOut);
    expect(coastalOut.exp_events).toContain('Coastal Laboratory');
    expect(coastalOut.exp_pvp_right).toContain('Froakie');
  });
});
