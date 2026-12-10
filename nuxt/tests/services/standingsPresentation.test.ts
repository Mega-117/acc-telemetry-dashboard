import { setLocale } from '~/i18n'
import { describe, expect, it } from 'vitest'
import type { StandingsPublicPathResolver } from '../../app/services/overlay/standingsManufacturer'
import { readCommonLive, type CommonLive } from '../../app/services/telemetry/commonLive'
import {
  buildStandingsPresentation as buildStandingsPresentationRaw,
  formatStandingsDriverName,
  formatStandingsLapTime,
  formatStandingsRemainingTime,
  formatStandingsRelativeGap,
  formatStandingsSessionType,
  formatStandingsTemperatures,
  selectStandingsCars,
  scopeStandingsForLive,
  commonStandingsLocal,
  standingsNumberPlateVariant,
  type StandingsCarSnapshot,
  type StandingsHighlightMap,
  type StandingsPresentationOptions,
  type StandingsLocalDriverSnapshot,
  type StandingsStateEnvelope,
} from '../../app/services/overlay/standingsPresentation'

const NOW_MS = 1_785_956_769_847

describe('common roster context and presentation', () => {
  function common() {
    const value = state([car(8, { car_location: 'pitbox' }), car(9)], 108)
    Object.assign(value.snapshot!, { schema: 'racercore.standings', game_id: 'synthetic', session_id: 'session-a',
      identity: { track: 'Spa', variant: 'short', car: 'QA' } })
    value.snapshot!.freshness.ttl_ms = 1000
    Object.assign(value.snapshot!.session, { session_kind: 'race', remaining_time_ms: 90000 })
    return value
  }
  const live = (): CommonLive => ({ gameId: 'synthetic', sessionId: 'session-a', fresh: true, connected: true,
    lifecycle: 'live', capabilities: { standings: true }, fields: {}, identity: { track: 'Spa', variant: 'short', car: 'QA' } })

  it('shows common facts without interpreting ACC enums or class colours', () => {
    const scoped = scopeStandingsForLive(common(), live(), NOW_MS)
    const local = commonStandingsLocal(scoped, NOW_MS)
    expect(local).toMatchObject({ carIndex: 108, firstName: 'Alex', position: 8 })
    const result = buildStandingsPresentation(scoped, {}, NOW_MS, {}, local)
    expect(result.visible).toBe(true)
    expect(result.header).toMatchObject({ sessionType: 'Race', timeLeft: '00:01:30' })
    expect(result.rows.find(row => row.carIndex === 108)).toMatchObject({ inPitLane: true, carNumberVariant: 'neutral' })
  })
  it.each<Partial<CommonLive>>([{ gameId: 'evo' }, { sessionId: 'session-b' }, { connected: false },
    { fresh: false }, { lifecycle: 'replay' }, { capabilities: { standings: false } },
    { identity: { track: 'Spa', variant: 'full', car: 'QA' } }])('rejects incompatible live context %j', patch => {
    expect(scopeStandingsForLive(common(), { ...live(), ...patch }, NOW_MS).status).toBe('unavailable')
  })
  it('expires cached roster and local car and does not borrow the spectator identity', () => {
    const value = common()
    expect(scopeStandingsForLive(value, live(), NOW_MS + 1000).status).toBe('unavailable')
    value.snapshot!.cars[0]!.realtime_updated_at_ms = NOW_MS - 1001
    expect(commonStandingsLocal(value, NOW_MS)).toBeNull()
    value.snapshot!.session.local_car_index = null
    expect(commonStandingsLocal(value, NOW_MS)).toBeNull()
  })
  it('keeps an unknown driver unknown and rejects legacy ACC in another game', () => {
    const value = common()
    value.snapshot!.cars[0]!.current_driver_index = null
    expect(commonStandingsLocal(value, NOW_MS)).toMatchObject({ firstName: null, lastName: null })
    expect(scopeStandingsForLive(state([car(8)]), live(), NOW_MS).status).toBe('unavailable')
  })
})

