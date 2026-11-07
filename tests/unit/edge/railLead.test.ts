import { describe, expect, it } from 'vitest'
import { EdgeController, type EdgeEnv } from '../../../src/main/edge/edgeController'

function withLead(lead: number) {
  const st = { t: 1000, cursor: null as { x: number; y: number } | null }
  const env: EdgeEnv = { now: () => st.t, cursor: () => st.cursor, contentSize: () => ({ width: 1200, height: 800 }), windowFocused: () => true }
  const c = new EdgeController({ env, lead: (side) => (side === 'left' ? lead : 0), initial: { left: { mode: 'auto', width: 248 } } })
  const run = (ms: number) => {
    for (let i = 0; i < ms / 10; i++) {
      st.t += 10
      c.tick()
    }
  }
  return { st, c, run }
}

describe('Space rail lead', () => {
  it('the revealed column stays open while the cursor is over the rail beside it', () => {
    const { st, c, run } = withLead(48)
    st.cursor = { x: 2, y: 300 }
    run(200)
    expect(c.view('left').visible).toBe(true)
    st.cursor = { x: 290, y: 300 } // beyond the 248px column, still inside rail + column
    run(600)
    expect(c.view('left').visible).toBe(true)
    st.cursor = { x: 320, y: 300 }
    run(600)
    expect(c.view('left').visible).toBe(false)
  })
  it('without a lead the same position hides it', () => {
    const { st, c, run } = withLead(0)
    st.cursor = { x: 2, y: 300 }
    run(200)
    st.cursor = { x: 290, y: 300 }
    run(600)
    expect(c.view('left').visible).toBe(false)
  })
})
