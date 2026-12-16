// ACC legacy wire format is interpreted only at this ingress boundary.
import type { TrackReferencePhase } from '~/services/spotter/trackVoiceReferences'
import { normalizeSectorHud } from '~/composables/useLiveStatePoller'
import { normalizeTyreSetupViewModel } from '~/services/overlay/tyreSetupViewModel'
import { normalizeTyreEngineer } from '~/services/overlay/tyreEngineerViewModel'
import { EMPTY_FAST_STATE } from '~/services/telemetry/emptyFastState'
import { commonValue, type CommonLive } from '~/services/telemetry/commonLive'
import type { FastStateSlipBand, FastStateSlipState, FastStateTyre, FastStateLapPressureAverage, FastStateContext, FastStateLocalDriver, FastStateInfo, FastStateDamageBodyZone, FastStateDamageSuspensionCorner, FastStateDamage, FastStatePitConfidence, FastStatePitPrediction, FastOverlayState, SpotterEpisode } from '~/types/liveTelemetry'
import spotterRadio from '~/config/spotterRadio.json'
const FAST_STATE_FRESH_MS = 2_000
const VALID_BANDS = new Set<FastStateSlipBand>(['white', 'green', 'yellow', 'orange', 'red'])
const VALID_SLIP_STATES = new Set<FastStateSlipState>(['ok', 'limit', 'sliding', 'wheelspin', 'lockup'])
const VALID_TRACK_REFERENCE_PHASES = new Set<TrackReferencePhase>(['garage', 'outlap', 'active', 'pit_lane_active', 'pit_lane_outlap'])

function toNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function toStringOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function normalizeContext(raw: any): FastStateContext | null {
  if (!raw || typeof raw !== 'object') return null
  return {
    track: toStringOrNull(raw.track),
    car: toStringOrNull(raw.car),
    sessionType: toNumber(raw.session_type),
    sessionIndex: toNumber(raw.session_index),
    sessionUid: toStringOrNull(raw.session_uid),
    serverId: toStringOrNull(raw.server_id),
  }
}

function normalizeLocalDriver(raw: any): FastStateLocalDriver | null {
  if (!raw || typeof raw !== 'object') return null
  const carIndex = toNumber(raw.car_index)
  const position = toNumber(raw.position)
  return {
    carIndex: carIndex !== null && Number.isInteger(carIndex) && carIndex >= 0 ? carIndex : null,
    firstName: toStringOrNull(raw.first_name),
    lastName: toStringOrNull(raw.last_name),
    position: position !== null && Number.isInteger(position) && position > 0 ? position : null,
  }
}

function normalizeInfo(raw: any): FastStateInfo | null {
  if (!raw || typeof raw !== 'object') return null
  const delta = raw.delta && typeof raw.delta === 'object' ? raw.delta : {}
  const side = ['negative', 'positive', 'zero'].includes(delta.side)
    ? delta.side as FastStateInfo['delta']['side']
    : 'zero'
  return {
    delta: {
      ms: toNumber(delta.ms) ?? 0,
      available: delta.available === true,
      absent: delta.absent === true,
      side,
      ratio: Math.min(Math.max(toNumber(delta.ratio) ?? 0, 0), 1),
      purple: delta.purple === true,
    },
    stintTimeLeftMs: toNumber(raw.stint_time_left_ms),
    fuelLabel: toStringOrNull(raw.fuel_label) || 'Q-Fuel',
    fuelNeededL: toNumber(raw.fuel_needed_l),
    fuelLeftTimeMs: toNumber(raw.fuel_left_time_ms),
    fuelLeftReferenceLapMs: toNumber(raw.fuel_left_reference_lap_ms),
    incidents: toNumber(raw.incidents),
    grip: toStringOrNull(raw.grip),
    pitExitTraffic: toNumber(raw.pit_exit_traffic),
    optimalLapTimeMs: toNumber(raw.optimal_lap_time_ms),
    bestLapTimeMs: toNumber(raw.best_lap_time_ms),
    damageTimeMs: toNumber(raw.damage_time_ms),
    currentLapTimeMs: toNumber(raw.current_lap_time_ms),
    lastLapTimeMs: toNumber(raw.last_lap_time_ms),
    lapValid: typeof raw.lap_valid === 'boolean' ? raw.lap_valid : null,
    lastLapValid: typeof raw.last_lap_valid === 'boolean' ? raw.last_lap_valid : null,
    lapsCompleted: toNumber(raw.laps_completed) ?? 0,
  }
}

