'use strict';

/**
 * Billedpipelinen (WP-04, pipeline/images/build.mjs): rene funktioner, en kørsel på små testbilleder i en
 * midlertidig mappe (skema, bredder, cache, oprydning, pladsholdere, budget) og heroens og about-billedets
 * <picture>-markup mod kildebillederne. Det rigtige images.json valideres også, når det er bygget
 * (npm run images eller npm run build); i CI er et manglende manifest en fejl.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const sharp = require('sharp');
const { expandIncludes } = require('../../tools/vite-plugin-include.js');

const ROOT = path.join(__dirname, '..', '..');
const pipeline = () => import('../../pipeline/images/build.mjs');

/** Lille JSON Schema for images.json (AK3). */
const VARIANT = {
    type: 'object',
    required: ['width', 'height', 'src', 'bytes'],
    additionalProperties: false,
    properties: {
        width: { type: 'integer', minimum: 1 },
        height: { type: 'integer', minimum: 1 },
        src: { type: 'string', pattern: '^assets/images/generated/[a-z_]+/[\\w.-]+-\\d+\\.(avif|webp)$' },
        bytes: { type: 'integer', minimum: 1 },
    },
};
const SCHEMA = {
    type: 'object',
    required: ['version', 'settings', 'images'],
    additionalProperties: false,
    properties: {
        version: { type: 'integer', enum: [1] },
        settings: { type: 'string' },
        images: {
            type: 'object',
            propertyPattern: '^assets/images/gallery/[a-z_]+/[^/]+\\.(jpe?g|png|webp|gif|avif)$',
            additionalProperties: {
                type: 'object',
                required: ['id', 'category', 'width', 'height', 'color', 'sha256', 'placeholder', 'avif', 'webp'],
                additionalProperties: false,
                properties: {
                    id: { type: 'string', pattern: '^[a-z0-9]+(-[a-z0-9]+)*$' },
                    category: { type: 'string', pattern: '^[a-z_]+$' },
                    width: { type: 'integer', minimum: 1 },
                    height: { type: 'integer', minimum: 1 },
                    color: { type: 'string', pattern: '^#[0-9a-f]{6}$' },
                    sha256: { type: 'string', pattern: '^[0-9a-f]{64}$' },
                    placeholder: {
                        type: 'object',
                        required: ['src', 'width', 'height'],
                        additionalProperties: false,
                        properties: {
                            src: { type: 'string', pattern: '^assets/images/generated/[a-z_]+/[\\w.-]+-ph\\.webp$' },
                            width: { type: 'integer', enum: [16] },
                            height: { type: 'integer', minimum: 1 },
                        },
                    },
                    avif: { type: 'array', minItems: 1, items: VARIANT },
                    webp: { type: 'array', minItems: 1, items: VARIANT },
                },
            },
        },
    },
};

/** Validerer den delmængde af JSON Schema, som SCHEMA bruger. Returnerer fejl som "sti: besked". */
function validate(schema, value, at = '$') {
    const errors = [];
    const type = Array.isArray(value) ? 'array' : value === null ? 'null' : typeof value;
    if (schema.type === 'integer' ? !Number.isInteger(value) : schema.type && schema.type !== type) {
        return [`${at}: forventede ${schema.type}, fik ${type}`];
    }
    if (schema.enum && !schema.enum.includes(value)) errors.push(`${at}: ${JSON.stringify(value)} ikke i ${JSON.stringify(schema.enum)}`);
    if (schema.minimum !== undefined && value < schema.minimum) errors.push(`${at}: ${value} < ${schema.minimum}`);
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) errors.push(`${at}: ${JSON.stringify(value)} matcher ikke ${schema.pattern}`);
    if (type === 'array') {
        if (schema.minItems && value.length < schema.minItems) errors.push(`${at}: færre end ${schema.minItems} elementer`);
        value.forEach((item, i) => errors.push(...validate(schema.items, item, `${at}[${i}]`)));
    }
    if (type === 'object') {
        for (const key of schema.required ?? []) if (!(key in value)) errors.push(`${at}: mangler ${key}`);
        for (const [key, item] of Object.entries(value)) {
            if (schema.properties?.[key]) errors.push(...validate(schema.properties[key], item, `${at}.${key}`));
            else if (schema.additionalProperties === false) errors.push(`${at}: ukendt felt ${key}`);
            else if (typeof schema.additionalProperties === 'object') {
                if (schema.propertyPattern && !new RegExp(schema.propertyPattern).test(key)) errors.push(`${at}: nøglen ${key} matcher ikke ${schema.propertyPattern}`);
                errors.push(...validate(schema.additionalProperties, item, `${at}[${JSON.stringify(key)}]`));
            }
        }
    }
    return errors;
}

