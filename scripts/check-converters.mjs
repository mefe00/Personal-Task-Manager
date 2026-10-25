// Self-check for the pure converters in src/lib/convert.js: node scripts/check-converters.mjs
import assert from 'node:assert/strict'
import { crc32, uniqueNames, zipFiles, parseCsv, detectDelimiter, csvToJson, jsonToCsv, linesToMarkdown } from '../src/lib/convert.js'

const bytes = (text) => new TextEncoder().encode(text)

assert.equal(crc32(bytes('123456789')), 0xcbf43926)
assert.deepEqual(uniqueNames(['a.png', 'A.png', 'b', 'b']), ['a.png', 'A (2).png', 'b', 'b (2)'])

// ZIP: two entries, the end record points at the central directory.
const zip = new Uint8Array(await (await zipFiles([
  { name: 'one.txt', blob: new Blob(['hello']) },
  { name: 'one.txt', blob: new Blob(['şema']) },
])).arrayBuffer())
const view = new DataView(zip.buffer)
assert.equal(view.getUint32(0, true), 0x04034b50)
assert.equal(view.getUint32(14, true), crc32(bytes('hello')))
const end = zip.length - 22
assert.equal(view.getUint32(end, true), 0x06054b50)
assert.equal(view.getUint16(end + 10, true), 2)
assert.equal(view.getUint32(view.getUint32(end + 16, true), true), 0x02014b50)
assert.ok(new TextDecoder().decode(zip).includes('one (2).txt'))

// CSV: semicolons, quoted delimiter, escaped quotes, CRLF, line break inside quotes.
const csv = 'part;value;note\r\n"R1";"10k, 1%";"say ""hi"""\r\nC1;100n;"two\nlines"\r\n'
assert.equal(detectDelimiter(csv), ';')
assert.deepEqual(parseCsv(csv)[1], ['R1', '10k, 1%', 'say "hi"'])
const json = csvToJson(csv)
assert.deepEqual(JSON.parse(json)[1], { part: 'C1', value: '100n', note: 'two\nlines' })
assert.deepEqual(parseCsv(jsonToCsv(json, ';'), ';'), parseCsv(csv))
assert.equal(jsonToCsv('[{"a":1},{"b":{"x":2}}]'), 'a,b\r\n1,\r\n,"{""x"":2}"')

// PDF lines: title, heading, paragraph joined across lines (with hyphenation), list.
const md = linesToMarkdown([
  { text: 'Motor Driver Notes', size: 24, y: 800, page: 1 },
  { text: 'Power stage', size: 14, y: 760, page: 1 },
  { text: 'The gate driver needs a boot-', size: 10, y: 740, page: 1 },
  { text: 'strap capacitor of 100 nF.', size: 10, y: 728, page: 1 },
  { text: 'Next paragraph after a gap.', size: 10, y: 690, page: 1 },
  { text: '• Use 60 V MOSFETs', size: 10, y: 670, page: 1 },
  { text: '• Add a TVS diode', size: 10, y: 658, page: 1 },
])
assert.equal(
  md,
  '# Motor Driver Notes\n\n## Power stage\n\nThe gate driver needs a bootstrap capacitor of 100 nF.\n\nNext paragraph after a gap.\n- Use 60 V MOSFETs\n- Add a TVS diode'
)

console.log('converters: all checks passed')