function nonNegative(value: unknown): number | null {
  const parsed = toNumber(value)
  return parsed === null ? null : Math.max(0, parsed)
}

function percentage(value: unknown): number | null {
  const parsed = nonNegative(value)
  return parsed === null ? null : Math.min(parsed, 100)
}

function normalizeDamage(raw: any): FastStateDamage | null {
  if (!raw || typeof raw !== 'object' || raw.version !== 1) return null
  const bodyZone = (id: 'front' | 'rear' | 'left' | 'right'): FastStateDamageBodyZone => ({
    percentage: percentage(raw.body?.[id]?.percentage),
    rawValue: nonNegative(raw.body?.[id]?.raw_value),
    repairTimeMs: nonNegative(raw.body?.[id]?.repair_time_ms),
  })
  const suspensionCorner = (id: 'FL' | 'FR' | 'RL' | 'RR'): FastStateDamageSuspensionCorner => ({
    percentage: percentage(raw.suspension?.[id]?.percentage),
  })
  return {
    version: 1,
    body: {
      front: bodyZone('front'), rear: bodyZone('rear'),
      left: bodyZone('left'), right: bodyZone('right'),
      repairTimeMs: nonNegative(raw.body?.repair_time_ms),
      rawValue: nonNegative(raw.body?.raw_value),
    },
    suspension: {
      FL: suspensionCorner('FL'), FR: suspensionCorner('FR'),
      RL: suspensionCorner('RL'), RR: suspensionCorner('RR'),
      repairTimeMs: nonNegative(raw.suspension?.repair_time_ms),
    },
    totalRepairTimeMs: nonNegative(raw.total_repair_time_ms),
    eventSeq: Math.max(0, Math.trunc(toNumber(raw.event_seq) ?? 0)),
    eventTs: toNumber(raw.event_ts),
  }
}

function normalizeBand(value: unknown): FastStateSlipBand {
  return typeof value === 'string' && VALID_BANDS.has(value as FastStateSlipBand)
    ? value as FastStateSlipBand
    : 'white'
}

function normalizeSlipState(value: unknown): FastStateSlipState {
  return typeof value === 'string' && VALID_SLIP_STATES.has(value as FastStateSlipState)
    ? value as FastStateSlipState
    : 'ok'
}

function normalizeTrackReferencePhase(value: unknown): TrackReferencePhase | null {
  return typeof value === 'string' && VALID_TRACK_REFERENCE_PHASES.has(value as TrackReferencePhase)
    ? value as TrackReferencePhase
    : null
}

export function isFastStateFresh(ts: unknown): boolean {
  const value = toNumber(ts)
  return value !== null && Date.now() - value * 1000 <= FAST_STATE_FRESH_MS
}

function normalizeTyre(raw: any): FastStateTyre | null {
  if (!raw || typeof raw !== 'object') return null
  if (!['FL', 'FR', 'RL', 'RR'].includes(raw.id)) return null
  return {
    id: raw.id,
    wheelSlip: toNumber(raw.wheel_slip),
    wheelSlipRaw: toNumber(raw.wheel_slip_raw),
    racePressure: raw.race_pressure && typeof raw.race_pressure === 'object' ? {
      variationPsi: toNumber(raw.race_pressure.variation_psi),
      eventSeq: Math.max(0, toNumber(raw.race_pressure.event_seq) ?? 0),
      eventTs: toNumber(raw.race_pressure.event_ts),
    } : null,
    wheelSlipScaled: toNumber(raw.wheel_slip_scaled),
    slipBand: normalizeBand(raw.slip_band),
    slipState: normalizeSlipState(raw.slip_state),
    slipRatio: toNumber(raw.slip_ratio),
    pressurePsi: toNumber(raw.pressure_psi),
    pressureLossPsi: toNumber(raw.pressure_loss_psi),
    coreTempC: toNumber(raw.core_temp_c),
    brakeTempC: toNumber(raw.brake_temp_c),
    brakeCompound: toNumber(raw.brake_compound),
    padLifePct: toNumber(raw.pad_life_pct),
    discLifePct: toNumber(raw.disc_life_pct),
  }
}

