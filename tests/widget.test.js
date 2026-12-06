import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { getHundoCpSheet, resolvePokemonStats } from '../shared/cpCalculator.js';
import { parseDailyFeed } from '../shared/leekduckParser.js';
import { buildMetaIndex, evaluateSpeciesRelevance } from '../shared/pvpokeRanker.js';
import { buildWidgetPayload, utf8ByteLength } from '../shared/widgetFormatter.js';
import { clearWorkerCache, handleWidgetRequest } from '../worker/index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

function readJson(relPath) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, relPath), 'utf8'));
}

describe('CP Calculator', () => {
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

  it('maps pre-evolutions and variants to familyDexes', () => {
    const inkay = resolvePokemonStats('Shadow Inkay');
    expect(inkay?.dexId).toBe(686);
    expect(inkay?.familyDexes).toContain(687); // Malamar
  });
});

describe('PvPoke & Organizer Ranker', () => {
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

  it('maps Shadow Inkay to Malamar GL #2 with LowAtk cue', () => {
    const res = evaluateSpeciesRelevance('Shadow Inkay', { isShadow: true, metaIndex });
    expect(res.pvp?.league).toBe('GL');
    expect(res.pvp?.rank).toBe(2);
    expect(res.pvp?.ivCue).toBe('LowAtk');
  });

  it('flags Bastiodon/Carbink with XL 15s IV cue', () => {
    const res = evaluateSpeciesRelevance('Bastiodon', { metaIndex });
    expect(res.pvp?.ivCue).toBe('XL 15s');

    const carbinkFallback = evaluateSpeciesRelevance('Carbink');
    expect(carbinkFallback.pvp?.ivCue).toBe('XL 15s');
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

describe('LeekDuck Parser & Widget Formatter', () => {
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
    const now = new Date('2026-12-05T20:00:00Z'); // 12:00 PM PST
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

  it('formats all 9 widget fields within 512 UTF-8 bytes and applies focus/league options', () => {
    const now = new Date('2026-12-05T20:00:00Z');
    const payload = buildWidgetPayload({
      rawEvents: sampleEvents,
      rawRaids: sampleRaids,
      rawResearch: sampleResearch,
      options: { focus: 'pvp', league: 'gl', tz: 'America/Los_Angeles', pinned: 'Kyogre' },
      now,
    });

    const fieldNames = [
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
    for (const key of fieldNames) {
      expect(typeof payload[key]).toBe('string');
      expect(payload[key].length).toBeGreaterThan(0);
      expect(utf8ByteLength(payload[key])).toBeLessThanOrEqual(512);
    }
    expect(payload.card_raids).toContain('Kyogre*');
    expect(payload.card_pvp).toContain('GL#');
  });
});

describe('Even Hub 2.5 Manifest & Layout Compliance', () => {
  it('validates app.json, widget/layout.json, widget/manifest.json, fixture.json, and 24x24 icon.png', () => {
    const appJson = readJson('app.json');
    const layout = readJson('public/widget/layout.json');
    const manifest = readJson('public/widget/manifest.json');
    const fixture = readJson('public/widget/fixture.json');

    expect(appJson.min_app_version).toBe('2.5.0');
    expect(appJson.min_sdk_version).toBe('0.0.16');
    expect(appJson.name.length).toBeLessThanOrEqual(20);

    // Check layout geometry and containerTotalNum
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
    expect(manifest.data.interval).toBeGreaterThanOrEqual(60);
    expect(manifest.interval.seconds).toBe(manifest.data.interval);
    expect(manifest.data.request.url).toBe(manifest.data.endpoint);

    for (const name of allNames) {
      expect(manifest.bindings[name]?.from).toBe(`data.${name}`);
      expect(manifest.data.responseMap[name]).toBe(`$.${name}`);
      expect(typeof manifest.defaultData.response[name]).toBe('string');
      expect(utf8ByteLength(manifest.defaultData.response[name])).toBeLessThanOrEqual(32);
      expect(typeof fixture.response[name]).toBe('string');
      expect(utf8ByteLength(fixture.response[name])).toBeLessThanOrEqual(512);
    }

    // Validate 24x24 PNG icon
    const iconBuf = fs.readFileSync(path.join(ROOT, 'public/widget/icon.png'));
    expect(iconBuf.subarray(0, 8)).toEqual(
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
    );
    expect(iconBuf.readUInt32BE(16)).toBe(24);
    expect(iconBuf.readUInt32BE(20)).toBe(24);
  });
});

describe('Worker Endpoint Resilience', () => {
  it('returns HTTP 200 valid widget JSON even when upstream feeds fail', async () => {
    clearWorkerCache();
    const failingFetch = async () => {
      throw new Error('Network offline');
    };
    const req = new Request('https://example.com/api/widget?focus=balanced&league=all');
    const res = await handleWidgetRequest(req, { fetchImpl: failingFetch });

    expect(res.status).toBe(200);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('*');
    const json = await res.json();
    expect(json.card_header).toBeTruthy();
    expect(json.card_raids).toContain('S.Dialga');
    expect(json.exp_footer).toContain('PVPOKE:CACHE');
  });
});

describe('Packaged WebView Compatibility', () => {
  it('uses relative base in vite.config.js and reads widgetManifest.data.endpoint in src/main.js', () => {
    const viteCfg = fs.readFileSync(path.join(ROOT, 'vite.config.js'), 'utf8');
    const mainJs = fs.readFileSync(path.join(ROOT, 'src/main.js'), 'utf8');

    expect(viteCfg).toMatch(/base:\s*['"]\.\/['"]/);
    expect(mainJs).toContain('widgetManifest?.data?.endpoint');
    expect(mainJs).not.toContain("fetch('/widget/layout.json')");
  });
});