describe('personal Standing without an opponent roster', () => {
  const unavailable: StandingsStateEnvelope = { status: 'unavailable', reason: 'unsupported', snapshot: null }
  function live(): CommonLive {
    const fields = Object.fromEntries(Object.entries({ best_lap_time: [86523, 'ms'], last_lap_time: [86877, 'ms'],
      normalized_position: [0.42, 'ratio'], in_pit_lane: [0, 'boolean'], in_pit_box: [1, 'boolean'],
      session_time_remaining: [90000, 'ms'], air_temperature: [29.4, 'C'], road_temperature: [30, 'C'],
      position: [5, 'position'] }).map(([k, [value, unit]]) => [k, { value, unit, availability: 'available' }]))
    return readCommonLive({ schema: 'racercore.live', version: 1, game_id: 'evo', session_id: 'personal-a',
      observed_at_ms: NOW_MS, ttl_ms: 1000, connected: true, lifecycle: 'live', session_kind: 'practice',
      identity: { track: 'Brands Hatch', variant: 'GP', car: 'Ferrari 296 GT3' },
      driver: { first_name: 'QA', last_name: 'Driver' }, capabilities: { personal_standings: true, standings: false }, fields }, NOW_MS)!
  }
  it('renders all personal facts through the common ingress and existing layout', () => {
    const source = live()
    const result = buildStandingsPresentation(unavailable, {}, NOW_MS, {}, commonStandingsLocal(unavailable, NOW_MS, source))
    expect(result.header).toEqual({ sessionType: 'Practice', timeLeft: '00:01:30', temperatures: '29/30°' })
    expect(result.rows).toHaveLength(1)
    expect(result.rows[0]).toMatchObject({ driverName: 'Q. Driver', carModel: 'Ferrari 296 GT3', manufacturerName: 'Ferrari',
      bestLap: '1:26.523', lastLap: '1:26.877', inPitLane: true, progressPercent: 42,
      position: null, carNumber: null, relativeGap: '--.-', fastestInClass: false })
    expect(result.message).toContain('Classifica avversari non disponibile')
  })
  it.each<Partial<CommonLive>>([{ fresh: false }, { connected: false }, { lifecycle: 'paused' }, { lifecycle: 'replay' },
    { sessionId: null }, { capabilities: { personal_standings: false, standings: false } }])('clears unsafe personal input %j', patch => {
    expect(commonStandingsLocal(unavailable, NOW_MS, { ...live(), ...patch })).toBeNull()
  })
  it('keeps missing facts missing and does not borrow an ACC roster across a switch', () => {
    const source = live()
    source.fields = {}
    source.driver = { firstName: null, lastName: null }
    source.identity = { track: 'New track', variant: null, car: 'Unknown car' }
    const scoped = scopeStandingsForLive(state([car(8)]), source, NOW_MS)
    const result = buildStandingsPresentation(scoped, {}, NOW_MS, {}, commonStandingsLocal(scoped, NOW_MS, source))
    expect(result.rows).toHaveLength(1)
    expect(result.rows[0]).toMatchObject({ driverName: 'Pilota locale', position: null, progressPercent: null, inPitLane: false,
      fastestInClass: false, carNumber: null, manufacturerName: 'Costruttore non disponibile' })
    expect(result.header.temperatures).toBeNull()
    expect(result.header.timeLeft).toBeNull()
  })
  it('respects hidden columns, pressure-unit mistakes, unknown session and out-of-range progress', () => {
    const source = live()
    source.sessionKind = 'unknown'
    source.fields.air_temperature!.unit = 'psi'
    source.fields.normalized_position!.value = 4
    const result = buildStandingsPresentation(unavailable, { showFastestLap: false, showLastLap: false }, NOW_MS, {}, commonStandingsLocal(unavailable, NOW_MS, source))
    expect(result.header.sessionType).toBeNull()
    expect(result.header.temperatures).toBeNull()
    expect(result.rows[0]).toMatchObject({ bestLap: null, lastLap: null, progressPercent: null })
  })
})
const STANDINGS_LAYOUT = {
  width: 600,
  height: 424,
  rowCapacity: 10,
  paddingX: 10,
  paddingY: 10,
  headerHeight: 48,
  rowHeight: 32,
  rowGap: 4,
  columnGap: 8,
  vehicleGap: 4,
  columnWidths: {
    position: 30,
    driver: 140,
    manufacturer: 38,
    carNumber: 50,
    pit: 22,
    bestLap: 92,
    lastLap: 92,
    stint: 84,
    progress: 76,
    gap: 72,
  },
}

