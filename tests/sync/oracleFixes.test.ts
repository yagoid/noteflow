// The false positives of the oracle found by the 10,000-seed campaign (docs-ai/auditoria-sync/clasif-c{1,2,3}.md),
// fixed in the harness (front F4). Each fix has its reduced case in clasif-c{1,3}.test.ts (its KNOWN is [] now);
// here, what each fix still sees — the oracle must not get blind with them:
//   - C1-O1: a box ticked on a line whose marker the device never saw is applied as the device wrote it (box only):
//     the ideal keeps the other device's marker, so a merge that drops it is still a lost change;
//   - C2-P4: GitHub and Cloud are compared only on runs of the same steps (a step skipped on one backend only).
import { describe, it, expect } from 'vitest'
import { checkAsSeen, ROBOT } from './harness/doc'
import { campaign } from './harness/fuzz'

describe('C1-O1: a tick on a marker the device did not hold', () => {
  it('keeps the marker it never saw, and ticks the box', () => {
    expect(checkAsSeen(`- [ ] item k11 ${ROBOT}qjlr4:queued`, '- [ ] item k11', 'k11', false)).toBe(`- [x] item k11 ${ROBOT}qjlr4:queued`)
  })
  it('is not the case when the device held that marker (the editor rule applies: null)', () => {
    expect(checkAsSeen(`- [ ] item k11 ${ROBOT}qjlr4:queued`, `- [ ] item k11 ${ROBOT}qjlr4:queued`, 'k11', false)).toBeNull()
  })
  it('a device that unqueued what another one had dismissed meanwhile changes nothing more', () => {
    expect(checkAsSeen('- [ ] item k11', `- [ ] item k11 ${ROBOT}qjlr4:queued`, 'k11', false)).toBe('- [ ] item k11')
  })
  it('a tick of a task in review it saw, over a claim it did not: its own marker (the claim is a true conflict)', () => {
    expect(checkAsSeen(`- [ ] item k11 ${ROBOT}aaaaa:running\n- [ ] item k12`, `- [ ] item k11 ${ROBOT}aaaaa:review\n- [ ] item k12`, 'k11', true))
      .toBe(`- [ ] item k12\n- [x] item k11 ${ROBOT}aaaaa:done`)
  })
})

describe('C2-P4: inv7 compares runs of the same steps only', () => {
  it('a seed with a step skipped on one backend only is counted apart, not as a divergence (100187)', async () => {
    const res = await campaign({ seeds: [100187], backends: ['github', 'cloud'], gen: { gen: 'full', phone: 'none' }, shrinkPerSignature: 0 })
    expect(res.parity.unlike).toEqual([100187])
    expect(res.parity.diverged).toEqual([])
    expect(res.parity.compared).toBe(0)
  }, 300_000)
})
