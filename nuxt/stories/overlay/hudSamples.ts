// PIP-809 (21/12): sample live data for the HUD stories (a dry stint at Monza, some damage, one standings row) -
// the same shape the overlay receives from the game. Fake values only, nothing of a real pilot.
const ids = ['FL', 'FR', 'RL', 'RR'] as const

export function sampleFastState(over: Record<string, unknown> = {}) {
  return {
    isFresh: true, isLive: true, isEngineRunning: true, pitLimiterOn: false, dataSource: 'live',
    rainIntensity: 0, rainIntensity10Min: 1, rainIntensity30Min: 3,
    tyreCompound: 'DRY', tyreSetAvailable: true, currentTyreSet: 2,
    lapPressureAverage: { status: 'available', tyreSet: 2, values: { FL: 26.9, FR: 27.1, RL: 26.6, RR: 26.8 } },
    tyres: ids.map((id, index) => ({
      id, pressurePsi: 26.8 + index / 10, pressureLossPsi: 0,
      racePressure: { variationPsi: 0, eventSeq: 0, eventTs: null },
      coreTempC: 82 + index, wheelSlipScaled: 3 + index * 3, slipBand: index === 0 ? 'red' : 'white',
      slipState: 'ok', wheelSlip: 1, slipRatio: 0, brakeTempC: 568 - index * 10,
      brakeCompound: index < 2 ? 1 : 2, padLifePct: 92 - index, discLifePct: 99,
    })),
    damage: {
      body: { front: { percentage: 24, repairTimeMs: 6780 }, rear: { percentage: 0, repairTimeMs: 0 },
        left: { percentage: 0, repairTimeMs: 0 }, right: { percentage: 68, repairTimeMs: 7800 }, repairTimeMs: 14580 },
      suspension: { FL: { percentage: 16 }, FR: { percentage: 0 }, RL: { percentage: 0 }, RR: { percentage: 19 }, repairTimeMs: 21000 },
      totalRepairTimeMs: 35580,
    },
    ...over,
  }
}

const row = (position: number, driverName: string, carNumber: string, lastLap: string, bestLap: string, gap: string, extra: Record<string, unknown> = {}) => ({
  carIndex: position, position, positionFlash: null, carNumber, carNumberVariant: 'pro', manufacturerLogoSrc: '/standings/manufacturers/ferrari.png',
  manufacturerName: 'Ferrari', driverName, inPitLane: false, relativeGap: gap, relativeGapTone: 'neutral', lastLap, stintTime: '18:12', bestLap,
  fastestInClass: false, lastLapPersonalBest: null, progressPercent: 40 + position * 3, hasProgress: true, focused: false, local: false, ...extra,
})

export function sampleStandings() {
  return {
    visible: true,
    header: { sessionType: 'Race', timeLeft: '00:42:10', temperatures: '22/31°' },
    layout: { width: 614, height: 224, rowCapacity: 5, paddingX: 10, paddingY: 10, headerHeight: 48, rowHeight: 34, rowGap: 4, columnGap: 8, vehicleGap: 4,
      columnWidths: { position: 30, driver: 140, manufacturer: 38, carNumber: 50, pit: 28, bestLap: 92, lastLap: 92, stint: 84, progress: 76, gap: 72 } },
    rows: [
      row(1, 'M. Bianchi', '7', '1:47.812', '1:47.402', '-3.4', { fastestInClass: true }),
      row(2, 'Tu', '46', '1:47.905', '1:47.611', '--.-', { focused: true, local: true, lastLapPersonalBest: 'focused' }),
      row(3, 'L. Verdi', '12', '1:48.310', '1:47.990', '+1.8', { relativeGapTone: 'behind' }),
      row(4, 'A. Neri', '88', '1:49.020', '1:48.204', '+5.2', { inPitLane: true }),
    ],
    message: null,
    columns: { stint: true, carNumber: true, lastLap: true, bestLap: true, progress: true },
  }
}
