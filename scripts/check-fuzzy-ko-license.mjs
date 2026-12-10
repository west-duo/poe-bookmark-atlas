import { readFileSync } from 'node:fs'
import { strict as assert } from 'node:assert'

// npm run build automatically checks the actual extension artifact. Fail if
// the full license is missing, truncated, or no longer matches the dependency.
const source = readFileSync(new URL('../node_modules/@west-duo/fuzzy-ko/LICENSE', import.meta.url))
const included = readFileSync(new URL('../dist/licenses/fuzzy-ko-LICENSE.txt', import.meta.url))
assert.ok(source.length > 0 && source.equals(included), 'Distributed fuzzy-ko license differs from the package')
console.log('Verified dist/licenses/fuzzy-ko-LICENSE.txt (byte-for-byte match)')
