// PIP-792 (owner 12/12): Box and Stima pressioni only for GT3 cars.
import { describe, expect, it } from 'vitest'
import { ACC_GT3_CARS, isAccGt3Car } from '~/services/overlay/accGt3Cars'

describe('ACC GT3 cars', () => {
  it('the game group, not the name', () => {
    expect(ACC_GT3_CARS.size).toBe(31)
    expect(isAccGt3Car('ferrari_296_gt3')).toBe(true)
    expect(isAccGt3Car('audi_r8_lms_evo_ii')).toBe(true)                 // no "gt3" in the name
    expect(isAccGt3Car('bmw_m2_cs_racing')).toBe(false)                 // TCX
    expect(isAccGt3Car('porsche_992_gt3_cup')).toBe(false)              // Cup, "gt3" in the name
    expect(isAccGt3Car('mercedes_amg_gt4')).toBe(false)
    expect(isAccGt3Car(null)).toBe(false)
  })
})
