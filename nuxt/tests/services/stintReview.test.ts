import {describe, it, expect} from 'vitest'
import {comparisonClass, sameClass, gap, reviewStint} from '~/services/session-detail/stintReview'
import type {SessionDisplayModel} from '~/types/sessionDisplayModel'
import {ACC_CAR_OPTIONS} from '~/constants/accCatalog'

const model = (type='R') => ({
  stints:[{type,number:1}],
  lapsData:{1:[100000,100200,100400,100600,100800,95000].map((ms,i)=>({
    lap:i+1,valid:true,pit:false,time:i===5?'1:35.000':'1:40.'+String(i*200).padStart(3,'0'),
    lap_time_ms:ms,sector_times_ms:[33000,34000,ms-67000]
  }))}
}) as unknown as SessionDisplayModel

describe('Sessione B7',()=>{
  it('apre Ferrari e Lamborghini GT3 senza includere GT4, ST o modelli ignoti',()=>{
    expect(sameClass('ferrari_296_gt3','lamborghini_huracan_gt3_evo2')).toBe(true)
    for(const c of ['alpine_a110_gt4','lamborghini_huracan_st','unknown',''])expect(sameClass('ferrari_296_gt3',c)).toBe(false)
    for(const c of ACC_CAR_OPTIONS)expect(comparisonClass(c.id)).toBe(c.category.toUpperCase())
  })
  it('limita best, media e settori ai giri in comune e inverte B meno A',()=>{
    const s=reviewStint(model(),1,'a',{},5)!
    const race=reviewStint(model(),1,'a',{'a:1':{theoRace:100000}} as unknown as Parameters<typeof reviewStint>[3],5)!
    expect(race.target).toBe(100600)
    expect(race.onTarget).toBe(4)
    expect(s.bestMs).toBe(100000)
    expect(s.avgMs).toBe(100400)
    expect(s.sectors[2]).toBe(33000)
    expect(gap(s.bestMs,95000)).toBe(-5000)
    expect(gap(95000,s.bestMs)).toBe(5000)
    expect(gap(null,s.bestMs)).toBeNull()
  })
  it('esclude box, uscita e invalidi, omette media sotto cinque e in qualifica',()=>{
    const m=model()
    m.lapsData[1]![0]!.pitOut=true
    m.lapsData[1]![1]!.pit=true
    m.lapsData[1]![2]!.valid=false
    const s=reviewStint(m,1,'b',{})!
    expect(s.validLapsCount).toBe(3)
    expect(s.avgMs).toBeNull()
    expect(s.target).toBeNull()
    expect(reviewStint(model('Q'),1,'a',{})?.avgMs).toBeNull()
  })
})