function car(position: number, overrides: Partial<StandingsCarSnapshot> = {}): StandingsCarSnapshot {
  return {
    car_index: 100 + position,
    car_class: 'GT3',
    manufacturer_key: 'ferrari',
    race_number: position,
    cup_category: 0,
    current_driver_index: 0,
    drivers: [{ first_name: 'Alex', last_name: `Driver${position}` }],
    cup_position: position,
    position,
    relative_gap_ms: position === 8 ? null : (position - 8) * -10_000,
    laps: 10,
    spline_position: position / 10,
    best_lap: { time_ms: 130_000 + position, is_invalid: false, is_valid_for_best: true },
    last_lap: { time_ms: 131_000 + position, is_invalid: false, is_valid_for_best: true },
    car_location: 1,
    realtime_updated_at_ms: NOW_MS - 100,
    has_identity: true,
    has_realtime: true,
    ...overrides,
  }
}

function state(cars: StandingsCarSnapshot[], focusedCarIndex = 108, localCarIndex = focusedCarIndex): StandingsStateEnvelope {
  return {
    status: 'available',
    reason: null,
    snapshot: {
      freshness: { generated_at_ms: NOW_MS - 100, ttl_ms: 5000 },
      session: {
        event_index: 1,
        session_index: 2,
        focused_car_index: focusedCarIndex,
        local_car_index: localCarIndex,
        is_replay: false,
        session_type: 0,
        phase: 4,
        session_time_ms: 60_000,
        session_end_time_ms: 3_661_000,
        weather: { ambient_temp: 22.4, track_temp: 31.6 },
      },
      cars,
    },
  }
}

function buildStandingsPresentation(
  stateValue: StandingsStateEnvelope | null | undefined,
  options: Partial<StandingsPresentationOptions> = {},
  nowMs = NOW_MS,
  highlights: StandingsHighlightMap = {},
  localDriverInput?: StandingsLocalDriverSnapshot | null,
  resolvePublicPath?: StandingsPublicPathResolver,
) {
  const clampCount = (value: unknown, fallback: number) => {
    const numeric = Number(value ?? fallback)
    return Math.round(Math.min(Math.max(Number.isFinite(numeric) ? numeric : fallback, 0), 5))
  }
  const rowCapacity = clampCount(options.topCars, 3)
    + clampCount(options.carsAhead, 3)
    + clampCount(options.carsBehind, 3)
    + 1
  const snapshot = stateValue?.snapshot
  const localCarIndex = Number(snapshot?.session.local_car_index)
  const localCar = Number.isInteger(localCarIndex)
    ? snapshot?.cars.find(item => item.car_index === localCarIndex)
    : null
  const localDriver = localDriverInput === undefined && localCar
    ? {
        isFresh: true,
        isLive: true,
        carIndex: localCar.car_index,
        firstName: String(localCar.drivers[0]?.first_name ?? ''),
        lastName: String(localCar.drivers[0]?.last_name ?? ''),
        position: Number(localCar.position),
      }
    : localDriverInput ?? null
  return buildStandingsPresentationRaw(stateValue, {
    ...options,
    standingsLayout: {
      ...STANDINGS_LAYOUT,
      rowCapacity,
      height: STANDINGS_LAYOUT.paddingY * 2
        + STANDINGS_LAYOUT.headerHeight
        + rowCapacity * STANDINGS_LAYOUT.rowHeight
        + Math.max(0, rowCapacity - 1) * STANDINGS_LAYOUT.rowGap,
    },
  }, nowMs, highlights, localDriver, resolvePublicPath)
}