test('schema validator: accepts a valid entry and reports what is wrong', () => {
    assert.deepEqual(validate({ type: 'integer', minimum: 1 }, 3), []);
    assert.deepEqual(validate({ type: 'object', required: ['a'], additionalProperties: false, properties: { a: { type: 'string' } } }, { a: 'x', b: 1 }), ['$: ukendt felt b']);
    assert.match(validate(SCHEMA, { version: 1, settings: '', images: { 'assets/images/gallery/x/a.webp': { id: 'Bad Id' } } }).join('\n'), /mangler width[\s\S]*matcher ikke/);
});

test('pure functions: widths never upscale, ids are stable, the hero has its own settings', async () => {
    const { widthsFor, imageId, encoderFor, ENCODERS, WIDTHS } = await pipeline();
    assert.deepEqual(WIDTHS, [480, 960, 1440, 1920]);
    assert.deepEqual(widthsFor(1920), [480, 960, 1440, 1920]);
    assert.deepEqual(widthsFor(1440), [480, 960, 1440]);
    assert.deepEqual(widthsFor(1000), [480, 960]);
    assert.deepEqual(widthsFor(300), [300], 'a small source keeps its own width');
    assert.equal(imageId('living_room', 'IMG_0704'), 'living-room-img-0704');
    assert.equal(ENCODERS.avif.quality, 50, '04-data: AVIF q≈50');
    assert.equal(ENCODERS.webp.quality, 72, '04-data: WebP q≈72');
    assert.equal(encoderFor('nature', 'avif').quality, 50);
    assert.equal(encoderFor('cover', 'avif').quality, 40, 'the dimmed hero');
    assert.equal(encoderFor('cover', 'avif').effort, ENCODERS.avif.effort, 'overrides keep the rest');
});

test('the pipeline reads every format generate_gallery.py puts in gallery_data.json', async () => {
    const { EXTENSIONS } = await pipeline();
    const py = fs.readFileSync(path.join(ROOT, 'scripts/generate_gallery.py'), 'utf8');
    const allowed = /ALLOWED_EXTENSIONS\s*=\s*\{([^}]*)\}/.exec(py);
    assert.ok(allowed, 'ALLOWED_EXTENSIONS in generate_gallery.py');
    assert.deepEqual([...EXTENSIONS].toSorted(), [...allowed[1].matchAll(/"(\.[a-z]+)"/g)].map((m) => m[1]).toSorted());
});

test('budget: the hero fails the build when its mobile AVIF exceeds 120 KB', async () => {
    const { checkBudgets } = await pipeline();
    const entry = (bytes) => ({ category: 'cover', avif: [{ width: 480, bytes: 1 }, { width: 960, bytes }], webp: [] });
    assert.doesNotThrow(() => checkBudgets({ version: 1, settings: '', images: { a: entry(120_000) } }));
    assert.throws(() => checkBudgets({ version: 1, settings: '', images: { a: entry(120_001) } }), /960 px avif er 120001 byte, budgettet er 120000/);
    assert.doesNotThrow(() => checkBudgets({ version: 1, settings: '', images: { a: { ...entry(999_999), category: 'nature' } } }), 'no budget outside cover');
});

/** Et støjfyldt testbillede (så encoderne arbejder som på et foto). */
async function noise(file, width, height, options = {}) {
    const raw = Buffer.alloc(width * height * 3);
    for (let i = 0; i < raw.length; i++) raw[i] = (i * 7919 + (i >> 5) * 31) % 256;
    let img = sharp(raw, { raw: { width, height, channels: 3 } });
    if (options.orientation) img = img.withMetadata({ orientation: options.orientation });
    await img.jpeg({ quality: 80 }).toFile(file);
}

