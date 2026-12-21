/** Runs `job` on every item, at most `limit` together; results in the items' order, whatever finishes first. */
export async function runPool(items, limit, job) {
  const results = new Array(items.length)
  let next = 0
  const lane = async () => {
    while (next < items.length) {
      const index = next++
      results[index] = await job(items[index])
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, lane))
  return results
}