function normalizeLapPressureAverage(raw: any): FastStateLapPressureAverage {
  const average = raw?.last_average
  const values = average?.values
  return {
    status: raw?.status === 'available' && average ? 'available' : 'waiting_for_full_lap',
    lap: toNumber(average?.lap),
    tyreSet: toNumber(average?.tyre_set),
    values: {
      FL: toNumber(values?.FL),
      FR: toNumber(values?.FR),
      RL: toNumber(values?.RL),
      RR: toNumber(values?.RR),
    },
  }
}

function normalizePitConfidence(value: unknown): FastStatePitConfidence {
  return value === 'high' || value === 'low' ? value : null
}

function normalizeSpline(value: unknown): number | null {
  const spline = toNumber(value)
  return spline !== null && spline >= 0 && spline <= 1 ? spline : null
}

export function normalizePitPrediction(raw: any): FastStatePitPrediction | null {
  if (!raw || typeof raw !== 'object') return null
  const spline = normalizeSpline(raw.spline)
  return {
    // Disponibile solo se il logger lo dichiara E il punto e' utilizzabile.
    available: raw.available === true && spline !== null,
    reason: typeof raw.reason === 'string' ? raw.reason : null,
    spline,
    confidence: normalizePitConfidence(raw.confidence),
    pitTimeS: toNumber(raw.pit_time_s),
    pitTimeBaseS: toNumber(raw.pit_time_base_s),
    pitTimeSource: typeof raw.pit_time_source === 'string' ? raw.pit_time_source : null,
    stopTimeS: toNumber(raw.stop_time_s),
    inPitLane: raw.in_pit_lane === true,
    damage: {
      visible: raw.damage?.visible === true && normalizeSpline(raw.damage?.spline) !== null,
      spline: normalizeSpline(raw.damage?.spline),
      confidence: normalizePitConfidence(raw.damage?.confidence),
    },
  }
}

