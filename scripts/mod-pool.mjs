// poe-game-data 모드 풀(`<game>/modifiers/json/<부위>.json`) 읽기 — 옛 판과 기록 분리 판(`poe-game-data/mod-records@1`)을 같은 꼴로 편다.
//
// 왜: v2026.11.30 부터 부위 파일의 버킷 원소가 참조 `{ id, weight, sources? }` 가 되고 기록(tier·name·stats·group…)은
// `<game>/modifiers/records.json` 의 `records[id]` 로 옮겨졌다(데이터 README 「모드 풀 형식」). 옛 로더로 새 판을 읽으면
// `stats` 가 없어 모든 모드를 건너뛰고 **오류 없이 빈 표**가 나온다 — 그래서 참조 모양인데 기록이 없으면 멈춘다.
// 펴는 규칙(정본 poe-ggpk-extractor `lib/mod-records.mjs` joinModRecords): 원소에 `stats` 가 있으면 그대로, 없으면
// `{ id, ...records[id], ...원소 }`. `effect` 는 다시 만들지 않는다 — 이 저장소는 `stats[].text` 만 읽는다.
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'

export const MOD_RECORDS_FORMAT = 'poe-game-data/mod-records@1'

/**
 * 게임의 모드 기록 파일. 판 `<game>/_index.json` 의 `modifierRecords` 가 가리키고, 없으면 옛 판이라 null.
 * @returns {{ records: Record<string, object> } | null}
 */
export function loadModRecords(dataRoot, game) {
  const gameDir = join(dataRoot, game)
  const index = JSON.parse(readFileSync(join(gameDir, '_index.json'), 'utf8'))
  const ref = index.modifierRecords
  if (!ref) return null
  if (ref.format !== MOD_RECORDS_FORMAT) throw new Error(`모드 기록: 모르는 형식 ${ref.format}`)
  const file = join(gameDir, ref.jsonPath)
  if (!existsSync(file)) throw new Error(`모드 기록: ${game}/_index.json 이 가리키는 ${ref.jsonPath} 가 없습니다`)
  const recordsFile = JSON.parse(readFileSync(file, 'utf8'))
  if (recordsFile.format !== MOD_RECORDS_FORMAT || !recordsFile.records) {
    throw new Error(`모드 기록: ${ref.jsonPath} 의 형식이 ${recordsFile.format} 입니다`)
  }
  return recordsFile
}

/**
 * 부위 파일 하나의 버킷 원소를 완전한 모드 기록으로 편다(새 객체 — 입력과 기록을 건드리지 않는다).
 * 기록은 부위 파일끼리 공유하므로 깊은 복사를 한다 — 펴낸 모드를 자리에서 고치는 코드(scaleShownUnits)가
 * 다른 부위의 같은 모드까지 바꾸지 않게.
 * @param {any} data 부위 파일
 * @param {{ records: Record<string, object> } | null} recordsFile loadModRecords 결과
 * @param {string} name 오류 문구용 부위 이름
 */
export function expandModPool(data, recordsFile, name) {
  if (!data?.buckets) return data
  const buckets = {}
  for (const [bucket, slots] of Object.entries(data.buckets)) {
    buckets[bucket] = {}
    for (const [slot, list] of Object.entries(slots ?? {})) {
      buckets[bucket][slot] = (list ?? []).map((ref) => {
        let mod
        if (ref && 'stats' in ref) mod = structuredClone(ref) // 옛 판 · 기록과 모양이 달라 그대로 둔 원소
        else {
          if (!recordsFile) throw new Error(`모드 풀 ${name}.${bucket}.${slot}: 참조 모양(${ref?.id})인데 모드 기록 파일이 없습니다`)
          const shared = recordsFile.records[ref?.id]
          if (!shared) throw new Error(`모드 풀 ${name}.${bucket}.${slot}: 기록에 없는 모드 ${ref?.id}`)
          mod = structuredClone({ id: ref.id, ...shared, ...ref })
        }
        // 문장 없는 모드는 표 생성이 분모에서까지 빼므로, 일부만 비면 매칭률이 높은 채 작은 표가 써진다(독립 검토 2026-12-05)
        if (!Array.isArray(mod.stats)) throw new Error(`모드 풀 ${name}.${bucket}.${slot}: ${mod.id} 에 stats 배열이 없습니다`)
        return mod
      })
    }
  }
  return { ...data, buckets }
}

/** 부위 파일을 읽어 편다. */
export function readModPool(file, recordsFile, name) {
  return expandModPool(JSON.parse(readFileSync(file, 'utf8')), recordsFile, name)
}