test('pipeline: variants, manifest, placeholders and cache on small test images (AK3)', async (t) => {
    const { buildImages } = await pipeline();
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'florel-images-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const gallery = path.join(root, 'assets/images/gallery');
    fs.mkdirSync(path.join(gallery, 'nature'), { recursive: true });
    fs.mkdirSync(path.join(gallery, 'rooms'), { recursive: true });
    await noise(path.join(gallery, 'nature/wide.jpg'), 1000, 500);
    await noise(path.join(gallery, 'nature/small.jpg'), 200, 100);
    // Stored sideways with EXIF orientation 6: the manifest gives the size as it is shown
    await noise(path.join(gallery, 'rooms/turned.jpg'), 600, 400, { orientation: 6 });
    await sharp({ create: { width: 300, height: 200, channels: 3, background: '#5e6b4e' } }).gif().toFile(path.join(gallery, 'rooms/sketch.gif'));
    fs.writeFileSync(path.join(gallery, 'rooms/notes.txt'), 'not an image');

    const first = await buildImages({ root });
    const manifestPath = path.join(root, 'assets/images/generated/images.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    assert.deepEqual(validate(SCHEMA, manifest), [], 'images.json validates against the schema');
    assert.deepEqual(Object.keys(manifest.images), [
        'assets/images/gallery/nature/small.jpg', 'assets/images/gallery/nature/wide.jpg',
        'assets/images/gallery/rooms/sketch.gif', 'assets/images/gallery/rooms/turned.jpg',
    ]);
    assert.equal(first.generated.length, 4);
    assert.deepEqual(manifest.images['assets/images/gallery/rooms/sketch.gif'].avif.map((v) => v.src), ['assets/images/generated/rooms/sketch-300.avif'], 'a GIF gets variants too');

    const wide = manifest.images['assets/images/gallery/nature/wide.jpg'];
    assert.deepEqual([wide.width, wide.height], [1000, 500]);
    assert.deepEqual(wide.avif.map((v) => [v.width, v.height]), [[480, 240], [960, 480]]);
    assert.deepEqual(wide.webp.map((v) => v.width), [480, 960]);
    assert.deepEqual(manifest.images['assets/images/gallery/nature/small.jpg'].avif.map((v) => v.width), [200], 'never upscaled');
    const turned = manifest.images['assets/images/gallery/rooms/turned.jpg'];
    assert.deepEqual([turned.width, turned.height], [400, 600], 'EXIF orientation applied');
    assert.deepEqual(turned.placeholder, { src: 'assets/images/generated/rooms/turned-ph.webp', width: 16, height: 24 });

    for (const entry of Object.values(manifest.images)) {
        for (const v of [...entry.avif, ...entry.webp]) {
            const file = path.join(root, v.src);
            assert.equal(fs.statSync(file).size, v.bytes, v.src);
            const meta = await sharp(file).metadata();
            assert.deepEqual([meta.width, meta.height], [v.width, v.height], v.src);
            assert.equal(meta.format, v.src.endsWith('.avif') ? 'heif' : 'webp', v.src);
        }
        assert.equal((await sharp(path.join(root, entry.placeholder.src)).metadata()).width, 16);
    }

    const css = fs.readFileSync(path.join(root, 'assets/images/generated/placeholders.css'), 'utf8');
    for (const entry of Object.values(manifest.images)) {
        assert.match(css, new RegExp(`\\.img-ph-${entry.id}\\{background-color:${entry.color};background-image:url\\("\\./${entry.category}/[\\w-]+-ph\\.webp"\\)`));
    }
    assert.doesNotMatch(css, /data:/, 'CSP: no data: URLs');

    // Unchanged sources come from the cache, and their files are left as they were
    const mtime = fs.statSync(path.join(root, wide.avif[0].src)).mtimeMs;
    const second = await buildImages({ root });
    assert.deepEqual([second.generated.length, second.cached.length], [0, 4]);
    assert.equal(fs.statSync(path.join(root, wide.avif[0].src)).mtimeMs, mtime);

    // A changed source is encoded again; a removed one leaves no files behind
    await noise(path.join(gallery, 'nature/small.jpg'), 220, 100);
    fs.rmSync(path.join(gallery, 'rooms/turned.jpg'));
    const third = await buildImages({ root });
    assert.deepEqual(third.generated, ['assets/images/gallery/nature/small.jpg']);
    assert.deepEqual(third.cached.toSorted(), ['assets/images/gallery/nature/wide.jpg', 'assets/images/gallery/rooms/sketch.gif']);
    assert.ok(third.removed.includes('assets/images/generated/rooms/turned-ph.webp'));
    assert.ok(!fs.existsSync(path.join(root, turned.avif[0].src)));
    assert.equal(JSON.parse(fs.readFileSync(manifestPath, 'utf8')).images['assets/images/gallery/nature/small.jpg'].width, 220);
});

/** <picture>-markup for et billede i den samlede side. */
function picture(html, imgId) {
    const block = [...html.matchAll(/<picture>[\s\S]*?<\/picture>/g)].map((m) => m[0]).find((b) => b.includes(`id="${imgId}"`));
    assert.ok(block, `<picture> around #${imgId}`);
    const img = /<img\b[^>]*>/.exec(block)[0];
    const sources = [...block.matchAll(/<source\b([^>]*)>/g)].map((m) => ({
        media: /media="([^"]+)"/.exec(m[1])?.[1],
        type: /type="([^"]+)"/.exec(m[1])[1],
        sizes: /sizes="([^"]+)"/.exec(m[1])?.[1],
        candidates: /srcset="([^"]+)"/.exec(m[1])[1].split(',').map((c) => c.trim().split(/\s+/)),
        ignored: /\svite-ignore\b/.test(m[1]),
    }));
    return { img, sources, src: /\ssrc="([^"]+)"/.exec(img)[1] };
}

