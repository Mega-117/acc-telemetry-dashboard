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

// Drain the current batch so a second diagnostic isn't lost. Later batches are explicit omissions.
export async function runPhases(phases, workers, job, diagnostic, onFailure) {
  const results = []
  const skipped = []
  let failed = false
  for (const phase of phases) {
    if (failed && !diagnostic) {
      skipped.push(...phase)
      continue
    }
    results.push(...await runPool(phase, workers, async (step) => {
      const result = await job(step)
      if (result.code !== 0) {
        failed = true
        onFailure(result)
      }
      return result
    }))
  }
  return { results, skipped }
}
