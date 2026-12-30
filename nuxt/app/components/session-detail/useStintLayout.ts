import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'

export function useStintLayout() {
  const scroll=ref<HTMLElement|null>(null)
  const board=ref<HTMLElement|null>(null)
  const choices=computed(()=>board.value?.querySelector<HTMLElement>('.choices'))
  function remoteSelection(){
    return board.value?.querySelector<HTMLButtonElement>('.remote-rail .slot [aria-pressed=true]')
  }
  const aside=ref<HTMLElement|null>(null),refs=ref<HTMLElement|null>(null)
  const boardHeight=ref(0)
  function revealDetails(el:Element){
    const port=scroll.value
    if(!port||!el.isConnected)return
    const bottom=el.getBoundingClientRect().bottom-port.getBoundingClientRect().bottom
    const room=(el.previousElementSibling?.getBoundingClientRect().top??0)-(port.querySelector('thead')?.getBoundingClientRect().bottom??0)
    const dy=Math.min(bottom,room)
    if(dy>0)port.scrollBy({top:dy,behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'})
  }
  function measure(){
    const el=board.value
    if(!el?.offsetWidth)return
    // The desktop frame and page padding can reduce the usable viewport.
    const frame=el.closest<HTMLElement>('.session-detail-wrapper')
    const page=el.parentElement
    const bottom=frame?frame.getBoundingClientRect().top+frame.clientHeight:window.innerHeight
    const padding=page?parseFloat(getComputedStyle(page).paddingBottom)||0:0
    const scrollOffset=frame?frame.scrollTop+(page?.scrollTop??0):window.scrollY
    boardHeight.value=Math.max(460,Math.floor(bottom-el.getBoundingClientRect().top-scrollOffset-padding-2))
  }
  // Reveal the initial selection within the rail only, without moving the page.
  function settlePair() {
    measure()
    const row=remoteSelection()
    const port=row?.closest<HTMLElement>('.choices')
    const entry=row?.closest<HTMLElement>('.entry')
    if(port && entry)port.scrollTop+=Math.max(0,entry.getBoundingClientRect().bottom-port.getBoundingClientRect().bottom+1)
  }
  function revealSelection() {
    const rail = choices.value
    const row = rail?.querySelector<HTMLElement>('[aria-pressed="true"]')
    if (!rail || !row) return
    const bounds = rail.getBoundingClientRect()
    const item = row.getBoundingClientRect()
    rail.scrollTop += Math.max(0, item.bottom - bounds.bottom + 5)
    rail.scrollLeft += Math.max(0, item.right - bounds.right + 5)
  }

  let observer:ResizeObserver|undefined
  onMounted(()=>{
    measure()
    void nextTick(revealSelection)
    if(typeof ResizeObserver!=='undefined'){
      observer=new ResizeObserver(measure)
      if(board.value){
        observer.observe(board.value)
        const frame=board.value.closest('.session-detail-wrapper')
        const head=frame?.querySelector('.view-head')
        if(frame)observer.observe(frame)
        if(head)observer.observe(head)
      }
    }
    window.addEventListener('resize',measure)
  })
  watch([scroll,aside,refs],(next,old)=>{
    for(const el of old)if(el)observer?.unobserve(el)
    for(const el of next)if(el)observer?.observe(el)
    measure()
  },{flush:'post'})
  onBeforeUnmount(()=>{observer?.disconnect();window.removeEventListener('resize',measure)})
  return { scroll, board, choices, remoteSelection, aside, refs, boardHeight, revealDetails, measure, settlePair }
}