test('hero and about use <picture> with variants of their own source, width/height and priority (AK1, AK2)', async () => {
    const { widthsFor } = await pipeline();
    const html = expandIncludes(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'), path.join(ROOT, 'src'));
    for (const id of ['hero-image', 'about-image']) {
        const { img, sources, src } = picture(html, id);
        const meta = await sharp(path.join(ROOT, src)).metadata();
        assert.match(img, new RegExp(`\\swidth="${meta.width}"`), `${id}: width`);
        assert.match(img, new RegExp(`\\sheight="${meta.height}"`), `${id}: height`);
        const m = /^assets\/images\/gallery\/([a-z_]+)\/([^/]+)\.\w+$/.exec(src);
        const allowed = widthsFor(meta.width);
        for (const s of sources) {
            assert.ok(s.ignored, `${id}: vite-ignore on <source> (the variants are copied, not bundled)`);
            assert.equal(s.type, s.candidates[0][0].endsWith('.avif') ? 'image/avif' : 'image/webp');
            for (const [url, descriptor] of s.candidates) {
                const v = new RegExp(`^assets/images/generated/${m[1]}/${m[2]}-(\\d+)\\.(avif|webp)$`).exec(url);
                assert.ok(v, `${id}: ${url} is a variant of ${src}`);
                assert.ok(allowed.includes(Number(v[1])), `${id}: ${url} is a width the pipeline makes`);
                assert.equal(`.${v[2]}`, s.type === 'image/avif' ? '.avif' : '.webp');
                if (descriptor.endsWith('w')) assert.equal(descriptor, `${v[1]}w`, `${id}: ${url} descriptor`);
            }
            if (s.candidates[0][1].endsWith('w')) assert.ok(s.sizes, `${id}: w descriptors need sizes`);
        }
        assert.ok(sources.findIndex((s) => s.type === 'image/avif') < sources.findIndex((s) => s.type === 'image/webp'), `${id}: AVIF before WebP`);
    }

    const hero = picture(html, 'hero-image');
    assert.match(hero.img, /fetchpriority="high"/);
    assert.doesNotMatch(hero.img, /loading="lazy"/);
    const mobile = hero.sources.filter((s) => s.media === '(max-width: 767px)');
    assert.deepEqual(mobile.map((s) => s.type), ['image/avif', 'image/webp'], 'the hero has mobile sources first');
    for (const s of mobile) {
        assert.ok(s.candidates.every(([url]) => /-(480|960)\.\w+$/.test(url)), 'mobile hero is at most 960 px (budget)');
    }
    assert.match(picture(html, 'about-image').img, /loading="lazy"/, 'the about image is below the fold');
});

test('the real images.json validates and covers every image in gallery_data.json (AK3, AK4)', (t) => {
    const file = path.join(ROOT, 'assets/images/generated/images.json');
    if (!fs.existsSync(file)) {
        if (process.env.CI === 'true') throw new Error('images.json er ikke bygget (npm run images)');
        t.skip('images.json not built (npm run images)');
        return;
    }
    const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.deepEqual(validate(SCHEMA, manifest), []);
    const gallery = JSON.parse(fs.readFileSync(path.join(ROOT, 'gallery_data.json'), 'utf8'));
    // gallery_data.json keeps its shape: categories → original files (the gallery reads it at runtime)
    assert.deepEqual(Object.keys(gallery), ['cover', 'about', 'living_room', 'kitchen', 'rooms', 'nature', 'bathroom']);
    for (const src of Object.values(gallery).flat()) {
        assert.match(src, /^assets\/images\/gallery\/[a-z_]+\/[\w.-]+\.webp$/);
        assert.ok(manifest.images[src], `variants for ${src}`);
        for (const v of [...manifest.images[src].avif, ...manifest.images[src].webp]) assert.ok(fs.existsSync(path.join(ROOT, v.src)), v.src);
    }
    const hero = manifest.images[gallery.cover[0]];
    const mobileAvif = hero.avif.find((v) => v.width === 960);
    assert.ok(mobileAvif.bytes <= 120_000, `hero 960 px AVIF ${mobileAvif.bytes} bytes > 120 000 (AK1)`);
});
