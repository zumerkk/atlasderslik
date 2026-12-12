'use strict';

// Export the existing Atlas mascot as browser and home-screen icons.
// The source illustration is preserved; the SVG frames its face at small sizes.
const { readFileSync, writeFileSync } = require('node:fs');
const { createRequire } = require('node:module');
const { join, resolve } = require('node:path');
const root = resolve(__dirname, '..');
const sharp = createRequire(join(root, 'apps/api/package.json'))('sharp');
const publicDir = join(root, 'apps/web/public');

async function main() {
    const original = readFileSync(join(publicDir, 'assets/images/deer-mascot.png'));
    const source = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
<rect width="512" height="512" rx="124" fill="#FFF5E6"/>
<svg x="24" y="24" width="464" height="464" viewBox="256 0 512 512">
<image width="1024" height="1024" href="data:image/png;base64,${original.toString('base64')}"/>
</svg></svg>`);
    const icon = await sharp(source).png({ compressionLevel: 9 }).toBuffer();
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><title>Atlas Derslik maskotu</title><image width="512" height="512" href="data:image/png;base64,${icon.toString('base64')}"/></svg>\n`;
    writeFileSync(join(publicDir, 'atlas-icon.svg'), svg);
    for (const size of [192, 512]) {
        await sharp(icon).resize(size, size).png({ compressionLevel: 9 }).toFile(join(publicDir, `atlas-icon-${size}.png`));
    }
    // Home-screen icons use an opaque background for consistent iOS rendering.
    await sharp(icon).resize(180, 180).flatten({ background: '#FFF5E6' }).png().toFile(join(publicDir, 'apple-touch-icon.png'));
    const sizes = [16, 32, 48, 64];
    const frames = await Promise.all(sizes.map(size => sharp(icon).resize(size, size).png().toBuffer()));
    const directory = Buffer.alloc(6 + sizes.length * 16);
    directory.writeUInt16LE(1, 2);
    directory.writeUInt16LE(sizes.length, 4);
    let offset = directory.length;
    frames.forEach((frame, index) => {
        const at = 6 + index * 16;
        directory[at] = sizes[index]; directory[at + 1] = sizes[index];
        directory.writeUInt16LE(1, at + 4); directory.writeUInt16LE(32, at + 6);
        directory.writeUInt32LE(frame.length, at + 8); directory.writeUInt32LE(offset, at + 12);
        offset += frame.length;
    });
    writeFileSync(join(root, 'apps/web/src/app/favicon.ico'), Buffer.concat([directory, ...frames]));
    console.log('Atlas mascot SVG, PNG, Apple and four-size ICO assets exported.');
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
