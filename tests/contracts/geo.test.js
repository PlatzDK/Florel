'use strict';

/**
 * Kontrakttest for geo-aktiverne (WP-07, AK1): assets/geo/* mod docs/experience/contracts/*.schema.json
 * med ajv (JSON Schema 2020-12), plus krydstjek, som skemaerne ikke kan udtrykke.
 *
 * Aktiverne findes først, når pipelinen er kørt med ejerens data (WP-00). Indtil da springes
 * fil-testene over med en begrundelse; skema-testene kører altid.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const Ajv2020 = require('ajv/dist/2020').default;

const ROOT = path.resolve(__dirname, '..', '..');
const CONTRACTS = path.join(ROOT, 'docs', 'experience', 'contracts');
// GEO_ASSETS_DIR peger testen på et andet output, fx en tørkørsel af pipelinen (se pipeline/geo/README.md).
const GEO = process.env.GEO_ASSETS_DIR ? path.resolve(process.env.GEO_ASSETS_DIR) : path.join(ROOT, 'assets', 'geo');
const BUDGET_BYTES = 1500000; // 03-arkitektur, afsnit 7: geo-aktiver i alt ≤ 1,5 MB
const DENMARK = { west: 7.5, south: 54.4, east: 15.5, north: 58.0 };

const ajv = new Ajv2020({ allErrors: true, strict: true });
for (const name of ['rivers.schema.json', 'terrain.schema.json']) {
    ajv.addSchema(JSON.parse(fs.readFileSync(path.join(CONTRACTS, name), 'utf8')));
}
const validateRivers = ajv.getSchema('rivers.schema.json');
const validateTerrain = ajv.getSchema('terrain.schema.json');
const validatePois = ajv.getSchema('terrain.schema.json#/properties/pois');

const SKIP = fs.existsSync(path.join(GEO, 'rivers.json'))
    ? false
    : 'assets/geo/ er ikke genereret endnu (pipeline/geo køres, når WP-00 har leveret hyttens punkt)';

function readJson(rel) {
    return JSON.parse(fs.readFileSync(path.join(GEO, rel), 'utf8'));
}

function exists(rel) {
    return fs.existsSync(path.join(GEO, rel));
}

function check(validate, data, label) {
    const ok = validate(data);
    assert.ok(ok, `${label}: ${ajv.errorsText(validate.errors, { separator: '\n  ' })}`);
}

function walkFiles(dir) {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const full = path.join(dir, entry.name);
        return entry.isDirectory() ? walkFiles(full) : [full];
    });
}

function pngSize(file) {
    const buf = fs.readFileSync(file);
    assert.equal(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', `${file} er ikke PNG`);
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

function lonLats(geometry) {
    if (geometry.type === 'Point') return [geometry.coordinates];
    if (geometry.type === 'LineString') return geometry.coordinates;
    throw new Error(`Uventet geometri ${geometry.type}`);
}

function checkFeatureCollection(doc, label) {
    assert.equal(doc.type, 'FeatureCollection', label);
    assert.equal(doc.crs, undefined, `${label}: RFC 7946 tillader ikke crs (altid WGS84)`);
    assert.ok(Array.isArray(doc.features) && doc.features.length > 0, `${label}: ingen features`);
    for (const feature of doc.features) {
        assert.equal(feature.type, 'Feature');
        for (const [lon, lat] of lonLats(feature.geometry)) {
            assert.ok(
                lon >= DENMARK.west && lon <= DENMARK.east && lat >= DENMARK.south && lat <= DENMARK.north,
                `${label}: punktet ${lon},${lat} ligger ikke i Danmark (byttet om på lon/lat?)`,
            );
        }
    }
}

test('kontrakterne kan oversættes af ajv i strict mode', () => {
    assert.equal(typeof validateRivers, 'function');
    assert.equal(typeof validateTerrain, 'function');
    assert.equal(typeof validatePois, 'function');
});

test('skemaerne afviser typiske fejl (selvtest af kontrakttesten)', () => {
    const rivers = {
        version: 1,
        crs: 'EPSG:25832',
        origin: { e: 513050, n: 6229120 },
        rivers: [{ id: 'karup-aa', nameKey: 'geo.river.karup', points: [0, 0, 10, 10] }],
        journey: {
            points: [0, 0, 10, 10],
            cumulativeKm: [0, 0.014],
            lengthKm: 0.014,
            stops: [{ id: 'cabin', km: 0.014, labelKey: 'geo.stop.cabin', factId: 'F-001' }],
        },
    };
    assert.ok(validateRivers(rivers));
    assert.ok(!validateRivers({ ...rivers, crs: 'EPSG:4326' }));
    assert.ok(!validateRivers({ ...rivers, rivers: [{ ...rivers.rivers[0], id: 'nabo-aa' }] }));
    assert.ok(!validatePois([{ id: 'neighbour', x: 1, y: 1, labelKey: 'x' }]), 'naboejendomme må ikke markeres');
});

test('rivers.json overholder kontrakten, og rejsens km hænger sammen', { skip: SKIP }, () => {
    const doc = readJson('rivers.json');
    check(validateRivers, doc, 'rivers.json');
    const { points, cumulativeKm, lengthKm, stops } = doc.journey;
    assert.equal(points.length % 2, 0);
    assert.equal(cumulativeKm.length, points.length / 2, 'én km-værdi pr. punkt');
    assert.equal(cumulativeKm[0], 0);
    assert.equal(cumulativeKm[cumulativeKm.length - 1], lengthKm);
    for (let i = 1; i < cumulativeKm.length; i += 1) {
        assert.ok(cumulativeKm[i] > cumulativeKm[i - 1], `cumulativeKm stiger ikke ved indeks ${i}`);
    }
    assert.deepEqual(stops.map((s) => s.id), ['outlet', 'skygge-bro', 'cabin']);
    assert.equal(stops[0].km, 0);
    assert.ok(stops[1].km > 0 && stops[1].km < lengthKm);
    assert.equal(stops[2].km, lengthKm);
    for (const river of doc.rivers) assert.equal(river.points.length % 2, 0, river.id);
});

test('terrain/meta.json, height.png og ortho.webp passer sammen', { skip: SKIP || (!exists('terrain/meta.json') && 'terrain/ er ikke genereret (kræver token til Dataforsyningen)') }, () => {
    const meta = readJson('terrain/meta.json');
    check(validateTerrain, meta, 'terrain/meta.json');
    const size = pngSize(path.join(GEO, 'terrain', meta.height.file));
    assert.deepEqual(size, { width: meta.height.px, height: meta.height.px });
    assert.ok(meta.height.maxM > meta.height.minM);
    const webp = fs.readFileSync(path.join(GEO, 'terrain', meta.ortho.file));
    assert.equal(webp.subarray(0, 4).toString(), 'RIFF');
    assert.equal(webp.subarray(8, 12).toString(), 'WEBP');
    for (const poi of meta.pois) {
        assert.ok(poi.x >= 0 && poi.x <= meta.sizeM && poi.y >= 0 && poi.y <= meta.sizeM, `${poi.id} ligger uden for kortet`);
    }
});

test('pois.json overholder kontrakten', { skip: SKIP }, () => {
    const doc = readJson('pois.json');
    check(validatePois, doc.pois, 'pois.json');
    if (exists('terrain/meta.json')) assert.deepEqual(doc.pois, readJson('terrain/meta.json').pois);
});

test('region.json og route.json er GeoJSON i WGS84', { skip: SKIP }, () => {
    checkFeatureCollection(readJson('region.json'), 'region.json');
    if (exists('route.json')) {
        const route = readJson('route.json');
        checkFeatureCollection(route, 'route.json');
        const props = route.features[0].properties;
        assert.equal(props.to, 'cabin');
        assert.ok(!('minutes' in props) && !('durationMin' in props), 'køretiden er faktum F-003, ikke en del af ruten');
    }
});

test('relief-region.json beskriver relief-region.png', { skip: SKIP || (!exists('relief-region.json') && 'relief-region er ikke genereret (kræver token til Dataforsyningen)') }, () => {
    const meta = readJson('relief-region.json');
    assert.equal(meta.crs, 'EPSG:25832');
    assert.equal(meta.encoding, 'gray8');
    assert.deepEqual(pngSize(path.join(GEO, meta.file)), meta.px);
    assert.ok(meta.maxM > meta.minM);
});

test('hver fil har kildeangivelse med dato på tre sprog (AK3)', { skip: SKIP }, () => {
    const doc = readJson('attribution.json');
    const sources = new Map(doc.sources.map((s) => [s.id, s]));
    for (const source of doc.sources) {
        assert.match(source.retrieved, /^\d{4}-\d{2}-\d{2}$/, source.id);
        for (const lang of ['da', 'en', 'de']) assert.ok(source.text[lang], `${source.id}: mangler ${lang}`);
        for (const key of ['owner', 'dataset', 'license', 'licenseUrl', 'datasetUrl']) assert.ok(source[key], `${source.id}: mangler ${key}`);
    }
    const files = walkFiles(GEO).map((f) => path.relative(GEO, f).split(path.sep).join('/'));
    for (const rel of files) {
        if (rel === 'attribution.json' || rel === 'pois.json') continue; // pois er ejerens egne data
        const ids = doc.files[rel];
        assert.ok(ids && ids.length > 0, `${rel} mangler i attribution.json`);
        for (const id of ids) assert.ok(sources.has(id), `${rel}: ukendt kilde ${id}`);
    }
});

test('geo-aktiverne holder budgettet på 1,5 MB', { skip: SKIP }, () => {
    const total = walkFiles(GEO).reduce((sum, f) => sum + fs.statSync(f).size, 0);
    assert.ok(total <= BUDGET_BYTES, `${total} byte > ${BUDGET_BYTES}`);
});