export function normalizeAccFastState(state: any, common: CommonLive | null): FastOverlayState {
  if (!state || typeof state !== 'object' || !isFastStateFresh(state.ts)) {
    return { ...EMPTY_FAST_STATE }
  }

  const tyres = Array.isArray(state.tyres)
    ? state.tyres.map(normalizeTyre).filter(Boolean) as FastStateTyre[]
    : []

  return {
    dataSource: 'local',
    commonLive: common,
    context: normalizeContext(state.context),
    localDriver: normalizeLocalDriver(state.local_driver),
    info: normalizeInfo(state.info),
    sectorHud: normalizeSectorHud(state.sector_hud),
    damage: normalizeDamage(state.damage),
    pitPrediction: normalizePitPrediction(state.pit_prediction),
    flag: toNumber(state.flag),
    lapsCompleted: toNumber(state.laps_completed) ?? 0,
    currentLapTimeMs: common ? commonValue(common, 'current_lap_time', 'ms') : toNumber(state.current_lap_time_ms),
    lastLapTimeMs: common ? commonValue(common, 'last_lap_time', 'ms') : toNumber(state.last_lap_time_ms),
    bestLapTimeMs: toNumber(state.best_lap_time_ms),
    lapValid: typeof state.lap_valid === 'boolean' ? state.lap_valid : null,
    isFresh: true,
    isLive: state.is_live === true,
    ignitionOn: state.ignition_on === true,
    isEngineRunning: state.is_engine_running === true,
    pitLimiterOn: state.pit_limiter_on === true,
    isInPitLane: state.is_in_pit_lane === true,
    isInPitBox: state.is_in_pit === true,
    isSetupMenuVisible: state.is_setup_menu_visible === true,
    cockpit: ['cockpit', 'paused', 'menu', 'setup-menu', 'replay', 'not-live'].includes(state.cockpit as string)
      ? state.cockpit as FastOverlayState['cockpit'] : null,
    finalFf: toNumber(state.final_ff),
    sessionType: toNumber(state.session_type),
    normalizedCarPosition: toNumber(state.normalized_car_position),
    speedKmh: common ? commonValue(common, 'speed', 'km/h') : toNumber(state.speed_kmh),
    speedDeltaKmh: toNumber(state.speed_delta_kmh),
    referenceSpeedKmh: toNumber(state.reference_speed_kmh),
    referenceRpm: toNumber(state.reference_rpm),
    referenceGear: toNumber(state.reference_gear),
    referenceEngineMap: toNumber(state.reference_engine_map),
    referenceTractionControl: toNumber(state.reference_traction_control),
    referenceTractionControl2: toNumber(state.reference_traction_control_2),
    referenceAbs: toNumber(state.reference_abs),
    gas: toNumber(state.gas),
    brake: toNumber(state.brake),
    rpm: toNumber(state.rpm),
    rpmRatePerS: toNumber(state.rpm_rate_per_s),
    maxRpm: toNumber(state.max_rpm),
    gear: toNumber(state.gear),
    fuelL: common ? (common.capabilities.fuel ? commonValue(common, 'fuel', 'L') : null) : toNumber(state.fuel_l),
    fuelPerLapL: toNumber(state.fuel_per_lap_l),
    fuelLapsRemaining: toNumber(state.fuel_laps_remaining),
    fuelLeftTimeMs: toNumber(state.fuel_left_time_ms),
    sessionLapsRemaining: toNumber(state.session_laps_remaining),
    sessionTimeLeftMs: toNumber(state.session_time_left_ms),
    penalty: toNumber(state.penalty) ?? undefined,     // (Sol 14/12: not published = not known, never 'no penalty')
    missingMandatoryPits: toNumber(state.missing_mandatory_pits),
    engineMap: toNumber(state.engine_map),
    tractionControl: toNumber(state.traction_control),
    tractionControl2: toNumber(state.traction_control_2),
    abs: toNumber(state.abs),
    tractionControlInAction: state.traction_control_in_action === true,
    absInAction: state.abs_in_action === true,
    brakeBiasPct: toNumber(state.brake_bias_pct),
    cornerSpeedKmh: toNumber(state.corner_speed_kmh),
    cornerSpeedDeltaKmh: toNumber(state.corner_speed_delta_kmh),
    cornerSpeedMode: state.corner_speed_mode === 'delta'
      ? 'delta'
      : state.corner_speed_mode === 'absolute' ? 'absolute' : 'empty',
    directionLightsLeft: state.direction_lights_left === true,
    directionLightsRight: state.direction_lights_right === true,
    lightsStage: toNumber(state.lights_stage),
    rainLights: state.rain_lights === true,
    currentTyreSet: toNumber(state.current_tyre_set),
    tyreSetAvailable: state.tyre_set_available === true,
    tyreCompound: state.tyre_compound === 'WET'
      ? 'WET'
      : state.tyre_compound === 'DRY' ? 'DRY' : null,
    rainIntensity: toNumber(state.rain_intensity),
    rainIntensity10Min: toNumber(state.rain_intensity_10min),
    rainIntensity30Min: toNumber(state.rain_intensity_30min),
    timeMultiplier: toNumber(state.time_multiplier),
    lapPressureAverage: normalizeLapPressureAverage(state.lap_pressure_avg),
    tyreSetup: normalizeTyreSetupViewModel(state.tyre_setup),
    trackReferencePhase: normalizeTrackReferencePhase(state.track_reference_phase),
    trackReferencesEligible: state.track_references_eligible === true,
    tyres,
    spotterEpisodes: normalizeSpotterEpisodes(state.spotter),
    spotterWithdrawn: normalizeSpotterWithdrawn(state.spotter),
    spotterRefused: refusedSpotterEpisodes(state.spotter),
    tyreEngineer: normalizeTyreEngineer(state.tyre_engineer),
  }
}

// Every clip the director may name: the spotter catalogue (the pressure-loss phrases are in it since 29/11).
const SPOTTER_CLIPS = new Set(Object.keys(spotterRadio.clips))
// The most clips one sentence may have: the logger's own figure (phrases.MAX_PARTS, exported with the catalogue).
// Live 08/12 (Donington): it was a 6 written here by hand, and the stop question brought forward for fuel has 7 clips -
// it was never said, the stop pop-up never opened and no diary line told why.
export const SPOTTER_MAX_PARTS: number = (spotterRadio as { maxParts?: number }).maxParts ?? 12

export function normalizeSpotterWithdrawn(raw: unknown): string[] {
  const list = raw && typeof raw === 'object' ? (raw as { withdrawn?: unknown }).withdrawn : undefined
  return Array.isArray(list) ? list.filter((id): id is string => typeof id === 'string' && id.length > 0 && id.length <= 96).slice(-48) : []   // the logger keeps 48 (05/12)
}

