'use strict';

/**
 * Mål på et billede læst fra filhovedet (PNG, GIF, JPEG, WebP og AVIF), uden at afkode det. Harnessen bruger
 * det til at erstatte fotos med ensfarvede flader i præcis samme størrelse (visuelle tests), så layoutet er
 * det rigtige, men baseline-billederne er små og uafhængige af afkodning.
 */

/**
 * @param {Buffer} buf
 * @returns {{ type: string, width: number, height: number } | null}
 */
function imageSize(buf) {
    if (buf.length >= 24 && buf.readUInt32BE(0) === 0x89504e47 && buf.toString('ascii', 12, 16) === 'IHDR') {
        return { type: 'png', width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    }
    if (buf.length >= 10 && /^GIF8[79]a$/.test(buf.toString('ascii', 0, 6))) {
        return { type: 'gif', width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
    }
    if (buf.length >= 30 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
        return webp(buf);
    }
    if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8) return jpeg(buf);
    if (buf.length >= 12 && buf.toString('ascii', 4, 8) === 'ftyp' && /^avi[fs]$/.test(buf.toString('ascii', 8, 12))) return avif(buf);
    return null;
}

function webp(buf) {
    const chunk = buf.toString('ascii', 12, 16);
    if (chunk === 'VP8 ' && buf[23] === 0x9d && buf[24] === 0x01 && buf[25] === 0x2a) {
        return { type: 'webp', width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
    }
    if (chunk === 'VP8L' && buf[20] === 0x2f) {
        const bits = buf.readUInt32LE(21);
        return { type: 'webp', width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
    }
    if (chunk === 'VP8X') {
        return { type: 'webp', width: buf.readUIntLE(24, 3) + 1, height: buf.readUIntLE(27, 3) + 1 };
    }
    return null;
}

function jpeg(buf) {
    let i = 2;
    while (i + 9 < buf.length) {
        if (buf[i] !== 0xff) return null;
        const marker = buf[i + 1];
        if (marker === 0xff) {
            i += 1; // fill byte
            continue;
        }
        // SOF0–SOF15, except DHT (C4), JPG (C8) and DAC (CC)
        if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
            return { type: 'jpeg', width: buf.readUInt16BE(i + 7), height: buf.readUInt16BE(i + 5) };
        }
        i += 2 + buf.readUInt16BE(i + 2);
    }
    return null;
}

function avif(buf) {
    // The image spatial extents box of the primary item: size, 'ispe', version/flags, width, height
    const at = buf.indexOf('ispe', 0, 'ascii');
    if (at < 4 || at + 16 > buf.length) return null;
    return { type: 'avif', width: buf.readUInt32BE(at + 8), height: buf.readUInt32BE(at + 12) };
}

/** En ensfarvet SVG i billedets egen størrelse. */
function flatSvg(width, height, colour) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" fill="${colour}"/></svg>`;
}

module.exports = { imageSize, flatSvg };
