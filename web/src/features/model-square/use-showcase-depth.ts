import { useEffect, type RefObject } from 'react'

const clamp = (value: number) => Math.min(1, Math.max(0, value))

export function useShowcaseDepth(rootRef: RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const root = rootRef.current
    const hero = root?.querySelector('.model-showcase-hero')
    const documents = root?.querySelector('[data-chapter="document"]')
    if (!root || !hero || !documents) return

    const motion = window.matchMedia('(prefers-reduced-motion: no-preference)')
    const native =
      CSS.supports('animation-timeline: view()') &&
      CSS.supports('animation-range: contain 0% contain 100%') &&
      CSS.supports('timeline-scope: --document-depth')
    let frame = 0

    const update = () => {
      frame = 0
      const viewport = window.innerHeight
      const heroBounds = hero.getBoundingClientRect()
      const documentBounds = documents.getBoundingClientRect()
      const instrumentProgress = clamp(
        -heroBounds.top / Math.max(1, heroBounds.height - viewport)
      )
      const documentCoverage =
        (viewport - documentBounds.top) / (viewport + documentBounds.height)
      root.style.setProperty(
        '--instrument-progress',
        String(instrumentProgress)
      )
      root.style.setProperty(
        '--document-progress',
        String(clamp((documentCoverage - 0.22) / 0.5))
      )
    }

    function schedule() {
      if (motion.matches && !frame) frame = window.requestAnimationFrame(update)
    }

    const sync = () => {
      if (motion.matches) {
        root.dataset.depthMotion = native ? 'native' : 'manual'
        if (!native) schedule()
      } else {
        delete root.dataset.depthMotion
        window.cancelAnimationFrame(frame)
        frame = 0
      }
    }

    sync()
    motion.addEventListener('change', sync)
    if (!native) {
      window.addEventListener('scroll', schedule, { passive: true })
      window.addEventListener('resize', schedule)
    }
    return () => {
      motion.removeEventListener('change', sync)
      window.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
      window.cancelAnimationFrame(frame)
      delete root.dataset.depthMotion
    }
  }, [rootRef])
}