// Owner 04-05/12 (flow contract): in practice the session recap, grip and forecast, the tyre HUD's pressure losses
// and "sosta pronta" when Box's automation wrote a stop - the logger's OUT_OF_RACE set.
const PRACTICE_KINDS = new Set(['hazard_ahead', 'weather_grip', 'weather_forecast', 'pressure_loss', 'box_ready',
  'recap_length', 'recap_conditions', 'recap_temps', 'recap_fuel'])

/** The known clips of a call, or null when its sentence is not one the audio window can say (a clip it does not
 * know, none, or more than the contract allows). */
function spotterParts(item: Record<string, unknown>): string[] | null {
  if (!Array.isArray(item.parts)) return null
  const parts = item.parts.filter((part): part is string => typeof part === 'string' && SPOTTER_CLIPS.has(part))
  return !parts.length || parts.length > SPOTTER_MAX_PARTS || parts.length !== item.parts.length ? null : parts
}

/** 08/12: the calls the logger decided to SAY and the audio window cannot (see spotterParts): their ids, so the
 * runtime leaves one diary line each ("voice.spotter_dropped", outcome "malformed") - a refused call is never silent. */
export function refusedSpotterEpisodes(raw: unknown): { id: string, kind: string }[] {
  const episodes = raw && typeof raw === 'object' ? (raw as { episodes?: unknown }).episodes : undefined
  const list: unknown[] = Array.isArray(episodes) ? episodes : []
  return list.flatMap((entry) => {
    if (!entry || typeof entry !== 'object') return []
    const item = entry as Record<string, unknown>
    if (typeof item.id !== 'string' || !item.id || item.id.length > 96 || item.decision !== 'announce') return []
    return spotterParts(item) ? [] : [{ id: item.id, kind: typeof item.kind === 'string' ? item.kind.slice(0, 40) : 'unknown' }]
  })
}

/** PIP-774: only well-formed calls reach the audio runtime; anything odd is dropped, never guessed. */
export function normalizeSpotterEpisodes(raw: unknown): SpotterEpisode[] {
  const episodes = raw && typeof raw === 'object' ? (raw as { episodes?: unknown }).episodes : undefined
  const list: unknown[] = Array.isArray(episodes) ? episodes : []
  return list.flatMap((entry): SpotterEpisode[] => {
    if (!entry || typeof entry !== 'object') return []
    const item = entry as Record<string, unknown>
    if (typeof item.id !== 'string' || !item.id || item.id.length > 96) return []
    const parts = spotterParts(item)
    if (!parts) return []
    if (item.decision !== 'announce' && item.decision !== 'silent') return []
    // A race or a qualifying speaks; in practice only a stopped or slow car ahead (PIP-776, user 26/11)
    // and the grip / forecast changes (PIP-777, user 27/11).
    const practiceHazard = item.session === 'practice' && PRACTICE_KINDS.has(String(item.kind))
    const session = item.session === 'race' || item.session === 'qualify' ? item.session : practiceHazard ? 'practice' : null
    if (item.decision === 'announce' && !session) return []
    return [{
      id: item.id, kind: typeof item.kind === 'string' ? item.kind.slice(0, 40) : 'unknown', parts,
      at: toNumber(item.at), ttlS: toNumber(item.ttl_s), session, decision: item.decision,
      previousPenaltyId: typeof item.previous_penalty_id === 'string' ? item.previous_penalty_id : undefined,
      priority: typeof item.priority === 'number' && Number.isInteger(item.priority) && item.priority >= 0 ? item.priority : undefined,
      immediate: item.immediate === true,
      reason: typeof item.reason === 'string' ? item.reason.slice(0, 40) : '',
      // (Astra round 3 P1-B) the stop version the question asked about - the pop-up tells a new version from a decay
      ...(item.kind === 'box_ask' && item.ask && typeof item.ask === 'object' ? { ask: normalizeAsk(item.ask as Record<string, unknown>) } : {}),
    }]
  })
}

function normalizeAsk(a: Record<string, unknown>): NonNullable<SpotterEpisode['ask']> {
  return { tyres: a.tyres === true, compound: typeof a.compound === 'string' ? a.compound : null, repair: a.repair === true,
    reason: typeof a.reason === 'string' ? a.reason.slice(0, 20) : null }
}

