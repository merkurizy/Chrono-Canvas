import { useEffect } from 'react'
import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import Lenis from 'lenis'

gsap.registerPlugin(ScrollTrigger)

/**
 * Syncs silky, noticeably weighted Lenis inertial smooth scrolling with
 * GSAP's ScrollTrigger ticker. Disabled under `prefers-reduced-motion: reduce`.
 */
export default function useSmoothScroll() {
  useEffect(() => {
    const prefersReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (prefersReduced) return undefined

    const lenis = new Lenis({
      lerp: 0.068,
      wheelMultiplier: 0.92,
      touchMultiplier: 1.35,
      smoothWheel: true,
      syncTouch: false,
      infinite: false,
    })

    const onScroll = () => ScrollTrigger.update()
    lenis.on('scroll', onScroll)

    const raf = (time) => {
      lenis.raf(time * 1000)
    }
    gsap.ticker.add(raf)
    gsap.ticker.lagSmoothing(0)

    /* Smooth weighted anchor jumps for header links & skip link. */
    const onAnchorClick = (event) => {
      const link = event.target.closest?.('a[href^="#"]')
      if (!link) return
      const href = link.getAttribute('href')
      if (!href || href === '#') return
      const target = document.querySelector(href)
      if (!target) return
      event.preventDefault()
      lenis.scrollTo(target, {
        offset: -84,
        duration: 1.35,
        easing: (t) => 1 - Math.pow(1 - t, 4),
      })
    }
    document.addEventListener('click', onAnchorClick)

    return () => {
      document.removeEventListener('click', onAnchorClick)
      gsap.ticker.remove(raf)
      lenis.off('scroll', onScroll)
      lenis.destroy()
    }
  }, [])
}