describe('standingsPresentation', () => {
  it('riempie il target adattivo e compensa top/window attorno all’auto locale anche con focus remoto', () => {
    const cars = Array.from({ length: 12 }, (_, index) => car(index + 1))
    cars.push(car(4, { car_index: 204, car_class: 'GT4' }))
    cars.push(car(5, { car_index: 205, realtime_updated_at_ms: NOW_MS - 5001 }))
    const options = {
      topCars: 3,
      carsAhead: 2,
      carsBehind: 2,
    }

    const expected = new Map([
      [101, [1, 2, 3, 4, 5, 6, 7]],
      [102, [1, 2, 3, 4, 5, 6, 7]],
      [104, [1, 2, 3, 4, 5, 6, 7]],
      [112, [1, 2, 3, 8, 9, 10, 12]],
    ])
    expected.forEach((positions, localCarIndex) => {
      const model = buildStandingsPresentation(state(cars, 101, localCarIndex), options, NOW_MS)
      expect(model.rows.map(row => row.position)).toEqual(positions)
      expect(model.rows).toHaveLength(7)
      expect(model.message).toBe('Classifica in aggiornamento…')
      expect(model.rows.filter(row => row.local).map(row => row.carIndex)).toEqual([localCarIndex])
    })
    // owner 09/12: in English the HUD says it in English
    setLocale('en')
    try {
      expect(buildStandingsPresentation(state(cars, 101, 101), options, NOW_MS).message).toBe('Standings updating…')
    } finally { setLocale('it') }
  })

  it('non inventa la classe da altri campi e non nasconde per replay/unavailable UDP', () => {
    const withoutClass = car(8, { car_class: null }) as StandingsCarSnapshot & { cup_category: number }
    withoutClass.cup_category = 0
    const classless = buildStandingsPresentation(state([withoutClass]), {}, NOW_MS)
    expect(classless.visible).toBe(true)
    expect(classless.rows).toHaveLength(1)
    expect(classless.header).not.toHaveProperty('carClass')
    expect(classless.message).toBe('Classifica in aggiornamento…')

    const local: StandingsLocalDriverSnapshot = {
      isFresh: true,
      isLive: true,
      carIndex: 108,
      firstName: 'Alex',
      lastName: 'Driver8',
      position: 8,
    }
    const unavailable = buildStandingsPresentation(
      { status: 'unavailable', reason: 'stale', snapshot: null }, {}, NOW_MS, {}, local,
    )
    expect(unavailable.visible).toBe(true)
    expect(unavailable.rows).toHaveLength(1)
    expect(unavailable.message).toBe('Classifica in aggiornamento…')

    const replay = state([car(8)])
    replay.snapshot!.session.is_replay = true
    expect(buildStandingsPresentation(replay, {}, NOW_MS).visible).toBe(true)
  })

  it('filtra righe UDP stale/non affidabili ma conserva sempre la riga locale shared-memory', () => {
    const staleLocal = state([car(8, { realtime_updated_at_ms: NOW_MS - 5001 })])
    const unidentifiedLocal = state([car(8, { has_identity: false })])
    const unrankedLocal = state([car(8, { position: 0 })])
    for (const candidate of [staleLocal, unidentifiedLocal, unrankedLocal]) {
      const model = buildStandingsPresentation(candidate, {}, NOW_MS)
      expect(model.visible).toBe(true)
      expect(model.rows).toHaveLength(1)
      expect(model.rows[0].local).toBe(true)
    }
  })

  it('apre LIVE prima di UDP e mostra pilota locale con recovery neutro', () => {
    const local: StandingsLocalDriverSnapshot = {
      isFresh: true,
      isLive: true,
      carIndex: 17,
      firstName: 'Enrico',
      lastName: 'Saiani',
      position: 4,
    }
    const model = buildStandingsPresentation(
      { status: 'unavailable', reason: 'read-error', snapshot: null }, {}, NOW_MS, {}, local,
    )

    expect(model.visible).toBe(true)
    expect(model.message).toBe('Classifica in aggiornamento…')
    expect(model.rows).toEqual([expect.objectContaining({
      carIndex: 17,
      position: 4,
      driverName: 'E. Saiani',
      local: true,
    })])
  })

  it('con entry list tardiva o classe locale mancante non mostra classifiche multi-classe', () => {
    const local = car(8, { car_class: null })
    const opponent = car(2, { car_index: 202, car_class: 'GT3' })
    const model = buildStandingsPresentation(
      state([opponent, local], 108, 108),
      { topCars: 3, carsAhead: 3, carsBehind: 3 },
      NOW_MS,
    )

    expect(model.visible).toBe(true)
    expect(model.header).not.toHaveProperty('carClass')
    expect(model.rows.map(row => row.carIndex)).toEqual([108])
    expect(model.message).toBe('Classifica in aggiornamento…')
  })

  it('locale senza avversari resta visibile senza inventare altre righe', () => {
    const model = buildStandingsPresentation(state([car(8)]), {}, NOW_MS)
    expect(model.visible).toBe(true)
    expect(model.rows).toHaveLength(1)
    expect(model.rows[0].local).toBe(true)
    expect(model.message).toBeNull()
  })

  it('non ricava la riga locale dal solo UDP quando shared-memory manca', () => {
    const model = buildStandingsPresentation(state([car(8)]), {}, NOW_MS, {}, null)
    expect(model.visible).toBe(true)
    expect(model.rows).toEqual([])
    expect(model.message).toBe('Classifica in aggiornamento…')
  })

  it('ordina con la posizione assoluta ACC e mostra la posizione derivata nella classe', () => {
    const model = buildStandingsPresentation(state([
      car(1, { car_index: 101, position: 1, cup_position: 1 }),
      car(2, { car_index: 102, position: 4, cup_position: 1 }),
      car(3, { car_index: 103, position: 7, cup_position: 2 }),
    ], 102), { topCars: 3, carsAhead: 0, carsBehind: 0 }, NOW_MS)
    expect(model.rows.map(row => row.position)).toEqual([1, 2, 3])
  })

  it('espone soltanto celle supportate e lascia null i valori assenti', () => {
    const raw = car(8, {
      race_number: null,
      current_driver_index: 9,
      best_lap: null,
      best_lap_ms: null,
      last_lap: null,
      last_lap_ms: null,
      spline_position: null,
    })
    const model = buildStandingsPresentation(state([raw]), {
      showCarNumber: true,
      showFastestLap: true,
      showLastLap: true,
      showLapProgressBar: true,
    }, NOW_MS)
    expect(model.rows[0]).toMatchObject({
      carNumber: null,
      driverName: 'A. Driver8',
      bestLap: null,
      lastLap: null,
      progressPercent: 0,
      hasProgress: false,
    })
    expect(model.rows[0]).not.toHaveProperty('delta')
    expect(model.rows[0]).not.toHaveProperty('teamName')
    expect(model.rows[0]).not.toHaveProperty('laps')
    expect(model.rows[0]).not.toHaveProperty('lfmElo')
    expect(model.rows[0]).not.toHaveProperty('incidents')
    expect(model.rows[0]).not.toHaveProperty('stintTimer')
    expect(model.layout).toEqual(STANDINGS_LAYOUT)
  })

  it('mappa soltanto le CupCategory ACC supportate e degrada in modo neutro', () => {
    expect([
      standingsNumberPlateVariant(0),
      standingsNumberPlateVariant(1),
      standingsNumberPlateVariant(2),
      standingsNumberPlateVariant(3),
    ]).toEqual(['pro', 'pro-am', 'am', 'silver'])
    for (const value of [4, null, undefined, '1', Number.NaN, 99]) {
      expect(standingsNumberPlateVariant(value)).toBe('neutral')
    }

    const model = buildStandingsPresentation(state([
      car(1, { cup_category: 0 }),
      car(2, { cup_category: 1 }),
      car(3, { cup_category: 2 }),
      car(4, { cup_category: 3 }),
      car(5, { cup_category: 4 }),
    ], 103, 103), { topCars: 5, carsAhead: 0, carsBehind: 0 }, NOW_MS)
    expect(model.rows.map(row => row.carNumberVariant)).toEqual([
      'pro', 'pro-am', 'am', 'silver', 'neutral',
    ])
  })

  it('clampa i conteggi 0-5 e marca il best di classe senza includere righe extra', () => {
    const model = buildStandingsPresentation(state([car(1), car(8), car(9)]), {
      topCars: 99,
      carsAhead: -2,
      carsBehind: 0,
      showCarNumber: false,
      showFastestLap: true,
      showLastLap: false,
      showLapProgressBar: false,
    }, NOW_MS)
    expect(model.rows.map(row => row.position)).toEqual([1, 2, 3])
    expect(model.rows[0].fastestInClass).toBe(true)
    expect(model.columns).toEqual({ carNumber: false, lastLap: false, bestLap: true, progress: false, stint: true })
    expect(model.rows.every(row => row.carNumber === null && row.lastLap === null && row.progressPercent === null)).toBe(true)
  })

  it('costruisce l’header supportato nell’ordine dati canonico', () => {
    const model = buildStandingsPresentation(state([car(8)]), {}, NOW_MS)
    expect(model.header).toEqual({
      sessionType: 'Practice',
      timeLeft: '01:01:01',
      temperatures: '22/32°',
    })
    expect(formatStandingsSessionType(0)).toBe('Practice')
    expect(formatStandingsSessionType(4)).toBe('Qualifying')
    expect(formatStandingsSessionType(9)).toBe('Superpole')
    expect(formatStandingsSessionType(10)).toBe('Race')
    expect(formatStandingsSessionType(2)).toBeNull()
    expect(formatStandingsRemainingTime(5000, 4000)).toBe('00:00:04')
    expect(formatStandingsRemainingTime(null, 4000)).toBeNull()
    expect(formatStandingsTemperatures({ ambient_temp: 23.6, track_temp: 31.2 })).toBe('24/31°')
    expect(formatStandingsTemperatures({ ambient_temp: 20, track_temp: null })).toBeNull()
  })

  it('formatta pilota e tempi senza fallback inventati', () => {
    expect(formatStandingsLapTime(125_678)).toBe('2:05.678')
    expect(formatStandingsLapTime(null)).toBeNull()
    expect(formatStandingsDriverName(car(1))).toBe('A. Driver1')
    expect(formatStandingsDriverName(car(1, {
      drivers: [{ first_name: '', last_name: 'Driver1' }],
    }))).toBe('. Driver1')
    expect(formatStandingsDriverName(car(1, {
      drivers: [{ first_name: 'Alex', last_name: '' }],
    }))).toBe('NoData')
    expect(formatStandingsDriverName(car(1, { drivers: [], current_driver_index: 0 }))).toBe('NoData')
    expect(formatStandingsRelativeGap(60_100)).toEqual({ text: '+60.1', tone: 'ahead' })
    expect(formatStandingsRelativeGap(-164_000)).toEqual({ text: '-164.0', tone: 'behind' })
    expect(formatStandingsRelativeGap(null, 'laps', 1)).toEqual({ text: '1 Lap', tone: 'neutral' })
    expect(formatStandingsRelativeGap(null, 'laps', 4)).toEqual({ text: '4 Laps', tone: 'neutral' })
    expect(formatStandingsRelativeGap(null, 'laps', 12)).toEqual({ text: '12 Laps', tone: 'neutral' })
    expect(formatStandingsRelativeGap(null, 'laps', 0)).toEqual({ text: '--.-', tone: 'neutral' })
    expect(formatStandingsRelativeGap(60_100, 'unavailable')).toEqual({ text: '--.-', tone: 'neutral' })
    expect(formatStandingsRelativeGap(null)).toEqual({ text: '--.-', tone: 'neutral' })
  })

  it('presenta chiave costruttore e gap fisico senza consultare modello, posizione o delta-giro', () => {
    const model = buildStandingsPresentation(state([
      car(1, { manufacturer_key: 'ferrari', relative_gap_ms: 60_100, position: 1, delta_ms: -9999 }),
      car(8, { manufacturer_key: 'bmw', relative_gap_ms: null, position: 8, delta_ms: 7000 }),
      car(9, {
        manufacturer_key: 'unknown-brand',
        relative_gap_kind: 'laps',
        relative_gap_ms: null,
        relative_gap_laps: 1,
        position: 9,
        delta_ms: 0,
      }),
    ], 108, 108), { topCars: 3, carsAhead: 0, carsBehind: 0 }, NOW_MS)

    expect(model.rows.map(row => [row.manufacturerLogoSrc, row.relativeGap, row.relativeGapTone])).toEqual([
      ['/standings/manufacturers/ferrari.png', '+60.1', 'ahead'],
      ['/standings/manufacturers/bmw.png', '--.-', 'neutral'],
      ['/standings/manufacturers/none.png', '1 Lap', 'neutral'],
    ])
  })

  it('propaga il resolver public production a tutte le righe', () => {
    const model = buildStandingsPresentation(
      state([
        car(7, { manufacturer_key: 'bmw' }),
        car(8, { manufacturer_key: 'ferrari' }),
      ]),
      {},
      NOW_MS,
      {},
      undefined,
      path => `/acc-telemetry-dashboard/docs${path}`,
    )

    expect(model.rows.map(row => row.manufacturerLogoSrc)).toEqual([
      '/acc-telemetry-dashboard/docs/standings/manufacturers/bmw.png',
      '/acc-telemetry-dashboard/docs/standings/manufacturers/ferrari.png',
    ])
  })

  it('mostra progress in ogni sessione e forza zero per pit o dato assente', () => {
    const practice = state([
      car(8, { car_location: 2, spline_position: 0.75 }),
      car(9, { spline_position: 0.42 }),
    ])
    const practiceModel = buildStandingsPresentation(practice, { topCars: 0, carsAhead: 0, carsBehind: 1 }, NOW_MS)
    expect(practiceModel.columns.progress).toBe(true)
    expect(practiceModel.rows.map(row => row.progressPercent)).toEqual([0, 42])
    expect(practiceModel.rows.map(row => row.hasProgress)).toEqual([false, true])
    expect(practiceModel.rows.map(row => row.inPitLane)).toEqual([true, false])

    practice.snapshot!.session.session_type = 10
    const raceModel = buildStandingsPresentation(practice, {}, NOW_MS)
    expect(raceModel.columns.progress).toBe(true)
    expect(raceModel.rows.map(row => row.progressPercent)).toEqual([0, 42])
    expect(raceModel.rows.map(row => row.hasProgress)).toEqual([false, true])

    practice.snapshot!.session.session_type = 2
    const unknownModel = buildStandingsPresentation(practice, {}, NOW_MS)
    expect(unknownModel.header.sessionType).toBeNull()
    expect(unknownModel.rows.map(row => row.progressPercent)).toEqual([0, 42])
  })

  it('la riga locale sopprime il flash posizione secondario ma conserva dati PB', () => {
    const model = buildStandingsPresentation(state([car(7), car(8)], 107, 108), {}, NOW_MS, {
      108: { positionFlash: 'improved', lastLapPersonalBest: 'focused' },
    })
    expect(model.rows.find(row => row.local)).toMatchObject({
      positionFlash: null,
      lastLapPersonalBest: 'focused',
    })
  })

  it('la selezione classe segue l’auto locale senza esporla nell’header', () => {
    const model = buildStandingsPresentation(state([
      car(1, { car_index: 101, car_class: 'GT4' }),
      car(8, { car_index: 108, car_class: 'GT3' }),
    ], 101, 108), { topCars: 0, carsAhead: 0, carsBehind: 0 }, NOW_MS)
    expect(model.header).not.toHaveProperty('carClass')
    expect(model.rows).toHaveLength(1)
    expect(model.rows[0]).toMatchObject({ carIndex: 108, local: true })
  })

  it('la selezione pura non oltrepassa il roster disponibile', () => {
    const cars = [car(1), car(2)]
    expect(selectStandingsCars(cars, 1, { topCars: 5, carsAhead: 5, carsBehind: 5 })).toEqual(cars)
    expect(selectStandingsCars(cars, -1, { topCars: 3, carsAhead: 3, carsBehind: 3 })).toEqual([])
  })
})

