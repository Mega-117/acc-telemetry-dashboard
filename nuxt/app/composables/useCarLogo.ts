import { standingsManufacturerFromModel, standingsManufacturerLogo } from '~/services/overlay/standingsManufacturer'
import { usePublicPath } from '~/composables/usePublicPath'

// Session lists and track bests use the same local, small manufacturer artwork.
export function useCarLogo() {
  const { getPublicPath } = usePublicPath()
  return (car: string) => {
    const key = standingsManufacturerFromModel(car)
    return key ? standingsManufacturerLogo(key, path => getPublicPath(path.replace('/manufacturers/', '/manufacturers/small/'))) : null
  }
}
