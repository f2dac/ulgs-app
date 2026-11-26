// @ts-nocheck: sharp is resolved at run time from Next.js, so it has no types here.
// Builds the app and installer images from build-resources/logo-source.png (the A.I. MACHINE logo).
// Usage: bun scripts/make-icons.ts
// Writes: icon.ico (16-256), icon.png (1024), installerSidebar.bmp (164x314), installerHeader.bmp (150x57)
import { createRequire } from 'node:module'
import { writeFileSync } from 'node:fs'
import path from 'node:path'

const require = createRequire(import.meta.url)
// sharp comes with Next.js; resolve it from there so the desktop package needs no new dependency.
const sharp = require(require.resolve('sharp', { paths: [path.dirname(require.resolve('next/package.json'))] })) as typeof import('sharp')

const dir = path.resolve(import.meta.dir, '..', 'build-resources')
const src = path.join(dir, 'logo-source.png')

type Raw = { data: Buffer; width: number; height: number }

/** Make the white area around the badge transparent, keeping the white inside it. */
function clearOutside({ data, width, height }: Raw): Raw {
  const out = Buffer.from(data)
  const whiteish = (i: number) => out[i]! > 225 && out[i + 1]! > 225 && out[i + 2]! > 225
  const seen = new Uint8Array(width * height)
  const stack: number[] = []
  for (let x = 0; x < width; x++) stack.push(x, (height - 1) * width + x)
  for (let y = 0; y < height; y++) stack.push(y * width, y * width + width - 1)
  while (stack.length) {
    const p = stack.pop()!
    if (seen[p]) continue
    seen[p] = 1
    const i = p * 4
    if (!whiteish(i)) continue
    out[i + 3] = 0
    const x = p % width
    const y = (p - x) / width
    if (x > 0) stack.push(p - 1)
    if (x < width - 1) stack.push(p + 1)
    if (y > 0) stack.push(p - width)
    if (y < height - 1) stack.push(p + width)
  }
  return { data: out, width, height }
}

async function raw(img: import('sharp').Sharp): Promise<Raw> {
  const { data, info } = await img.ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  return { data, width: info.width, height: info.height }
}

const fromRaw = (r: Raw) => sharp(r.data, { raw: { width: r.width, height: r.height, channels: 4 } })

/** Square PNG of a transparent-background image, scaled to fit with a small margin. */
async function square(r: Raw, size: number, margin = 0.04): Promise<Buffer> {
  const inner = Math.round(size * (1 - margin * 2))
  const fitted = await fromRaw(r).resize(inner, inner, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 }, kernel: 'lanczos3' }).png().toBuffer()
  return sharp({ create: { width: size, height: size, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: fitted, gravity: 'center' }])
    .png()
    .toBuffer()
}

function ico(images: { size: number; png: Buffer }[]): Buffer {
  const header = Buffer.alloc(6 + images.length * 16)
  header.writeUInt16LE(0, 0)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(images.length, 4)
  let offset = header.length
  images.forEach(({ size, png }, i) => {
    const e = 6 + i * 16
    header.writeUInt8(size >= 256 ? 0 : size, e)
    header.writeUInt8(size >= 256 ? 0 : size, e + 1)
    header.writeUInt16LE(1, e + 4)
    header.writeUInt16LE(32, e + 6)
    header.writeUInt32LE(png.length, e + 8)
    header.writeUInt32LE(offset, e + 12)
    offset += png.length
  })
  return Buffer.concat([header, ...images.map((x) => x.png)])
}

/** 24-bit bottom-up BMP, the format NSIS wants for installer bitmaps. */
async function bmp(img: import('sharp').Sharp): Promise<Buffer> {
  const { data, info } = await img.removeAlpha().raw().toBuffer({ resolveWithObject: true })
  const row = Math.ceil((info.width * 3) / 4) * 4
  const body = Buffer.alloc(row * info.height)
  for (let y = 0; y < info.height; y++) {
    for (let x = 0; x < info.width; x++) {
      const s = (y * info.width + x) * 3
      const d = (info.height - 1 - y) * row + x * 3
      body[d] = data[s + 2]!
      body[d + 1] = data[s + 1]!
      body[d + 2] = data[s]!
    }
  }
  const head = Buffer.alloc(54)
  head.write('BM', 0)
  head.writeUInt32LE(54 + body.length, 2)
  head.writeUInt32LE(54, 10)
  head.writeUInt32LE(40, 14)
  head.writeInt32LE(info.width, 18)
  head.writeInt32LE(info.height, 22)
  head.writeUInt16LE(1, 26)
  head.writeUInt16LE(24, 28)
  head.writeUInt32LE(body.length, 34)
  head.writeInt32LE(2835, 38)
  head.writeInt32LE(2835, 42)
  return Buffer.concat([head, body])
}

const full = clearOutside(await raw(sharp(src)))

// The four-petal mark alone, for sizes where the badge text would be unreadable.
const meta = await sharp(src).metadata()
const W = meta.width!
const H = meta.height!
const markBox = { left: Math.round(W * 0.25), top: Math.round(H * 0.33), width: Math.round(W * 0.5), height: Math.round(H * 0.34) }
const mark = clearOutside(await raw(sharp(src).extract(markBox).trim({ background: '#ffffff', threshold: 30 })))

const sizes = [16, 24, 32, 48, 64, 128, 256]
const icons = await Promise.all(sizes.map(async (size) => ({ size, png: await square(size <= 32 ? mark : full, size, size <= 32 ? 0.02 : 0.03) })))
writeFileSync(path.join(dir, 'icon.ico'), ico(icons))
writeFileSync(path.join(dir, 'icon.png'), await square(full, 1024))

const badge = await fromRaw(full).png().toBuffer()
const sidebarLogo = await sharp(badge).resize(124, 170, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer()
const sidebarText = Buffer.from(`<svg width="164" height="110" xmlns="http://www.w3.org/2000/svg">
  <rect x="20" y="4" width="124" height="3" fill="#F2C14E"/>
  <text x="82" y="34" font-family="Segoe UI, Arial" font-size="13" font-weight="700" fill="#1f2937" text-anchor="middle">A.I. MACHINE</text>
  <text x="82" y="52" font-family="Segoe UI, Arial" font-size="13" font-weight="700" fill="#1f2937" text-anchor="middle">CO., LTD.</text>
  <text x="82" y="78" font-family="Segoe UI, Arial" font-size="10.5" fill="#4b5563" text-anchor="middle">LLM Gateway Switcher</text>
  <text x="82" y="94" font-family="Segoe UI, Arial" font-size="10" fill="#6b7280" text-anchor="middle">sale@aimachine.biz</text>
</svg>`)
const sidebar = sharp({ create: { width: 164, height: 314, channels: 4, background: '#ffffff' } }).composite([
  { input: sidebarLogo, top: 24, left: 20 },
  { input: sidebarText, top: 200, left: 0 },
])
writeFileSync(path.join(dir, 'installerSidebar.bmp'), await bmp(sharp(await sidebar.png().toBuffer())))
writeFileSync(path.join(dir, 'uninstallerSidebar.bmp'), await bmp(sharp(await sidebar.png().toBuffer())))

const headerLogo = await sharp(badge).resize(36, 49, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer()
const header = sharp({ create: { width: 150, height: 57, channels: 4, background: '#ffffff' } }).composite([{ input: headerLogo, top: 4, left: 108 }])
writeFileSync(path.join(dir, 'installerHeader.bmp'), await bmp(sharp(await header.png().toBuffer())))

console.log('icons written to', dir)