describe('observed stint column', () => {
  it.each([[0, '00:00'], [754999, '12:34'], [4334000, '1:12:14'], [null, null],
    [undefined, null], [-1, null], [NaN, null], [Infinity, null], ['12000', null]])('formats %s without inventing history', (input, expected) => {
    const value = buildStandingsPresentation(state([car(8, { stint_elapsed_ms: input }), car(9, { stint_elapsed_ms: input })]))
    expect(value.columns.stint).toBe(true)
    expect(value.rows.map(row => row.stintTime)).toEqual([expected, expected])
  })
  it('does not freshen stale local stint when local identity is still live', () => {
    const value = buildStandingsPresentation(state([car(8, { stint_elapsed_ms: 12000, realtime_updated_at_ms: NOW_MS - 6000 }), car(9)]))
    expect(value.rows.find(row => row.local)?.stintTime).toBeNull()
  })
  it('rejects stale snapshot and future car timestamps, including local-only fallback', () => {
    const source = state([car(8, { stint_elapsed_ms: 12000, car_class: null })])
    expect(buildStandingsPresentation(source).rows[0]?.stintTime).toBe('00:12')
    source.snapshot!.freshness.generated_at_ms = NOW_MS - 6000
    expect(buildStandingsPresentation(source).rows[0]?.stintTime).toBeNull()
    source.snapshot!.freshness.generated_at_ms = NOW_MS
    source.snapshot!.cars[0]!.realtime_updated_at_ms = NOW_MS + 2000
    expect(buildStandingsPresentation(source).rows[0]?.stintTime).toBeNull()
  })
  it('honours disabled column and old managers without a stint width', () => {
    const source = state([car(8, { stint_elapsed_ms: 12000 })])
    const disabled = buildStandingsPresentation(source, { showStintTimer: false })
    expect(disabled.columns.stint).toBe(false)
    expect(disabled.rows[0]?.stintTime).toBeNull()
    const { stint: _stint, ...columns } = STANDINGS_LAYOUT.columnWidths
    expect(buildStandingsPresentationRaw(source, { standingsLayout: { ...STANDINGS_LAYOUT, columnWidths: columns } }, NOW_MS).columns.stint).toBe(false)
  })
})
