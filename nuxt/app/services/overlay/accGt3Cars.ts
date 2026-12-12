// Owner 12/12 (PIP-792): Box and "Stima pressioni" only for a GT3 car. The GT3 group as the game defines it - the 31
// cars of group "GT3" in the game assets the pressure formula uses (desktop-app/runtime/pressure_model/data/game/
// cars.json.gz, from the game's CarData). Name rules (getCarCategory) miss some: bmw_m2_cs_racing is TCX.
export const ACC_GT3_CARS: ReadonlySet<string> = new Set([
  'amr_v12_vantage_gt3', 'amr_v8_vantage_gt3', 'audi_r8_lms', 'audi_r8_lms_evo', 'audi_r8_lms_evo_ii',
  'bentley_continental_gt3_2016', 'bentley_continental_gt3_2018', 'bmw_m4_gt3', 'bmw_m6_gt3', 'ferrari_296_gt3',
  'ferrari_488_gt3', 'ferrari_488_gt3_evo', 'ford_mustang_gt3', 'honda_nsx_gt3', 'honda_nsx_gt3_evo', 'jaguar_g3',
  'lamborghini_gallardo_rex', 'lamborghini_huracan_gt3', 'lamborghini_huracan_gt3_evo', 'lamborghini_huracan_gt3_evo2',
  'lexus_rc_f_gt3', 'mclaren_650s_gt3', 'mclaren_720s_gt3', 'mclaren_720s_gt3_evo', 'mercedes_amg_gt3',
  'mercedes_amg_gt3_evo', 'nissan_gt_r_gt3_2017', 'nissan_gt_r_gt3_2018', 'porsche_991_gt3_r', 'porsche_991ii_gt3_r',
  'porsche_992_gt3_r',
])

/** The car in the game is a GT3 (unknown car: no). */
export function isAccGt3Car(car: string | null | undefined): boolean {
  return !!car && ACC_GT3_CARS.has(car.trim().toLowerCase())
}
