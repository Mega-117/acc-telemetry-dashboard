import { expect,it,vi } from 'vitest'
import { contribution,applyJob } from '~/services/telemetry/sparkRanking'
import { startWorker } from '~/repositories/sparkRankingRepository'
const ops=vi.hoisted(()=>({stop:vi.fn(),listen:vi.fn()}))
vi.mock('~/composables/useFirebaseTracker',()=>({trackedOnSnapshot:ops.listen}))
vi.mock('firebase/firestore',()=>({
  collection:(_db:unknown,path:string)=>path,
  query:(...values:unknown[])=>values,
  where:(...values:unknown[])=>values,
}))
it('subscribes only to pending work of the primary owner and releases it on logout',()=>{
  ops.listen.mockReturnValue(ops.stop)
  const controller=new AbortController()
  startWorker({} as never,'owner',controller.signal)
  expect(ops.listen).toHaveBeenCalledWith(['users/owner/sparkJobs',['pending','==',true]],'SparkRanking',expect.any(Function),expect.any(Function))
  controller.abort()
  expect(ops.stop).toHaveBeenCalledOnce()
})
it('indexes a valid ACC session in the correct board with only its public fields',async()=>{
  const lap={is_valid:true,lap_time_ms:95000,track_grip_status:'Optimum',rain_intensity:'dry'}
  const raw={session_info:{track:'Red Bull Ring',car_model:'bmw_m4_gt3',session_type:2},stints:[{laps:[lap]}]}
  const job=contribution(raw,'qa')
  expect(job.board).toBe('red_bull_ring~GT3')
  expect(contribution({...raw,game_id:'acevo'},'qa').board).toBe('')
  const tx={
    get:async(path:string)=>path.endsWith('/sparkJobs/x')?{pending:true,...job}:path==='publicProfiles/qa'?{nickname:'Pilot'}:undefined,
    set:vi.fn(),remove:vi.fn(),publish:vi.fn(),
  }
  await applyJob(tx,'qa','x')
  expect(tx.publish).toHaveBeenCalledWith('sparkAcc/red_bull_ring~GT3/pages/0','qa',{name:'Pilot',laps:job.laps})
  await expect(applyJob(tx,'qa','x',true)).rejects.toThrow('denied')
})
